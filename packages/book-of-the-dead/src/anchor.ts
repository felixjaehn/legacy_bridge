import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
  type KeyObject,
} from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { canonicalJson, sha256Hex } from './canonical.ts';

export interface Anchor {
  date: string;
  seq: number;
  hash: string;
  keyId: string;
  signature: string;
}

export function generateAnchorKey(): { privateKey: KeyObject; publicKey: KeyObject } {
  return generateKeyPairSync('ed25519');
}

export function keyId(publicKey: KeyObject): string {
  return sha256Hex(publicKey.export({ type: 'spki', format: 'der' })).slice(0, 16);
}

export function signAnchor(head: { date: string; seq: number; hash: string }, privateKey: KeyObject): Anchor {
  const publicKey = createPublicKey(privateKey);
  const payload = Buffer.from(canonicalJson(head));
  return { ...head, keyId: keyId(publicKey), signature: sign(null, payload, privateKey).toString('base64') };
}

export function verifyAnchor(a: Anchor, publicKey: KeyObject): boolean {
  const payload = Buffer.from(canonicalJson({ date: a.date, seq: a.seq, hash: a.hash }));
  try {
    return verify(null, payload, publicKey, Buffer.from(a.signature, 'base64'));
  } catch {
    return false;
  }
}

/**
 * Local-mode key management: the anchor key lives in a PEM file with 0600 permissions.
 * In production the head is signed by AWS KMS instead (see docs/architecture.md).
 */
export function loadOrCreateAnchorKey(pemPath: string): { privateKey: KeyObject; publicKey: KeyObject } {
  if (existsSync(pemPath)) {
    const privateKey = createPrivateKey(readFileSync(pemPath));
    return { privateKey, publicKey: createPublicKey(privateKey) };
  }
  const pair = generateAnchorKey();
  mkdirSync(dirname(pemPath), { recursive: true });
  writeFileSync(pemPath, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  return pair;
}
