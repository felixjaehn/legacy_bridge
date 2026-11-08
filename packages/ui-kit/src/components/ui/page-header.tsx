/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import { Badge } from './badge.tsx';

export interface Crumb {
  label: string;
  /** Omit on the last crumb: it is the current page. */
  href?: string;
}

/** Breadcrumb trail. The last crumb without `href` is the current page. */
export function Breadcrumb(props: { items: Crumb[] }) {
  return (
    <nav class="ui-breadcrumb" aria-label="Breadcrumb">
      <ol>
        {props.items.map((c) => (
          <li>{c.href ? <a href={c.href}>{c.label}</a> : <span aria-current="page">{c.label}</span>}</li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * Page header: optional breadcrumb, a small eyebrow badge (like the Settings64 card badge), the page's only h1,
 * a description and an actions slot on the right.
 */
export function PageHeader(props: {
  title: Child;
  eyebrow?: Child;
  description?: Child;
  actions?: Child;
  breadcrumb?: Crumb[];
  /** Extra line under the description, e.g. status badges. */
  meta?: Child;
  id?: string;
}) {
  return (
    <div class="ui-page-header" {...(props.id ? { id: props.id } : {})}>
      {props.breadcrumb?.length ? <Breadcrumb items={props.breadcrumb} /> : ''}
      <div class="ui-page-header-row">
        <div class="ui-page-heading">
          {props.eyebrow ? (
            <div class="ui-page-eyebrow">
              {typeof props.eyebrow === 'string' ? <Badge tone="accent">{props.eyebrow}</Badge> : props.eyebrow}
            </div>
          ) : (
            ''
          )}
          <h1 class="ui-page-title">{props.title}</h1>
          {props.description ? <p class="ui-page-description">{props.description}</p> : ''}
          {props.meta ? <div class="ui-page-meta">{props.meta}</div> : ''}
        </div>
        {props.actions ? <div class="ui-page-actions">{props.actions}</div> : ''}
      </div>
    </div>
  );
}
