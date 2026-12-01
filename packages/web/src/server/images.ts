/**
 * Photos of the public pages (landing page and sign-in), served from our own origin so the CSP keeps `img-src 'self'`.
 * Only the files listed here can be requested: the route looks the name up in this table and never builds a file
 * path from the URL, so `..`, encoded slashes or other files in the folder cannot be reached.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../../assets/homepage/', import.meta.url));

/** Optimised JPEGs (converted with `sips -s format jpeg`), one large and one small variant per photo. */
const FILES = {
  'hero-1600.jpg': { width: 1600, height: 900 },
  'hero-960.jpg': { width: 960, height: 540 },
  'vault-1200.jpg': { width: 1200, height: 900 },
  'vault-720.jpg': { width: 720, height: 540 },
  'archive-1200.jpg': { width: 1200, height: 900 },
  'archive-720.jpg': { width: 720, height: 540 },
  'review-1200.jpg': { width: 1200, height: 900 },
  'review-720.jpg': { width: 720, height: 540 },
} as const;

export type ImageName = keyof typeof FILES;

export interface PublicImage {
  name: ImageName;
  width: number;
  height: number;
  bytes: Buffer;
  /** First 10 hex digits of the SHA-256 of the file: part of the URL, so a long cache never shows a stale photo. */
  version: string;
}

const IMAGES = new Map<string, PublicImage>(
  (Object.keys(FILES) as ImageName[]).map((name) => {
    const bytes = readFileSync(`${DIR}${name}`);
    const version = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
    return [name, { name, ...FILES[name], bytes, version }];
  }),
);

/** One year: the version in the URL changes whenever the file does. */
export const IMAGE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/** The photo with exactly this file name, or undefined (unknown names, paths and traversal attempts). */
export function publicImage(name: string): PublicImage | undefined {
  return Object.hasOwn(FILES, name) ? IMAGES.get(name) : undefined;
}

/** URL of a photo, versioned by its content hash. */
export function imageUrl(name: ImageName): string {
  return `/assets/images/${name}?v=${IMAGES.get(name)!.version}`;
}

/** `src`, `srcset`, `width` and `height` for an <img>: the large variant first, the small one for narrow screens. */
export function imageAttrs(large: ImageName, small: ImageName) {
  const l = IMAGES.get(large)!;
  const s = IMAGES.get(small)!;
  return {
    src: imageUrl(large),
    srcset: `${imageUrl(small)} ${s.width}w, ${imageUrl(large)} ${l.width}w`,
    width: l.width,
    height: l.height,
  };
}
