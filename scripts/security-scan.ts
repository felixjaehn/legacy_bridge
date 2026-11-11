/**
 * `pnpm security`: the offline security scan (see scripts/security-lib.ts for the rules and their limits).
 * Exits 1 and lists every finding as file:line when something is found.
 */
import { formatReport, repoRoot, runSecurityScan } from './security-lib.ts';

const result = runSecurityScan(process.argv[2] ?? repoRoot());
if (result.findings.length) {
  console.error(formatReport(result));
  process.exit(1);
}
console.log(formatReport(result));
