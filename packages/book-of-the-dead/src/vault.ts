/**
 * PII vault: personal data never enters the chain. Each data subject has its own AES-256-GCM key;
 * GDPR erasure destroys the key (crypto-shredding) while the chain stays verifiable.
 */
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalJson } from './canonical.ts';

interface VaultRecord {
  id: string;
  iv: string;
  tag: string;
  data: string;
}

const SUBJECT_RE = /^[A-Za-z0-9._-]{1,80}$/;

export class PiiVault {
  private readonly dataDir: string;
  private readonly keyDir: string;

  constructor(dir: string, keyDir = join(dir, 'keys')) {
    this.dataDir = join(dir, 'vault');
    this.keyDir = keyDir;
    mkdirSync(this.dataDir, { recursive: true });
    mkdirSync(this.keyDir, { recursive: true, mode: 0o700 });
  }

  /** Encrypts `value` for `subject` and returns a reference `pii:<subject>:<id>` for the chain. */
  put(subject: string, value: unknown): string {
    this.checkSubject(subject);
    const key = this.key(subject, true)!;
    const iv = randomBytes(12);
    const id = randomUUID();
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(`${subject}:${id}`));
    const data = Buffer.concat([cipher.update(canonicalJson(value), 'utf8'), cipher.final()]);
    const rec: VaultRecord = {
      id,
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: data.toString('base64'),
    };
    appendFileSync(join(this.dataDir, `${subject}.jsonl`), JSON.stringify(rec) + '\n', { mode: 0o600 });
    return `pii:${subject}:${id}`;
  }

  get(ref: string): unknown {
    const m = /^pii:([^:]+):(.+)$/.exec(ref);
    if (!m) throw new Error(`Not a PII reference: ${ref}`);
    const [, subject, id] = m as unknown as [string, string, string];
    const key = this.key(subject, false);
    if (!key) throw new Error(`PII for ${subject} was shredded (key destroyed) and cannot be read.`);
    const file = join(this.dataDir, `${subject}.jsonl`);
    const rec = existsSync(file)
      ? readFileSync(file, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l) as VaultRecord)
          .find((r) => r.id === id)
      : undefined;
    if (!rec) throw new Error(`PII record ${ref} not found.`);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(rec.iv, 'base64'));
    decipher.setAAD(Buffer.from(`${subject}:${id}`));
    decipher.setAuthTag(Buffer.from(rec.tag, 'base64'));
    const plain = Buffer.concat([decipher.update(Buffer.from(rec.data, 'base64')), decipher.final()]);
    return JSON.parse(plain.toString('utf8'));
  }

  /** GDPR erasure: destroys the subject key and the ciphertext. */
  shred(subject: string): void {
    this.checkSubject(subject);
    const keyFile = join(this.keyDir, `${subject}.key`);
    if (existsSync(keyFile)) {
      writeFileSync(keyFile, randomBytes(32)); // overwrite before unlinking
      rmSync(keyFile);
    }
    rmSync(join(this.dataDir, `${subject}.jsonl`), { force: true });
  }

  private key(subject: string, create: boolean): Buffer | undefined {
    const keyFile = join(this.keyDir, `${subject}.key`);
    if (existsSync(keyFile)) return readFileSync(keyFile);
    if (!create) return undefined;
    const key = randomBytes(32);
    writeFileSync(keyFile, key, { mode: 0o600 });
    return key;
  }

  private checkSubject(subject: string): void {
    if (!SUBJECT_RE.test(subject)) throw new Error(`Invalid PII subject id "${subject}".`);
  }
}
