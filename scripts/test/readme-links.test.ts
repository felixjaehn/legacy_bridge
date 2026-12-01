/**
 * Verifies every relative Markdown link and in-document anchor in README.md resolves to an existing file, folder or
 * heading (submission-finalization E-REQ-07).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../guard-lib.ts';

const ROOT = repoRoot();

/** GitHub-style heading slug for verifying #anchor links. */
function slugify(heading: string): string {
  return heading
    .toLowerCase()
    .trim()
    .replace(/[`*_~]/g, '')
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-');
}

function headingSlugs(markdown: string): Set<string> {
  const slugs = new Set<string>();
  const counts = new Map<string, number>();
  let inFence = false;
  for (const line of markdown.split('\n')) {
    if (/^```/.test(line.trim())) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^#{1,6}\s+(.+?)\s*#*$/.exec(line);
    if (!m) continue;
    const base = slugify(m[1]!);
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    slugs.add(seen === 0 ? base : `${base}-${seen}`);
  }
  return slugs;
}

describe('README.md links and paths (E-REQ-07)', () => {
  it('every relative link and heading anchor in README.md resolves', () => {
    const readmePath = join(ROOT, 'README.md');
    const md = readFileSync(readmePath, 'utf8');
    const readmeSlugs = headingSlugs(md);
    const broken: string[] = [];

    // Strip fenced code blocks before scanning Markdown links.
    const withoutCode = md.replace(/```[\s\S]*?```/g, '');
    const linkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

    for (const match of withoutCode.matchAll(linkRe)) {
      const target = match[1]!;
      if (/^(https?:|mailto:|tel:)/i.test(target)) continue;

      if (target.startsWith('#')) {
        const anchor = target.slice(1);
        if (!readmeSlugs.has(anchor)) broken.push(`missing README heading anchor: ${target}`);
        continue;
      }

      const [filePart, anchor] = target.split('#');
      const resolved = resolve(ROOT, filePart!);
      if (!existsSync(resolved)) {
        broken.push(`missing target path: ${target}`);
        continue;
      }
      if (anchor && /\.md$/i.test(filePart!)) {
        const targetSlugs = headingSlugs(readFileSync(resolved, 'utf8'));
        if (!targetSlugs.has(anchor)) broken.push(`missing heading anchor in ${filePart}: #${anchor}`);
      }
    }

    expect(broken).toEqual([]);
  });
});
