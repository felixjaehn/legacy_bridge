/**
 * Downloads an original $metadata document from the SAP Business Accelerator Hub sandbox with YOUR API key.
 * The file is written to legacy/sap-original/ which is gitignored – SAP originals are never committed.
 *
 *   SAP_API_KEY=... pnpm tsx scripts/fetch-sap-metadata.ts API_INFORECORD_PROCESS_SRV
 *
 * Service paths move from time to time; override the base with SAP_SANDBOX_BASE if needed.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from './guard-lib.ts';

const service = process.argv[2] ?? 'API_INFORECORD_PROCESS_SRV';
const key = process.env.SAP_API_KEY;
if (!key) {
  console.error(
    'Set SAP_API_KEY (from your api.sap.com account). It is read from the environment only and never stored.',
  );
  process.exit(2);
}
if (!/^[A-Z0-9_]+$/.test(service)) {
  console.error(`Invalid service name "${service}".`);
  process.exit(2);
}
const base = process.env.SAP_SANDBOX_BASE ?? 'https://sandbox.api.sap.com/s4hanacloud/sap/opu/odata/sap';
const url = `${base}/${service}/$metadata`;
const res = await fetch(url, { headers: { APIKey: key, Accept: 'application/xml' } });
if (!res.ok) {
  console.error(`GET ${url} → ${res.status} ${res.statusText}. Check the service path on api.sap.com.`);
  process.exit(1);
}
const dir = join(repoRoot(), 'legacy', 'sap-original');
mkdirSync(dir, { recursive: true });
const file = join(dir, `${service}.edmx`);
writeFileSync(file, await res.text());
console.log(`✔ saved ${file} (gitignored). Try: pnpm bridge generate ${file} --system inforecord --dry`);
