/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';

export interface KeyValueItem {
  key: string;
  value: Child;
  /** Monospace value, e.g. URLs, hashes, ids. */
  mono?: boolean;
}

/** Description list laid out as a two-column grid (key left, value right; stacked on small screens). */
export function KeyValue(props: { items: KeyValueItem[]; class?: string }) {
  return (
    <dl class={`ui-kv${props.class ? ` ${props.class}` : ''}`}>
      {props.items.map((i) => (
        <div class="ui-kv-row">
          <dt>{i.key}</dt>
          {i.mono ? <dd class="mono">{i.value}</dd> : <dd>{i.value}</dd>}
        </div>
      ))}
    </dl>
  );
}
