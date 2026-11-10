/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import { StatusBadge } from './badge.tsx';
import { EmptyState } from './empty-state.tsx';

/** Audit event, field names after the WorkOS audit log schema (action, occurred_at, actor, targets, context). */
export interface ActivityEvent {
  id: string;
  action: string;
  /** ISO 8601 timestamp, used for <time datetime>. */
  occurredAt: string;
  /** Human-readable time, e.g. "10:00 UTC" (default: occurredAt). */
  occurredAtText?: string;
  actor: { type: string; id: string; name?: string };
  targets: Array<{ type: string; id: string; name?: string }>;
  /**
   * `location` names the system or host the event ran on (for example "MCP runtime"). Never put a person's IP address
   * here: the audit rules allow pseudonyms only, and the feed prints this value next to the actor.
   */
  context?: { location?: string; userAgent?: string };
  /** Result word, shown as a StatusBadge (approved, blocked, ...). */
  status?: string;
}

/**
 * Event list for dashboards and the auditor view: who did what to which target, when, from where, with which result.
 * All event fields are untrusted data and are rendered as escaped text only.
 */
export function ActivityFeed(props: { label: string; events: ActivityEvent[]; empty?: Child }) {
  if (!props.events.length)
    return (
      <>
        {props.empty ?? (
          <EmptyState icon="scroll-text" title="No activity yet" text="Events appear after the first call." />
        )}
      </>
    );
  return (
    <ol class="ui-activity" aria-label={props.label}>
      {props.events.map((e) => (
        <li class="ui-activity-item">
          <span class="ui-activity-marker" aria-hidden="true"></span>
          <div class="ui-activity-body">
            <p class="ui-activity-line">
              <span class="ui-activity-actor">{e.actor.name ?? e.actor.id}</span>{' '}
              <code class="ui-activity-action">{e.action}</code>
              {e.targets.length ? (
                <>
                  {' on '}
                  <span class="ui-activity-targets">
                    {e.targets.map((t, i) => (
                      <>
                        {i ? ', ' : ''}
                        <span class="ui-activity-target">{t.name ?? t.id}</span>
                      </>
                    ))}
                  </span>
                </>
              ) : (
                ''
              )}
            </p>
            <p class="ui-activity-meta">
              <time datetime={e.occurredAt}>{e.occurredAtText ?? e.occurredAt}</time>
              <span>{e.actor.type}</span>
              {e.context?.location ? <span>{e.context.location}</span> : ''}
            </p>
          </div>
          {e.status ? <StatusBadge status={e.status} /> : ''}
        </li>
      ))}
    </ol>
  );
}
