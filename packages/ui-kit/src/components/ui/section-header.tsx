/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';

/** Heading row above a group of dashboard cards: title, short description and an actions slot (range, export). */
export function SectionHeader(props: {
  title: string;
  id?: string;
  level?: 2 | 3;
  description?: Child;
  actions?: Child;
}) {
  const H = props.level === 3 ? 'h3' : 'h2';
  return (
    <div class="ui-dash-section">
      <div class="ui-dash-section-heading">
        <H class="ui-dash-section-title" {...(props.id ? { id: props.id } : {})}>
          {props.title}
        </H>
        {props.description ? <p class="ui-dash-section-description">{props.description}</p> : ''}
      </div>
      {props.actions ? <div class="ui-dash-section-actions">{props.actions}</div> : ''}
    </div>
  );
}
