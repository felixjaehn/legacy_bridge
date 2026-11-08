/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';

/** A column header: plain text, or with alignment and an optional visually hidden label (e.g. "Actions"). */
export type Column = string | { label: string; align?: 'start' | 'end'; hidden?: boolean };

function HeaderCell(props: { column: Column }) {
  const c = typeof props.column === 'string' ? { label: props.column } : props.column;
  return (
    <th scope="col" {...(c.align === 'end' ? { class: 'ui-align-end' } : {})}>
      {c.hidden ? <span class="visually-hidden">{c.label}</span> : c.label}
    </th>
  );
}

/** Data table with a caption and column headers (`scope="col"`). Pass rows as children. */
export function Table(props: {
  caption: string;
  columns: Column[];
  id?: string;
  class?: string;
  /** Hide the caption visually (it stays the table's accessible name). */
  captionHidden?: boolean;
  children?: Child;
}) {
  return (
    <table class={`ui-table${props.class ? ` ${props.class}` : ''}`} {...(props.id ? { id: props.id } : {})}>
      {props.captionHidden ? (
        <caption class="visually-hidden">{props.caption}</caption>
      ) : (
        <caption>{props.caption}</caption>
      )}
      <thead>
        <tr>
          {props.columns.map((c) => (
            <HeaderCell column={c} />
          ))}
        </tr>
      </thead>
      <tbody>{props.children}</tbody>
    </table>
  );
}

/**
 * Table inside a rounded, bordered card (Settings64 billing history): a header with title, description, badge and
 * actions, a horizontal overflow wrapper so wide tables scroll inside the card instead of the page, and a footer for
 * "View all". When `empty` is given it is shown instead of the table.
 */
export function DataTable(props: {
  caption: string;
  columns: Column[];
  title?: string;
  /** Heading level of the title (default 2). */
  level?: 2 | 3;
  description?: Child;
  badge?: Child;
  actions?: Child;
  footer?: Child;
  empty?: Child;
  id?: string;
  class?: string;
  children?: Child;
}) {
  const H = props.level === 3 ? 'h3' : 'h2';
  return (
    <section class={`ui-card ui-table-card${props.class ? ` ${props.class}` : ''}`}>
      {props.title || props.actions || props.badge ? (
        <div class="ui-card-header">
          <div class="ui-card-heading">
            {props.badge ? <div class="ui-card-eyebrow">{props.badge}</div> : ''}
            {props.title ? <H class="ui-card-title">{props.title}</H> : ''}
            {props.description ? <p class="ui-card-description">{props.description}</p> : ''}
          </div>
          {props.actions ? <div class="ui-card-actions">{props.actions}</div> : ''}
        </div>
      ) : (
        ''
      )}
      {props.empty ? (
        <div class="ui-card-body">{props.empty}</div>
      ) : (
        <div class="ui-table-scroll">
          <Table
            caption={props.caption}
            columns={props.columns}
            captionHidden={!!props.title}
            {...(props.id ? { id: props.id } : {})}
          >
            {props.children}
          </Table>
        </div>
      )}
      {props.footer ? <div class="ui-card-footer">{props.footer}</div> : ''}
    </section>
  );
}
