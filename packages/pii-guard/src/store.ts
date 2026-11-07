import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { PiiVault } from '@legacy-bridge/audit-log';

/** One placeholder and the clear value it stands for. */
export interface MappingRecord {
  placeholder: string;
  label: string;
  /** Data subject (vault key owner): the subject of a known value, otherwise `session-<id>`. */
  subject: string;
  value: unknown;
}

export type MappingLookup =
  { status: 'ok'; record: MappingRecord } | { status: 'unknown' } | { status: 'shredded'; subject: string };

/** Where the placeholder mapping lives. Clear values only ever exist encrypted (vault) or in process memory. */
export interface MappingStore {
  save(sessionId: string, record: MappingRecord): void;
  load(sessionId: string, placeholder: string): MappingLookup;
  shred(subject: string): void;
}

export const SESSION_ID_RE = /^[0-9a-f]{16,64}$/;
export const SUBJECT_RE = /^[A-Za-z0-9._-]{1,80}$/;

function checkSession(id: string): void {
  if (!SESSION_ID_RE.test(id)) throw new Error(`Invalid PII session id "${id}".`);
}

/** Process memory only: used when no state directory is configured (e.g. a Gatekeeper in tests). */
export class MemoryMappingStore implements MappingStore {
  private readonly sessions = new Map<string, Map<string, MappingRecord & { shredded?: boolean }>>();

  save(sessionId: string, record: MappingRecord): void {
    checkSession(sessionId);
    let s = this.sessions.get(sessionId);
    if (!s) this.sessions.set(sessionId, (s = new Map()));
    s.set(record.placeholder, { ...record });
  }

  load(sessionId: string, placeholder: string): MappingLookup {
    const r = this.sessions.get(sessionId)?.get(placeholder);
    if (!r) return { status: 'unknown' };
    if (r.shredded) return { status: 'shredded', subject: r.subject };
    const { shredded: _ignored, ...record } = r;
    return { status: 'ok', record };
  }

  shred(subject: string): void {
    for (const s of this.sessions.values())
      for (const [p, r] of s) if (r.subject === subject) s.set(p, { ...r, value: null, shredded: true });
  }
}

interface IndexLine {
  placeholder: string;
  label: string;
  subject: string;
  ref: string;
}

/**
 * Mapping encrypted in the PII vault (AES-256-GCM, one key per subject). A per-session index (placeholder, label,
 * subject, vault reference; no clear values) lets another process, e.g. the approval screen, look a placeholder up.
 * Shredding the subject destroys its key, so its placeholders cannot be resolved any more.
 */
export class VaultMappingStore implements MappingStore {
  private readonly sessionsDir: string;
  private readonly index = new Map<string, Map<string, IndexLine>>();
  /** Size of each index file when this process last read or wrote it (reload only when another process wrote). */
  private readonly indexSize = new Map<string, number>();

  constructor(
    dir: string,
    private readonly vault: PiiVault,
  ) {
    this.sessionsDir = join(dir, 'sessions');
    mkdirSync(this.sessionsDir, { recursive: true, mode: 0o700 });
  }

  save(sessionId: string, record: MappingRecord): void {
    checkSession(sessionId);
    const ref = this.vault.put(record.subject, { placeholder: record.placeholder, value: record.value });
    const line: IndexLine = { placeholder: record.placeholder, label: record.label, subject: record.subject, ref };
    if (this.indexChanged(sessionId)) this.index.delete(sessionId);
    const idx = this.sessionIndex(sessionId);
    appendFileSync(join(this.sessionsDir, `${sessionId}.jsonl`), JSON.stringify(line) + '\n', { mode: 0o600 });
    // First line wins: a placeholder is never redirected to another value by a later line.
    if (!idx.has(line.placeholder)) idx.set(line.placeholder, line);
    this.indexSize.set(sessionId, this.fileSize(sessionId));
  }

  private fileSize(sessionId: string): number {
    try {
      return statSync(join(this.sessionsDir, `${sessionId}.jsonl`)).size;
    } catch {
      return 0;
    }
  }

  private indexChanged(sessionId: string): boolean {
    return this.fileSize(sessionId) !== (this.indexSize.get(sessionId) ?? -1);
  }

  load(sessionId: string, placeholder: string): MappingLookup {
    if (!SESSION_ID_RE.test(sessionId)) return { status: 'unknown' };
    let line = this.sessionIndex(sessionId).get(placeholder);
    if (!line && this.indexChanged(sessionId)) {
      // Another process (the MCP server or the approval screen) added lines since this process read the index.
      this.index.delete(sessionId);
      line = this.sessionIndex(sessionId).get(placeholder);
    }
    if (!line) return { status: 'unknown' };
    let stored: unknown;
    try {
      stored = this.vault.get(line.ref);
    } catch (e) {
      if (/shredded|not found/.test((e as Error).message)) return { status: 'shredded', subject: line.subject };
      throw e;
    }
    const s = stored as { placeholder?: string; value?: unknown };
    // The vault record is bound to its placeholder: a swapped index line cannot redirect a placeholder.
    if (s.placeholder !== placeholder) return { status: 'unknown' };
    return { status: 'ok', record: { placeholder, label: line.label, subject: line.subject, value: s.value } };
  }

  shred(subject: string): void {
    this.vault.shred(subject);
  }

  private sessionIndex(sessionId: string): Map<string, IndexLine> {
    let m = this.index.get(sessionId);
    if (m) return m;
    m = new Map();
    const file = join(this.sessionsDir, `${sessionId}.jsonl`);
    this.indexSize.set(sessionId, this.fileSize(sessionId));
    if (existsSync(file))
      for (const l of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
        const line = JSON.parse(l) as IndexLine;
        if (!m.has(line.placeholder)) m.set(line.placeholder, line);
      }
    this.index.set(sessionId, m);
    return m;
  }
}
