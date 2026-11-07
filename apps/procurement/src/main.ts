/**
 * The Procurement app over stdio (for Kiro or any MCP client).
 * Env: BRIDGE_PRINCIPAL, BRIDGE_GROUPS (e.g. procurement-buyers), BRIDGE_HOME, BRIDGE_APPROVAL_URL.
 * The info record service is read from targets.inforecord (OData, e.g. a running SAP mock); purchase orders go
 * through the transport module in targets.purchasing (in-memory SAP mock RFC unless transportOptions.dbFile is set).
 * stdout is the MCP channel; everything human-readable goes to stderr.
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createProcurementApp } from './server.ts';

const principal = process.env.BRIDGE_PRINCIPAL;
if (!principal) {
  console.error('Set BRIDGE_PRINCIPAL (and BRIDGE_GROUPS=procurement-buyers) – the person the agent works for.');
  process.exit(2);
}
const groups = (process.env.BRIDGE_GROUPS ?? '')
  .split(',')
  .map((g) => g.trim())
  .filter(Boolean);
const { factory, env } = createProcurementApp();
console.error(`💸 Procurement app over stdio for ${principal} [${groups.join(', ')}], state ${env.paths.home}`);
serveStdio(() => factory({ principal: { id: principal, groups } }));
