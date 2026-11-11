/** @jsxImportSource hono/jsx */
import { Icon } from '../../icons.tsx';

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

/** A group of checkboxes shown as a wrap of bordered chips. Each chip is a <label> around its checkbox and text. */
export function CheckboxGroup(props: {
  legend: string;
  name: string;
  options: Array<{ value: string; label: string; checked?: boolean }>;
  hint?: string;
}) {
  return (
    <fieldset class="ui-chips">
      <legend>{props.legend}</legend>
      {props.hint ? <p class="hint">{props.hint}</p> : ''}
      <div class="ui-chips-list">
        {props.options.map((o) => (
          <label class="ui-chip">
            <input type="checkbox" name={props.name} value={o.value} {...(o.checked ? { checked: true } : {})} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** GET search form for the top bar. The label is visually hidden but stays the input's accessible name. */
export function SearchField(props: { action: string; name: string; label: string; value?: string; id?: string }) {
  const id = props.id ?? `search-${props.name}`;
  return (
    <form class="ui-search" method="get" action={props.action} role="search">
      <label class="visually-hidden" for={id}>
        {props.label}
      </label>
      <Icon name="search" />
      <input type="search" id={id} name={props.name} value={props.value ?? ''} placeholder={props.label} />
    </form>
  );
}
