/**
 * Demo and local HTTP wiring for apps: listen on a loopback port and serve an app over MCP with audience-bound
 * bearer tokens (no token passthrough).
 */
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import type { McpServer } from '@modelcontextprotocol/server';
import type { BridgeEnvironment } from '../env.ts';
import { TokenRegistry, createHttpFetch } from '../http.ts';
import type { Identity } from '../server.ts';
import { appSystem, type AppSpec } from './spec.ts';

export interface Listening {
  port: number;
  close(): Promise<void>;
}

/** Serves a fetch handler on a port (0 = any free port), on 127.0.0.1 unless told otherwise. */
export async function listen(
  fetchImpl: (r: Request) => Response | Promise<Response>,
  port: number,
  hostname = '127.0.0.1',
): Promise<Listening> {
  const server = serve({ fetch: fetchImpl, port, hostname });
  await new Promise<void>((ok, fail) => {
    if (server.listening) ok();
    server.once('listening', () => ok());
    server.once('error', fail);
  });
  return {
    port: (server.address() as AddressInfo).port,
    close: () => new Promise<void>((ok) => server.close(() => ok())),
  };
}

/** The token audience of an app's MCP endpoint: `bridge:<app system>`. */
export const appAudience = (spec: AppSpec): string => `bridge:${appSystem(spec)}`;

export interface AppPrincipal {
  id: string;
  groups: string[];
  label?: string;
}

export interface AppHttpOptions {
  app: { factory: (identity: Identity) => McpServer; env: BridgeEnvironment; spec: AppSpec };
  /** One bearer token is issued per principal, for this app's audience only. */
  principals: readonly AppPrincipal[];
  port?: number;
  hostname?: string;
}

/** The fetch handler and tokens of an app's MCP endpoint, without listening (in-process use and tests). */
export function createAppHttp(o: Omit<AppHttpOptions, 'port' | 'hostname'>) {
  const audience = appAudience(o.app.spec);
  const registry = new TokenRegistry(o.app.env.paths.tokens);
  const tokens: Record<string, string> = {};
  for (const p of o.principals)
    tokens[p.id] = registry.issue({
      audience,
      principal: p.id,
      groups: [...p.groups],
      label: p.label ?? `${o.app.spec.app.id} ${p.id}`,
    });
  const fetch = createHttpFetch({ factory: o.app.factory, tokens: registry, audience });
  return { audience, tokens, fetch };
}

/** Serves an app over MCP (streamable HTTP) on a loopback port. Returns the MCP URL, the tokens and close(). */
export async function startAppHttp(o: AppHttpOptions) {
  const { audience, tokens, fetch } = createAppHttp(o);
  const http = await listen(fetch, o.port ?? 0, o.hostname ?? '127.0.0.1');
  return {
    url: `http://localhost:${http.port}/mcp`,
    port: http.port,
    audience,
    tokens,
    close: async () => {
      await http.close();
      await fetch.close();
    },
  };
}
