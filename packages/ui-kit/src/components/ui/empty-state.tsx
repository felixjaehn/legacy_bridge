/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import { Icon, type IconName } from '../../icons.tsx';

/** Shown where a list or table has nothing yet (Settings64 "no invoices" block): icon, title, text, next step. */
export function EmptyState(props: { title: string; text?: Child; icon?: IconName; action?: Child }) {
  return (
    <div class="ui-empty">
      {props.icon ? (
        <span class="ui-empty-icon">
          <Icon name={props.icon} size={20} />
        </span>
      ) : (
        ''
      )}
      <p class="ui-empty-title">{props.title}</p>
      {props.text ? <p class="ui-empty-text">{props.text}</p> : ''}
      {props.action ? <div class="ui-empty-action">{props.action}</div> : ''}
    </div>
  );
}
