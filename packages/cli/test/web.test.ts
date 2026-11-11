import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { commands } from '../src/index.ts';
import { startWeb, webPort } from '../src/web.ts';

const quiet = { out: () => {}, err: () => {} };
const stops: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (stops.length) await stops.pop()!();
  delete process.env.BRIDGE_APPROVAL_URL;
});

describe('bridge web', () => {
  it('is registered as a command', () => {
    expect(commands.web?.summary).toMatch(/approval screen/i);
  });

  it('takes the port from --port, then BRIDGE_APPROVAL_URL, then 4747', () => {
    expect(webPort([], 'http://localhost:4747')).toBe(4747);
    expect(webPort([], 'http://localhost:5050/')).toBe(5050);
    expect(webPort(['--port', '6060'], 'http://localhost:5050')).toBe(6060);
    expect(() => webPort(['--port', 'abc'], 'http://localhost:4747')).toThrow(/port/);
  });

  it('serves the approval screen on 127.0.0.1', async () => {
    process.env.BRIDGE_HOME = mkdtempSync(join(tmpdir(), 'bridge-web-'));
    const w = await startWeb(['--port', '0'], quiet);
    stops.push(w.close);
    const res = await fetch(`http://127.0.0.1:${w.port}/login`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Review changes, run endpoints or audit what happened.');
  });

  it('serves the console and the hosted MCP route with --console, still on 127.0.0.1 only', async () => {
    process.env.BRIDGE_HOME = mkdtempSync(join(tmpdir(), 'bridge-web-'));
    const root = mkdtempSync(join(tmpdir(), 'bridge-console-'));
    const w = await startWeb(['--port', '0', '--console', root], quiet);
    stops.push(w.close);
    const login = await fetch(`http://127.0.0.1:${w.port}/projects`, { redirect: 'manual' });
    expect(login.status).toBe(303);
    expect(login.headers.get('location')).toBe('/login?next=%2Fprojects');
    const mcp = await fetch(`http://127.0.0.1:${w.port}/mcp/inforecord`, { method: 'POST' });
    expect(mcp.status).toBe(404);
    expect(await mcp.text()).toMatch(/not running/);
    await expect(startWeb(['--console'], quiet)).rejects.toThrow(/--console/);
  });
});
