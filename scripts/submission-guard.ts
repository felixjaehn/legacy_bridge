import { repoRoot, runGuard } from './guard-lib.ts';

const root = process.argv[2] ?? repoRoot();
const { failures, checked } = runGuard(root);

for (const c of checked) console.log(`  • ${c}`);
if (failures.length) {
  console.error(`\n✖ submission-guard failed (${failures.length}):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('\n✔ submission-guard passed');
