/**
 * Batch-input write path: change records described by a second copybook are validated and appended to a
 * fixed-length batch-input file; a batch job applies them to the master file later. Pure helpers plus the atomic
 * append. The adapter (adapter.ts) refuses to append without a consumed approval.
 */
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { CodecError, type Encoding } from './charset.ts';
import { decodeRecord, encodeRecord } from './codec.ts';
import type { BatchInputBinding } from './parse.ts';

/** Most problems listed in one message. */
const MAX_PROBLEMS = 10;

/** Codec messages quote the offending value; the batch path names the field only (values may be personal). */
const withoutValues = (m: string) => m.replace(/"[^"]*"/g, 'the value').replace(/: -?\d[\d.]* /g, ': the value ');

/** Values at a dot path (arrays transparent). */
function valuesAt(v: unknown, path: string[]): unknown[] {
  if (Array.isArray(v)) return v.flatMap((x) => valuesAt(x, path));
  if (!path.length) return [v];
  if (!v || typeof v !== 'object') return [];
  return valuesAt((v as Record<string, unknown>)[path[0]!], path.slice(1));
}

export interface PreparedBatch {
  /** Encoded records, one per input record, stamp fields blank. */
  encoded: Uint8Array[];
  /** The records as the batch job will read them (decoded back from the bytes). */
  preview: Array<Record<string, unknown>>;
  problems: string[];
}

/**
 * Checks and encodes change records without writing: count, unknown and stamp fields, lengths and PIC ranges (codec),
 * 88-level condition values and that each record names an existing master key. Problems name record and field only.
 */
export function prepareBatch(
  b: BatchInputBinding,
  input: Record<string, unknown>,
  enc: Encoding,
  masterKeys: ReadonlySet<string>,
): PreparedBatch {
  const records = input.records;
  if (!Array.isArray(records) || records.length === 0)
    return { encoded: [], preview: [], problems: [`Pass 1 to ${b.maxRecords} ${b.record} records in "records".`] };
  if (records.length > b.maxRecords)
    return {
      encoded: [],
      preview: [],
      problems: [`${records.length} records given, but one call takes at most ${b.maxRecords}. Split the change.`],
    };
  const problems: string[] = [];
  const encoded: Uint8Array[] = [];
  const preview: Array<Record<string, unknown>> = [];
  const stamped = Object.values(b.stamp).filter(Boolean) as string[];
  records.forEach((r, i) => {
    const n = `Record ${i + 1}`;
    if (!r || typeof r !== 'object' || Array.isArray(r)) {
      problems.push(`${n} is not an object with the fields of ${b.record}.`);
      return;
    }
    const rec = r as Record<string, unknown>;
    for (const f of stamped)
      if (rec[f] !== undefined && rec[f] !== '')
        problems.push(`${n}: ${f} is filled by the adapter at execution. Leave it out.`);
    for (const [path, allowed] of Object.entries(b.allowedValues))
      for (const v of valuesAt(rec, path.split('.')))
        if (v !== undefined && v !== null && v !== '' && !allowed.includes(String(v)))
          problems.push(`${n}: ${path} must be one of ${allowed.map((a) => `"${a}"`).join(', ')}.`);
    const key = String(rec[b.referenceField] ?? '').trim();
    if (!key) problems.push(`${n}: ${b.referenceField} is missing. Name the master record the change is for.`);
    else if (!masterKeys.has(key))
      problems.push(`${n}: no master record has this ${b.referenceField}. Read the master record first.`);
    try {
      const bytes = encodeRecord(b.layout, rec, enc);
      encoded.push(bytes);
      preview.push(decodeRecord(b.layout, bytes, enc));
    } catch (e) {
      if (!(e instanceof CodecError)) throw e;
      problems.push(`${n}: ${withoutValues(e.message)}`);
    }
  });
  return { encoded, preview, problems };
}

/** Plain-English error for problems found while preparing a batch. */
export function batchProblemMessage(b: BatchInputBinding, problems: string[]): string {
  const shown = problems.slice(0, MAX_PROBLEMS);
  const more = problems.length > shown.length ? ` (and ${problems.length - shown.length} more)` : '';
  return `The ${b.record} records were not appended: ${shown.join(' ')}${more} Fix the records and request the change again.`;
}

/** Writes the stamp fields (approval id, correlation id) into an encoded record. */
export function stampRecord(
  b: BatchInputBinding,
  bytes: Uint8Array,
  enc: Encoding,
  values: { approvalId?: string; correlationId?: string },
): Uint8Array {
  const out = new Uint8Array(bytes);
  for (const [k, field] of Object.entries(b.stamp) as Array<[keyof typeof values, string | undefined]>) {
    const item = field ? b.layout.children?.find((c) => c.field === field) : undefined;
    if (!item) continue;
    // A stamp longer than its field is cut to the field: the full id stays in the audit log.
    const v = (values[k] ?? '').slice(0, item.size);
    out.set(encodeRecord(b.layout, { [field!]: v }, enc).subarray(item.offset, item.offset + item.size), item.offset);
  }
  return out;
}

/** Number of whole records in a batch-input file; throws if the file is damaged. */
export function countRecords(data: Uint8Array, recordLength: number, file: string): number {
  if (data.length % recordLength !== 0)
    throw new Error(
      `The batch-input file ${basename(file)} has ${data.length} bytes, which is not a whole number of ${recordLength}-byte records. It may be damaged; ask the batch operator to check it before appending.`,
    );
  return data.length / recordLength;
}

/** How long an append waits for another append to the same file before it gives up. */
const LOCK_WAIT_MS = 10_000;
/** Asynchronous pause: other requests of the same process (MCP, HTTP) keep running while an append waits. */
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Name of the lock file that serialises appends to a batch-input file (across processes). */
export const lockFileOf = (file: string) => join(dirname(file), `.${basename(file)}.lock`);

/**
 * Takes the exclusive lock of a batch-input file: the lock file is created with O_EXCL ('wx'), so exactly one
 * append holds it. Waits up to `waitMs`, then refuses in plain English. A lock left by a crashed process is never
 * broken silently: a person has to check the file and remove the lock. The wait is asynchronous, so it never stalls
 * the event loop of the server process.
 */
async function lock(file: string, waitMs: number): Promise<() => void> {
  const lockFile = lockFileOf(file);
  const until = Date.now() + waitMs;
  for (let pause = 2; ; pause = Math.min(pause * 2, 50)) {
    try {
      const fd = openSync(lockFile, 'wx', 0o600);
      writeSync(fd, `${process.pid} ${new Date().toISOString()}\n`);
      closeSync(fd);
      return () => rmSync(lockFile, { force: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT')
        throw new Error(
          `The folder of the batch-input file ${basename(file)} (${dirname(file)}) does not exist. Create it or fix adapter.batchInput.file in bridge.config.json.`,
          { cause: e },
        );
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      if (Date.now() >= until)
        throw new Error(
          `Another append to ${basename(file)} has held its lock for more than ${Math.round(waitMs / 1000)} s, so nothing was appended. Request the change again in a moment; if no append is running, ask the batch operator to check the file and delete ${basename(lockFile)}.`,
          { cause: e },
        );
      await sleep(pause);
    }
  }
}

/** Flushes the directory entry after a rename where the platform allows opening a directory (not on Windows). */
function fsyncDir(dir: string): void {
  let fd: number | undefined;
  try {
    fd = openSync(dir, 'r');
    fsyncSync(fd);
  } catch {
    /* directories cannot be opened or flushed on every platform; the rename itself is still atomic */
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * Appends records atomically: under an exclusive lock file, the existing bytes plus the new records go to a temp
 * file next to the target, which is flushed (fsync) and renamed over it; then the directory is flushed. A crash
 * leaves the old file or the new one, never half a record, and two appends at once never lose a batch. Only the wait
 * for the lock is asynchronous; read, write and rename run in one synchronous block while the lock is held.
 */
export async function appendAtomically(
  file: string,
  records: Uint8Array[],
  recordLength: number,
  o: { lockWaitMs?: number } = {},
): Promise<{ first: number; last: number }> {
  const unlock = await lock(file, o.lockWaitMs ?? LOCK_WAIT_MS);
  try {
    const existing = existsSync(file) ? readFileSync(file) : new Uint8Array();
    const before = countRecords(existing, recordLength, file);
    const tmp = join(dirname(file), `.${basename(file)}.${process.pid}.${Date.now()}.tmp`);
    const fd = openSync(tmp, 'wx', 0o600);
    try {
      writeSync(fd, existing);
      for (const r of records) writeSync(fd, r);
      fsyncSync(fd);
    } catch (e) {
      closeSync(fd);
      rmSync(tmp, { force: true });
      throw e;
    }
    closeSync(fd);
    renameSync(tmp, file);
    fsyncDir(dirname(file));
    return { first: before + 1, last: before + records.length };
  } finally {
    unlock();
  }
}
