/** @jsxImportSource hono/jsx */
import { Icon } from '../../icons.tsx';

/**
 * Code panel with an optional label. With `copy` a "Copy" button is rendered `hidden`: a page script served from
 * /assets may unhide it and copy the text of the element named in `data-copy`. Without JavaScript nothing breaks and
 * the code can be selected as usual.
 */
export function CodeBlock(props: { code: string; label?: string; id?: string; copy?: boolean }) {
  return (
    <figure class={`ui-code${props.label ? '' : ' ui-code-plain'}`}>
      {props.label ? <figcaption class="ui-code-label">{props.label}</figcaption> : ''}
      <pre>
        <code {...(props.id ? { id: props.id } : {})}>{props.code}</code>
      </pre>
      {props.copy && props.id ? (
        <button type="button" class="ui-button ui-button-ghost ui-button-sm ui-code-copy" data-copy={props.id} hidden>
          <Icon name="copy" />
          Copy
        </button>
      ) : (
        ''
      )}
    </figure>
  );
}
