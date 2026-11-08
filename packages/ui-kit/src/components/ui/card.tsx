/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import { Icon, type IconName } from '../../icons.tsx';
import type { Tone } from './badge.tsx';

/** White, rounded, hairline-bordered surface. A <section> by default so a titled card is a region of the page. */
export function Card(props: {
  as?: 'section' | 'div' | 'article';
  id?: string;
  class?: string;
  /** id of the heading that names the card. */
  labelledBy?: string;
  children?: Child;
}) {
  const Tag = props.as ?? 'section';
  return (
    <Tag
      class={`ui-card${props.class ? ` ${props.class}` : ''}`}
      {...(props.id ? { id: props.id } : {})}
      {...(props.labelledBy ? { 'aria-labelledby': props.labelledBy } : {})}
    >
      {props.children}
    </Tag>
  );
}

export function CardHeader(props: {
  title: Child;
  titleId?: string;
  /** Heading level (default 2). */
  level?: 2 | 3;
  description?: Child;
  /** Small label above the title, e.g. a Badge. */
  badge?: Child;
  actions?: Child;
}) {
  const H = props.level === 3 ? 'h3' : 'h2';
  return (
    <div class="ui-card-header">
      <div class="ui-card-heading">
        {props.badge ? <div class="ui-card-eyebrow">{props.badge}</div> : ''}
        <H class="ui-card-title" {...(props.titleId ? { id: props.titleId } : {})}>
          {props.title}
        </H>
        {props.description ? <p class="ui-card-description">{props.description}</p> : ''}
      </div>
      {props.actions ? <div class="ui-card-actions">{props.actions}</div> : ''}
    </div>
  );
}

export function CardBody(props: { class?: string; children?: Child }) {
  return <div class={`ui-card-body${props.class ? ` ${props.class}` : ''}`}>{props.children}</div>;
}

export function CardFooter(props: { children?: Child }) {
  return <div class="ui-card-footer">{props.children}</div>;
}

/** Responsive grid of KPI cards. */
export function StatGrid(props: { label?: string; children?: Child }) {
  return (
    <div class="ui-stat-grid" {...(props.label ? { role: 'group', 'aria-label': props.label } : {})}>
      {props.children}
    </div>
  );
}

/**
 * KPI card (apollo.io dashboard style): label, large value and a hint line. The tone only colours the icon chip;
 * the meaning is in the value and hint text.
 */
export function StatCard(props: {
  label: string;
  value: Child;
  hint?: Child;
  icon?: IconName;
  tone?: Tone;
  href?: string;
}) {
  const label = props.href ? (
    <a class="ui-stat-label" href={props.href}>
      {props.label}
    </a>
  ) : (
    <span class="ui-stat-label">{props.label}</span>
  );
  return (
    <div class={`ui-stat ui-stat-${props.tone ?? 'neutral'}`}>
      <div class="ui-stat-head">
        {label}
        {props.icon ? (
          <span class="ui-stat-icon">
            <Icon name={props.icon} />
          </span>
        ) : (
          ''
        )}
      </div>
      <p class="ui-stat-value">{props.value}</p>
      {props.hint ? <p class="ui-stat-hint">{props.hint}</p> : ''}
    </div>
  );
}
