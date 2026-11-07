/**
 * COBOL copybook → record layout → Bridge IR.
 * Supports levels 01–49 (77 as 01), 88 condition names, PIC X/A/9/S/V and edited pictures, USAGE DISPLAY,
 * COMP-3 / PACKED-DECIMAL, COMP / COMP-4 / BINARY, OCCURS n, REDEFINES and FILLER; fixed and free source format.
 * See .kiro/specs/copybook-adapter/requirements.md (Requirement 1).
 */
import { basename } from 'node:path';
import {
  inferredSemantics,
  BridgeIRSchema,
  sha256,
  SENSITIVITIES,
  type Field,
  type BridgeIR,
  type Operation,
  type Sensitivity,
  type TypeRef,
} from '@legacy-bridge/ir';
import { CodecError } from './charset.ts';
import { isIntegerItem, type ItemKind, type LayoutItem, type RecordLayout } from './codec.ts';
import { parsePicture } from './picture.ts';

export interface CopybookParseOptions {
  systemId?: string;
  /** Readable system name, default derived from the system id ("customer-master" → "Customer Master"). */
  systemName?: string;
  sourceFile?: string;
  /** COBOL name of the key field for the get tool; default: first top-level field named *-ID/-NO/-NUMBER/-KEY/-CODE. */
  keyField?: string;
  /** Name for the record if the copybook has no 01 level, default "RECORD". */
  recordName?: string;
  /** Optional batch-input mode: change records a batch job applies to the file later (one write per layout). */
  batchInput?: BatchInputDescription;
}

/**
 * A second copybook with the change records of a batch-input file. Each 01-level record becomes one write operation
 * that appends 1..maxRecords records in one call (one change, one approval); a batch job applies them later.
 */
export interface BatchInputDescription {
  /** Text of the change-record copybook. */
  text: string;
  sourceFile?: string;
  /** COBOL name of the change field that references the master key; default: the master key's COBOL name. */
  keyField?: string;
  /** COBOL names of top-level fields the adapter fills at execution (not part of the tool input). */
  stamp?: { approvalId?: string; correlationId?: string };
  /** Most records per call, default 100. */
  maxRecords?: number;
}

/** Binding of a batch-input write operation (protocol copybook, kind append). */
export interface BatchInputBinding {
  protocol: 'copybook';
  kind: 'append';
  record: string;
  recordLength: number;
  layout: RecordLayout;
  /** JSON field of the master key in the master record. */
  masterKey: string;
  /** JSON field of the change record that must name an existing master record. */
  referenceField: string;
  /** JSON fields filled by the adapter at execution. */
  stamp: { approvalId?: string; correlationId?: string };
  /** Allowed values of fields with 88-level conditions, by dot path (arrays transparent). */
  allowedValues: Record<string, string[]>;
  maxRecords: number;
}

/** Thrown for copybooks the parser cannot read; the message names the line. */
export class CopybookError extends Error {
  override name = 'CopybookError';
}

interface Entry {
  line: number;
  level: number;
  name: string;
  pic?: string;
  usage?: 'display' | 'packed' | 'binary';
  occurs?: number;
  redefines?: string;
  values: string[];
  conditions: Array<{ name: string; values: string[] }>;
  children: Entry[];
}

/** Removes sequence area, indicator column and comments; returns code per line (1-based numbering kept). */
export function sourceLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  // Fixed format: columns 1-6 sequence area (digits/spaces), column 7 indicator, code in columns 8-72.
  // Columns 1-6 hold either a 6-digit sequence number or blanks; anything else there means free format.
  const isFixed = lines.every((l) => !l.trim() || /^(\d{6}| {6})([ */\-dD]|$)/.test(l));
  return lines.map((l) => {
    let code: string;
    if (isFixed) {
      const ind = l[6] ?? ' ';
      if (ind === '*' || ind === '/' || ind === 'D' || ind === 'd') return '';
      if (ind === '-')
        throw new CopybookError(
          'Continuation lines (- in column 7) are not supported. Join the literal onto one line.',
        );
      code = l.slice(7, 72);
    } else {
      if (/^\s*\*/.test(l)) return '';
      code = l;
    }
    const c = code.indexOf('*>');
    return c >= 0 ? code.slice(0, c) : code;
  });
}

/** Splits code into period-terminated entries, respecting quoted literals. */
function statements(lines: string[]): Array<{ line: number; text: string }> {
  const out: Array<{ line: number; text: string }> = [];
  let buf = '';
  let start = 0;
  let quote: string | undefined;
  lines.forEach((code, i) => {
    for (let j = 0; j < code.length; j++) {
      const ch = code[j]!;
      if (!buf.trim() && ch.trim()) start = i + 1;
      if (quote) {
        if (ch === quote) quote = undefined;
        buf += ch;
      } else if (ch === "'" || ch === '"') {
        quote = ch;
        buf += ch;
      } else if (ch === '.' && (j + 1 >= code.length || /\s/.test(code[j + 1]!))) {
        if (buf.trim()) out.push({ line: start, text: buf.trim() });
        buf = '';
      } else buf += ch;
    }
    buf += ' ';
  });
  if (buf.trim()) throw new CopybookError(`Line ${start}: the entry "${buf.trim()}" does not end with a period.`);
  return out;
}

const KEYWORDS = new Set([
  'PIC',
  'PICTURE',
  'USAGE',
  'COMP',
  'COMP-3',
  'COMP-4',
  'COMP-5',
  'COMP-1',
  'COMP-2',
  'COMPUTATIONAL',
  'COMPUTATIONAL-1',
  'COMPUTATIONAL-2',
  'COMPUTATIONAL-3',
  'COMPUTATIONAL-4',
  'COMPUTATIONAL-5',
  'BINARY',
  'PACKED-DECIMAL',
  'DISPLAY',
  'OCCURS',
  'REDEFINES',
  'VALUE',
  'VALUES',
  'SIGN',
  'JUSTIFIED',
  'JUST',
  'SYNC',
  'SYNCHRONIZED',
  'BLANK',
  'GLOBAL',
  'EXTERNAL',
  'RENAMES',
  'INDEX',
  'POINTER',
]);

const tokenize = (s: string) => s.match(/'(?:[^']|'')*'|"(?:[^"]|"")*"|\S+/g) ?? [];
const unquote = (t: string) => (/^['"]/.test(t) ? t.slice(1, -1).replace(/''/g, "'").replace(/""/g, '"') : t);

function parseEntry(line: number, text: string): Entry {
  const t = tokenize(text);
  const at = (i: number) => (t[i] ?? '').toUpperCase();
  const fail = (msg: string): never => {
    throw new CopybookError(`Line ${line}: ${msg}`);
  };
  if (!/^\d{1,2}$/.test(t[0] ?? '')) fail(`expected a level number, found "${t[0]}".`);
  const level = Number(t[0]);
  if (level === 66) fail('level 66 (RENAMES) is not supported.');
  if (!((level >= 1 && level <= 49) || level === 77 || level === 88))
    fail(`level ${level} is not a valid level number.`);
  let i = 1;
  let name = 'FILLER';
  if (t[1] && !KEYWORDS.has(at(1))) {
    name = at(1);
    i = 2;
  }
  const e: Entry = { line, level: level === 77 ? 1 : level, name, values: [], conditions: [], children: [] };
  const skip = (...words: string[]) => {
    while (words.includes(at(i))) i++;
  };
  while (i < t.length) {
    const k = at(i++);
    switch (k) {
      case 'PIC':
      case 'PICTURE':
        skip('IS');
        if (!t[i]) fail(`PIC without a picture string in the entry for ${name}.`);
        e.pic = at(i++);
        break;
      case 'USAGE':
        skip('IS');
        break;
      case 'DISPLAY':
        e.usage = 'display';
        break;
      case 'COMP-3':
      case 'COMPUTATIONAL-3':
      case 'PACKED-DECIMAL':
        e.usage = 'packed';
        break;
      case 'COMP':
      case 'COMP-4':
      case 'COMPUTATIONAL':
      case 'COMPUTATIONAL-4':
      case 'BINARY':
        e.usage = 'binary';
        break;
      case 'COMP-5':
      case 'COMPUTATIONAL-5':
        fail(`${name}: COMP-5 uses the native byte order of the machine and is not supported. Use COMP (big-endian).`);
        break;
      case 'COMP-1':
      case 'COMP-2':
      case 'COMPUTATIONAL-1':
      case 'COMPUTATIONAL-2':
        fail(`${name}: floating point (${k}) is not supported. Use COMP-3 with a fixed scale.`);
        break;
      case 'INDEX':
      case 'POINTER':
        fail(`${name}: USAGE ${k} holds no business data and is not supported.`);
        break;
      case 'OCCURS': {
        const n = Number(t[i++]);
        if (!Number.isSafeInteger(n) || n < 1) fail(`${name}: OCCURS needs a positive number of times.`);
        if (at(i) === 'TO' || t.slice(i).some((x) => x.toUpperCase() === 'DEPENDING'))
          fail(
            `${name}: OCCURS ... DEPENDING ON (variable length) is not supported. Describe the maximum with OCCURS n.`,
          );
        e.occurs = n;
        skip('TIMES');
        // ASCENDING/DESCENDING KEY IS x, INDEXED BY y: only relevant to programs, skip the names.
        while (['ASCENDING', 'DESCENDING', 'INDEXED'].includes(at(i))) {
          i++;
          skip('KEY', 'IS', 'BY');
          while (i < t.length && !KEYWORDS.has(at(i)) && !['ASCENDING', 'DESCENDING', 'INDEXED'].includes(at(i))) i++;
        }
        break;
      }
      case 'REDEFINES':
        if (!t[i]) fail(`${name}: REDEFINES needs the name of the item it redefines.`);
        e.redefines = at(i++);
        break;
      case 'VALUE':
      case 'VALUES':
        skip('IS', 'ARE');
        while (i < t.length && !KEYWORDS.has(at(i))) {
          if (at(i) === 'THRU' || at(i) === 'THROUGH') {
            e.values.push(`${e.values.pop() ?? ''} to ${unquote(t[i + 1] ?? '')}`);
            i += 2;
          } else e.values.push(unquote(t[i++]!));
        }
        break;
      case 'SIGN': {
        skip('IS');
        const pos = at(i++);
        if (pos !== 'TRAILING' || at(i) === 'SEPARATE')
          fail(
            `${name}: SIGN ${pos}${at(i) === 'SEPARATE' ? ' SEPARATE' : ''} is not supported; only the default trailing embedded sign is.`,
          );
        break;
      }
      case 'JUSTIFIED':
      case 'JUST':
        skip('RIGHT');
        break;
      case 'SYNC':
      case 'SYNCHRONIZED':
        skip('LEFT', 'RIGHT');
        break;
      case 'BLANK':
        skip('WHEN');
        skip('ZERO', 'ZEROS', 'ZEROES');
        break;
      case 'GLOBAL':
      case 'EXTERNAL':
        break;
      case 'RENAMES':
        fail('RENAMES is not supported.');
        break;
      default:
        fail(`cannot read "${t[i - 1]}" in the entry for ${name}.`);
    }
  }
  if (level === 88 && !e.values.length) fail(`condition ${name} has no VALUE.`);
  return e;
}

/** Builds the entry tree: 88 levels attach to the item above, lower level numbers close groups. */
function buildTree(entries: Entry[], recordName: string): Entry[] {
  const roots: Entry[] = [];
  const stack: Entry[] = [];
  let last: Entry | undefined;
  for (const e of entries) {
    if (e.level === 88) {
      if (!last) throw new CopybookError(`Line ${e.line}: condition ${e.name} has no item above it.`);
      last.conditions.push({ name: e.name, values: e.values });
      continue;
    }
    while (stack.length && stack.at(-1)!.level >= e.level) stack.pop();
    const parent = stack.at(-1);
    if (parent) parent.children.push(e);
    else roots.push(e);
    stack.push(e);
    last = e;
  }
  if (roots.length && roots.some((r) => r.level !== 1)) {
    // Copybooks without an 01 level are included under an 01 in the program: wrap them.
    return [{ line: 0, level: 1, name: recordName, values: [], conditions: [], children: roots }];
  }
  return roots;
}

/** "CUSTOMER-SINCE-PARTS" → "customerSinceParts". */
export function fieldName(cobol: string): string {
  const parts = cobol.toLowerCase().split(/[-_]+/).filter(Boolean);
  const s = parts.map((p, i) => (i ? p[0]!.toUpperCase() + p.slice(1) : p)).join('');
  return /^[a-z]/.test(s) ? s : `f${s}`;
}

const kindOf = (usage: Entry['usage'], category: 'alphanumeric' | 'numeric' | 'edited'): ItemKind =>
  category === 'numeric' ? (usage === 'packed' ? 'packed' : usage === 'binary' ? 'binary' : 'zoned') : category;

function binarySize(digits: number, name: string, line: number): number {
  if (digits <= 4) return 2;
  if (digits <= 9) return 4;
  if (digits <= 18) return 8;
  throw new CopybookError(`Line ${line}: ${name} has ${digits} digits; COMP fields hold at most 18.`);
}

/** Computes byte offsets and sizes. Offsets are relative to the start of the enclosing occurrence. */
function toLayout(e: Entry, inherited: Entry['usage']): LayoutItem {
  const usage = e.usage ?? inherited;
  const base: LayoutItem = {
    name: e.name,
    ...(e.name !== 'FILLER' ? { field: fieldName(e.name) } : {}),
    offset: 0,
    size: 0,
    ...(e.occurs ? { occurs: e.occurs } : {}),
    ...(e.redefines ? { redefines: e.redefines } : {}),
  };
  if (e.children.length) {
    if (e.pic) throw new CopybookError(`Line ${e.line}: group ${e.name} cannot have a PIC clause.`);
    const children: LayoutItem[] = [];
    let cursor = 0;
    let end = 0;
    const names = new Set<string>();
    for (const ce of e.children) {
      const c = toLayout(ce, usage);
      if (c.field) {
        if (names.has(c.field))
          throw new CopybookError(`Line ${ce.line}: ${e.name} contains ${ce.name} twice. Give the items unique names.`);
        names.add(c.field);
      }
      const width = c.size * (c.occurs ?? 1);
      if (c.redefines) {
        const target = children.find((x) => x.name === c.redefines);
        if (!target)
          throw new CopybookError(
            `Line ${ce.line}: ${ce.name} REDEFINES ${c.redefines}, but no item of that name comes before it at the same level.`,
          );
        const targetWidth = target.size * (target.occurs ?? 1);
        if (width > targetWidth)
          throw new CopybookError(
            `Line ${ce.line}: ${ce.name} (${width} bytes) is larger than ${c.redefines} (${targetWidth} bytes), which it REDEFINES.`,
          );
        c.offset = target.offset;
        end = Math.max(end, c.offset + width);
      } else {
        c.offset = cursor;
        cursor += width;
        end = Math.max(end, cursor);
      }
      children.push(c);
    }
    return { ...base, size: end, children };
  }
  if (!e.pic) throw new CopybookError(`Line ${e.line}: ${e.name} has neither a PIC clause nor subordinate items.`);
  let pic;
  try {
    pic = parsePicture(e.pic);
  } catch (err) {
    throw new CopybookError(`Line ${e.line}: ${e.name}: ${(err as Error).message}`, { cause: err });
  }
  if (usage && usage !== 'display' && pic.category !== 'numeric')
    throw new CopybookError(
      `Line ${e.line}: ${e.name}: ${usage === 'packed' ? 'COMP-3' : 'COMP'} needs a numeric PIC (9, S, V).`,
    );
  const kind = kindOf(usage, pic.category);
  const size =
    kind === 'packed'
      ? Math.floor(pic.digits / 2) + 1
      : kind === 'binary'
        ? binarySize(pic.digits, e.name, e.line)
        : pic.length;
  return {
    ...base,
    size,
    kind,
    pic: pic.source,
    ...(pic.category === 'numeric' ? { digits: pic.digits, scale: pic.scale, signed: pic.signed } : {}),
  };
}

/** Parses a copybook into its 01-level record layouts (plus the entry tree for IR descriptions). */
export function parseCopybookLayout(text: string, o: Pick<CopybookParseOptions, 'recordName'> = {}): RecordLayout[] {
  return parseRecords(text, o).map((r) => r.layout);
}

function parseRecords(text: string, o: Pick<CopybookParseOptions, 'recordName'>) {
  const entries = statements(sourceLines(text))
    .filter((s) => !/^(COPY|REPLACE|EJECT|SKIP[123])\b/i.test(s.text))
    .map((s) => parseEntry(s.line, s.text));
  if (!entries.length) throw new CopybookError('The copybook contains no data entries (level numbers with names).');
  const roots = buildTree(entries, (o.recordName ?? 'RECORD').toUpperCase());
  return roots.map((entry) => ({ entry, layout: toLayout(entry, undefined) }));
}

const RANK: Sensitivity[] = [...SENSITIVITIES];
const stricter = (a: Sensitivity, b: Sensitivity) => (RANK.indexOf(a) >= RANK.indexOf(b) ? a : b);

function describeItem(it: LayoutItem, e: Entry): string {
  const usage = it.kind === 'packed' ? ' COMP-3' : it.kind === 'binary' ? ' COMP' : '';
  const parts = it.pic ? [`PIC ${it.pic}${usage}`] : [`group ${it.name}`];
  if (it.digits !== undefined && !isIntegerItem(it))
    parts.push(`decimal as string, up to ${it.digits - (it.scale ?? 0)} digits before and ${it.scale} after the point`);
  if (it.redefines)
    parts.push(`same bytes as ${it.redefines} (REDEFINES); omitted when the bytes do not fit this view`);
  if (it.occurs) parts.push(`OCCURS ${it.occurs}`);
  if (e.conditions.length)
    parts.push(
      `one of: ${e.conditions.map((c) => `${c.values.map((v) => `"${v}"`).join('/')} (${c.name})`).join(', ')}`,
    );
  return parts.join('; ');
}

function elementaryType(it: LayoutItem): TypeRef {
  if (it.kind === 'alphanumeric' || it.kind === 'edited') return { kind: 'string', maxLength: it.size };
  if (isIntegerItem(it)) {
    const max = 10 ** it.digits! - 1;
    return { kind: 'integer', min: it.signed ? -max : 0, max };
  }
  return { kind: 'string', format: 'decimal' };
}

function toFields(items: LayoutItem[], entries: Entry[], inherited: Sensitivity): Field[] {
  const fields: Field[] = [];
  items.forEach((it, idx) => {
    if (!it.field) return;
    const e = entries[idx]!;
    const elementary = it.children ? undefined : elementaryType(it);
    const inferred = inferredSemantics(it.field, it.name, elementary);
    // A group's sensitivity is inherited by its children (strictest wins).
    const sensitivity = stricter(inferred.sensitivity, inherited);
    let type: TypeRef = it.children
      ? { kind: 'object', fields: toFields(it.children, e.children, sensitivity) }
      : elementary!;
    if (it.occurs) type = { kind: 'array', items: type, maxItems: it.occurs };
    const shared = it.redefines !== undefined || items.some((s) => s.redefines === it.name);
    fields.push({
      name: it.field,
      title: it.name,
      description: describeItem(it, e),
      type,
      required: !shared,
      key: false,
      ...inferred,
      sensitivity,
    });
  });
  return fields;
}

const KEY_NAME = /-(ID|KEY|NO|NR|NUM|NUMBER|CODE)$/;

function pickKey(layout: RecordLayout, wanted: string | undefined): LayoutItem {
  const top = (layout.children ?? []).filter((c) => c.field && !c.children && !c.occurs && !c.redefines);
  if (wanted) {
    const k = top.find((c) => c.name === wanted.toUpperCase());
    if (!k)
      throw new CopybookError(
        `Key field ${wanted} is not a top-level elementary item of ${layout.name}. Choose one of: ${top.map((c) => c.name).join(', ')}.`,
      );
    return k;
  }
  const k = top.find((c) => KEY_NAME.test(c.name)) ?? top[0];
  if (!k) throw new CopybookError(`${layout.name} has no top-level elementary item that could serve as key.`);
  return k;
}

/** "customer.cpy" → "customer"; system ids are lowercase with dashes. */
export function deriveSystemId(sourceFile: string | undefined): string {
  const stem = basename(sourceFile ?? 'copybook').replace(/\.(cpy|cbl|cob|copy)$/i, '');
  const id = stem
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return /^[a-z]/.test(id) ? id : `cb-${id}`.slice(0, 40);
}

const title = (id: string) =>
  id
    .split(/[-_]+/)
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + p.slice(1))
    .join(' ');

/** "CUSTOMER-RECORD" → "customer"; the object name used in tool names. */
export function objectName(recordName: string): string {
  const s = recordName
    .replace(/-(RECORD|REC|LAYOUT|ENTRY|AREA|DATA)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_');
  return s || 'record';
}

const plural = (s: string) =>
  /(s|x|ch|sh)$/.test(s) ? `${s}es` : /[^aeiou]y$/.test(s) ? `${s.slice(0, -1)}ies` : `${s}s`;
const pascal = (s: string) =>
  s
    .split('_')
    .map((p) => p[0]!.toUpperCase() + p.slice(1))
    .join('');

/** Parses a COBOL copybook into Bridge IR with read-only list/get tools over a fixed-length file. */
export function parseCopybook(text: string, o: CopybookParseOptions = {}): BridgeIR {
  let records;
  try {
    records = parseRecords(text, o);
  } catch (e) {
    if (e instanceof CodecError) throw new CopybookError(e.message, { cause: e });
    throw e;
  }
  if (records.length > 1)
    throw new CopybookError(
      `The copybook has ${records.length} 01-level records (${records.map((r) => r.layout.name).join(', ')}). Legacy Bridge reads one record layout per file; put each layout in its own copybook.`,
    );
  const { entry, layout } = records[0]!;
  const systemId = o.systemId ?? deriveSystemId(o.sourceFile);
  const prefix = systemId.replace(/-/g, '_');
  const obj = objectName(layout.name);
  const typeName = pascal(obj);
  const key = pickKey(layout, o.keyField);
  const fields = layout.children
    ? toFields(layout.children, entry.children, 'internal')
    : toFields([layout], [entry], 'internal');
  for (const f of fields) if (f.name === key.field) f.key = true;
  const keyField = fields.find((f) => f.key)!;
  const binding = {
    protocol: 'copybook',
    entitySet: layout.name,
    record: layout.name,
    recordLength: layout.size,
    keys: [key.field!],
    layout,
  };
  const listTool = `${prefix}_list_${plural(obj)}`;
  const operations: Operation[] = [
    {
      id: `List${pascal(plural(obj))}`,
      toolName: listTool,
      title: `List ${title(plural(obj))}`,
      description: `Lists ${layout.name} records (${layout.size} bytes each) from the fixed-length file of ${o.systemName ?? title(systemId)}, in file order. Read-only.`,
      classification: 'read',
      classificationSource: 'inferred',
      input: [],
      output: { kind: 'array', items: { kind: 'ref', name: typeName } },
      paging: { style: 'offset', defaultPageSize: 50 },
      supportsDryRun: false,
      binding: { ...binding, kind: 'list' },
    },
    {
      id: `Get${typeName}`,
      toolName: `${prefix}_get_${obj}`,
      title: `Get ${title(obj)}`,
      description: `Reads one ${layout.name} record by ${key.name} from the fixed-length file of ${o.systemName ?? title(systemId)}. Read-only.`,
      classification: 'read',
      classificationSource: 'inferred',
      input: [{ ...keyField, required: true, key: true }],
      output: { kind: 'ref', name: typeName },
      supportsDryRun: false,
      binding: { ...binding, kind: 'get' },
    },
  ];
  const types: Record<string, TypeRef> = { [typeName]: { kind: 'object', fields } };
  if (o.batchInput) {
    const batch = batchInputOperations(o.batchInput, {
      prefix,
      systemName: o.systemName ?? title(systemId),
      master: layout,
      masterKey: key,
      taken: new Set(Object.keys(types)),
    });
    Object.assign(types, batch.types);
    operations.push(...batch.operations);
  }
  return BridgeIRSchema.parse({
    irVersion: '1',
    system: {
      id: systemId,
      kind: 'copybook',
      name: o.systemName ?? title(systemId),
      description: `Fixed-length ${layout.name} records described by the COBOL copybook ${basename(o.sourceFile ?? 'copybook')}${
        o.batchInput
          ? `, with change records for a batch-input file described by ${basename(o.batchInput.sourceFile ?? 'a second copybook')}`
          : ''
      }.`,
      // The description is both copybooks when a batch-input layout belongs to it.
      sourceHash: sha256(o.batchInput ? `${text}\n${o.batchInput.text}` : text),
      ...(o.sourceFile ? { sourceFile: o.sourceFile } : {}),
    },
    types,
    operations,
  });
}

/** Paths of fields with 88-level conditions → allowed values (ranges are not enforced). */
function conditionValues(items: LayoutItem[], entries: Entry[], path: string, out: Record<string, string[]>): void {
  items.forEach((it, idx) => {
    const e = entries[idx]!;
    if (!it.field) return;
    const p = path ? `${path}.${it.field}` : it.field;
    if (it.children) conditionValues(it.children, e.children, p, out);
    else if (e.conditions.length && it.kind === 'alphanumeric') {
      const values = e.conditions.flatMap((c) => c.values);
      if (!values.some((v) => / to /.test(v))) out[p] = values;
    }
  });
}

function batchInputOperations(
  b: BatchInputDescription,
  ctx: { prefix: string; systemName: string; master: RecordLayout; masterKey: LayoutItem; taken: Set<string> },
): { types: Record<string, TypeRef>; operations: Operation[] } {
  let records;
  try {
    records = parseRecords(b.text, {});
  } catch (e) {
    if (e instanceof CodecError) throw new CopybookError(e.message, { cause: e });
    throw e;
  }
  const max = b.maxRecords ?? 100;
  if (!(Number.isInteger(max) && max > 0 && max <= 10_000))
    throw new CopybookError(`batchInput.maxRecords must be a whole number from 1 to 10000, got ${String(max)}.`);
  const source = basename(b.sourceFile ?? 'the batch-input copybook');
  const types: Record<string, TypeRef> = {};
  const operations: Operation[] = [];
  for (const { entry, layout } of records) {
    const top = layout.children ?? [];
    const find = (cobol: string, what: string): LayoutItem => {
      const it = top.find((c) => c.name === cobol.toUpperCase() && c.field && !c.children && !c.occurs);
      if (!it)
        throw new CopybookError(
          `${what} ${cobol} is not a top-level elementary item of ${layout.name} in ${source}. Choose one of: ${top
            .filter((c) => c.field && !c.children && !c.occurs)
            .map((c) => c.name)
            .join(', ')}.`,
        );
      return it;
    };
    const reference = find(b.keyField ?? ctx.masterKey.name, 'The key field');
    const stamp = {
      ...(b.stamp?.approvalId ? { approvalId: find(b.stamp.approvalId, 'The approval stamp field').field! } : {}),
      ...(b.stamp?.correlationId
        ? { correlationId: find(b.stamp.correlationId, 'The correlation stamp field').field! }
        : {}),
    };
    const stamped = new Set(Object.values(stamp));
    const allFields = layout.children ? toFields(layout.children, entry.children, 'internal') : [];
    const fields = allFields.filter((f) => !stamped.has(f.name));
    const obj = objectName(layout.name);
    const typeName = pascal(obj);
    if (ctx.taken.has(typeName) || types[typeName])
      throw new CopybookError(
        `The change record ${layout.name} has the same name as the master record. Rename the 01 level in ${source}.`,
      );
    types[typeName] = { kind: 'object', fields };
    const strictest = fields.reduce<Sensitivity>((s, f) => stricter(s, f.sensitivity), 'internal');
    const allowedValues: Record<string, string[]> = {};
    conditionValues(top, entry.children, '', allowedValues);
    const binding: BatchInputBinding = {
      protocol: 'copybook',
      kind: 'append',
      record: layout.name,
      recordLength: layout.size,
      layout,
      masterKey: ctx.masterKey.field!,
      referenceField: reference.field!,
      stamp,
      allowedValues,
      maxRecords: max,
    };
    operations.push({
      id: `Append${pascal(plural(obj))}`,
      toolName: `${ctx.prefix}_append_${plural(obj)}`,
      title: `Append ${title(plural(obj))}`,
      description: `Appends ${layout.name} records (${layout.size} bytes each) to the batch-input file of ${ctx.systemName}; a batch job applies them to the ${ctx.master.name} file later. All records of one call are one change with one approval. The dry run checks every record (lengths, PIC ranges, condition values, ${reference.name} exists in the ${ctx.master.name} file) without writing.`,
      // Nobody confirmed what this write does yet: unknown means critical until a person confirms it.
      classification: 'write',
      classificationSource: 'unknown',
      input: [
        {
          name: 'records',
          title: layout.name,
          description: `1 to ${max} ${layout.name} records${stamped.size ? `; ${[...stamped].join(' and ')} are filled at execution` : ''}`,
          type: { kind: 'array', items: { kind: 'ref', name: typeName }, maxItems: max },
          required: true,
          key: false,
          // As strict as its strictest field: the records travel as one parameter.
          sensitivity: strictest,
          category: 'other',
          sensitivitySource: 'declared',
          confidence: 1,
        },
      ],
      output: {
        kind: 'object',
        fields: [
          { name: 'batchId', type: { kind: 'string' }, required: true, key: false, sensitivity: 'internal' },
          { name: 'file', type: { kind: 'string' }, required: true, key: false, sensitivity: 'internal' },
          {
            name: 'firstSequence',
            type: { kind: 'integer', min: 1 },
            required: true,
            key: false,
            sensitivity: 'internal',
          },
          {
            name: 'lastSequence',
            type: { kind: 'integer', min: 1 },
            required: true,
            key: false,
            sensitivity: 'internal',
          },
          {
            name: 'recordCount',
            type: { kind: 'integer', min: 1 },
            required: true,
            key: false,
            sensitivity: 'internal',
          },
        ],
      },
      supportsDryRun: true,
      binding: binding as unknown as Record<string, unknown>,
    });
  }
  return { types, operations };
}
