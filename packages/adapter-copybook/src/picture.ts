/**
 * COBOL PICTURE strings: X/A (alphanumeric), S9V9 (numeric) and edited pictures (Z, *, ., ,, +, -, $, CR, DB, B, 0, /).
 */
import { CodecError } from './charset.ts';

export interface Picture {
  /** The picture as written, upper case, e.g. "S9(9)V99". */
  source: string;
  category: 'alphanumeric' | 'numeric' | 'edited';
  /** Characters in DISPLAY usage. */
  length: number;
  /** Numeric only: total digits, digits after the implied decimal point, sign. */
  digits: number;
  scale: number;
  signed: boolean;
}

/** Most digits any supported numeric field may have (IBM Enterprise COBOL ARITH(EXTEND)). */
export const MAX_DIGITS = 31;

const SYMBOL = /^(CR|DB|[XA9SVPZ*B0/,.+\-$])(?:\((\d+)\))?/;

/** Parses a PICTURE string. Throws a plain-English error for pictures the codec cannot handle. */
export function parsePicture(pic: string): Picture {
  const source = pic.toUpperCase();
  const parts: Array<[string, number]> = [];
  let rest = source;
  while (rest) {
    const m = SYMBOL.exec(rest);
    if (!m) throw new CodecError(`PIC ${pic}: the symbol "${rest[0]}" is not supported.`);
    const n = m[2] === undefined ? 1 : Number(m[2]);
    if (!Number.isSafeInteger(n) || n < 1)
      throw new CodecError(`PIC ${pic}: repeat count (${m[2]}) must be at least 1.`);
    parts.push([m[1]!, n]);
    rest = rest.slice(m[0].length);
  }
  const symbols = new Set(parts.map(([s]) => s));
  const count = (s: string) => parts.filter(([x]) => x === s).reduce((a, [, n]) => a + n, 0);

  if ([...symbols].every((s) => s === 'X' || s === 'A' || s === '9') && (symbols.has('X') || symbols.has('A'))) {
    const length = parts.reduce((a, [, n]) => a + n, 0);
    return { source, category: 'alphanumeric', length, digits: 0, scale: 0, signed: false };
  }

  if ([...symbols].every((s) => s === 'S' || s === '9' || s === 'V' || s === 'P')) {
    if (symbols.has('P'))
      throw new CodecError(`PIC ${pic}: scaling positions (P) are not supported. Describe the field without P.`);
    if (count('S') > 1 || (symbols.has('S') && parts[0]![0] !== 'S'))
      throw new CodecError(`PIC ${pic}: S must appear once, at the start.`);
    if (count('V') > 1) throw new CodecError(`PIC ${pic}: V (the implied decimal point) may appear only once.`);
    const v = parts.findIndex(([s]) => s === 'V');
    const digits = count('9');
    const scale = v < 0 ? 0 : parts.slice(v + 1).reduce((a, [s, n]) => a + (s === '9' ? n : 0), 0);
    if (digits < 1) throw new CodecError(`PIC ${pic}: a numeric picture needs at least one 9.`);
    if (digits > MAX_DIGITS) throw new CodecError(`PIC ${pic}: ${digits} digits exceed the maximum of ${MAX_DIGITS}.`);
    return { source, category: 'numeric', length: digits, digits, scale, signed: symbols.has('S') };
  }

  if (symbols.has('S'))
    throw new CodecError(`PIC ${pic}: S cannot be combined with editing symbols. Use + or - for an edited sign.`);
  const length = parts.reduce((a, [s, n]) => a + (s === 'V' ? 0 : s === 'CR' || s === 'DB' ? 2 * n : n), 0);
  return { source, category: 'edited', length, digits: 0, scale: 0, signed: false };
}
