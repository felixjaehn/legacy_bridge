/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import { Icon, type IconName } from '../../icons.tsx';

export type CalloutTone = 'info' | 'warn' | 'bad' | 'ok';

const ICON: Record<CalloutTone, IconName> = {
  info: 'info',
  warn: 'alert-triangle',
  bad: 'x-circle',
  ok: 'check-circle',
};

/**
 * Message box with an icon and a title. Only errors (`bad`) are announced with role="alert"; the others are read in
 * page order so a screen reader is not interrupted by every hint.
 */
export function Callout(props: { tone?: CalloutTone; title?: Child; id?: string; children?: Child }) {
  const tone = props.tone ?? 'info';
  return (
    <div
      class={`ui-callout ui-callout-${tone}`}
      {...(tone === 'bad' ? { role: 'alert' } : {})}
      {...(props.id ? { id: props.id } : {})}
    >
      <span class="ui-callout-icon">
        <Icon name={ICON[tone]} size={18} />
      </span>
      <div class="ui-callout-content">
        {props.title ? <p class="ui-callout-title">{props.title}</p> : ''}
        {props.children ? <div class="ui-callout-body">{props.children}</div> : ''}
      </div>
    </div>
  );
}
