/** @jsxImportSource hono/jsx */
import { formatNumber } from '../../format.ts';

export interface FacetOption {
  label: string;
  value: string;
  /** Number of entries the option would show (live count, as in Profound activity logs). */
  count: number;
  href?: string;
  selected?: boolean;
}

function Count(props: { count: number; noun: string }) {
  return (
    <span class="ui-facet-count">
      {formatNumber(props.count)} <span class="visually-hidden">{props.noun}</span>
    </span>
  );
}

/**
 * Filter list with live counts. `links` (default): each option is a link that sets the filter in the URL, the active
 * one has aria-current. `checkboxes`: a fieldset of checkboxes for a GET form the caller wraps around it.
 */
export function FacetFilter(props: {
  title: string;
  items: FacetOption[];
  variant?: 'links' | 'checkboxes';
  /** Form field name for the checkbox variant (default "filter"). */
  name?: string;
  /** Word read after each count (default "entries"). */
  countNoun?: string;
}) {
  const noun = props.countNoun ?? 'entries';
  if (props.variant === 'checkboxes')
    return (
      <fieldset class="ui-facet">
        <legend class="ui-facet-title">{props.title}</legend>
        <ul class="ui-facet-list">
          {props.items.map((o) => (
            <li>
              <label class="ui-facet-option">
                <input
                  type="checkbox"
                  name={props.name ?? 'filter'}
                  value={o.value}
                  {...(o.selected ? { checked: true } : {})}
                />
                <span class="ui-facet-label">{o.label}</span> <Count count={o.count} noun={noun} />
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
    );
  return (
    <nav class="ui-facet" aria-label={`Filter by ${props.title}`}>
      <p class="ui-facet-title">{props.title}</p>
      <ul class="ui-facet-list">
        {props.items.map((o) => (
          <li>
            <a
              class="ui-facet-option"
              href={o.href ?? `?${encodeURIComponent(props.name ?? 'filter')}=${encodeURIComponent(o.value)}`}
              {...(o.selected ? { 'aria-current': 'true' } : {})}
            >
              <span class="ui-facet-label">{o.label}</span> <Count count={o.count} noun={noun} />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
