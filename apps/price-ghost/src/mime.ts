/**
 * Small RFC 5322 / MIME parser for supplier mails (node built-ins only; mailparser is not available offline).
 * Supports folded headers, RFC 2047 encoded words, multipart (nested), quoted-printable, base64,
 * 7bit/8bit and the charsets utf-8, us-ascii, iso-8859-1/latin1 and windows-1252.
 * Everything it returns is untrusted data.
 */

export interface Header {
  name: string;
  value: string;
}

export interface MailAddress {
  name?: string;
  address: string;
  domain: string;
}

export interface ParsedMail {
  /** Unfolded headers in file order (the topmost header was added last by the receiving server). */
  headers: Header[];
  from?: MailAddress;
  subject: string;
  date?: string;
  messageId?: string;
  /** Decoded text of all text/plain parts (or tag-stripped text/html if there is no plain part). */
  text: string;
  /** Names and types of attachments (content is not kept). */
  attachments: Array<{ filename?: string; contentType: string }>;
}

interface Entity {
  headers: Header[];
  body: string; // binary string (one char per byte)
}

const MAX_DEPTH = 8;

/** Reads raw bytes as a binary string so 8-bit content survives until the charset is known. */
function toBinary(raw: string | Uint8Array): string {
  return typeof raw === 'string' ? Buffer.from(raw, 'utf8').toString('latin1') : Buffer.from(raw).toString('latin1');
}

function splitEntity(bin: string): Entity {
  const m = /\r?\n\r?\n/.exec(bin);
  const head = m ? bin.slice(0, m.index) : bin;
  const body = m ? bin.slice(m.index + m[0].length) : '';
  return { headers: parseHeaders(head), body };
}

/** Unfolds continuation lines (starting with space or tab) and splits `Name: value`. */
export function parseHeaders(head: string): Header[] {
  const out: Header[] = [];
  for (const line of head.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && out.length) {
      out[out.length - 1]!.value += ` ${line.trim()}`;
      continue;
    }
    const i = line.indexOf(':');
    if (i <= 0) continue;
    out.push({ name: line.slice(0, i).trim(), value: line.slice(i + 1).trim() });
  }
  return out;
}

const header = (hs: Header[], name: string) => hs.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value;

/** `text/plain; charset="utf-8"; format=flowed` → { type, params }. */
export function parseContentType(v: string | undefined): { type: string; params: Record<string, string> } {
  const [type = 'text/plain', ...rest] = splitParams(v ?? 'text/plain');
  const params: Record<string, string> = {};
  for (const p of rest) {
    const i = p.indexOf('=');
    if (i <= 0) continue;
    params[p.slice(0, i).trim().toLowerCase()] = p
      .slice(i + 1)
      .trim()
      .replace(/^"(.*)"$/, '$1');
  }
  return { type: type.trim().toLowerCase() || 'text/plain', params };
}

function splitParams(v: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of v) {
    if (ch === '"') quoted = !quoted;
    if (ch === ';' && !quoted) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  return parts;
}

/** Decodes a byte buffer with a MIME charset name. Unknown charsets fall back to utf-8 (lossy, never throws). */
export function decodeCharset(bytes: Uint8Array, charset = 'utf-8'): string {
  const cs = charset.trim().toLowerCase();
  if (['iso-8859-1', 'latin1', 'latin-1', 'iso8859-1', 'l1'].includes(cs)) return Buffer.from(bytes).toString('latin1');
  if (cs === 'us-ascii' || cs === 'ascii') return Buffer.from(bytes).toString('latin1');
  try {
    return new TextDecoder(cs).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/** Quoted-printable → bytes (RFC 2045 6.7): soft line breaks, =XX escapes, transport-added trailing whitespace. */
export function decodeQuotedPrintable(s: string): Buffer {
  const lines = s.split(/\r?\n/);
  const bytes: number[] = [];
  lines.forEach((rawLine, n) => {
    const line = rawLine.replace(/[ \t]+$/, '');
    const soft = line.endsWith('=');
    const body = soft ? line.slice(0, -1) : line;
    for (let i = 0; i < body.length; i++) {
      const c = body[i]!;
      if (c === '=' && /^[0-9A-Fa-f]{2}$/.test(body.slice(i + 1, i + 3))) {
        bytes.push(parseInt(body.slice(i + 1, i + 3), 16));
        i += 2;
      } else bytes.push(c.charCodeAt(0) & 0xff);
    }
    if (!soft && n < lines.length - 1) bytes.push(0x0d, 0x0a);
  });
  return Buffer.from(bytes);
}

/** Bytes → quoted-printable with soft line breaks at 76 characters. Line breaks in the data are escaped. */
export function encodeQuotedPrintable(bytes: Uint8Array): string {
  const tokens: string[] = [];
  bytes.forEach((b, i) => {
    const last = i === bytes.length - 1;
    const printable = b >= 33 && b <= 126 && b !== 61;
    const blank = (b === 32 || b === 9) && !last;
    tokens.push(printable || blank ? String.fromCharCode(b) : `=${b.toString(16).toUpperCase().padStart(2, '0')}`);
  });
  const lines: string[] = [];
  let cur = '';
  for (const t of tokens) {
    if (cur.length + t.length > 75) {
      lines.push(`${cur}=`);
      cur = '';
    }
    cur += t;
  }
  lines.push(cur);
  return lines.join('\r\n');
}

/** Base64 → bytes, ignoring line breaks and any other non-alphabet characters. */
export function decodeBase64(s: string): Buffer {
  return Buffer.from(s.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
}

/** Bytes → base64 wrapped at 76 characters (MIME). */
export function encodeBase64(bytes: Uint8Array): string {
  return (
    Buffer.from(bytes)
      .toString('base64')
      .match(/.{1,76}/g) ?? ['']
  ).join('\r\n');
}

function decodeTransfer(body: string, encoding: string | undefined): Buffer {
  switch ((encoding ?? '7bit').trim().toLowerCase()) {
    case 'quoted-printable':
      return decodeQuotedPrintable(body);
    case 'base64':
      return decodeBase64(body);
    default:
      return Buffer.from(body, 'latin1');
  }
}

/** RFC 2047 encoded words in header values, e.g. `=?utf-8?Q?Price_adjustment?=`. */
export function decodeEncodedWords(v: string): string {
  return v
    .replace(/(=\?[^?]+\?[bBqQ]\?[^?]*\?=)\s+(?==\?)/g, '$1')
    .replace(/=\?([^?*]+)(?:\*[^?]+)?\?([bBqQ])\?([^?]*)\?=/g, (_m, cs: string, enc: string, text: string) => {
      const bytes =
        enc.toUpperCase() === 'B'
          ? decodeBase64(text)
          : decodeQuotedPrintable(text.replace(/_/g, ' ').replace(/=(?![0-9A-Fa-f]{2})/g, '=3D'));
      return decodeCharset(bytes, cs);
    });
}

/** Header values arrive as binary strings; 8-bit header bytes are read as utf-8 (common in practice). */
const headerText = (v: string) => decodeEncodedWords(decodeCharset(Buffer.from(v, 'latin1'), 'utf-8'));

/** First address of a From/To header. */
export function parseAddress(v: string | undefined): MailAddress | undefined {
  if (!v) return undefined;
  const text = decodeEncodedWords(v);
  const angle = /^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>/.exec(text);
  const bare = /([^\s<>",;]+@[^\s<>",;]+)/.exec(text);
  const address = (angle?.[2] ?? bare?.[1])?.trim();
  if (!address) return undefined;
  const at = address.lastIndexOf('@');
  const name = angle?.[1]
    ?.trim()
    .replace(/^"(.*)"$/, '$1')
    .trim();
  return {
    ...(name ? { name } : {}),
    address,
    domain: address
      .slice(at + 1)
      .toLowerCase()
      .replace(/\.$/, ''),
  };
}

function stripHtml(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

interface Collected {
  plain: string[];
  html: string[];
  attachments: ParsedMail['attachments'];
}

function walk(e: Entity, out: Collected, depth: number): void {
  const ct = parseContentType(header(e.headers, 'content-type'));
  const disposition = (header(e.headers, 'content-disposition') ?? '').toLowerCase();
  if (ct.type.startsWith('multipart/') && ct.params.boundary && depth < MAX_DEPTH) {
    for (const part of splitMultipart(e.body, ct.params.boundary)) walk(splitEntity(part), out, depth + 1);
    return;
  }
  if (ct.type === 'message/rfc822' && depth < MAX_DEPTH) {
    walk(
      splitEntity(decodeTransfer(e.body, header(e.headers, 'content-transfer-encoding')).toString('latin1')),
      out,
      depth + 1,
    );
    return;
  }
  const filename =
    parseContentType(`x; ${header(e.headers, 'content-disposition')?.split(';').slice(1).join(';') ?? ''}`).params
      .filename ?? ct.params.name;
  if (disposition.startsWith('attachment') || !ct.type.startsWith('text/')) {
    out.attachments.push({ ...(filename ? { filename: headerText(filename) } : {}), contentType: ct.type });
    return;
  }
  const text = decodeCharset(decodeTransfer(e.body, header(e.headers, 'content-transfer-encoding')), ct.params.charset);
  if (ct.type === 'text/html') out.html.push(stripHtml(text));
  else out.plain.push(text);
}

/** Parts between `--boundary` lines, up to the closing `--boundary--`. Preamble and epilogue are ignored. */
export function splitMultipart(body: string, boundary: string): string[] {
  const lines = body.split(/\r?\n/);
  const parts: string[] = [];
  let cur: string[] | undefined;
  for (const line of lines) {
    const t = line.trimEnd();
    if (t === `--${boundary}--`) {
      if (cur) parts.push(cur.join('\r\n'));
      return parts;
    }
    if (t === `--${boundary}`) {
      if (cur) parts.push(cur.join('\r\n'));
      cur = [];
      continue;
    }
    cur?.push(line);
  }
  if (cur) parts.push(cur.join('\r\n'));
  return parts;
}

/** Parses a complete message (.eml). Never throws on odd input; missing parts come back empty. */
export function parseMail(raw: string | Uint8Array): ParsedMail {
  const root = splitEntity(toBinary(raw));
  const collected: Collected = { plain: [], html: [], attachments: [] };
  walk(root, collected, 0);
  const headers = root.headers.map((h) => ({ name: h.name, value: headerText(h.value) }));
  const from = parseAddress(header(headers, 'from'));
  const date = header(headers, 'date');
  const messageId = header(headers, 'message-id');
  const text = (collected.plain.length ? collected.plain : collected.html).join('\n').replace(/\r\n/g, '\n');
  return {
    headers,
    ...(from ? { from } : {}),
    subject: header(headers, 'subject') ?? '',
    ...(date ? { date } : {}),
    ...(messageId ? { messageId } : {}),
    text,
    attachments: collected.attachments,
  };
}
