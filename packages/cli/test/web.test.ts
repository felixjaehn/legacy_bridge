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
  delete process.env.NECRO_APPROVAL_URL;
});

describe('necro web', () => {
  it('is registered as a command', () => {
    expect(commands.web?.summary).toMatch(/approval screen/i);
  });

  it('takes the port from --port, then NECRO_APPROVAL_URL, then 4747', () => {
    expect(webPort([], 'http://localhost:4747')).toBe(4747);
    expect(webPort([], 'http://localhost:5050/')).toBe(5050);
    expect(webPort(['--port', '6060'], 'http://localhost:5050')).toBe(6060);
    expect(() => webPort(['--port', 'abc'], 'http://localhost:4747')).toThrow(/port/);
  });

  it('serves the approval screen on 127.0.0.1', async () => {
    process.env.NECRO_HOME = mkdtempSync(join(tmpdir(), 'necro-web-'));
    const w = await startWeb(['--port', '0'], quiet);
    stops.push(w.close);
    const res = await fetch(`http://127.0.0.1:${w.port}/login`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Sign in to review changes');
  });
});
