/**
 * Runs scripts/demo-walkthrough.ts: the judge path through demo mode for both examples, with every link, asset and
 * form action of every page checked, plus the other public pages.
 */
import { describe, expect, it } from 'vitest';
import { walkthrough } from '../demo-walkthrough.ts';

describe('demo walkthrough (pnpm demo:walkthrough)', () => {
  it('walks landing -> demo -> both examples -> generate -> run -> reset without a broken link or asset', async () => {
    const r = await walkthrough();
    expect(r.problems).toEqual([]);
    const t = r.transcript.join('\n');
    expect(t).toContain('found "Try the demo" -> /demo');
    for (const id of ['purchasing', 'pay-data']) {
      expect(t).toContain(`POST /demo/${id}/generate -> 303 -> /demo/${id}/result#tools-title -> 200`);
      expect(t).toContain(`POST /demo/${id}/run -> 303 -> /demo/${id}/guarded#timeline-title -> 200`);
      expect(t).toContain(`after reset: /demo/${id}/result shows a fresh Generate button`);
    }
    expect(t).toMatch(/Committed · document 45\d{8}/);
    expect(t).toMatch(/Committed · document PAYCHG-/);
    expect(t).toContain('GET /design-system -> 200');
    expect(t).toContain('GET /login -> 200');
    expect(r.checked.pages).toBeGreaterThanOrEqual(15);
    expect(r.checked.assets).toBeGreaterThanOrEqual(10);
  }, 120_000);

  it('walks public-demo mode (--public-demo) end-to-end with /healthz 200 and non-demo routes 404', async () => {
    const r = await walkthrough({ publicDemo: true });
    expect(r.problems).toEqual([]);
    const t = r.transcript.join('\n');
    expect(t).toContain('GET /healthz -> 200');
    expect(t).toContain('GET /login -> 404');
    expect(t).toContain('GET /approvals -> 404');
    expect(t).toContain('GET /design-system -> 404');
    expect(t).toMatch(/Committed · document 45\d{8}/);
    expect(t).toMatch(/Committed · document PAYCHG-/);
  }, 120_000);
});
