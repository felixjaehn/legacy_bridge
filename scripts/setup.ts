/**
 * `pnpm bootstrap` – one command to prepare a fresh clone.
 * Creates the local state directory, seeds demo users and keys, and prints next steps.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from './guard-lib.ts';

const root = repoRoot();
const state = join(root, '.bridge');
for (const d of ['', 'audit-log', 'keys', 'approvals', 'mocks']) mkdirSync(join(state, d), { recursive: true });

const [major] = process.versions.node.split('.').map(Number);
if (major! < 22) {
  console.error(`Node ${process.versions.node} is too old. Install Node 22+ (see .nvmrc).`);
  process.exit(1);
}

console.log('Legacy Bridge setup');
console.log(`   state directory: ${state}`);
if (!existsSync(join(root, 'node_modules'))) console.log('   run `pnpm install` first');
console.log('\nNext steps:');
console.log('   pnpm demo:stack      # both example apps and the console on 127.0.0.1');
console.log('   pnpm bridge generate legacy/inforecord.edmx --system inforecord');
console.log('   pnpm bridge serve generated/inforecord');
