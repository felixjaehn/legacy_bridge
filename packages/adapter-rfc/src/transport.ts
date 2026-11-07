/**
 * The seam between the RFC adapter and an SAP system. The repo ships only the in-memory SAP mock transport
 * (mocks/sap-mock, `@legacy-bridge/sap-mock/rfc`). A real connection (SAP NW RFC SDK via node-rfc, installed locally and
 * never committed) is a small module exporting `createRfcTransport` – see .kiro/specs/rfc-adapter/design.md.
 */
import { createRequire } from 'node:module';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Parameter values as RFC sees them: ABAP values keyed by parameter name (structures = objects, tables = arrays). */
export type RfcParams = Record<string, unknown>;

/** One RFC session (one logical unit of work). Changes buffered by a BAPI are lost unless the commit runs in it. */
export interface RfcConnection {
  call(functionModule: string, params: RfcParams): Promise<RfcParams>;
  /** Ends the session; uncommitted changes are discarded by SAP. */
  close(): Promise<void>;
}

export interface RfcTransport {
  open(): Promise<RfcConnection>;
}

/** What a transport module exports. Credentials are read through `secret` (env or OS keychain), never from config. */
export type RfcTransportFactory = (
  options: Record<string, unknown>,
  secret: (name: string) => string | undefined,
) => RfcTransport | Promise<RfcTransport>;

/**
 * Loads `adapter.transportModule` from bridge.config.json. Relative paths and package names are resolved from the
 * generated server directory, so a local, uncommitted transport can live next to it.
 */
export async function loadTransport(
  spec: string,
  baseDir: string,
  options: Record<string, unknown>,
  secret: (name: string) => string | undefined,
): Promise<RfcTransport> {
  let url: string;
  try {
    const file =
      spec.startsWith('.') || isAbsolute(spec)
        ? resolve(baseDir, spec)
        : createRequire(join(baseDir, 'bridge.config.json')).resolve(spec);
    url = pathToFileURL(file).href;
  } catch (e) {
    throw new Error(
      `Cannot find the RFC transport module "${spec}" from ${baseDir}. Install it or fix adapter.transportModule in bridge.config.json.`,
      { cause: e },
    );
  }
  const mod = (await import(url)) as { createRfcTransport?: RfcTransportFactory };
  if (typeof mod.createRfcTransport !== 'function')
    throw new Error(`The RFC transport module "${spec}" must export a function createRfcTransport(options, secret).`);
  return mod.createRfcTransport(options, secret);
}
