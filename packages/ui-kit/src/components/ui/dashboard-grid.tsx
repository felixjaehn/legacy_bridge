/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';

export type GridSpan = 3 | 4 | 6 | 8 | 12;

/**
 * Responsive 12-column dashboard grid. One column below 40rem; from 40rem spans 3 and 4 take half the width and the
 * others the full width; from 64rem every cell takes its span.
 */
export function DashboardGrid(props: { label?: string; dense?: boolean; children?: Child }) {
  return (
    <div
      class={`ui-dash-grid${props.dense ? ' ui-dense' : ''}`}
      {...(props.label ? { role: 'group', 'aria-label': props.label } : {})}
    >
      {props.children}
    </div>
  );
}

export function DashboardCell(props: { span: GridSpan; children?: Child }) {
  return <div class={`ui-dash-cell ui-span-${props.span}`}>{props.children}</div>;
}
