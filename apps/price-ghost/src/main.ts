/**
 * Price Ghost over stdio (for Kiro or any MCP client).
 * Env: NECRO_PRINCIPAL, NECRO_GROUPS (e.g. price-ghost-buyers), NECRO_HOME, NECRO_APPROVAL_URL.
 * The info record service is read from targets.inforecord (OData, e.g. a running Ghost SAP); purchase orders go
 * through the transport module in targets.purchasing (in-memory Ghost SAP RFC unless transportOptions.dbFile is set).
 * stdout is the MCP channel; everything human-readable goes to stderr.
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createPriceGhost } from './server.ts';

const principal = process.env.NECRO_PRINCIPAL;
if (!principal) {
  console.error('Set NECRO_PRINCIPAL (and NECRO_GROUPS=price-ghost-buyers) – the person the agent works for.');
  process.exit(2);
}
const groups = (process.env.NECRO_GROUPS ?? '')
  .split(',')
  .map((g) => g.trim())
  .filter(Boolean);
const { factory, env } = createPriceGhost();
console.error(`💸 Price Ghost over stdio for ${principal} [${groups.join(', ')}], state ${env.paths.home}`);
serveStdio(() => factory({ principal: { id: principal, groups } }));
