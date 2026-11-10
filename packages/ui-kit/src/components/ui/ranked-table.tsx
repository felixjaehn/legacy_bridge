/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import type { Delta } from '../../format.ts';
import { formatNumber } from '../../format.ts';
import type { ValueFormat } from './chart-parts.tsx';
import { DeltaBadge, type PositiveDirection } from './delta.tsx';

export interface RankedRow {
  name: Child;
  href?: string;
  values: number[];
  delta?: Delta;
}

/**
 * Leaderboard (Profound "Power users"): rank, name as row header, right-aligned tabular numbers and an optional
 * change column. Rows render in the given order, which is the rank.
 */
export function RankedTable(props: {
  caption: string;
  /** Hide the caption visually (it stays for screen readers), e.g. when a card title already names the table. */
  captionHidden?: boolean;
  nameLabel?: string;
  columns: Array<{ label: string; format?: ValueFormat }>;
  rows: RankedRow[];
  deltaLabel?: string;
  positive?: PositiveDirection;
}) {
  return (
    <div class="ui-table-scroll">
      <table class="ui-table ui-ranked-table">
        <caption {...(props.captionHidden ? { class: 'visually-hidden' } : {})}>{props.caption}</caption>
        <thead>
          <tr>
            <th scope="col" class="ui-rank-head">
              Rank
            </th>
            <th scope="col">{props.nameLabel ?? 'Name'}</th>
            {props.columns.map((c) => (
              <th scope="col" class="ui-align-end">
                {c.label}
              </th>
            ))}
            {props.deltaLabel ? (
              <th scope="col" class="ui-align-end">
                {props.deltaLabel}
              </th>
            ) : (
              ''
            )}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((r, i) => (
            <tr>
              <td class="ui-rank">{i + 1}</td>
              <th scope="row">{r.href ? <a href={r.href}>{r.name}</a> : r.name}</th>
              {props.columns.map((c, j) => (
                <td class="ui-align-end ui-num">
                  {r.values[j] === undefined ? 'n/a' : (c.format ?? ((n: number) => formatNumber(n)))(r.values[j]!)}
                </td>
              ))}
              {props.deltaLabel ? (
                <td class="ui-align-end">
                  {r.delta ? (
                    <DeltaBadge delta={r.delta} {...(props.positive ? { positive: props.positive } : {})} />
                  ) : (
                    ''
                  )}
                </td>
              ) : (
                ''
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
