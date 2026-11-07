/**
 * Minimal PDF 1.4 writer (no PDF library is available offline): A4 pages, standard Helvetica font, plain text lines.
 * Offsets in the cross-reference table are byte offsets of the latin1-encoded file.
 */

export interface PdfOptions {
  title: string;
  fontSize?: number;
  /** Characters per line before wrapping. */
  wrapAt?: number;
}

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 40;

/** Keeps printable WinAnsi-compatible latin1 characters, replaces the rest with "?" and escapes PDF string syntax. */
export function pdfText(s: string): string {
  return [...s]
    .map((ch) => {
      const c = ch.codePointAt(0)!;
      if (c === 0x09) return ' ';
      return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) ? ch : '?';
    })
    .join('')
    .replace(/[\\()]/g, (m) => `\\${m}`);
}

export function wrap(line: string, width: number): string[] {
  if (line.length <= width) return [line];
  const out: string[] = [];
  let rest = line;
  while (rest.length > width) {
    let cut = rest.lastIndexOf(' ', width);
    if (cut < width / 2) cut = width;
    out.push(rest.slice(0, cut));
    rest = `    ${rest.slice(cut).trimStart()}`;
  }
  out.push(rest);
  return out;
}

export function renderPdf(lines: string[], o: PdfOptions): Buffer {
  const size = o.fontSize ?? 9;
  const leading = Math.round(size * 1.35);
  const perPage = Math.floor((PAGE_H - 2 * MARGIN - 2 * leading) / leading);
  const wrapped = [o.title, '', ...lines].flatMap((l) => wrap(l, o.wrapAt ?? 105));
  const pages: string[][] = [];
  for (let i = 0; i < wrapped.length; i += perPage) pages.push(wrapped.slice(i, i + perPage));
  if (!pages.length) pages.push([]);

  // Object numbers: 1 catalog, 2 pages, 3 font, 4 info, then (page, content) pairs.
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 5 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = `<< /Title (${pdfText(o.title)}) /Producer (Legacy Bridge) >>`;
  pages.forEach((p, i) => {
    const footer = `Page ${i + 1} of ${pages.length}`;
    const body = [
      'BT',
      `/F1 ${size} Tf`,
      `${leading} TL`,
      `${MARGIN} ${PAGE_H - MARGIN - size} Td`,
      ...p.map((l) => `(${pdfText(l)}) Tj T*`),
      'ET',
      'BT',
      `/F1 ${size - 1} Tf`,
      `${MARGIN} ${MARGIN / 2} Td`,
      `(${pdfText(footer)}) Tj`,
      'ET',
    ].join('\n');
    const len = Buffer.byteLength(body, 'latin1');
    objects[pageIds[i]!] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[i]! + 1} 0 R >>`;
    objects[pageIds[i]! + 1] = `<< /Length ${len} >>\nstream\n${body}\nendstream`;
  });

  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  for (let n = 1; n < objects.length; n++) {
    offsets[n] = Buffer.byteLength(out, 'latin1');
    out += `${n} 0 obj\n${objects[n]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let n = 1; n < objects.length; n++) out += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
