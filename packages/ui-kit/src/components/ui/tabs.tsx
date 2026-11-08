/** @jsxImportSource hono/jsx */
import { Icon, type IconName } from '../../icons.tsx';

export interface TabItem {
  label: string;
  href: string;
  current?: boolean;
  icon?: IconName;
  /** Small count after the label, e.g. open approvals. */
  count?: number | string;
}

/**
 * Sub navigation between the pages of one area (e.g. a project's overview, build flow, data map). These are links
 * to separate pages, so it is a <nav> with a list and `aria-current="page"`, not an ARIA tablist.
 */
export function TabNav(props: { label: string; items: TabItem[]; variant?: 'underline' | 'pill' }) {
  return (
    <nav class={`ui-tabs ui-tabs-${props.variant ?? 'underline'}`} aria-label={props.label}>
      <ul>
        {props.items.map((t) => (
          <li>
            <a class="ui-tab" href={t.href} {...(t.current ? { 'aria-current': 'page' } : {})}>
              {t.icon ? <Icon name={t.icon} /> : ''}
              <span>{t.label}</span>
              {t.count !== undefined ? (
                <>
                  {' '}
                  <span class="ui-tab-count">{String(t.count)}</span>
                </>
              ) : (
                ''
              )}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
