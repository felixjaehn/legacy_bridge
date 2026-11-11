/**
 * The Payroll app over stdio (for Kiro or any MCP client).
 * Env: BRIDGE_PRINCIPAL, BRIDGE_GROUPS (e.g. payroll-clerks), BRIDGE_HOME, BRIDGE_APPROVAL_URL (default
 * http://localhost:4748). The payroll master and the batch-input file come from the generated copybook server
 * (generated/payroll/bridge.config.json, targets.payroll in app.json); the verification of payee from
 * targets["payee-check"] (start the Payee Check mock with `pnpm --filter @legacy-bridge/payee-check start`).
 * stdout is the MCP channel; everything human-readable goes to stderr.
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createApp } from './index.ts';

const principal = process.env.BRIDGE_PRINCIPAL;
if (!principal) {
  console.error('Set BRIDGE_PRINCIPAL (and BRIDGE_GROUPS=payroll-clerks), the person the agent works for.');
  process.exit(2);
}
const groups = (process.env.BRIDGE_GROUPS ?? '')
  .split(',')
  .map((g) => g.trim())
  .filter(Boolean);
const { factory, env } = await createApp({
  approvalBaseUrl: process.env.BRIDGE_APPROVAL_URL ?? 'http://localhost:4748',
});
console.error(`Payroll app over stdio for ${principal} [${groups.join(', ')}], state ${env.paths.home}`);
serveStdio(() => factory({ principal: { id: principal, groups } }));
