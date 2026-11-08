/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import { Icon, type IconName } from '../../icons.tsx';
import { BrandLink, type Brand } from './app-shell.tsx';
import { ButtonLink } from './button.tsx';

/**
 * Landing page building blocks, ported from the dark SaaS template: a fixed, blurred top bar, an announcement pill,
 * a gradient headline, a gradient call to action and a product preview. The template's React state for the mobile
 * menu is a native <details> element here, and the CDN screenshots are replaced by a preview slot that the page
 * fills with real markup (no remote images under the CSP).
 */

export interface LinkSpec {
  label: string;
  href: string;
}

export function SiteNav(props: { brand: Brand; links: LinkSpec[]; signIn?: LinkSpec; cta?: LinkSpec }) {
  const links = (
    <ul class="ui-sitenav-list">
      {props.links.map((l) => (
        <li>
          <a href={l.href}>{l.label}</a>
        </li>
      ))}
    </ul>
  );
  return (
    <header class="ui-sitenav">
      <div class="ui-sitenav-inner">
        <BrandLink brand={props.brand} />
        <nav class="ui-sitenav-links" aria-label="Site">
          {links}
        </nav>
        <div class="ui-sitenav-actions">
          {props.signIn ? (
            <ButtonLink href={props.signIn.href} variant="ghost" size="sm">
              {props.signIn.label}
            </ButtonLink>
          ) : (
            ''
          )}
          {props.cta ? (
            <ButtonLink href={props.cta.href} variant="primary" size="sm">
              {props.cta.label}
            </ButtonLink>
          ) : (
            ''
          )}
        </div>
        <details class="ui-sitenav-mobile">
          <summary class="ui-button ui-button-ghost ui-button-sm">
            <Icon name="menu" class="ui-icon-closed" />
            <Icon name="x" class="ui-icon-open" />
            <span>Menu</span>
          </summary>
          <div class="ui-sitenav-panel">
            <nav aria-label="Site menu">{links}</nav>
            <div class="ui-sitenav-panel-actions">
              {props.signIn ? (
                <ButtonLink href={props.signIn.href} variant="outline">
                  {props.signIn.label}
                </ButtonLink>
              ) : (
                ''
              )}
              {props.cta ? (
                <ButtonLink href={props.cta.href} variant="primary">
                  {props.cta.label}
                </ButtonLink>
              ) : (
                ''
              )}
            </div>
          </div>
        </details>
      </div>
    </header>
  );
}

export function Hero(props: {
  title: Child;
  /** Second line of the headline, drawn with the gradient text effect. */
  titleAccent?: Child;
  text?: Child;
  announcement?: { label: string; href: string; linkLabel?: string };
  cta?: LinkSpec;
  secondary?: LinkSpec;
  /** Product preview, e.g. a miniature of the console built from real components. */
  preview?: Child;
  id?: string;
}) {
  const id = props.id ?? 'hero';
  return (
    <section class="ui-hero" aria-labelledby={`${id}-title`}>
      <div class="ui-hero-glow" aria-hidden="true"></div>
      <div class="ui-hero-inner">
        {props.announcement ? (
          <p class="ui-hero-announce">
            <a class="ui-pill" href={props.announcement.href}>
              <Icon name="sparkles" size={14} />
              <span>{props.announcement.label}</span>
              {props.announcement.linkLabel ? (
                <span class="ui-pill-link">
                  {props.announcement.linkLabel}
                  <Icon name="arrow-right" size={14} />
                </span>
              ) : (
                ''
              )}
            </a>
          </p>
        ) : (
          ''
        )}
        <h1 class="ui-hero-title" id={`${id}-title`}>
          <span class="ui-hero-line">{props.title}</span>{' '}
          {props.titleAccent ? <span class="ui-gradient-text">{props.titleAccent}</span> : ''}
        </h1>
        {props.text ? <p class="ui-hero-text">{props.text}</p> : ''}
        {props.cta || props.secondary ? (
          <div class="ui-hero-actions">
            {props.cta ? (
              <ButtonLink href={props.cta.href} variant="gradient" size="lg" iconRight="arrow-right">
                {props.cta.label}
              </ButtonLink>
            ) : (
              ''
            )}
            {props.secondary ? (
              <ButtonLink href={props.secondary.href} variant="outline" size="lg">
                {props.secondary.label}
              </ButtonLink>
            ) : (
              ''
            )}
          </div>
        ) : (
          ''
        )}
        {props.preview ? (
          <div class="ui-hero-preview">
            <div class="ui-hero-preview-bar" aria-hidden="true">
              <span></span>
              <span></span>
              <span></span>
            </div>
            <div class="ui-hero-preview-body">{props.preview}</div>
          </div>
        ) : (
          ''
        )}
      </div>
    </section>
  );
}

function SectionHead(props: { id: string; title?: string; intro?: Child }) {
  if (!props.title && !props.intro) return <></>;
  return (
    <div class="ui-section-head">
      {props.title ? (
        <h2 class="ui-section-title" id={`${props.id}-title`}>
          {props.title}
        </h2>
      ) : (
        ''
      )}
      {props.intro ? <p class="ui-section-intro">{props.intro}</p> : ''}
    </div>
  );
}

export function FeatureGrid(props: {
  title?: string;
  intro?: Child;
  items: Array<{ icon: IconName; title: string; text: Child }>;
  id?: string;
}) {
  const id = props.id ?? 'features';
  return (
    <section class="ui-section" id={id} {...(props.title ? { 'aria-labelledby': `${id}-title` } : {})}>
      <SectionHead id={id} title={props.title} intro={props.intro} />
      <ul class="ui-features">
        {props.items.map((f) => (
          <li class="ui-feature">
            <span class="ui-feature-icon">
              <Icon name={f.icon} size={20} />
            </span>
            <h3 class="ui-feature-title">{f.title}</h3>
            <p class="ui-feature-text">{f.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Steps(props: {
  title?: string;
  intro?: Child;
  items: Array<{ title: string; text: Child; meta?: Child }>;
  id?: string;
}) {
  const id = props.id ?? 'steps';
  return (
    <section class="ui-section" id={id} {...(props.title ? { 'aria-labelledby': `${id}-title` } : {})}>
      <SectionHead id={id} title={props.title} intro={props.intro} />
      <ol class="ui-steps">
        {props.items.map((s, i) => (
          <li class="ui-step">
            <span class="ui-step-number" aria-hidden="true">
              {String(i + 1)}
            </span>
            <h3 class="ui-step-title">{s.title}</h3>
            <p class="ui-step-text">{s.text}</p>
            {s.meta ? <p class="ui-step-meta">{s.meta}</p> : ''}
          </li>
        ))}
      </ol>
    </section>
  );
}
