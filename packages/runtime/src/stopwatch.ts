import { randomUUID } from 'node:crypto';
import type { BookOfTheDead } from '@necro/book-of-the-dead';

export interface TimeToMcp {
  system: string;
  descriptionHash: string;
  seconds: number;
  droppedAt: string;
  firstCallAt: string;
  tool?: string;
}

const recorded = new WeakMap<BookOfTheDead, Set<string>>();

/**
 * North-star metric: seconds from dropping a description to the first successful audited tool call.
 * Appends a `time-to-mcp` event once per description hash.
 */
export function recordFirstSuccess(book: BookOfTheDead, system: string, descriptionHash: string, tool: string): void {
  let seen = recorded.get(book);
  if (!seen) recorded.set(book, (seen = new Set()));
  if (seen.has(descriptionHash)) return;
  seen.add(descriptionHash);
  const entries = book.find((e) => e.kind === 'event' && e.descriptionHash === descriptionHash);
  if (entries.some((e) => e.data?.type === 'time-to-mcp')) return;
  const summon = entries.filter((e) => e.data?.type === 'summon').at(-1);
  if (!summon) return;
  const droppedAt = String(summon.data!.droppedAt);
  const firstCallAt = new Date().toISOString();
  book.append({
    kind: 'event',
    correlationId: randomUUID(),
    system,
    descriptionHash,
    tool,
    data: {
      type: 'time-to-mcp',
      seconds: Math.round((Date.parse(firstCallAt) - Date.parse(droppedAt)) / 100) / 10,
      droppedAt,
      firstCallAt,
    },
  });
}

export function timeToMcp(book: BookOfTheDead): TimeToMcp[] {
  return book
    .find((e) => e.kind === 'event' && e.data?.type === 'time-to-mcp')
    .map((e) => ({
      system: e.system ?? '?',
      descriptionHash: e.descriptionHash ?? '',
      seconds: Number(e.data!.seconds),
      droppedAt: String(e.data!.droppedAt),
      firstCallAt: String(e.data!.firstCallAt),
      ...(e.tool ? { tool: e.tool } : {}),
    }));
}
