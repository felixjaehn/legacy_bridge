/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import { Icon, type IconName } from '../../icons.tsx';

export interface NavItem {
  label: string;
  href: string;
  icon?: IconName;
  current?: boolean;
  /** Small count after the label, e.g. open approvals. */
  badge?: number | string;
}

export interface NavSection {
  /** Small heading above the group; omit for the first, unlabelled group. */
  label?: string;
  items: NavItem[];
}

export interface Brand {
  name: string;
  href: string;
  /** Short line under the name in the sidebar. */
  tagline?: string;
}

export interface ShellUser {
  name: string;
  role: string;
  /** Usually a POST form with the CSRF token and a sign-out button. */
  signOut?: Child;
}

/** Brand mark plus product name. Used by the app shell and the landing page navigation. */
export function BrandLink(props: { brand: Brand }) {
  return (
    <a class="ui-brand" href={props.brand.href}>
      <span class="ui-brand-mark" aria-hidden="true">
        <Icon name="shield-check" size={18} />
      </span>
      <span class="ui-brand-text">
        <span class="ui-brand-name">{props.brand.name}</span>
        {props.brand.tagline ? <span class="ui-brand-tagline">{props.brand.tagline}</span> : ''}
      </span>
    </a>
  );
}

function NavLinks(props: { sections: NavSection[] }) {
  return (
    <>
      {props.sections.map((s) => (
        <div class="ui-nav-section">
          {s.label ? <p class="ui-nav-heading">{s.label}</p> : ''}
          <ul class="ui-nav-list">
            {s.items.map((i) => (
              <li>
                <a class="ui-nav-link" href={i.href} {...(i.current ? { 'aria-current': 'page' } : {})}>
                  {i.icon ? <Icon name={i.icon} size={18} /> : ''}
                  <span class="ui-nav-label">{i.label}</span>
                  {i.badge !== undefined ? (
                    <>
                      {' '}
                      <span class="ui-nav-badge">{String(i.badge)}</span>
                    </>
                  ) : (
                    ''
                  )}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

function UserCard(props: { user: ShellUser }) {
  return (
    <div class="ui-user">
      <span class="ui-avatar" aria-hidden="true">
        {initials(props.user.name)}
      </span>
      <span class="ui-user-text">
        <span class="ui-user-name">{props.user.name}</span>
        <span class="ui-user-role">{props.user.role}</span>
      </span>
      {props.user.signOut ? <div class="ui-user-action">{props.user.signOut}</div> : ''}
    </div>
  );
}

/**
 * Application frame in the apollo.io style: a skip link, a left sidebar (brand, grouped navigation with icons and
 * `aria-current`, the signed-in user with role and sign-out), a top bar (page context, search, actions) and
 * `main#content`. Below 64rem the sidebar is replaced by a <details> menu in the top bar, so it works without
 * JavaScript.
 */
export function AppShell(props: {
  brand: Brand;
  nav: NavSection[];
  user?: ShellUser;
  /** Left part of the top bar, e.g. the current area or a breadcrumb. */
  context?: Child;
  search?: Child;
  actions?: Child;
  footer?: Child;
  children?: Child;
}) {
  return (
    <div class="ui-app">
      <a class="ui-skip" href="#content">
        Skip to content
      </a>
      <aside class="ui-sidebar" aria-label="Sidebar">
        <BrandLink brand={props.brand} />
        <nav class="ui-nav" aria-label="Main">
          <NavLinks sections={props.nav} />
        </nav>
        {props.user ? <UserCard user={props.user} /> : ''}
      </aside>
      <div class="ui-main-col">
        <header class="ui-topbar">
          <details class="ui-mobile-menu">
            <summary class="ui-button ui-button-ghost ui-button-sm">
              <Icon name="menu" class="ui-icon-closed" />
              <Icon name="x" class="ui-icon-open" />
              <span>Menu</span>
            </summary>
            <div class="ui-mobile-panel">
              <nav class="ui-nav" aria-label="Main menu">
                <NavLinks sections={props.nav} />
              </nav>
              {props.user ? <UserCard user={props.user} /> : ''}
            </div>
          </details>
          <div class="ui-topbar-brand">
            <BrandLink brand={props.brand} />
          </div>
          {props.context ? <div class="ui-topbar-context">{props.context}</div> : ''}
          <div class="ui-topbar-end">
            {props.search ? <div class="ui-topbar-search">{props.search}</div> : ''}
            {props.actions ? <div class="ui-topbar-actions">{props.actions}</div> : ''}
          </div>
        </header>
        <main id="content" class="ui-content" tabindex={-1}>
          {props.children}
        </main>
        {props.footer ? <footer class="ui-footer">{props.footer}</footer> : ''}
      </div>
    </div>
  );
}
