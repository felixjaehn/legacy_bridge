/**
 * `pnpm summon:setup` – one command to prepare a fresh clone.
 * Creates the local state directory, seeds demo users and keys, and prints next steps.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from './guard-lib.ts';

const root = repoRoot();
const state = join(root, '.necro');
for (const d of ['', 'book-of-the-dead', 'keys', 'approvals', 'mocks']) mkdirSync(join(state, d), { recursive: true });

const [major, minor] = process.versions.node.split('.').map(Number);
if (major! < 20 || (major === 20 && minor! < 19)) {
  console.error(`Node ${process.versions.node} is too old. Install Node 20.19+ (22 recommended).`);
  process.exit(1);
}

console.log('🕯  Necro-Bridge setup');
console.log(`   state directory: ${state}`);
if (!existsSync(join(root, 'node_modules'))) console.log('   run `pnpm install` first');
console.log('\nNext steps:');
console.log('   pnpm demo            # start Ghost SAP, approval UI and auditor view');
console.log('   pnpm necro summon legacy/inforecord.edmx');
console.log('   pnpm necro haunt inforecord');
