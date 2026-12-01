/**
 * Rules of the Procurement app: the only code of this app. app.json declares the tools, their inputs, the hard
 * checks it can express (material or info record, currency match, one currency per order), the traffic lights, the
 * approval parameters, the four-eyes condition and every text; these rules do the computations behind them: price
 * rows across purchasing organizations and plants with the validity in force and its quantity scale, the deviation
 * per unit, the approval screen's business view and the priced order lines.
 *
 * Rules read the target systems only through ctx.read (the caller's principal, the Gatekeeper and the Audit log).
 */
import {
  ProposalRejected,
  defineRules,
  isIsoDate,
  listItems,
  type Check,
  type RuleContext,
} from '@legacy-bridge/runtime';
import * as z from 'zod/v4';
import { checkValidFrom, deviation, hasAtMostTwoDecimals } from './checks.ts';
import {
  cheapestPerCurrency,
  effectiveOn,
  perUnit,
  scalePrice,
  type ScaleLine,
  type ValidityWindow,
} from './pricing.ts';

/** The `settings` of app.json; thresholds and limits are configuration, not code. */
export const settingsSchema = z.object({
  deviationThreshold: z
    .number({ error: 'must be a number such as 0.1 (10 %)' })
    .positive('must be a positive number such as 0.1 (10 %)'),
  validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date such as 9999-12-31'),
  maxOrderItems: z
    .number({ error: 'must be a positive whole number such as 20' })
    .int('must be a positive whole number such as 20')
    .positive('must be a positive whole number such as 20'),
});
export type ProcurementSettings = z.infer<typeof settingsSchema>;

/** Price data of one info record in one purchasing organization and plant, as read from the target system. */
export interface PriceRow {
  infoRecord: string;
  supplier: string;
  material: string;
  description: string;
  purchasingOrganization: string;
  plant: string;
  /** Currency of the validity in force, else of the org/plant data. */
  currency: string;
  /** Quantity the price refers to (e.g. 100). */
  priceUnit: number;
  quantityUnit: string;
  minimumQuantity: number;
  /** Validity in force on the requested date, if any. */
  validity?: { conditionRecord: string; validFrom: string; validTo: string; price: number };
  /** Scale lines of that validity (rate per price unit), ascending. */
  scales: ScaleLine[];
}

const INFORECORD = 'inforecord';
const money = (n: number) => n.toFixed(2);
const num = (v: unknown) => Number(v ?? 0);
const s = (v: unknown) => (v === undefined || v === null ? '' : String(v));
/** Free text from the agent: one line, no control characters, at most `max` characters (CHAR 40 on the order). */
const freeText = (t: string, max = 40) =>
  t
    .replace(/\p{Cc}+/gu, ' ')
    .trim()
    .slice(0, max);
const where = (r: Pick<PriceRow, 'purchasingOrganization' | 'plant'>) =>
  `purchasing organization ${r.purchasingOrganization} / plant ${r.plant}`;
const scaleText = (lines: readonly ScaleLine[]) => lines.map((l) => `from ${l.quantity}: ${money(l.rate)}`).join(', ');
const threshold = (ctx: RuleContext) => num(ctx.settings.deviationThreshold);

interface Filter {
  infoRecord?: string;
  material?: string;
  supplier?: string;
}

/** Info record headers matching the filter (one by number, or all for a material and/or supplier). */
async function infoRecords(ctx: RuleContext, f: Filter): Promise<Array<Record<string, unknown>>> {
  if (f.infoRecord) {
    try {
      return [
        (await ctx.read(INFORECORD, 'inforecord_get_purchasing_info_record', {
          PurchasingInfoRecord: f.infoRecord,
        })) as Record<string, unknown>,
      ];
    } catch (e) {
      if (/404|not found|does not exist/i.test((e as Error).message))
        throw new ProposalRejected(
          `Info record ${f.infoRecord} does not exist. Use procurement_compare_prices with the material number to find the right one.`,
        );
      throw e;
    }
  }
  return listItems(
    await ctx.read(INFORECORD, 'inforecord_list_purchasing_info_record', {
      ...(f.material ? { Material: f.material } : {}),
      ...(f.supplier ? { Supplier: f.supplier } : {}),
      pageSize: 100,
    }),
  ).filter((r) => r.IsDeleted !== true);
}

/** Price rows of the matching info records: one per purchasing organization and plant, validity on `date`. */
export async function priceRows(ctx: RuleContext, f: Filter, date: string): Promise<PriceRow[]> {
  const out: PriceRow[] = [];
  for (const r of await infoRecords(ctx, f)) {
    const no = s(r.PurchasingInfoRecord);
    const orgs = listItems(
      await ctx.read(INFORECORD, 'inforecord_list_purg_info_recd_org_plant_data', {
        PurchasingInfoRecord: no,
        pageSize: 100,
      }),
    );
    const validities = listItems(
      await ctx.read(INFORECORD, 'inforecord_list_pur_info_recd_prcg_cndn_validity', {
        PurchasingInfoRecord: no,
        ConditionType: 'PB00',
        pageSize: 200,
      }),
    ).map((v): Record<string, unknown> & ValidityWindow => ({
      ...v,
      ConditionValidityStartDate: s(v.ConditionValidityStartDate),
      ConditionValidityEndDate: s(v.ConditionValidityEndDate),
    }));
    for (const org of orgs) {
      const v = effectiveOn(
        validities.filter((x) => x.PurchasingOrganization === org.PurchasingOrganization && x.Plant === org.Plant),
        date,
      );
      const scales: ScaleLine[] = v
        ? listItems(
            await ctx.read(INFORECORD, 'inforecord_list_pur_info_recd_prcg_cndn_scale', {
              ConditionRecord: s(v.ConditionRecord),
              pageSize: 50,
            }),
          )
            .map((l) => ({ quantity: num(l.ConditionScaleQuantity), rate: num(l.ConditionRateValue) }))
            .sort((a, b) => a.quantity - b.quantity)
        : [];
      out.push({
        infoRecord: no,
        supplier: s(r.Supplier),
        material: s(r.Material),
        description: s(r.PurchasingInfoRecordDesc),
        purchasingOrganization: s(org.PurchasingOrganization),
        plant: s(org.Plant),
        currency: s(v?.ConditionRateValueUnit ?? org.Currency),
        priceUnit: num(v?.ConditionQuantity ?? org.MaterialPriceUnitQty) || 1,
        quantityUnit: s(v?.ConditionQuantityUnit ?? org.PurchaseOrderPriceUnit) || 'PC',
        minimumQuantity: num(org.MinimumPurchaseOrderQuantity),
        ...(v
          ? {
              validity: {
                conditionRecord: s(v.ConditionRecord),
                validFrom: v.ConditionValidityStartDate,
                validTo: v.ConditionValidityEndDate,
                price: num(v.ConditionRateValue),
              },
            }
          : {}),
        scales,
      });
    }
  }
  return out;
}

interface CompareInput {
  material?: string;
  infoRecord?: string;
  date?: string;
  quantity?: number;
}

interface ValidityInput {
  infoRecord: string;
  purchasingOrganization: string;
  plant: string;
  newPrice: number;
  currency: string;
  priceUnit: number;
  validFrom: string;
}

interface OrderInput {
  supplier: string;
  purchasingOrganization: string;
  items: Array<{ material: string; plant: string; quantity: number; deliveryDate?: string; shortText?: string }>;
}

type ComparedRow = PriceRow & {
  perUnit?: number;
  priceForQuantity?: { quantity: number; rate: number; scaleFrom?: number; value: number };
  cheapest: boolean;
};

export default defineRules({
  // -----------------------------------------------------------------------------------------------------------------
  // procurement_compare_prices
  // -----------------------------------------------------------------------------------------------------------------

  /** Price rows per org/plant on the date, per-unit prices, the scale price for a quantity, cheapest per currency. */
  comparePrices: async (ctx, raw) => {
    const input = raw as CompareInput;
    const date = input.date ?? ctx.today();
    if (!isIsoDate(date)) throw new ProposalRejected(`${date} is not a valid date. Use YYYY-MM-DD.`);
    const filter = input.infoRecord ? { infoRecord: input.infoRecord } : { material: input.material! };
    const rows = (await priceRows(ctx, filter, date)).map((r) => {
      const at = r.validity && input.quantity ? scalePrice(r.validity.price, r.scales, input.quantity) : undefined;
      return {
        ...r,
        scales: r.scales.map((l) => ({ ...l, perUnit: perUnit(l.rate, r.priceUnit) })),
        ...(r.validity ? { perUnit: perUnit(at?.rate ?? r.validity.price, r.priceUnit) } : {}),
        ...(at && input.quantity
          ? {
              priceForQuantity: {
                quantity: input.quantity,
                rate: at.rate,
                ...(at.line ? { scaleFrom: at.line.quantity } : {}),
                value: Number(money((at.rate * input.quantity) / r.priceUnit)),
              },
            }
          : {}),
      };
    });
    const cheapest = cheapestPerCurrency(rows);
    return { date, rows: rows.map((r, i) => ({ ...r, cheapest: cheapest.has(i) })) };
  },

  /** The comparison as text, from the Gatekeeper's result. */
  comparisonText: (_ctx, _input, steps) => {
    const value = steps.result as { date: string; rows: ComparedRow[] };
    const lines = value.rows.map((r) => {
      const head = `${r.cheapest ? '★ ' : '  '}${r.infoRecord} supplier ${r.supplier} ${r.material} · ${where(r)}`;
      if (!r.validity) return `${head}: no price valid on ${value.date}`;
      const scales = r.scales.length ? ` · scale ${scaleText(r.scales)}` : '';
      const q = r.priceForQuantity
        ? ` · for ${r.priceForQuantity.quantity} ${r.quantityUnit}: ${money(r.priceForQuantity.rate)} per ${r.priceUnit} = ${money(r.priceForQuantity.value)} ${r.currency}`
        : '';
      return `${head}: ${money(r.validity.price)} ${r.currency} per ${r.priceUnit} ${r.quantityUnit} (${r.validity.validFrom} to ${r.validity.validTo}, condition record ${r.validity.conditionRecord})${scales}${q}`;
    });
    return {
      text: [
        `Prices valid on ${value.date} (★ = cheapest per unit within its currency; currencies are not converted):`,
        ...(lines.length ? lines : ['  no info records found']),
      ].join('\n'),
      structured: value,
    };
  },

  // -----------------------------------------------------------------------------------------------------------------
  // procurement_propose_validity
  // -----------------------------------------------------------------------------------------------------------------

  /** A real start date, today or later, and a price with at most two decimals. */
  validityInput: (ctx, raw) => {
    const input = raw as unknown as ValidityInput;
    checkValidFrom(input.validFrom, ctx.today());
    if (!hasAtMostTwoDecimals(input.newPrice))
      throw new ProposalRejected(`The price ${input.newPrice} has more than two decimals. Round it to cents.`);
  },

  /** The info record's price data in the requested org/plant today; rejects an org/plant it is not maintained for. */
  priceCondition: async (ctx, raw) => {
    const input = raw as unknown as ValidityInput;
    const rows = await priceRows(ctx, { infoRecord: input.infoRecord }, ctx.today());
    const row = rows.find((r) => r.purchasingOrganization === input.purchasingOrganization && r.plant === input.plant);
    if (!row)
      throw new ProposalRejected(
        `Info record ${input.infoRecord} has no data for purchasing organization ${input.purchasingOrganization} and plant ${input.plant}. ${
          rows.length
            ? `It is maintained for: ${rows.map((r) => `${r.purchasingOrganization}/${r.plant}`).join(', ')}.`
            : 'Ask purchasing to maintain the organization data first.'
        }`,
      );
    return { ...row, where: where(row), scaleCount: row.scales.length, scaleText: scaleText(row.scales) };
  },

  /** Deviation per unit against the price in force; green only within settings.deviationThreshold. */
  priceDeviation: (ctx, raw, steps) => {
    const input = raw as unknown as ValidityInput;
    const row = steps.row as PriceRow;
    if (!row.validity)
      return {
        status: 'amber',
        reason: 'there is no current price condition to compare with, so a second approver is required',
      };
    const dev = deviation(
      { price: row.validity.price, priceUnit: row.priceUnit, currency: row.currency, quantityUnit: row.quantityUnit },
      { price: input.newPrice, priceUnit: input.priceUnit },
      threshold(ctx),
    );
    return { status: dev.check.status, reason: dev.check.reason, currentPerUnit: dev.current };
  },

  /** The approval screen's business view, computed from the target system, never from the agent. */
  validityEvidence: (ctx, raw, steps) => {
    const input = raw as unknown as ValidityInput;
    const row = steps.row as PriceRow;
    const dev = steps.deviation as { currentPerUnit?: number };
    const current = row.validity;
    return {
      summary: {
        position: [
          { label: 'Supplier', value: row.supplier },
          { label: 'Material', value: `${row.material} ${row.description}`.trim() },
          { label: 'Purchasing organization', value: row.purchasingOrganization },
          { label: 'Plant', value: row.plant },
          { label: 'Info record', value: input.infoRecord },
        ],
        ...(current
          ? { oldValue: `${money(current.price)} ${row.currency} / ${row.priceUnit} ${row.quantityUnit}` }
          : {}),
        fields: [
          {
            field: 'ConditionRateValue',
            label: 'new price',
            unit: '{ConditionRateValueUnit} / {ConditionQuantity} {ConditionQuantityUnit}',
            correctable: true,
            kind: 'number',
          },
          { field: 'ConditionValidityStartDate', label: 'valid from', correctable: true, kind: 'date' },
        ],
        // Price per unit against the current price per unit; above the threshold one approver cannot correct it.
        comparison: {
          label: 'Deviation',
          field: 'ConditionRateValue',
          per: 'ConditionQuantity',
          threshold: threshold(ctx),
          ...(dev.currentPerUnit !== undefined ? { reference: dev.currentPerUnit } : {}),
        },
      },
      ...(current
        ? {
            currentPrice: {
              conditionRecord: current.conditionRecord,
              price: money(current.price),
              currency: row.currency,
              priceUnit: String(row.priceUnit),
              validFrom: current.validFrom,
              validTo: current.validTo,
              scales: row.scales,
            },
          }
        : {}),
    };
  },

  // -----------------------------------------------------------------------------------------------------------------
  // procurement_propose_purchase_order
  // -----------------------------------------------------------------------------------------------------------------

  /** Prices every item from the supplier's info record valid today and its scale; one check per item. */
  orderLines: async (ctx, raw) => {
    const input = raw as unknown as OrderInput;
    const date = ctx.today();
    const cache = new Map<string, PriceRow[]>();
    const checks: Check[] = [];
    const poItems: Array<Record<string, unknown>> = [];
    const lines: Array<Record<string, unknown>> = [];
    const summaryRows: Array<Record<string, unknown>> = [];
    const currencies: string[] = [];
    let total = 0;
    for (const [i, it] of input.items.entries()) {
      const itemNo = String((i + 1) * 10).padStart(5, '0');
      const label = `Item ${(i + 1) * 10}`;
      if (!cache.has(it.material))
        cache.set(it.material, await priceRows(ctx, { material: it.material, supplier: input.supplier }, date));
      const rows = cache.get(it.material)!;
      if (!rows.length)
        throw new ProposalRejected(
          `${label}: supplier ${input.supplier} has no info record for material ${it.material}. Use procurement_compare_prices to see who supplies it.`,
        );
      const row = rows.find((r) => r.purchasingOrganization === input.purchasingOrganization && r.plant === it.plant);
      if (!row) {
        const elsewhere = rows.find((r) => r.plant === it.plant);
        throw new ProposalRejected(
          elsewhere
            ? `${label}: plant ${it.plant} belongs to purchasing organization ${elsewhere.purchasingOrganization}, not ${input.purchasingOrganization}. Order it in a separate purchase order for organization ${elsewhere.purchasingOrganization}.`
            : `${label}: info record ${rows[0]!.infoRecord} of supplier ${input.supplier} has no data for purchasing organization ${input.purchasingOrganization} and plant ${it.plant}. It is maintained for: ${rows.map((r) => `${r.purchasingOrganization}/${r.plant}`).join(', ')}.`,
        );
      }
      if (!row.validity)
        throw new ProposalRejected(
          `${label}: info record ${row.infoRecord} has no price valid today (${date}) in ${where(row)}. Propose a price validity first.`,
        );
      if (it.deliveryDate !== undefined && (!isIsoDate(it.deliveryDate) || it.deliveryDate < date))
        throw new ProposalRejected(
          `${label}: the delivery date ${it.deliveryDate} must be a valid date (YYYY-MM-DD) on or after today (${date}).`,
        );
      const p = scalePrice(row.validity.price, row.scales, it.quantity);
      const value = (p.rate * it.quantity) / row.priceUnit;
      total += value;
      if (!currencies.includes(row.currency)) currencies.push(row.currency);
      const text = it.shortText ? freeText(it.shortText) : '';
      poItems.push({
        PO_ITEM: itemNo,
        MATERIAL: it.material,
        PLANT: it.plant,
        QUANTITY: String(it.quantity),
        PO_UNIT: row.quantityUnit,
        NET_PRICE: money(p.rate),
        PRICE_UNIT: String(row.priceUnit),
        INFO_REC: row.infoRecord,
        ...(it.deliveryDate ? { DELIV_DATE: it.deliveryDate } : {}),
        ...(text ? { SHORT_TEXT: text } : {}),
      });
      const scaleUsed = p.line ? ` from the scale line ${p.line.quantity} ${row.quantityUnit}` : ' (base price)';
      checks.push({
        id: `price-${itemNo}`,
        label: `${label} price`,
        status: 'green',
        reason: `${it.quantity} ${row.quantityUnit} ${row.material} at plant ${row.plant}: ${money(p.rate)} ${row.currency} per ${row.priceUnit} ${row.quantityUnit}${scaleUsed}, condition record ${row.validity.conditionRecord}, value ${money(value)} ${row.currency}`,
      });
      lines.push({
        item: itemNo,
        infoRecord: row.infoRecord,
        material: row.material,
        plant: row.plant,
        quantity: it.quantity,
        unit: row.quantityUnit,
        netPrice: money(p.rate),
        priceUnit: row.priceUnit,
        currency: row.currency,
        conditionRecord: row.validity.conditionRecord,
        ...(p.line ? { scaleFrom: p.line.quantity } : {}),
        value: money(value),
      });
      const baseRate = row.validity.price;
      const baseValue = (baseRate * it.quantity) / row.priceUnit;
      const savings = baseValue - value;
      const pct = baseRate > 0 ? ((p.rate - baseRate) / baseRate) * 100 : 0;
      summaryRows.push({
        position: [
          { label: 'Item', value: `${itemNo} · ${row.material}` },
          { label: 'Plant', value: `${row.plant} (org ${input.purchasingOrganization})` },
          { label: 'Info record', value: row.infoRecord },
          ...(it.deliveryDate ? [{ label: 'Delivery', value: it.deliveryDate }] : []),
        ],
        oldValue: `${money(baseRate)} ${row.currency} / ${row.priceUnit} ${row.quantityUnit} (base price)`,
        newValue: `${money(p.rate)} ${row.currency} / ${row.priceUnit} ${row.quantityUnit} · ${it.quantity} ${row.quantityUnit} = ${money(value)} ${row.currency}`,
        change: p.line
          ? `${pct.toFixed(1)} % scale price (from ${p.line.quantity} ${row.quantityUnit}, saves ${money(savings)} ${row.currency})`
          : 'Base price (no quantity scale)',
        status: 'green',
      });
    }
    const currency = currencies[0] ?? '';
    return {
      checks,
      poItems,
      lines,
      currencies,
      currency: currencies[0],
      total: money(total),
      summary: {
        title: `Purchase order (${input.items.length} item${input.items.length === 1 ? '' : 's'} · supplier ${input.supplier} · org ${input.purchasingOrganization})`,
        rows: summaryRows,
        total: { label: 'Total order value', value: `${money(total)} ${currency}`.trim() },
      },
      // Order value in cents for Cedar autoApprove rules, priced from the info records above.
      amountCents: Math.round(total * 100),
      count: input.items.length,
      hasShortText: poItems.some((x) => x.SHORT_TEXT),
    };
  },

  // -----------------------------------------------------------------------------------------------------------------
  // procurement_read_purchase_order
  // -----------------------------------------------------------------------------------------------------------------

  /** Error and abort messages of the BAPI RETURN table, one per line (undefined when there are none). */
  returnErrors: (_ctx, _input, steps) => {
    const data = (steps.result ?? {}) as Record<string, unknown>;
    const errors = listItems(data.RETURN).filter((m) => m.TYPE === 'E' || m.TYPE === 'A');
    return errors.length ? errors.map((m) => s(m.MESSAGE)).join('\n') : undefined;
  },
});
