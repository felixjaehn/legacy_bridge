/** @jsxImportSource hono/jsx */
/**
 * Public landing page at "/" for visitors who are not signed in. Very dark and quiet: a full-bleed photo with the
 * promise, a short statement, three photo-led sections (Gatekeeper, Audit log, PII Guard), three numbered steps, the
 * template message and a plain footer. Photos come from our own origin (`/assets/images/...`, CSP `img-src 'self'`);
 * text over a photo sits on one flat scrim colour (see public-style.ts). No gradients, no glow, no blur. The page
 * names no app of its own: the two example apps are described by what they do, not by their names.
 */
import { ButtonLink } from '@legacy-bridge/ui-kit';
import type { Child } from 'hono/jsx';
import { imageAttrs, type ImageName } from './images.ts';

export const PROMISE = 'Any legacy interface. One command. Every call on the record.';

interface Feature {
  id: string;
  label: string;
  title: string;
  text: Child;
  photo: [ImageName, ImageName];
  alt: string;
}

const FEATURES: Feature[] = [
  {
    id: 'gatekeeper',
    label: 'Gatekeeper',
    title: 'No write without a second person.',
    text: 'Default deny with Cedar policies. Every write waits for a different person, who sees the concrete parameters and the dry-run result.',
    photo: ['vault-1200.jpg', 'vault-720.jpg'],
    alt: 'A heavy steel vault door, slightly open, set in a concrete wall.',
  },
  {
    id: 'audit',
    label: 'Audit log',
    title: 'Two entries for every call, chained by hash.',
    text: (
      <>
        The intent before the call, the outcome after it, SHA-256 chained with a signed daily anchor.{' '}
        <code>bridge verify</code> names the first changed line.
      </>
    ),
    photo: ['archive-1200.jpg', 'archive-720.jpg'],
    alt: 'Dim archive shelves with old cloth-bound ledgers and stacks of paper.',
  },
  {
    id: 'privacy',
    label: 'PII Guard',
    title: 'The model sees placeholders. People decide.',
    text: (
      <>
        IBANs, names and other personal values reach the model only as placeholders like <code>[[IBAN_20c2]]</code>.
        Revealing one takes a policy and leaves a record.
      </>
    ),
    photo: ['review-1200.jpg', 'review-720.jpg'],
    alt: 'A person seen from behind at an old control desk, reading a sheet of paper.',
  },
];

const STEPS = [
  {
    title: 'Drop a description',
    text: (
      <>
        OData <code>$metadata</code>, a WSDL, an RFC/BAPI signature or a COBOL copybook becomes typed MCP tools.
      </>
    ),
  },
  { title: 'Confirm what it does', text: 'Every operation stays critical until a person confirms read or write.' },
  { title: 'Connect any MCP client', text: 'Start the endpoint and make the first audited tool call.' },
];

const PHOTO_SIZES = '(min-width: 64rem) 55vw, 100vw';

export function LandingPage(props: { console: boolean; demo?: boolean; publicDemo?: boolean; notice?: string }) {
  const start = props.publicDemo ? '/demo' : props.console ? '/login?next=%2Fprojects%2Fnew' : '/login';
  return (
    <html lang="en" data-mode="dark">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta
          name="description"
          content="Legacy Bridge turns OData, SOAP, RFC/BAPI and COBOL interface descriptions into guarded, audited MCP servers."
        />
        <title>Legacy Bridge · {PROMISE}</title>
        <link rel="stylesheet" href="/assets/app.css" />
      </head>
      <body class="public-body">
        <a class="ui-skip" href="#content">
          Skip to content
        </a>
        {props.notice ? (
          <div class="public-demo-banner" role="note">
            <p>{props.notice}</p>
          </div>
        ) : (
          ''
        )}
        <div class="public-stage">
          <header class="public-nav">
            <div class="public-nav-inner">
              <a class="public-brand" href="/">
                Legacy Bridge
              </a>
              <nav aria-label="Site">
                <ul class="public-nav-links">
                  <li>
                    <a href="#how">How it works</a>
                  </li>
                  <li>
                    <a href="#apps">Apps</a>
                  </li>
                  {props.demo ? (
                    <li>
                      <a href="/demo">Demo</a>
                    </li>
                  ) : (
                    ''
                  )}
                  {props.publicDemo ? (
                    ''
                  ) : (
                    <li>
                      <a href="/login">Sign in</a>
                    </li>
                  )}
                </ul>
              </nav>
            </div>
          </header>
          <main id="content" class="public" tabindex={-1}>
            <section class="public-hero" aria-labelledby="hero-title">
              <div class="public-photo">
                <img
                  {...imageAttrs('hero-1600.jpg', 'hero-960.jpg')}
                  sizes="100vw"
                  alt="A dark aisle between rows of mainframe cabinets at night."
                  fetchpriority="high"
                />
              </div>
              <div class="public-hero-inner">
                <h1 class="public-hero-title" id="hero-title">
                  {PROMISE}
                </h1>
                <p class="public-hero-text">
                  Legacy Bridge turns an interface description into a guarded, audited MCP server.
                </p>
                <div class="public-actions">
                  {props.demo ? (
                    <ButtonLink href="/demo" variant="primary" size="lg">
                      Try the demo
                    </ButtonLink>
                  ) : (
                    ''
                  )}
                  {props.publicDemo ? (
                    ''
                  ) : (
                    <ButtonLink href="/login" variant={props.demo ? 'outline' : 'primary'} size="lg">
                      Sign in
                    </ButtonLink>
                  )}
                  <ButtonLink href="#apps" variant="outline" size="lg">
                    Build your own app
                  </ButtonLink>
                </div>
              </div>
            </section>

            <section class="public-statement-section" aria-labelledby="statement">
              <h2 class="public-statement" id="statement">
                Old systems still run the business. Agents may use them, with a person in the loop and a record of every
                call.
              </h2>
            </section>

            {FEATURES.map((f, i) => (
              <section
                class={i % 2 ? 'public-feature public-feature-flip' : 'public-feature'}
                id={f.id}
                aria-labelledby={`${f.id}-title`}
              >
                <div class="public-feature-photo">
                  <img {...imageAttrs(...f.photo)} sizes={PHOTO_SIZES} alt={f.alt} loading="lazy" decoding="async" />
                </div>
                <div class="public-feature-body">
                  <p class="public-label">{f.label}</p>
                  <h2 class="public-title" id={`${f.id}-title`}>
                    {f.title}
                  </h2>
                  <p class="public-text">{f.text}</p>
                </div>
              </section>
            ))}

            <section class="public-section" id="how" aria-labelledby="how-title">
              <p class="public-label">How it works</p>
              <h2 class="public-title" id="how-title">
                From a description to the first audited call.
              </h2>
              <ol class="public-steps">
                {STEPS.map((s, i) => (
                  <li class="public-step">
                    <span class="public-step-number" aria-hidden="true">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <h3 class="public-step-title">{s.title}</h3>
                    <p class="public-step-text">{s.text}</p>
                  </li>
                ))}
              </ol>
            </section>

            <section class="public-section" id="apps" aria-labelledby="apps-title">
              <p class="public-label">Template</p>
              <h2 class="public-title" id="apps-title">
                One template, very different apps.
              </h2>
              <p class="public-text">
                Gatekeeper, Audit log, PII Guard and Data map are the template. Apps use only its public package APIs.
              </p>
              <dl class="public-apps">
                <div>
                  <dt>Purchasing</dt>
                  <dd>Price validities and scales over OData; orders through a BAPI test run, approval and commit.</dd>
                </div>
                <div>
                  <dt>Pay data</dt>
                  <dd>
                    Bank and pay changes in a COBOL copybook, checked by a SOAP verification of the payment receiver.
                  </dd>
                </div>
              </dl>
              <div class="public-actions">
                <code class="public-command">bridge new app</code>
                <ButtonLink href={start} variant="primary" size="lg">
                  Start building
                </ButtonLink>
              </div>
            </section>
          </main>
        </div>
        <footer class="public-footer">
          <div class="public-footer-inner">
            <a class="public-brand" href="/">
              Legacy Bridge
            </a>
            <p class="public-footer-kiroween" aria-label="Kiroween 2026 Skeleton Crew entry">
              {/* Kiroween 2026 — Skeleton Crew. Subtle accent only; product names unchanged. */}
              🦴 We bring COBOL and SAP back from the dead – safely.
            </p>
            <p>
              Open source under Apache-2.0. Works with SAP systems; not affiliated with SAP SE. Every name and number
              shown is invented demo data.
              {props.publicDemo ? (
                <>
                  {' '}
                  <a href="https://quietdayventures.com/" rel="noopener noreferrer">
                    Imprint
                  </a>
                  {' · '}
                  <a href="https://quietdayventures.com/privacy/" rel="noopener noreferrer">
                    Privacy
                  </a>
                </>
              ) : (
                <>
                  {' '}
                  <a href="/design-system">Design system</a>
                </>
              )}
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
