/**
 * Secrets come from environment variables or the macOS keychain, never from files in the repo (security rule 6).
 * Every value read here is registered, so the Book of the Dead, tool results and log lines scrub it.
 */
import { execFileSync } from 'node:child_process';
import { rememberSecret, scrubText } from '@necro/book-of-the-dead';

export const KEYCHAIN_SERVICE = 'necro-bridge';
const NAME_RE = /^[A-Z][A-Z0-9_]{0,63}$/;

export type KeychainReader = (service: string, account: string) => string | undefined;

/** `security find-generic-password -s necro-bridge -a <name> -w` (macOS only; argument list, no shell). */
export const macKeychain: KeychainReader = (service, account) => {
  try {
    const out = execFileSync('security', ['find-generic-password', '-s', service, '-a', account, '-w'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    });
    return out.replace(/\r?\n$/, '') || undefined;
  } catch {
    return undefined;
  }
};

export interface SecretOptions {
  env?: NodeJS.ProcessEnv;
  /** Defaults to the macOS keychain on darwin unless NECRO_KEYCHAIN=off. */
  keychain?: KeychainReader | false;
}

/** Returns the secret `name` from the environment or the keychain, or throws a plain-English error. */
export function getSecret(name: string, o: SecretOptions = {}): string {
  if (!NAME_RE.test(name))
    throw new Error(`"${name}" is not a valid secret name. Use upper-case letters, digits and "_", e.g. SAP_API_KEY.`);
  const env = o.env ?? process.env;
  let value = env[name] || undefined;
  if (!value) {
    const keychain =
      o.keychain === false
        ? undefined
        : (o.keychain ?? (process.platform === 'darwin' && env.NECRO_KEYCHAIN !== 'off' ? macKeychain : undefined));
    value = keychain?.(KEYCHAIN_SERVICE, name);
  }
  if (!value)
    throw new Error(
      `Secret ${name} is not set. Export ${name} in the environment of the MCP server, or store it in the macOS ` +
        `keychain: security add-generic-password -s ${KEYCHAIN_SERVICE} -a ${name} -w`,
    );
  rememberSecret(value);
  return value;
}

/** Writes one line to stderr (stdout is the MCP channel), with every known secret removed. */
export function log(line: string): void {
  process.stderr.write(`${scrubText(line)}\n`);
}
