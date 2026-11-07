/**
 * Upload checks at the trust boundary (generator assistant and console). Pure functions: the uploaded content is
 * data, so only its name, size and encoding are checked here; the description parsers do the rest.
 */

/** Extensions the console accepts (the description parsers understand these). */
export const CONSOLE_EXTENSIONS = ['.edmx', '.xml', '.wsdl', '.xsd', '.rfc.json', '.cpy', '.cbl', '.cob'] as const;
/** The assistant's older list (any `.json`). */
export const ASSISTANT_EXTENSIONS = ['.edmx', '.xml', '.wsdl', '.cpy', '.cbl', '.cob', '.json'] as const;
export const DEFAULT_MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

/** Plain file names only: no path separators, no leading dot, no "..", at most 80 characters. */
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

export type Check<T> = ({ ok: true } & T) | { ok: false; message: string };

const list = (exts: readonly string[]) =>
  exts.length > 1 ? `${exts.slice(0, -1).join(', ')} or ${exts.at(-1)}` : (exts[0] ?? '');

export function validateUpload(
  file: { name: string; size: number },
  o: { maxBytes?: number; extensions?: readonly string[] } = {},
): Check<{ name: string }> {
  const exts = o.extensions ?? CONSOLE_EXTENSIONS;
  const max = o.maxBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  const name = file.name;
  const lower = name.toLowerCase();
  if (!NAME_RE.test(name) || name.includes('..') || !exts.some((e) => lower.endsWith(e) && lower.length > e.length))
    return {
      ok: false,
      message: `Use a plain file name ending in ${list(exts)} (letters, digits, ".", "_", "-"; no folders).`,
    };
  if (file.size <= 0) return { ok: false, message: 'The file is empty. Upload the description file itself.' };
  if (file.size > max)
    return {
      ok: false,
      message: `The file is larger than ${Math.round(max / 1024)} KiB. Upload a smaller description.`,
    };
  return { ok: true, name };
}

/** Descriptions are text. Binary or wrongly encoded files are refused instead of being parsed half-way. */
export function decodeUpload(bytes: Uint8Array): Check<{ text: string }> {
  try {
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { ok: false, message: 'The file is not UTF-8 text. Export the description as a text file and try again.' };
  }
}

export const DEFAULT_TARGET_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const SERVICE_PATH_RE = /^\/[A-Za-z0-9/_.~-]{0,200}$/;

/**
 * Optional adapter settings from the upload form. The base URL may only point to allowed hosts (server-side request
 * forgery stays limited to what the operator allowed). Secrets are never accepted here.
 */
export function validateTargetSettings(
  input: { baseUrl?: unknown; servicePath?: unknown },
  allowedHosts: readonly string[] = DEFAULT_TARGET_HOSTS,
): Check<{ settings: Record<string, string> }> {
  const settings: Record<string, string> = {};
  const baseUrl = typeof input.baseUrl === 'string' ? input.baseUrl.trim() : '';
  const servicePath = typeof input.servicePath === 'string' ? input.servicePath.trim() : '';
  if (baseUrl) {
    let url: URL | undefined;
    try {
      url = new URL(baseUrl);
    } catch {
      url = undefined;
    }
    if (!url || !['http:', 'https:'].includes(url.protocol))
      return { ok: false, message: 'The target base URL must start with http:// or https://.' };
    if (url.username || url.password)
      return {
        ok: false,
        message: 'Do not put credentials into the URL. Name an environment variable in bridge.config.json instead.',
      };
    if (!allowedHosts.includes(url.hostname.toLowerCase()))
      return {
        ok: false,
        message: `The target host ${url.hostname} is not allowed. Allowed: ${allowedHosts.join(', ')}.`,
      };
    if (url.search || url.hash || url.pathname !== '/')
      return { ok: false, message: 'Give only scheme, host and port as base URL; put the path into "Service path".' };
    settings.baseUrl = url.origin;
  }
  if (servicePath) {
    if (!SERVICE_PATH_RE.test(servicePath) || servicePath.includes('..'))
      return {
        ok: false,
        message: 'The service path must start with "/" and contain only letters, digits and / _ . ~ -.',
      };
    settings.servicePath = servicePath;
  }
  return { ok: true, settings };
}
