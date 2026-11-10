/** @jsxImportSource hono/jsx */

/**
 * Time-range or view switch (24h / 7d / 30d / All time) as plain links, so it works without JavaScript and the
 * range is in the URL. Only the first item marked `current` gets aria-current="page".
 */
export function SegmentedControl(props: {
  label: string;
  items: Array<{ label: string; href: string; current?: boolean }>;
  class?: string;
}) {
  const current = props.items.findIndex((i) => i.current);
  return (
    <nav class={`ui-segmented${props.class ? ` ${props.class}` : ''}`} aria-label={props.label}>
      <ul class="ui-segmented-list">
        {props.items.map((item, i) => (
          <li>
            <a class="ui-segment" href={item.href} {...(i === current ? { 'aria-current': 'page' } : {})}>
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
