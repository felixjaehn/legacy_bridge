/**
 * Registers every built-in adapter with the runtime. Import once for side effects:
 *   import '@necro/adapters';
 * A new legacy system type = a package with describe/invoke/dryRun + one line here.
 */
import { ODataAdapter, type ODataAdapterConfig } from '@necro/adapter-odata';
import { registerAdapter } from '@necro/runtime';

registerAdapter('odata', (ir, cfg) => new ODataAdapter(ir, cfg as unknown as ODataAdapterConfig));
