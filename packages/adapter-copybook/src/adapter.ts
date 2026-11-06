/**
 * Read-only adapter for fixed-length record files described by a COBOL copybook (e.g. a nightly batch export).
 * list = file order with offset paging, get = first record whose key field matches. There is no write path.
 */
import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import type { NecroIR, Operation } from '@necro/ir';
import { CodecError, decodeText, ENCODINGS, type Encoding } from './charset.ts';
import { decodeRecord, decodeTopField, type RecordLayout } from './codec.ts';

export interface CopybookAdapterConfig {
  /** The fixed-length data file, relative to the generated server directory (or absolute). */
  dataFile?: string;
  /** "ebcdic" (code page 037, default: copybooks come from mainframes) or "ascii" (e.g. GnuCOBOL on Linux). */
  encoding?: Encoding;
  /** Bytes after each record: none (RECORD SEQUENTIAL, default), lf or crlf (LINE SEQUENTIAL). */
  recordSeparator?: 'none' | 'lf' | 'crlf';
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
    private readonly ir: NecroIR,
    private readonly cfg: CopybookAdapterConfig = {},
  ) {
    if (cfg.encoding !== undefined && !ENCODINGS.includes(cfg.encoding))
      throw new Error(`adapter.encoding "${String(cfg.encoding)}" is unknown. Use "ebcdic" or "ascii".`);
  }

  describe(): NecroIR {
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
        `No data file configured for ${this.ir.system.name}. Set adapter.dataFile in necro.config.json to the fixed-length file the copybook describes.`,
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
        `Could not read the ${this.ir.system.name} data file ${this.cfg.dataFile} (${(e as Error).message}). Run the batch job or fix adapter.dataFile in necro.config.json.`,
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

  async invoke(op: Operation, input: Record<string, unknown>, _ctx?: { principal: string }): Promise<InvokeResult> {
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
}
