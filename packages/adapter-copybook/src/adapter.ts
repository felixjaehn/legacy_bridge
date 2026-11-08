/**
 * Adapter for fixed-length record files described by a COBOL copybook (e.g. a nightly batch export).
 * list = file order with offset paging, get = first record whose key field matches. The master file is never
 * written. With adapter.batchInput, change records are appended to a batch-input file (dry run first, append only
 * with a consumed approval); a batch job applies them later.
 */
import { readFileSync } from 'node:fs';
import { basename, isAbsolute, resolve } from 'node:path';
import type { DataCategory, Field, BridgeIR, Operation, TypeRef } from '@legacy-bridge/ir';
import { appendAtomically, batchProblemMessage, prepareBatch, stampRecord } from './batch.ts';
import { CodecError, decodeText, ENCODINGS, type Encoding } from './charset.ts';
import { decodeRecord, decodeTopField, type RecordLayout } from './codec.ts';
import type { BatchInputBinding } from './parse.ts';

/** Batch-input settings in bridge.config.json (adapter.batchInput). copybook/keyField/stamp are read by `generate`. */
export interface BatchInputConfig {
  /** The fixed-length batch-input file the change records are appended to (relative to the server directory). */
  file: string;
  /** Change-record copybook, relative to the server directory (used by `bridge generate`). */
  copybook?: string;
  keyField?: string;
  stamp?: { approvalId?: string; correlationId?: string };
  maxRecords?: number;
}

export interface CopybookAdapterConfig {
  /** The fixed-length data file, relative to the generated server directory (or absolute). */
  dataFile?: string;
  /** "ebcdic" (code page 037, default: copybooks come from mainframes) or "ascii" (e.g. GnuCOBOL on Linux). */
  encoding?: Encoding;
  /** Bytes after each record: none (RECORD SEQUENTIAL, default), lf or crlf (LINE SEQUENTIAL). */
  recordSeparator?: 'none' | 'lf' | 'crlf';
  /** Optional batch-input mode: change records appended to a file only after an approval by a different person. */
  batchInput?: BatchInputConfig;
  /**
   * Opt-in for knownValues(): values of master fields with these data categories (e.g. person-name) become known
   * personal values per record (subject `<system>-<key>`), so the PII Guard also finds them in free text.
   */
  knownValueCategories?: DataCategory[];
  /** Directory `dataFile` is relative to; the runtime passes the generated server directory. */
  baseDir?: string;
  /** Injected file reader for tests and in-memory mocks. */
  readFile?: (path: string) => Uint8Array | Promise<Uint8Array>;
  /** Accepted for symmetry with HTTP adapters (contract tests pass it); unused, the data is a file. */
  fetch?: unknown;
}

interface CopybookBinding {
  protocol: 'copybook';
  kind: 'list' | 'get';
  record: string;
  recordLength: number;
  keys: string[];
  layout: RecordLayout;
}

interface InvokeResult {
  data: unknown;
  nextCursor?: string;
  documentNumber?: string;
}

const MAX_PAGE = 500;

function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset })).toString('base64url');
}

function decodeCursor(c: unknown): number {
  try {
    const o = (JSON.parse(Buffer.from(String(c), 'base64url').toString('utf8')) as { o?: unknown }).o;
    if (typeof o === 'number' && Number.isSafeInteger(o) && o >= 0) return o;
  } catch {
    /* fall through to the plain-English error */
  }
  throw new Error('Invalid cursor – pass the nextCursor value from the previous page unchanged.');
}

export class CopybookFileAdapter {
  constructor(
    private readonly ir: BridgeIR,
    private readonly cfg: CopybookAdapterConfig = {},
  ) {
    if (cfg.encoding !== undefined && !ENCODINGS.includes(cfg.encoding))
      throw new Error(`adapter.encoding "${String(cfg.encoding)}" is unknown. Use "ebcdic" or "ascii".`);
  }

  describe(): BridgeIR {
    return this.ir;
  }

  private get encoding(): Encoding {
    return this.cfg.encoding ?? 'ebcdic';
  }

  private binding(op: Operation): CopybookBinding {
    const b = op.binding as unknown as CopybookBinding;
    if (b.protocol !== 'copybook')
      throw new Error(`${op.toolName} is not a copybook operation. Check that ir.json belongs to this adapter.`);
    return b;
  }

  private path(): string {
    if (!this.cfg.dataFile)
      throw new Error(
        `No data file configured for ${this.ir.system.name}. Set adapter.dataFile in bridge.config.json to the fixed-length file the copybook describes.`,
      );
    return isAbsolute(this.cfg.dataFile)
      ? this.cfg.dataFile
      : resolve(this.cfg.baseDir ?? process.cwd(), this.cfg.dataFile);
  }

  /** Reads the file and splits it into records; checks length and separators so a wrong copybook fails loudly. */
  async records(op: Operation): Promise<Uint8Array[]> {
    const b = this.binding(op);
    const file = this.path();
    let data: Uint8Array;
    try {
      data = await (this.cfg.readFile ?? ((p: string) => readFileSync(p)))(file);
    } catch (e) {
      throw new Error(
        `Could not read the ${this.ir.system.name} data file ${this.cfg.dataFile} (${(e as Error).message}). Run the batch job or fix adapter.dataFile in bridge.config.json.`,
        { cause: e },
      );
    }
    const sep = this.cfg.recordSeparator ?? 'none';
    const sepLen = sep === 'crlf' ? 2 : sep === 'lf' ? 1 : 0;
    const stride = b.recordLength + sepLen;
    const count = Math.ceil(data.length / stride);
    const lastShort = data.length % stride;
    if (data.length && lastShort !== 0 && lastShort !== b.recordLength)
      throw new Error(
        `${this.cfg.dataFile} has ${data.length} bytes, which is not a whole number of ${b.record} records (${b.recordLength} bytes${sepLen ? ` + ${sep} separator` : ''}). Check that the copybook matches the file and that adapter.recordSeparator is right (none, lf, crlf).`,
      );
    const out: Uint8Array[] = [];
    for (let i = 0; i < count; i++) {
      const at = i * stride;
      out.push(data.subarray(at, at + b.recordLength));
      if (sepLen && at + b.recordLength < data.length) {
        const s = decodeText(data.subarray(at + b.recordLength, at + stride), this.encoding);
        if (s !== (sep === 'crlf' ? '\r\n' : '\n'))
          throw new Error(
            `Record ${i + 1} of ${this.cfg.dataFile} is not followed by a ${sep} separator. Check adapter.recordSeparator and adapter.encoding.`,
          );
      }
    }
    return out;
  }

  private decode(b: CopybookBinding, bytes: Uint8Array, index: number): Record<string, unknown> {
    try {
      return decodeRecord(b.layout, bytes, this.encoding);
    } catch (e) {
      if (e instanceof CodecError)
        throw new Error(
          `Record ${index + 1} of ${this.cfg.dataFile} cannot be read: ${e.message} Check adapter.encoding ("${this.encoding}") and that the copybook matches the file.`,
          { cause: e },
        );
      throw e;
    }
  }

  async invoke(
    op: Operation,
    input: Record<string, unknown>,
    ctx?: {
      principal: string;
      correlationId?: string;
      approval?: { id: string; approver: string };
      autoApproval?: { policies: string[] };
    },
  ): Promise<InvokeResult> {
    if ((op.binding as { kind?: unknown }).kind === 'append') return this.append(op, input, ctx);
    const b = this.binding(op);
    const recs = await this.records(op);
    if (b.kind === 'list') {
      const start = input.cursor === undefined ? 0 : decodeCursor(input.cursor);
      const size = Math.min(
        MAX_PAGE,
        Math.max(1, Math.trunc(Number(input.pageSize ?? op.paging?.defaultPageSize ?? 50)) || 1),
      );
      const page = recs.slice(start, start + size).map((r, i) => this.decode(b, r, start + i));
      return { data: page, ...(start + size < recs.length ? { nextCursor: encodeCursor(start + size) } : {}) };
    }
    if (b.kind === 'get') {
      const key = b.keys[0]!;
      const wanted = input[key];
      if (wanted === undefined || wanted === null || wanted === '')
        throw new Error(`${op.toolName} needs ${key}. Pass the ${key} of the ${b.record} you want to read.`);
      const norm = (v: unknown) => String(v).trim();
      for (let i = 0; i < recs.length; i++) {
        let k: unknown;
        try {
          k = decodeTopField(b.layout, recs[i]!, key, this.encoding);
        } catch (e) {
          if (e instanceof CodecError) continue; // a damaged key cannot match; list shows the damage
          throw e;
        }
        if (norm(k) === norm(wanted)) return { data: this.decode(b, recs[i]!, i) };
      }
      throw new Error(
        `${this.ir.system.name} has no ${b.record} with ${key} ${norm(wanted)}. Check the value, or page through the records with the list tool.`,
      );
    }
    throw new Error(`Unsupported copybook binding kind ${String((b as { kind: unknown }).kind)}.`);
  }

  // -------------------------------------------------------------------------------------------------------------
  // Batch input

  private batchBinding(op: Operation): BatchInputBinding {
    const b = op.binding as unknown as BatchInputBinding;
    if (b.protocol !== 'copybook' || b.kind !== 'append')
      throw new Error(`${op.toolName} is not a batch-input operation. Check that ir.json belongs to this adapter.`);
    return b;
  }

  /** The master read operation (get, else list): its binding describes the master file. */
  private masterOp(): Operation {
    const op =
      this.ir.operations.find((o) => (o.binding as { kind?: unknown }).kind === 'get') ??
      this.ir.operations.find((o) => (o.binding as { kind?: unknown }).kind === 'list');
    if (!op)
      throw new Error(`${this.ir.system.name} has no master read operation. Regenerate it with bridge generate.`);
    return op;
  }

  private batchPath(): string {
    const f = this.cfg.batchInput?.file;
    if (!f)
      throw new Error(
        `No batch-input file configured for ${this.ir.system.name}. Set adapter.batchInput.file in bridge.config.json.`,
      );
    return isAbsolute(f) ? f : resolve(this.cfg.baseDir ?? process.cwd(), f);
  }

  /** Keys of every master record (trimmed text), to check that a change names an existing record. */
  private async masterKeys(field: string): Promise<Set<string>> {
    const op = this.masterOp();
    const b = this.binding(op);
    const keys = new Set<string>();
    for (const r of await this.records(op)) {
      try {
        keys.add(String(decodeTopField(b.layout, r, field, this.encoding)).trim());
      } catch (e) {
        if (!(e instanceof CodecError)) throw e;
      }
    }
    return keys;
  }

  private async prepare(op: Operation, input: Record<string, unknown>) {
    const b = this.batchBinding(op);
    return { b, ...prepareBatch(b, input, this.encoding, await this.masterKeys(b.masterKey)) };
  }

  /** Side-effect-free check: encodes and validates every record, writes nothing, returns what the batch would read. */
  async dryRun(op: Operation, input: Record<string, unknown>): Promise<unknown> {
    const { b, preview, problems } = await this.prepare(op, input);
    if (problems.length) return { valid: false, problems, message: batchProblemMessage(b, problems) };
    return {
      valid: true,
      file: basename(this.batchPath()),
      recordLength: b.recordLength,
      recordCount: preview.length,
      records: preview,
    };
  }

  /** Appends the records atomically. Refuses without an approval the Gatekeeper consumed (never writes on its own). */
  private async append(
    op: Operation,
    input: Record<string, unknown>,
    ctx?: {
      correlationId?: string;
      approval?: { id: string; approver: string };
      autoApproval?: { policies: string[] };
    },
  ): Promise<InvokeResult> {
    const auto = ctx?.autoApproval?.policies;
    const autoApproved = Array.isArray(auto) && auto.length > 0 && auto.every((p) => typeof p === 'string' && p.trim());
    if (!autoApproved && (!ctx?.approval?.id || !ctx.approval.approver))
      throw new Error(
        `${op.toolName} appends change records only after a different person approved them. Request the change again and wait for the approval.`,
      );
    const { b, encoded, problems } = await this.prepare(op, input);
    if (problems.length) throw new Error(batchProblemMessage(b, problems));
    // An auto-approved record is stamped AUTO; the policy ids are in the audit log entry of the correlation id.
    const stamps = {
      approvalId: ctx?.approval?.id ?? 'AUTO',
      ...(ctx?.correlationId ? { correlationId: ctx.correlationId } : {}),
    };
    const file = this.batchPath();
    const { first, last } = await appendAtomically(
      file,
      encoded.map((r) => stampRecord(b, r, this.encoding, stamps)),
      b.recordLength,
    );
    const batchId = `${basename(file).replace(/\.[^.]*$/, '')}-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
    const documentNumber = `${batchId}/${String(first).padStart(6, '0')}-${String(last).padStart(6, '0')}`;
    return {
      data: { batchId, file: basename(file), firstSequence: first, lastSequence: last, recordCount: encoded.length },
      documentNumber,
    };
  }

  /** Opt-in (adapter.knownValueCategories): personal values per master record, for the PII Guard. */
  async knownValues(): Promise<Array<{ subject: string; values: Array<{ value: string; category: DataCategory }> }>> {
    const wanted = this.cfg.knownValueCategories ?? [];
    if (!wanted.length) return [];
    const op = this.masterOp();
    const b = this.binding(op);
    const type = this.ir.types[(op.output as { name?: string }).name ?? ''];
    const paths: Array<{ path: string[]; category: DataCategory }> = [];
    const walk = (t: TypeRef | undefined, at: string[]) => {
      if (t?.kind === 'array') return walk(t.items, at);
      if (t?.kind !== 'object') return;
      for (const f of t.fields as Field[]) {
        if (f.type.kind === 'object' || f.type.kind === 'array') walk(f.type, [...at, f.name]);
        else if (f.category && wanted.includes(f.category)) paths.push({ path: [...at, f.name], category: f.category });
      }
    };
    walk(type, []);
    const pick = (v: unknown, path: string[]): unknown[] =>
      Array.isArray(v)
        ? v.flatMap((x) => pick(x, path))
        : !path.length
          ? [v]
          : v && typeof v === 'object'
            ? pick((v as Record<string, unknown>)[path[0]!], path.slice(1))
            : [];
    const out: Array<{ subject: string; values: Array<{ value: string; category: DataCategory }> }> = [];
    const recs = await this.records(op);
    recs.forEach((bytes, i) => {
      const rec = this.decode(b, bytes, i);
      const key = String(rec[b.keys[0]!] ?? i + 1)
        .trim()
        .replace(/[^A-Za-z0-9._-]/g, '_');
      const values = paths.flatMap(({ path, category }) =>
        pick(rec, path)
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
          .map((value) => ({ value, category })),
      );
      if (values.length) out.push({ subject: `${this.ir.system.id}-${key}`.slice(0, 80), values });
    });
    return out;
  }
}
