/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';

/** Shared, server-rendered components. All interactive parts are native elements, so they work with the keyboard. */

export type ButtonVariant = 'default' | 'approve' | 'reject' | 'link';

export function Button(props: {
  variant?: ButtonVariant;
  type?: 'submit' | 'button' | 'reset';
  name?: string;
  value?: string;
  id?: string;
  children?: Child;
}) {
  const v = props.variant ?? 'default';
  return (
    <button
      class={`ui-button ui-button-${v}`}
      type={props.type ?? 'submit'}
      {...(props.name ? { name: props.name } : {})}
      {...(props.value ? { value: props.value } : {})}
      {...(props.id ? { id: props.id } : {})}
    >
      {props.children}
    </button>
  );
}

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

export type Tone = 'neutral' | 'ok' | 'warn' | 'bad';

export function Badge(props: { tone?: Tone; children?: Child }) {
  return <span class={`ui-badge ui-badge-${props.tone ?? 'neutral'}`}>{props.children}</span>;
}

/** Data table with a caption and column headers (`scope="col"`). Pass rows as children. */
export function Table(props: { caption: string; columns: string[]; id?: string; class?: string; children?: Child }) {
  return (
    <table class={`ui-table${props.class ? ` ${props.class}` : ''}`} {...(props.id ? { id: props.id } : {})}>
      <caption>{props.caption}</caption>
      <thead>
        <tr>
          {props.columns.map((c) => (
            <th scope="col">{c}</th>
          ))}
        </tr>
      </thead>
      <tbody>{props.children}</tbody>
    </table>
  );
}

/** Labelled form field. The label is always visible and tied to the control with `for`/`id`. */
export function Field(props: {
  id: string;
  label: string;
  name: string;
  value?: string;
  hint?: string;
  multiline?: boolean;
  required?: boolean;
  maxlength?: number;
  inputmode?: 'decimal' | 'numeric' | 'text';
  data?: Record<string, string>;
}) {
  const hintId = props.hint ? `${props.id}-hint` : undefined;
  const common = {
    id: props.id,
    name: props.name,
    ...(hintId ? { 'aria-describedby': hintId } : {}),
    ...(props.required ? { required: true } : {}),
    ...(props.maxlength ? { maxlength: props.maxlength } : {}),
    ...Object.fromEntries(Object.entries(props.data ?? {}).map(([k, v]) => [`data-${k}`, v])),
  };
  return (
    <div class="ui-field">
      <label for={props.id}>{props.label}</label>
      {props.multiline ? (
        <textarea rows={3} {...common}>
          {props.value ?? ''}
        </textarea>
      ) : (
        <input
          type="text"
          value={props.value ?? ''}
          {...(props.inputmode ? { inputmode: props.inputmode } : {})}
          autocomplete="off"
          {...common}
        />
      )}
      {hintId ? (
        <span class="hint" id={hintId}>
          {props.hint}
        </span>
      ) : (
        ''
      )}
    </div>
  );
}
