import type { SapMockDb, InfoRecord, OrgPlant } from './db.ts';

const esc = (v: unknown) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!,
  );

const STYLE = `
  body { background:#0b1410; color:#9cf5b5; font:15px/1.4 "IBM Plex Mono", Menlo, monospace; margin:0; }
  header { background:#12251b; border-bottom:2px solid #2f6b46; padding:10px 18px; display:flex; justify-content:space-between; }
  header b { color:#e6ffe9; letter-spacing:.08em; }
  main { padding:18px; max-width:1100px; }
  h2 { color:#e6ffe9; font-size:15px; text-transform:uppercase; letter-spacing:.12em; border-bottom:1px dashed #2f6b46; padding-bottom:4px; margin-top:26px; }
  table { border-collapse:collapse; width:100%; margin-top:6px; }
  th, td { border:1px solid #234b33; padding:4px 8px; text-align:left; }
  th { background:#12251b; color:#c8ffd6; font-weight:normal; }
  td.num { text-align:right; }
  tr.current td { background:#163323; color:#fff; }
  a { color:#ffd166; }
  .tag { color:#6fae86; font-size:12px; }
  footer { padding:18px; color:#4f8a66; font-size:12px; }
`;

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${STYLE}</style></head>
<body><header><b>SAP MOCK</b><span>${esc(title)}</span></header><main>${body}</main>
<footer>SAP mock is a local mock for demos and tests. Invented data only. Not affiliated with SAP SE.</footer></body></html>`;
}

export function renderIndex(db: SapMockDb): string {
  const rows = db.query('A_PurchasingInfoRecord', []).rows as unknown as InfoRecord[];
  const body = `<h2>Purchasing info records <span class="tag">(EINA)</span></h2>
<table><tr><th>INFNR</th><th>LIFNR Supplier</th><th>MATNR Material</th><th>Text</th></tr>
${rows
  .map(
    (r) =>
      `<tr><td><a href="/ui/inforecord/${esc(r.PurchasingInfoRecord)}">${esc(r.PurchasingInfoRecord)}</a></td><td>${esc(r.Supplier)}</td><td>${esc(r.Material)}</td><td>${esc(r.PurchasingInfoRecordDesc)}</td></tr>`,
  )
  .join('')}</table>`;
  return page('ME1M – info records by material', body);
}

export function renderInfoRecord(db: SapMockDb, id: string): string | undefined {
  const ir = db.get('A_PurchasingInfoRecord', { PurchasingInfoRecord: id }) as InfoRecord | undefined;
  if (!ir) return undefined;
  const org = db.query('A_PurgInfoRecdOrgPlantData', [{ field: 'PurchasingInfoRecord', value: id }])
    .rows as unknown as OrgPlant[];
  const validities = db.validities(id);
  const today = new Date().toISOString().slice(0, 10);
  const body = `
<h2>General data <span class="tag">(EINA)</span></h2>
<table>
<tr><th>INFNR Info record</th><td>${esc(ir.PurchasingInfoRecord)}</td><th>LIFNR Supplier</th><td>${esc(ir.Supplier)}</td></tr>
<tr><th>MATNR Material</th><td>${esc(ir.Material)}</td><th>MATKL Material group</th><td>${esc(ir.MaterialGroup)}</td></tr>
<tr><th>TXZ01 Short text</th><td>${esc(ir.PurchasingInfoRecordDesc)}</td><th>IDNLF Supplier material</th><td>${esc(ir.SupplierMaterialNumber)}</td></tr>
</table>
<h2>Purchasing organization data <span class="tag">(EINE)</span></h2>
<table><tr><th>EKORG</th><th>WERKS</th><th>EKGRP</th><th>NETPR Net price</th><th>WAERS</th><th>PEINH</th><th>BPRME</th><th>APLFZ days</th></tr>
${org
  .map(
    (o) =>
      `<tr><td>${esc(o.PurchasingOrganization)}</td><td>${esc(o.Plant)}</td><td>${esc(o.PurchasingGroup)}</td><td class="num">${esc(Number(o.NetPriceAmount).toFixed(2))}</td><td>${esc(o.Currency)}</td><td class="num">${esc(o.MaterialPriceUnitQty)}</td><td>${esc(o.PurchaseOrderPriceUnit)}</td><td class="num">${esc(o.MaterialPlannedDeliveryDurn)}</td></tr>`,
  )
  .join('')}</table>
<h2>Condition records – price history <span class="tag">(KONH / KONP, condition type PB00)</span></h2>
<table><tr><th>KNUMH Condition record</th><th>DATAB Valid from</th><th>DATBI Valid to</th><th>KBETR Amount</th><th>KONWA</th><th>KPEIN per</th><th>KMEIN</th><th>ERNAM Created by</th><th>KONM Scale (from qty: amount)</th></tr>
${validities
  .map((v) => {
    const current = v.ConditionValidityStartDate <= today && v.ConditionValidityEndDate >= today;
    return `<tr class="${current ? 'current' : ''}"><td>${esc(v.ConditionRecord)}</td><td>${esc(v.ConditionValidityStartDate)}</td><td>${esc(v.ConditionValidityEndDate)}</td><td class="num">${esc(Number(v.ConditionRateValue).toFixed(2))}</td><td>${esc(v.ConditionRateValueUnit)}</td><td class="num">${esc(v.ConditionQuantity)}</td><td>${esc(v.ConditionQuantityUnit)}</td><td>${esc(v.CreatedByUser)}</td><td>${db
      .scales(v.ConditionRecord)
      .map((l) => `${esc(Number(l.ConditionScaleQuantity))}: ${esc(Number(l.ConditionRateValue).toFixed(2))}`)
      .join(' · ')}</td></tr>`;
  })
  .join('')}</table>
<p><a href="/ui">← all info records</a></p>`;
  return page(`ME13 – display info record ${id}`, body);
}
