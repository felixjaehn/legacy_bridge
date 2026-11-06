/**
 * Registers every built-in adapter with the runtime. Import once for side effects:
 *   import '@necro/adapters';
 * A new legacy system type = a package with describe/invoke/dryRun + one line here.
 */
import { CopybookFileAdapter, type CopybookAdapterConfig } from '@necro/adapter-copybook';
import { ODataAdapter, type ODataAdapterConfig } from '@necro/adapter-odata';
import { RfcAdapter, type RfcAdapterConfig } from '@necro/adapter-rfc';
import { SoapAdapter, type SoapAdapterConfig } from '@necro/adapter-soap';
import { getSecret, registerAdapter } from '@necro/runtime';

// Credentials come from env or keychain through getSecret, so their values are scrubbed from every output.
registerAdapter(
  'odata',
  (ir, cfg) => new ODataAdapter(ir, { secret: (name) => getSecret(name), ...(cfg as unknown as ODataAdapterConfig) }),
);
registerAdapter(
  'soap',
  (ir, cfg) => new SoapAdapter(ir, { secret: (name) => getSecret(name), ...(cfg as unknown as SoapAdapterConfig) }),
);
// File-based and read-only: data files are resolved relative to the generated server directory.
registerAdapter(
  'copybook',
  (ir, cfg, baseDir) => new CopybookFileAdapter(ir, { baseDir, ...(cfg as unknown as CopybookAdapterConfig) }),
);
// RFC: the transport module is resolved from the generated server directory; commits need ctx.approval.
registerAdapter(
  'rfc',
  (ir, cfg, baseDir) =>
    new RfcAdapter(ir, { baseDir, secret: (name) => getSecret(name), ...(cfg as unknown as RfcAdapterConfig) }),
);
