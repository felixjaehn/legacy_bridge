import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
  unlinkSync,
  writeSync,
  fstatSync,
} from 'node:fs';
import { join } from 'node:path';
import { canonicalJson, sha256Hex } from './canonical.ts';
import { scrubSecrets } from './secrets.ts';
import { signAnchor, verifyAnchor, type Anchor } from './anchor.ts';
import type { KeyObject } from 'node:crypto';

export const GENESIS_HASH = '0'.repeat(64);

export type EntryKind = 'intent' | 'outcome' | 'approval' | 'event';

export interface Decision {
  effect: 'allow' | 'deny';
  policies: string[];
  reason?: string;
}

export interface ApprovalInfo {
  id: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  approver?: string;
  at?: string;
  dryRun?: unknown;
  /** "agent proposed X, human set Y" */
  corrections?: Array<{ field: string; proposed: unknown; approved: unknown }>;
  reason?: string;
  /**
   * Set when no human approved: the ids of the Cedar autoApprove permits that let this write run on its own. Only a
   * `write` can carry it, never a `critical` operation.
   */
  autoApprovedBy?: string[];
}

export interface ResultInfo {
  status: 'ok' | 'error' | 'blocked' | 'pending';
  documentNumber?: string;
  responseHash?: string;
  message?: string;
}

export interface EntryInput {
  kind: EntryKind;
  correlationId: string;
  principal?: string;
  agent?: { client: string; model?: string };
  intent?: string;
  tool?: string;
  system?: string;
  descriptionHash?: string;
  params?: Record<string, unknown>;
  decision?: Decision;
  approval?: ApprovalInfo;
  result?: ResultInfo;
  data?: Record<string, unknown>;
}

export interface Entry extends EntryInput {
  seq: number;
  ts: string;
  prevHash: string;
  hash: string;
}

export interface VerifyResult {
  ok: boolean;
  count: number;
  head: { seq: number; hash: string };
  firstBreak?: { seq: number; line: number; reason: string };
  openCorrelations: string[];
  anchorsChecked: number;
}

export class AuditLogError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(`Audit log: ${message}`, options);
    this.name = 'AuditLogError';
  }
}

const INTENT_MAX = 500;

export function hashEntry(e: Omit<Entry, 'hash'>): string {
  return sha256Hex(canonicalJson(e));
}

export class AuditLog {
  readonly dir: string;
  readonly file: string;
  readonly anchorsFile: string;
  private readonly lockFile: string;
  private readonly filters: Array<(e: EntryInput) => EntryInput> = [];

  private constructor(dir: string) {
    this.dir = dir;
    this.file = join(dir, 'chain.jsonl');
    this.anchorsFile = join(dir, 'anchors.jsonl');
    this.lockFile = join(dir, 'chain.lock');
  }

  /**
   * Adds a filter that every entry passes before it is hashed and written, e.g. the PII guard replacing clear
   * personal values. Filters may only remove information; they run after the secret scrub.
   */
  addFilter(filter: (e: EntryInput) => EntryInput): void {
    this.filters.push(filter);
  }

  /** Opens (and, unless readOnly, creates) a book in `dir`. */
  static open(dir: string, opts: { readOnly?: boolean } = {}): AuditLog {
    if (!opts.readOnly) {
      try {
        mkdirSync(dir, { recursive: true });
      } catch (e) {
        throw new AuditLogError(`cannot create directory ${dir}`, { cause: e });
      }
    }
    return new AuditLog(dir);
  }

  /**
   * Appends one entry. Throws `AuditLogError` on any failure – callers must not perform the action then
   * (fail-closed). The entry is fsync'ed before this returns.
   */
  append(input: EntryInput): Entry {
    if (!input.correlationId) throw new AuditLogError('correlationId is required');
    const release = this.lock();
    try {
      const head = this.readHead();
      // Secrets this process loaded never enter the chain, whatever field they hide in (security rule 6).
      let clean = scrubSecrets(input);
      // Further filters (the PII guard) run before hashing; if one throws, nothing is written (fail-closed).
      for (const f of this.filters) clean = f(clean);
      const base: Omit<Entry, 'hash'> = {
        ...clean,
        ...(clean.intent ? { intent: clean.intent.slice(0, INTENT_MAX) } : {}),
        seq: head.seq + 1,
        ts: new Date().toISOString(),
        prevHash: head.hash,
      };
      const entry: Entry = { ...base, hash: hashEntry(base) };
      const line = canonicalJson(entry) + '\n';
      let fd: number | undefined;
      try {
        fd = openSync(this.file, 'a', 0o600);
        writeSync(fd, line);
        fsyncSync(fd);
      } catch (e) {
        throw new AuditLogError(`cannot write entry ${entry.seq} to ${this.file}`, { cause: e });
      } finally {
        if (fd !== undefined) closeSync(fd);
      }
      return entry;
    } finally {
      release();
    }
  }

  /** All entries in file order. Throws on unparsable lines – use `verify()` for diagnostics. */
  entries(): Entry[] {
    return this.readLines().map(({ text, line }) => {
      try {
        return JSON.parse(text) as Entry;
      } catch {
        throw new AuditLogError(`line ${line} is not valid JSON – run \`bridge verify\``);
      }
    });
  }

  byCorrelation(correlationId: string): Entry[] {
    return this.entries().filter((e) => e.correlationId === correlationId);
  }

  find(pred: (e: Entry) => boolean): Entry[] {
    return this.entries().filter(pred);
  }

  head(): { seq: number; hash: string } {
    return this.readHead();
  }

  /** Recomputes the chain and checks anchors (Req 1.3, 2.2, 4.2). */
  verify(opts: { publicKey?: KeyObject } = {}): VerifyResult {
    const lines = this.readLines();
    let prev = { seq: 0, hash: GENESIS_HASH };
    const hashesBySeq = new Map<number, string>();
    const open = new Set<string>();
    const fail = (seq: number, line: number, reason: string, anchorsChecked = 0): VerifyResult => ({
      ok: false,
      count: hashesBySeq.size,
      head: prev,
      firstBreak: { seq, line, reason },
      openCorrelations: [...open],
      anchorsChecked,
    });

    for (const { text, line } of lines) {
      let e: Entry;
      try {
        e = JSON.parse(text) as Entry;
      } catch {
        return fail(prev.seq + 1, line, 'entry is not valid JSON');
      }
      if (typeof e !== 'object' || e === null) return fail(prev.seq + 1, line, 'entry is not an object');
      if (e.seq !== prev.seq + 1) return fail(prev.seq + 1, line, `expected seq ${prev.seq + 1}, found ${e.seq}`);
      if (e.prevHash !== prev.hash) return fail(e.seq, line, 'prevHash does not match the previous entry');
      const { hash, ...rest } = e;
      let recomputed: string;
      try {
        recomputed = hashEntry(rest);
      } catch {
        return fail(e.seq, line, 'entry cannot be canonicalised');
      }
      if (hash !== recomputed) return fail(e.seq, line, 'hash does not match entry content (modified)');
      if (canonicalJson(e) !== text) return fail(e.seq, line, 'entry is not in canonical form (modified)');
      hashesBySeq.set(e.seq, hash);
      if (e.kind === 'intent') open.add(e.correlationId);
      if (e.kind === 'outcome') open.delete(e.correlationId);
      prev = { seq: e.seq, hash };
    }

    let anchorsChecked = 0;
    if (existsSync(this.anchorsFile)) {
      const anchors = readFileSync(this.anchorsFile, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Anchor);
      for (const a of anchors) {
        anchorsChecked++;
        if (opts.publicKey && !verifyAnchor(a, opts.publicKey)) {
          return fail(a.seq, 0, `anchor of ${a.date} has an invalid signature`, anchorsChecked);
        }
        if (hashesBySeq.get(a.seq) !== a.hash) {
          return fail(
            a.seq,
            0,
            `anchor of ${a.date} does not match entry ${a.seq} (file replaced or truncated)`,
            anchorsChecked,
          );
        }
      }
    }

    return { ok: true, count: hashesBySeq.size, head: prev, openCorrelations: [...open], anchorsChecked };
  }

  /** Signs the current head and appends it to the anchors file (Req 4.1). */
  anchor(privateKey: KeyObject, date = new Date().toISOString().slice(0, 10)): Anchor {
    const head = this.readHead();
    const a = signAnchor({ date, seq: head.seq, hash: head.hash }, privateKey);
    let fd: number | undefined;
    try {
      fd = openSync(this.anchorsFile, 'a', 0o600);
      writeSync(fd, canonicalJson(a) + '\n');
      fsyncSync(fd);
    } catch (e) {
      throw new AuditLogError('cannot write anchor', { cause: e });
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
    return a;
  }

  private readLines(): Array<{ text: string; line: number }> {
    if (!existsSync(this.file)) return [];
    return readFileSync(this.file, 'utf8')
      .split('\n')
      .map((text, i) => ({ text, line: i + 1 }))
      .filter((l) => l.text.length > 0);
  }

  /** Reads the last line only, so appends stay O(1) for long chains. */
  private readHead(): { seq: number; hash: string } {
    if (!existsSync(this.file)) return { seq: 0, hash: GENESIS_HASH };
    const fd = openSync(this.file, 'r');
    try {
      const size = fstatSync(fd).size;
      if (size === 0) return { seq: 0, hash: GENESIS_HASH };
      let chunk = 4096;
      for (;;) {
        const start = Math.max(0, size - chunk);
        const buf = Buffer.alloc(size - start);
        readSync(fd, buf, 0, buf.length, start);
        const text = buf.toString('utf8').replace(/\n+$/, '');
        const nl = text.lastIndexOf('\n');
        if (nl >= 0 || start === 0) {
          const last = text.slice(nl + 1);
          try {
            const e = JSON.parse(last) as Entry;
            return { seq: e.seq, hash: e.hash };
          } catch (err) {
            throw new AuditLogError('last entry is corrupt – run `bridge verify` before writing', { cause: err });
          }
        }
        chunk *= 4;
      }
    } finally {
      closeSync(fd);
    }
  }

  /** Cross-process lock via O_EXCL lock file; stale locks (> 30 s) are taken over. */
  private lock(): () => void {
    const deadline = Date.now() + 5_000;
    const token = randomUUID();
    for (;;) {
      try {
        const fd = openSync(this.lockFile, 'wx', 0o600);
        writeSync(fd, token);
        closeSync(fd);
        return () => {
          try {
            unlinkSync(this.lockFile);
          } catch {
            /* already gone */
          }
        };
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code !== 'EEXIST') throw new AuditLogError(`cannot lock ${this.lockFile}`, { cause: e });
        try {
          if (Date.now() - statSync(this.lockFile).mtimeMs > 30_000) unlinkSync(this.lockFile);
        } catch {
          /* raced with another process */
        }
        if (Date.now() > deadline) throw new AuditLogError('timed out waiting for the chain lock');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
      }
    }
  }
}
