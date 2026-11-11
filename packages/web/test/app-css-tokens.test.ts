import { cssTokenFindings } from '@legacy-bridge/ui-kit';
import { describe, expect, it } from 'vitest';
import { APP_CSS } from '../src/server/assets.ts';

describe('APP_CSS is driven by tokens', () => {
  it('defines every var() it references and uses no literal weights, font sizes, durations, layers or radii', () => {
    expect(cssTokenFindings(APP_CSS)).toEqual([]);
  });

  it('has no font-weight 650', () => {
    expect(APP_CSS).not.toMatch(/font-weight:\s*650/);
  });
});
