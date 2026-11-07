/**
 * Hosted MCP endpoints: one listener, one path per project (`/mcp/<id>`), each with its own audience, token registry
 * and state directory. Generic (no web dependency); the console in packages/web mounts `HostRegistry.fetch`.
 * Gatekeeper, Book of the Dead and PII guard are part of every endpoint – there is no option to leave them out.
 */
import { randomUUID } from 'node:crypto';
import { NecroEnvironment, statePaths, type EnvironmentOptions } from './env.ts';
import { TokenRegistry, createHttpFetch, hostProblem } from './http.ts';
import { createAdapter, loadTarget } from './load.ts';
import { createNecroServerFactory } from './server.ts';

/** Same shape as system ids: a project id can never be a path. */
export const PROJECT_ID_RE = /^[a-z][a-z0-9_-]{0,63}$/;

/** Audience of a hosted project endpoint. Distinct from `necro:<system>` used by `necro haunt --http`. */
export const projectAudience = (id: string) => `necro:project:${id}`;

export interface PrepareTargetOptions {
  /** State directory (NECRO_HOME) of this target. Default: NECRO_HOME of the process. */
  home?: string;
  /** Base URL that approval links point to (`<base>/approve/<id>`). */
  approvalBaseUrl: string;
  policyFiles?: string[];
  /** Overrides adapter settings from necro.config.json (tests pass an in-process `fetch` here). */
  adapter?: Record<string, unknown>;
  rateLimit?: EnvironmentOptions['rateLimit'];
}

/**
 * Everything a server needs before a transport is opened: the generated target, the environment (Book of the Dead,
 * Gatekeeper, PII guard) and the MCP server factory. Used by `necro haunt` and by hosted endpoints.
 */
export async function prepareTarget(targetPath: string, o: PrepareTargetOptions) {
  const target = loadTarget(targetPath, o.policyFiles ?? []);
  const env = NecroEnvironment.open({
    ...(o.home ? { home: o.home } : {}),
    policies: target.policies,
    approvalBaseUrl: o.approvalBaseUrl,
    ...(o.rateLimit !== undefined ? { rateLimit: o.rateLimit } : {}),
  });
  const adapter = await createAdapter(
    o.adapter
      ? { ...target, config: { ...target.config, adapter: { ...target.config.adapter, ...o.adapter } } }
      : target,
  );
  const factory = createNecroServerFactory({
    ir: target.ir,
    adapter,
    env,
    ...(target.config.maxResults ? { maxResults: target.config.maxResults } : {}),
  });
  return { target, env, adapter, factory };
}

export type PreparedTarget = Awaited<ReturnType<typeof prepareTarget>>;

export interface HostedEndpoint {
  id: string;
  audience: string;
  path: string;
  startedAt: string;
  startedBy: string;
  prepared: PreparedTarget;
}

const assertProjectId = (id: string) => {
  if (!PROJECT_ID_RE.test(id))
    throw new Error(`"${id}" is not a valid project id. Use lowercase letters, digits, "_" or "-".`);
};

const json = (status: number, body: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Same answer for unknown and stopped projects, so the endpoint does not reveal which projects exist. */
const notRunning = () =>
  json(404, {
    error: 'not_found',
    error_description:
      'The MCP endpoint for this project is not running. Start it on the project\u2019s Host page in the console.',
  });

/**
 * Issues a bearer token for a project's audience. Recorded in the project's Book of the Dead first (who, for whom,
 * groups, label – never the token); if that fails nothing is issued. Only the SHA-256 hash is stored, together with
 * the issuer: when `by` differs from `principal`, `by` can never approve requests made with the token.
 */
export function issueProjectToken(
  env: Pick<NecroEnvironment, 'book' | 'paths'>,
  id: string,
  r: { principal: string; groups: string[]; label?: string; by: string },
): string {
  assertProjectId(id);
  const audience = projectAudience(id);
  const label = r.label ?? r.principal;
  env.book.append({
    kind: 'event',
    correlationId: randomUUID(),
    system: id,
    principal: r.by,
    data: { type: 'token-issued', audience, for: r.principal, groups: r.groups, label, by: r.by },
  });
  return new TokenRegistry(statePaths(env.paths.home).tokens).issue({
    audience,
    principal: r.principal,
    groups: r.groups,
    label,
    issuedBy: r.by,
  });
}

export class HostRegistry {
  private readonly endpoints = new Map<string, HostedEndpoint & { fetch: ReturnType<typeof createHttpFetch> }>();
  readonly basePath: string;
  private readonly hosts: string[];

  constructor(o: { basePath?: string; allowedHosts?: string[] } = {}) {
    this.basePath = (o.basePath ?? '/mcp').replace(/\/$/, '');
    this.hosts = o.allowedHosts ?? ['localhost', '127.0.0.1', '[::1]'];
  }

  pathFor(id: string): string {
    return `${this.basePath}/${id}`;
  }

  /** Mounts the endpoint. The `endpoint-started` event is written first (fail-closed: no entry, no endpoint). */
  start(id: string, prepared: PreparedTarget, o: { by: string }): HostedEndpoint {
    assertProjectId(id);
    if (this.endpoints.has(id)) throw new Error(`The endpoint for ${id} is already running. Stop it first.`);
    const audience = projectAudience(id);
    const path = this.pathFor(id);
    prepared.env.book.append({
      kind: 'event',
      correlationId: randomUUID(),
      system: prepared.target.ir.system.id,
      descriptionHash: prepared.target.ir.system.sourceHash,
      principal: o.by,
      data: {
        type: 'endpoint-started',
        audience,
        path,
        tools: prepared.target.ir.operations.length,
        policyFiles: prepared.target.policyFiles.length,
        by: o.by,
      },
    });
    const fetch = createHttpFetch({
      factory: prepared.factory,
      tokens: new TokenRegistry(prepared.env.paths.tokens),
      audience,
      allowedHosts: this.hosts,
    });
    const ep = { id, audience, path, startedAt: new Date().toISOString(), startedBy: o.by, prepared, fetch };
    this.endpoints.set(id, ep);
    const { fetch: _f, ...view } = ep;
    return view;
  }

  /** Unmounts first (the safe direction), then closes the MCP handler and records `endpoint-stopped`. */
  async stop(id: string, o: { by: string }): Promise<boolean> {
    const ep = this.endpoints.get(id);
    if (!ep) return false;
    this.endpoints.delete(id);
    await ep.fetch.close();
    ep.prepared.env.book.append({
      kind: 'event',
      correlationId: randomUUID(),
      system: ep.prepared.target.ir.system.id,
      principal: o.by,
      data: { type: 'endpoint-stopped', audience: ep.audience, path: ep.path, startedAt: ep.startedAt, by: o.by },
    });
    return true;
  }

  get(id: string): HostedEndpoint | undefined {
    const ep = this.endpoints.get(id);
    if (!ep) return undefined;
    const { fetch: _f, ...view } = ep;
    return view;
  }

  isRunning(id: string): boolean {
    return this.endpoints.has(id);
  }

  list(): HostedEndpoint[] {
    return [...this.endpoints.keys()].map((id) => this.get(id)!);
  }

  /** Web-standard handler for `<basePath>/<id>`: host/origin check, routing, then the project's MCP handler. */
  readonly fetch = async (req: Request): Promise<Response> => {
    const problem = hostProblem(req, this.hosts);
    if (problem) return problem;
    const { pathname } = new URL(req.url);
    const prefix = `${this.basePath}/`;
    const id = pathname.startsWith(prefix) ? pathname.slice(prefix.length).replace(/\/$/, '') : '';
    const ep = PROJECT_ID_RE.test(id) ? this.endpoints.get(id) : undefined;
    if (!ep) return notRunning();
    return ep.fetch(req);
  };

  /** Closes every handler without audit events (process shutdown, tests). */
  async closeAll(): Promise<void> {
    const all = [...this.endpoints.values()];
    this.endpoints.clear();
    await Promise.all(all.map((ep) => ep.fetch.close()));
  }
}
