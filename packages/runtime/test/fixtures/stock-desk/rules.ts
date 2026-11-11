import { defineRules, listItems } from '../../../src/index.ts';

const num = (v: unknown) => Number(v ?? 0);

export default defineRules({
  /** Items whose name contains the query (case-insensitive), at most settings.maxMatches. */
  matchItems: (ctx, input, steps) => {
    const q = typeof input.query === 'string' ? input.query.toLowerCase() : '';
    const all = listItems(steps.all).map((i) => ctx.pii.resolve(i));
    const hits = all.filter((i) => !q || String(i.name).toLowerCase().includes(q));
    const max = num(ctx.settings.maxMatches);
    // The agent gets the masked items: the clear ones only served the search.
    const masked = listItems(steps.all).filter((_, n) => hits.includes(all[n]!));
    return { count: Math.min(hits.length, max), items: masked.slice(0, max) };
  },

  /** Relative change of the price; facts for Cedar autoApprove come from the stock system, not from the agent. */
  priceChange: (ctx, input, steps) => {
    const item = steps.item as { price?: unknown; discontinued?: unknown; sku?: unknown };
    if (item.discontinued === true)
      ctx.reject(`Item ${String(item.sku)} is discontinued. Prices of discontinued items cannot change.`);
    const old = num(item.price);
    const ratio = old > 0 ? Math.abs(num(input.newPrice) - old) / old : 1;
    return {
      ratio,
      percent: (ratio * 100).toFixed(1),
      facts: { amount: Math.round(num(input.newPrice) * 100), currency: 'EUR', labels: ['priced-from-stock'] },
    };
  },

  discontinuedProblem: (_ctx, _input, steps) =>
    (steps.result as { discontinued?: unknown } | undefined)?.discontinued === true
      ? 'This item is discontinued. Use stock_desk_find_item to find its successor.'
      : undefined,
});
