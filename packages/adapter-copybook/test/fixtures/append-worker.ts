/**
 * Child process for the concurrent-append test: appends `count` one-record batches of 8 bytes ("<tag><nnnnnnn>").
 *   node --import tsx append-worker.ts <file> <tag> <count>
 */
import { appendAtomically } from '../../src/batch.ts';

const [file, tag, count] = process.argv.slice(2);
for (let i = 0; i < Number(count); i++)
  await appendAtomically(file!, [new TextEncoder().encode(`${tag}${String(i).padStart(7, '0')}`)], 8);
