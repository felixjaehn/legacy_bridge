/** @jsxImportSource hono/jsx */
/**
 * Public landing page at "/" for visitors who are not signed in. A flat, monochrome page (fixed navigation,
 * announcement label, flat headline, primary call to action, product preview, no gradients) built from the ui-kit
 * marketing components. The template's CDN screenshots are replaced by a static HTML preview of the product rendered
 * on the server: the CSP allows images only from our own origin, and a self-hosted product makes no external requests.
 * Everything shown in the preview is invented demo data.
 */
import {
  Badge,
  BrandLink,
  ButtonLink,
  CodeBlock,
  FeatureGrid,
  Hero,
  Icon,
  SiteNav,
  Steps,
} from '@legacy-bridge/ui-kit';

const BRAND = { name: 'Legacy Bridge', href: '/' };
const PROMISE_START = 'Any legacy interface. One command.';
const PROMISE_END = 'Every call on the record.';

/** Lines of the invented audit log shown in the preview (hash prefixes only, as on the real auditor view). */
const PREVIEW_LINES = [
  { seq: 41, kind: 'intent', who: 'alice via Kiro', what: 'allow · clerks-write', hash: '3f9c2a1b7e04' },
  { seq: 42, kind: 'approval', who: 'bob', what: 'approved, four eyes', hash: '9a7e51c0d2b8' },
  { seq: 43, kind: 'outcome', who: 'payroll', what: 'done · document PR-0042', hash: 'c51d08e9a3f6' },
];

/**
 * Miniature of the signed-in product, built from the same classes as the real screens and shown in audit mode inside
 * the dark page. Decorative: hidden from assistive technology, described in one sentence next to it instead.
 */
function ProductPreview() {
  return (
    <>
      <p class="visually-hidden">
        Product preview: an approval card for a bank account change in a payroll system, the new IBAN shown only as the
        placeholder [[IBAN_20c2]], waiting for a second person, next to three hash-chained audit log lines.
      </p>
      <div class="landing-preview" data-mode="audit" aria-hidden="true">
        <div class="lp-sidebar">
          <span class="lp-brand">
            <span class="ui-brand-mark">
              <Icon name="shield-check" size={14} />
            </span>
            Legacy Bridge
          </span>
          <span class="lp-nav-heading">Workspace</span>
          <span class="lp-nav">
            <Icon name="folder-kanban" size={14} /> Projects
          </span>
          <span class="lp-nav lp-nav-current">
            <Icon name="user-check" size={14} /> Approvals <span class="lp-count">2</span>
          </span>
          <span class="lp-nav">
            <Icon name="sparkles" size={14} /> Assistant
          </span>
          <span class="lp-nav-heading">Oversight</span>
          <span class="lp-nav">
            <Icon name="scroll-text" size={14} /> Audit log
          </span>
        </div>
        <div class="lp-main">
          <div class="lp-card">
            <div class="lp-card-head">
              <span class="lp-eyebrow">Review change</span>
              <span class="lp-title">payroll_change_bank_account on Payroll</span>
              <span class="badge-row">
                <span class="ui-badge ui-badge-warn ui-status">
                  <span class="ui-badge-dot" aria-hidden="true"></span>
                  pending
                </span>
                <span class="ui-badge ui-badge-neutral">0 of 1 approvals</span>
              </span>
            </div>
            <div class="lp-rows">
              <span class="lp-key">Employee id</span>
              <span class="lp-value">10000001</span>
              <span class="lp-key">New IBAN</span>
              <span class="lp-value">
                <code>[[IBAN_20c2]]</code> <span class="ui-badge ui-badge-info">masked</span>
              </span>
              <span class="lp-key">Account holder</span>
              <span class="lp-value">
                <code>[[NAME_7f3a]]</code> <span class="ui-badge ui-badge-info">masked</span>
              </span>
              <span class="lp-key">Payee check</span>
              <span class="lp-value">
                <span class="ui-badge ui-badge-ok ui-status">
                  <span class="ui-badge-dot" aria-hidden="true"></span>
                  match
                </span>
              </span>
            </div>
            <div class="lp-decision">
              <span class="lp-note">
                <Icon name="users" size={14} /> Requested by alice. A different person must decide.
              </span>
              <span class="lp-buttons">
                <span class="ui-button ui-button-approve ui-button-sm">Approve</span>
                <span class="ui-button ui-button-reject ui-button-sm">Reject</span>
              </span>
            </div>
          </div>
          <div class="lp-card lp-log">
            <div class="lp-card-head lp-log-head">
              <span class="lp-title">Audit log</span>
              <span class="ui-badge ui-badge-ok">
                <Icon name="shield-check" size={12} />
                Chain intact
              </span>
            </div>
            {PREVIEW_LINES.map((l) => (
              <div class="lp-line">
                <span class="lp-seq">#{l.seq}</span>
                <span class="lp-kind">{l.kind}</span>
                <span class="lp-who">{l.who}</span>
                <span class="lp-what">{l.what}</span>
                <code class="lp-hash">{l.hash}…</code>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

/** What one audit log entry records, from the audit rules. */
const ENTRY_FIELDS = [
  { key: 'Who', value: 'principal as a pseudonym, the agent client and model' },
  { key: 'What', value: 'tool, system and the hash of the interface description' },
  { key: 'Why', value: "the agent's stated intent, kept as untrusted data" },
  { key: 'Decision', value: 'the Cedar policy that allowed or denied the call' },
  { key: 'Approval', value: 'who approved, when, and the dry-run result' },
  { key: 'Result', value: 'status, document number and response hash' },
];

const VERIFY_SAMPLE = `$ bridge verify
✔ Audit log intact: 43 entries, head c51d08e9a3f6…, 1 anchor(s) valid

# one line of a copy changed by hand
$ BRIDGE_HOME=./copy bridge verify
✖ Audit log BROKEN at entry 2 (line 2): hash does not match entry content (modified)`;

export function LandingPage(props: { console: boolean }) {
  const start = props.console ? '/login?next=%2Fprojects%2Fnew' : '/login';
  return (
    <html lang="en" data-mode="dark">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta
          name="description"
          content="Legacy Bridge turns OData, SOAP, RFC/BAPI and COBOL interface descriptions into guarded, audited MCP servers."
        />
        <title>Legacy Bridge · Any legacy interface. One command. Every call on the record.</title>
        <link rel="stylesheet" href="/assets/app.css" />
      </head>
      <body class="landing-body">
        <a class="ui-skip" href="#content">
          Skip to content
        </a>
        <SiteNav
          brand={BRAND}
          links={[
            { label: 'How it works', href: '#how' },
            { label: 'Security', href: '#security' },
            { label: 'Audit log', href: '#audit' },
            { label: 'Open source', href: '#open-source' },
          ]}
          signIn={{ label: 'Sign in', href: '/login' }}
          cta={{ label: 'Start building', href: start }}
        />
        <main id="content" class="landing" tabindex={-1}>
          <Hero
            announcement={{
              label: 'Open source, Apache-2.0, runs on your own servers',
              href: '#how',
              linkLabel: 'How it works',
            }}
            title={PROMISE_START}
            titleAccent={PROMISE_END}
            text={
              <>
                Turn OData <code>$metadata</code>, SOAP WSDL, RFC/BAPI signatures and COBOL copybooks into a guarded MCP
                server. Reads pass, every write waits for a second person, and personal data reaches the model only as
                placeholders.
              </>
            }
            cta={{ label: 'Start building', href: start }}
            secondary={{ label: 'See the audit log', href: '#audit' }}
            preview={<ProductPreview />}
          />

          <Steps
            id="how"
            title="How it works"
            intro="From an interface description to the first audited tool call, without writing an adapter by hand."
            items={[
              {
                title: 'Drop a description',
                text: 'Upload an OData $metadata file, a WSDL, an RFC/BAPI signature or a COBOL copybook. The generator turns it into typed MCP tools.',
                meta: 'bridge generate legacy/inforecord.edmx',
              },
              {
                title: 'Review and confirm',
                text: 'Every operation stays critical until a person confirms read, write or critical, and which fields hold personal data.',
                meta: 'unconfirmed means critical',
              },
              {
                title: 'Host a guarded endpoint',
                text: 'Start the endpoint, issue a personal token and connect any MCP client. The stopwatch stops at the first audited call.',
                meta: '/mcp/<project>',
              },
            ]}
          />

          <FeatureGrid
            id="security"
            title="Guarded by default"
            intro="The agent never talks to the legacy system directly. Every call passes the same checks, in the same order."
            items={[
              {
                icon: 'shield-check',
                title: 'Gatekeeper with Cedar',
                text: 'Default deny. An agent may only do what a Cedar policy explicitly permits, per tool and per group.',
              },
              {
                icon: 'user-check',
                title: 'Four-eyes approval',
                text: 'Every write waits for a different person, who sees the concrete parameters and the dry-run result.',
              },
              {
                icon: 'eye-off',
                title: 'PII Guard',
                text: 'IBANs, names and salaries reach the model as session-bound placeholders like [[IBAN_20c2]]. Reveals are recorded.',
              },
              {
                icon: 'scroll-text',
                title: 'Hash-chained audit log',
                text: 'Append-only, SHA-256 chained, with an Ed25519-signed daily anchor. A changed line is found and named.',
              },
              {
                icon: 'database',
                title: 'Data map',
                text: 'Which tool touches which data category, which fields are sensitive and which policy may show them in clear.',
              },
              {
                icon: 'ban',
                title: 'Kill switch',
                text: 'Block one tool, or all writes at once, while reads keep working. One command, effective immediately.',
              },
            ]}
          />

          <section class="ui-section landing-audit" id="audit" aria-labelledby="audit-title">
            <div class="landing-split">
              <div>
                <Badge tone="accent" icon="scroll-text">
                  Audit log
                </Badge>
                <h2 class="ui-section-title landing-left" id="audit-title">
                  Every call on the record
                </h2>
                <p class="ui-section-intro landing-left">
                  Two entries per action: the intent before the call and the outcome after it. Personal data is not in
                  the chain at all: it holds placeholders and keyed fingerprints, and the clear values sit encrypted
                  next to it, one key per person, so erasure keeps the chain verifiable.
                </p>
                <dl class="landing-fields">
                  {ENTRY_FIELDS.map((f) => (
                    <div>
                      <dt>{f.key}</dt>
                      <dd>{f.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <CodeBlock code={VERIFY_SAMPLE} label="Terminal" />
            </div>
          </section>

          <section class="ui-section landing-open" id="open-source" aria-labelledby="open-source-title">
            <div class="landing-cta">
              <h2 class="ui-section-title" id="open-source-title">
                Open source, on your own servers
              </h2>
              <p class="ui-section-intro">
                Apache-2.0. The bridge runs next to your systems and makes no calls to any cloud service. It brings no
                model or agent of its own: any MCP client can use it.
              </p>
              <div class="ui-hero-actions">
                <ButtonLink href={start} variant="primary" size="lg" iconRight="arrow-right">
                  Start building
                </ButtonLink>
                <ButtonLink href="/login" variant="outline" size="lg">
                  Sign in
                </ButtonLink>
              </div>
            </div>
          </section>
        </main>
        <footer class="landing-footer">
          <div class="landing-footer-inner">
            <BrandLink brand={BRAND} />
            <a class="landing-footer-link" href="/design-system">
              Design system
            </a>
            <p>
              Works with SAP systems; not affiliated with SAP SE. Every name, number and IBAN shown here is invented
              demo data.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
