import type { Approval } from '@necro/gatekeeper';
import type { SourceDocument, SourceResolver } from '@necro/web';
import { MAIL_ID_RE, type MailStore } from './mails.ts';

/**
 * Lets the auditor view go from a document number back to the supplier mail: the approval evidence holds the mail id
 * and its SHA-256; the text comes from the mail store (never from the Book of the Dead, which holds no PII).
 */
export function mailSource(mails: MailStore): SourceResolver {
  return (a: Approval): SourceDocument | undefined => {
    const ref = a.evidence?.mail as { id?: unknown; sha256?: unknown } | undefined;
    if (typeof ref?.id !== 'string' || !MAIL_ID_RE.test(ref.id)) return undefined;
    const m = mails.get(ref.id);
    if (!m) return undefined;
    const intact = typeof ref.sha256 !== 'string' || ref.sha256 === m.sha256;
    return {
      kind: 'mail',
      id: m.id,
      title: `Supplier mail ${m.id}`,
      meta: [
        { label: 'Subject', value: m.subject },
        { label: 'From', value: m.from ?? 'unknown sender' },
        { label: 'Received at (UTC)', value: m.receivedAt },
        { label: 'SHA-256', value: m.sha256 },
        { label: 'Matches the hash in the approval', value: intact ? 'yes' : 'NO - the stored mail was changed' },
        ...m.checks.map((c) => ({ label: `Check ${c.label}`, value: `${c.status}: ${c.reason}` })),
      ],
      text: m.text,
    };
  };
}
