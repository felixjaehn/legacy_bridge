/** @jsxImportSource hono/jsx */

export type Light = 'green' | 'amber' | 'red';

const LIGHT_WORD: Record<Light, string> = { green: 'green', amber: 'amber', red: 'red' };

/** A coloured dot plus the status word (colour alone never carries the meaning, WCAG 1.4.1). */
export function TrafficLight(props: { status: Light; label?: string }) {
  return (
    <span class={`ui-light ui-light-${props.status}`} data-light={props.status}>
      <span class="dot" aria-hidden="true"></span>
      <span class="word">{props.label ?? LIGHT_WORD[props.status]}</span>
    </span>
  );
}
