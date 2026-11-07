/**
 * SOAP 1.1 adapter: sends document/literal envelopes with its *own* credentials (basic auth from env vars or the
 * keychain via the injected `secret`), decodes responses by the IR types and turns faults into plain English.
 */
import type { BridgeIR, Operation } from '@legacy-bridge/ir';
import { decodeValue, type XmlNode } from './codec.ts';
import { buildEnvelope, parseEnvelope, SoapFaultError } from './envelope.ts';

export interface SoapAdapterConfig {
  /** Full endpoint URL; default is the `soap:address` from the WSDL. */
  endpoint?: string;
  /** Replaces scheme, host and port of the endpoint (e.g. to point at a test system). */
  baseUrl?: string;
  /** Names of env vars for basic auth (technical user of the target system). */
  userEnv?: string;
  passwordEnv?: string;
  /** Extra static headers (no secrets!). */
  headers?: Record<string, string>;
  /** Reads a secret by env var name. The runtime injects `getSecret` (env or keychain, scrubbed from all output). */
  secret?: (name: string) => string;
  /** Injected fetch for tests / in-process mocks. */
  fetch?: typeof fetch;
  timeoutMs?: number;
}

interface InvokeResult {
  data: unknown;
  documentNumber?: string;
}

interface Constraint {
  enumeration?: string[];
  pattern?: string;
}

interface SoapBinding {
  protocol: 'soap';
  operation: string;
  soapAction: string;
  endpoint?: string;
  namespace: string;
  requestElement: string;
  responseElement?: string;
  qualified: boolean;
  constraints?: Record<string, Constraint>;
  documentField?: string;
}

function envSecret(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Environment variable ${name} is not set. Export it for the MCP server and try again.`);
  return v;
}

/** Checks enumerations and patterns from the XSD that the JSON schema cannot express. */
export function checkConstraints(op: Operation, input: Record<string, unknown>): void {
  const b = op.binding as unknown as SoapBinding;
  for (const [name, c] of Object.entries(b.constraints ?? {})) {
    const v = input[name];
    if (v === undefined || v === null) continue;
    if (c.enumeration && !c.enumeration.includes(String(v)))
      throw new Error(`Field ${name}: "${String(v)}" is not allowed. Use one of: ${c.enumeration.join(', ')}.`);
    if (c.pattern) {
      let re: RegExp | undefined;
      try {
        re = new RegExp(`^(?:${c.pattern})$`, 'u');
      } catch {
        re = undefined; // XSD regex dialect the JS engine cannot read: the target system checks it.
      }
      if (re && !re.test(String(v)))
        throw new Error(`Field ${name}: "${String(v)}" does not have the expected format (${c.pattern}).`);
    }
  }
}

export class SoapAdapter {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly ir: BridgeIR,
    private readonly cfg: SoapAdapterConfig = {},
  ) {
    this.fetchImpl = cfg.fetch ?? fetch;
  }

  describe(): BridgeIR {
    return this.ir;
  }

  /** Readable system name for messages: "ParcelTracking" → "Parcel Tracking". */
  private get system(): string {
    return this.ir.system.name.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  }

  private binding(op: Operation): SoapBinding {
    const b = op.binding as unknown as SoapBinding;
    if (b.protocol !== 'soap')
      throw new Error(`${op.toolName} is not a SOAP operation. Check that ir.json belongs to this adapter.`);
    return b;
  }

  endpoint(op: Operation): string {
    const ep = this.cfg.endpoint ?? this.binding(op).endpoint;
    if (!ep)
      throw new Error(
        `The WSDL of ${this.system} has no soap:address. Set adapter.endpoint in bridge.config.json and try again.`,
      );
    if (!this.cfg.baseUrl) return ep;
    const u = new URL(ep);
    return new URL(`${u.pathname}${u.search}`, this.cfg.baseUrl).toString();
  }

  /** Validates the input and builds the request envelope without sending it. */
  envelope(op: Operation, input: Record<string, unknown>): string {
    const b = this.binding(op);
    checkConstraints(op, input);
    return buildEnvelope({
      namespace: b.namespace,
      element: b.requestElement,
      qualified: b.qualified,
      fields: op.input,
      input,
      types: this.ir.types,
    });
  }

  private headers(soapAction: string): Record<string, string> {
    const h: Record<string, string> = {
      ...(this.cfg.headers ?? {}),
      'content-type': 'text/xml; charset=utf-8',
      accept: 'text/xml',
      soapaction: `"${soapAction}"`,
    };
    const secret = this.cfg.secret ?? envSecret;
    if (this.cfg.userEnv && this.cfg.passwordEnv) {
      // Our own technical user per target system; the agent's token is never forwarded (security rule 3).
      h.authorization = `Basic ${Buffer.from(`${secret(this.cfg.userEnv)}:${secret(this.cfg.passwordEnv)}`).toString('base64')}`;
    }
    return h;
  }

  async invoke(op: Operation, input: Record<string, unknown>, _ctx?: { principal: string }): Promise<InvokeResult> {
    const b = this.binding(op);
    const body = this.envelope(op, input);
    const url = this.endpoint(op);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        headers: this.headers(b.soapAction),
        body,
        signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 30_000),
      });
    } catch (e) {
      throw new Error(
        `Could not reach ${this.system} at ${new URL(url).origin} (${(e as Error).message}). Start the service or fix adapter.endpoint / adapter.baseUrl in bridge.config.json.`,
        { cause: e },
      );
    }
    const text = await res.text();
    let parsed: ReturnType<typeof parseEnvelope> | undefined;
    try {
      parsed = parseEnvelope(text);
    } catch {
      parsed = undefined;
    }
    if (parsed?.fault) throw new SoapFaultError(parsed.fault, this.system, b.operation);
    if (res.status === 401 || res.status === 403)
      throw new Error(
        `${this.system} rejected the credentials for ${b.operation} (HTTP ${res.status}). Check the technical user in the env vars named by adapter.userEnv / adapter.passwordEnv.`,
      );
    if (!res.ok || !parsed)
      throw new Error(
        `${this.system} answered ${b.operation} with HTTP ${res.status}${parsed ? '' : ' and no SOAP envelope'}. Check that adapter.endpoint points to the SOAP service.`,
      );
    if (b.responseElement && parsed.element !== b.responseElement)
      throw new Error(
        `${this.system} answered ${b.operation} with ${parsed.element ?? 'an empty body'} instead of ${b.responseElement}. The WSDL may be outdated; run bridge generate with the current WSDL.`,
      );
    const data = decodeValue(parsed.body as XmlNode, op.output, { types: this.ir.types, emptyArrays: true });
    const doc = b.documentField ? (data as Record<string, unknown>)[b.documentField] : undefined;
    return { data, ...(doc !== undefined && doc !== '' ? { documentNumber: String(doc) } : {}) };
  }

  /** SOAP has no standard dry run: validate the input and build the envelope locally. Never throws. */
  async dryRun(op: Operation, input: Record<string, unknown>, _ctx?: { principal: string }): Promise<unknown> {
    try {
      this.envelope(op, input);
      return {
        ok: true,
        check: 'local',
        message: `${this.system} offers no dry run for ${op.id}; the input was checked against the WSDL and the request was built without sending it.`,
      };
    } catch (e) {
      return { ok: false, check: 'local', message: (e as Error).message };
    }
  }
}
