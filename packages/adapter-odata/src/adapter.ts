/**
 * OData V2/V4 adapter: calls the service with its *own* credentials (API key / basic auth from env vars),
 * handles CSRF tokens for writes, paging and SAP error messages.
 */
import type { Field, BridgeIR, Operation, TypeRef } from '@legacy-bridge/ir';

export interface ODataAdapterConfig {
  baseUrl: string;
  servicePath: string;
  /** Name of the env var holding the API key (sent as `APIKey` header, like the SAP sandbox). */
  apiKeyEnv?: string;
  /** Names of env vars for basic auth (technical user restricted in the target system). */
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
  nextCursor?: string;
}

const PAGING_PARAMS = new Set(['cursor', 'pageSize']);

/** Fallback when no runtime injects `secret`: environment variables only. */
function envSecret(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Environment variable ${name} is not set. Export it for the MCP server and try again.`);
  return v;
}

function fieldType(op: Operation, ir: BridgeIR, name: string): TypeRef | undefined {
  const f = op.input.find((x) => x.name === name);
  if (f) return f.type;
  const et = op.binding.entityType as string | undefined;
  const t = et ? ir.types[et] : undefined;
  return t?.kind === 'object' ? t.fields.find((x) => x.name === name)?.type : undefined;
}

/** OData URL literal for a value of the given IR type. */
export function literal(value: unknown, type: TypeRef | undefined, version: '2' | '4'): string {
  if (value === null) return 'null';
  if (type?.kind === 'string' && type.format === 'date')
    return version === '2' ? `datetime'${String(value).slice(0, 10)}T00:00:00'` : String(value).slice(0, 10);
  if (type?.kind === 'string' && type.format === 'datetime') {
    const s = String(value);
    const local = (s.length === 10 ? `${s}T00:00:00` : s).replace(/(\.\d+)?(Z|[+-]\d{2}:\d{2})$/, '');
    return version === '2' ? `datetime'${local}'` : s;
  }
  if (type?.kind === 'string' && type.format === 'guid')
    return version === '2' ? `guid'${String(value)}'` : String(value);
  if (type?.kind === 'string' && type.format === 'decimal')
    return version === '2' ? `${String(value)}M` : String(value);
  if (type?.kind === 'integer' || type?.kind === 'number' || type?.kind === 'boolean') return String(value);
  return `'${String(value).replace(/'/g, "''")}'`;
}

const V2_DATE = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/;

/** Removes OData envelope noise and turns /Date(ms)/ into ISO strings. */
function clean(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(clean);
  if (typeof v === 'string') {
    const m = V2_DATE.exec(v);
    if (!m) return v;
    const iso = new Date(Number(m[1])).toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
  }
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === '__metadata' || k === '__deferred' || k.startsWith('@odata.')) continue;
      if (x && typeof x === 'object' && '__deferred' in (x as object)) continue;
      out[k] = clean(x);
    }
    return out;
  }
  return v;
}

function toBody(
  op: Operation,
  ir: BridgeIR,
  input: Record<string, unknown>,
  version: '2' | '4',
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    const t = fieldType(op, ir, k);
    if (
      version === '2' &&
      t?.kind === 'string' &&
      (t.format === 'date' || t.format === 'datetime') &&
      typeof v === 'string'
    ) {
      out[k] = `/Date(${Date.parse(t.format === 'date' ? `${v.slice(0, 10)}T00:00:00Z` : v)})/`;
    } else out[k] = v;
  }
  return out;
}

const encodeCursor = (skip: number) => Buffer.from(JSON.stringify({ skip })).toString('base64url');
function decodeCursor(c: unknown): number {
  if (typeof c !== 'string' || !c) return 0;
  try {
    const { skip } = JSON.parse(Buffer.from(c, 'base64url').toString('utf8')) as { skip: number };
    return Number.isInteger(skip) && skip >= 0 ? skip : 0;
  } catch {
    throw new Error('Invalid cursor – pass the nextCursor value from the previous page unchanged.');
  }
}

export class ODataAdapter {
  private csrf?: { token: string; cookie: string };
  private readonly fetchImpl: typeof fetch;
  private readonly version: '2' | '4';

  constructor(
    private readonly ir: BridgeIR,
    private readonly cfg: ODataAdapterConfig,
  ) {
    this.fetchImpl = cfg.fetch ?? fetch;
    this.version = /V4/.test(ir.system.description ?? '') ? '4' : '2';
  }

  describe(): BridgeIR {
    return this.ir;
  }

  private url(path: string, query: Record<string, string> = {}): string {
    const base = `${this.cfg.baseUrl.replace(/\/$/, '')}${this.cfg.servicePath.replace(/\/$/, '')}/${path}`;
    const qs = Object.entries(query)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('&');
    return qs ? `${base}?${qs}` : base;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = { accept: 'application/json', ...(this.cfg.headers ?? {}), ...extra };
    const secret = this.cfg.secret ?? envSecret;
    if (this.cfg.apiKeyEnv) h.APIKey = secret(this.cfg.apiKeyEnv);
    if (this.cfg.userEnv && this.cfg.passwordEnv) {
      // Our own technical user per target system; the agent's token is never forwarded (security rule 3).
      const u = secret(this.cfg.userEnv);
      const p = secret(this.cfg.passwordEnv);
      h.authorization = `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}`;
    }
    return h;
  }

  private async request(
    method: string,
    url: string,
    init: { headers?: Record<string, string>; body?: unknown } = {},
  ): Promise<Response> {
    const res = await this.fetchImpl(url, {
      method,
      headers: this.headers({
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      }),
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 30_000),
    });
    if (!res.ok) {
      let detail = res.statusText;
      try {
        const j = (await res.clone().json()) as { error?: { code?: string; message?: { value?: string } | string } };
        const msg = typeof j.error?.message === 'string' ? j.error.message : j.error?.message?.value;
        if (msg) detail = `${j.error?.code ? `${j.error.code}: ` : ''}${msg}`;
      } catch {
        /* not JSON */
      }
      const err = new Error(
        `SAP returned ${res.status} for ${method} ${new URL(url).pathname.split('/').pop()}: ${detail}`,
      );
      (err as Error & { status: number }).status = res.status;
      throw err;
    }
    return res;
  }

  private async fetchCsrf(force = false): Promise<{ token: string; cookie: string }> {
    if (this.csrf && !force) return this.csrf;
    const res = await this.request('GET', this.url(''), { headers: { 'x-csrf-token': 'Fetch' } });
    const token = res.headers.get('x-csrf-token');
    if (!token) throw new Error('The service did not return an x-csrf-token. Writes are not possible.');
    const cookie = (res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie') ?? ''])
      .map((c) => c.split(';')[0])
      .filter(Boolean)
      .join('; ');
    this.csrf = { token, cookie };
    return this.csrf;
  }

  private async write(method: string, url: string, body?: unknown): Promise<Response> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { token, cookie } = await this.fetchCsrf(attempt > 0);
      try {
        return await this.request(method, url, {
          headers: { 'x-csrf-token': token, ...(cookie ? { cookie } : {}) },
          body,
        });
      } catch (e) {
        if ((e as { status?: number }).status === 403 && attempt === 0) continue; // token expired → refetch once
        throw e;
      }
    }
    throw new Error('CSRF token rejected twice.');
  }

  private keyPredicate(op: Operation, input: Record<string, unknown>): string {
    const keys = (op.binding.keys as string[] | undefined) ?? [];
    const missing = keys.filter((k) => input[k] === undefined || input[k] === '');
    if (missing.length) throw new Error(`Missing key field(s): ${missing.join(', ')}`);
    if (keys.length === 1) return `(${literal(input[keys[0]!], fieldType(op, this.ir, keys[0]!), this.version)})`;
    return `(${keys.map((k) => `${k}=${literal(input[k], fieldType(op, this.ir, k), this.version)}`).join(',')})`;
  }

  private documentNumber(op: Operation, entity: Record<string, unknown>): string | undefined {
    const keys = ((op.binding.keys as string[] | undefined) ?? []).filter((k) => {
      const t = fieldType(op, this.ir, k);
      return !(t?.kind === 'string' && (t.format === 'date' || t.format === 'datetime'));
    });
    const parts = keys.map((k) => entity[k]).filter((v) => v !== undefined && v !== '');
    return parts.length ? parts.join('/') : undefined;
  }

  async invoke(op: Operation, input: Record<string, unknown>, _ctx?: { principal: string }): Promise<InvokeResult> {
    const b = op.binding as Record<string, unknown>;
    const v = this.version;
    switch (b.kind) {
      case 'list': {
        const filters = Object.entries(input)
          .filter(([k, x]) => !PAGING_PARAMS.has(k) && x !== undefined && x !== '')
          .map(([k, x]) => `${k} eq ${literal(x, fieldType(op, this.ir, k), v)}`);
        const top = Math.min(Number(input.pageSize ?? op.paging?.defaultPageSize ?? 50), 500);
        const skip = decodeCursor(input.cursor);
        const q: Record<string, string> = { $format: 'json', $top: String(top), $skip: String(skip) };
        if (filters.length) q.$filter = filters.join(' and ');
        if (v === '2') q.$inlinecount = 'allpages';
        else q.$count = 'true';
        const j = (await (await this.request('GET', this.url(String(b.entitySet), q))).json()) as {
          d?: { results?: unknown[]; __count?: string };
          value?: unknown[];
          '@odata.count'?: number;
        };
        const rows = (v === '2' ? j.d?.results : j.value) ?? [];
        const count = Number(v === '2' ? j.d?.__count : j['@odata.count']);
        const hasMore = Number.isFinite(count) ? skip + rows.length < count : rows.length === top;
        return { data: clean(rows), ...(hasMore ? { nextCursor: encodeCursor(skip + rows.length) } : {}) };
      }
      case 'get': {
        const j = (await (
          await this.request('GET', `${this.url(`${b.entitySet}${this.keyPredicate(op, input)}`)}?$format=json`)
        ).json()) as { d?: unknown };
        return { data: clean(v === '2' ? j.d : j) };
      }
      case 'create': {
        const res = await this.write('POST', this.url(String(b.entitySet)), toBody(op, this.ir, input, v));
        const j = (await res.json()) as { d?: Record<string, unknown> } & Record<string, unknown>;
        const entity = clean(v === '2' ? j.d : j) as Record<string, unknown>;
        const doc = this.documentNumber(op, entity);
        return { data: entity, ...(doc ? { documentNumber: doc } : {}) };
      }
      case 'update': {
        const keys = new Set((b.keys as string[]) ?? []);
        const body = Object.fromEntries(Object.entries(input).filter(([k]) => !keys.has(k)));
        await this.write(
          'PATCH',
          this.url(`${b.entitySet}${this.keyPredicate(op, input)}`),
          toBody(op, this.ir, body, v),
        );
        return {
          data: true,
          ...(this.documentNumber(op, input) ? { documentNumber: this.documentNumber(op, input)! } : {}),
        };
      }
      case 'delete':
        await this.write('DELETE', this.url(`${b.entitySet}${this.keyPredicate(op, input)}`));
        return { data: true };
      case 'function':
        return { data: await this.callFunction(op, input) };
      case 'action': {
        const ns = b.namespace ? `${b.namespace}.` : '';
        const keyFields = op.input.filter((f: Field) => f.key).map((f) => f.name);
        const body = Object.fromEntries(Object.entries(input).filter(([k]) => !keyFields.includes(k)));
        const path =
          b.bound && b.entitySet
            ? `${b.entitySet}${this.keyPredicate({ ...op, binding: { ...b, keys: keyFields } }, input)}/${ns}${b.functionName}`
            : String(b.functionName);
        const res = await this.write('POST', this.url(path), body);
        const text = await res.text();
        return { data: text ? clean(JSON.parse(text)) : true };
      }
      default:
        throw new Error(`Unsupported OData binding kind ${String(b.kind)}`);
    }
  }

  private async callFunction(
    op: Operation,
    input: Record<string, unknown>,
    name = String(op.binding.functionName),
  ): Promise<unknown> {
    if (this.version === '2') {
      const q: Record<string, string> = { $format: 'json' };
      for (const [k, x] of Object.entries(input))
        if (x !== undefined) q[k] = literal(x, fieldType(op, this.ir, k), '2');
      const j = (await (await this.request('GET', this.url(name, q))).json()) as { d?: unknown };
      return clean(j.d);
    }
    const args = Object.entries(input)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => `${k}=${literal(x, fieldType(op, this.ir, k), '4')}`)
      .join(',');
    const j = (await (await this.request('GET', this.url(`${name}(${args})`))).json()) as { value?: unknown };
    return clean(j.value ?? j);
  }

  /** Dry run via a `Check…` function import (if the service offers one). Never throws – the result goes to the approver. */
  async dryRun(op: Operation, input: Record<string, unknown>, _ctx?: { principal: string }): Promise<unknown> {
    const fn = op.binding.dryRunFunction as string | undefined;
    if (!fn)
      return {
        ok: true,
        message: 'The target system offers no dry run for this operation; input was validated against the schema.',
      };
    const fnOp = this.ir.operations.find((o) => o.binding.kind === 'function' && o.binding.functionName === fn);
    const params = fnOp
      ? Object.fromEntries(fnOp.input.map((f) => [f.name, input[f.name]]).filter(([, x]) => x !== undefined))
      : input;
    try {
      const result = await this.callFunction(fnOp ?? op, params, fn);
      return { ok: true, check: fn, result };
    } catch (e) {
      return { ok: false, check: fn, message: (e as Error).message };
    }
  }
}
