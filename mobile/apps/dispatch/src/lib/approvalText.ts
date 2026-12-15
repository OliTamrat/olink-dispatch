import type { TFunction } from 'i18next';
import type { ApprovalItem } from '../types';

/**
 * People never read the system's own notes (ADR-0020). `action_summary` is
 * written for the audit log ("[SECURITY] New broker domain…", "Intent:
 * info_request — requires your review.", "Subject: …"); this turns it into
 * flags and plain notes, and drops the lines that repeat what the card
 * already shows.
 */
export interface ApprovalFlag { kind: 'new_broker' | 'security'; text: string }

export function readSummary(item: Pick<ApprovalItem, 'action_summary'>, t: TFunction): { flags: ApprovalFlag[]; notes: string[] } {
  const flags: ApprovalFlag[] = [];
  const notes: string[] = [];
  for (const raw of (item.action_summary ?? '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (/^Intent:/i.test(line) || /^Subject:/i.test(line) || /^Auto-draft for intent=/i.test(line)) continue;
    const sec = line.match(/^\[SECURITY\]\s*(.*)$/i);
    if (sec) {
      // The fraud card shows these warnings one by one, with its own buttons.
      if (/^Possible fraud:/i.test(sec[1])) continue;
      const domain = sec[1].match(/New broker domain \(([^)]+)\)/i);
      flags.push(domain
        ? { kind: 'new_broker', text: t('inbox.flagNewBroker', 'First email from this address ({{domain}}). Check who it is before you send.', { domain: domain[1] }) }
        : { kind: 'security', text: t('inbox.flagCheck', 'Check this sender before you send.') });
      continue;
    }
    notes.push(line);
  }
  return { flags, notes };
}

const INTENT_KEYS: Record<string, [string, string]> = {
  load_offer: ['inbox.intent.load_offer', 'Load offer'],
  rate_confirmation: ['inbox.intent.rate_confirmation', 'Rate confirmation'],
  info_request: ['inbox.intent.info_request', 'Info request'],
  check_call: ['inbox.intent.check_call', 'Check call'],
  document_request: ['inbox.intent.document_request', 'Document request'],
};

/** "Load offer", never "load_offer"; unknown or noise intents read as "Email". */
export function intentLabel(intent: string | null | undefined, t: TFunction): string {
  const k = intent ? INTENT_KEYS[intent] : undefined;
  return k ? t(k[0], k[1]) : t('inbox.intent.email', 'Email');
}

/** "Fwd: FW: Re: POWER ONLY…" → "Power only…": drop reply prefixes and shouting. */
export function cleanSubject(subject: string | null | undefined, t: TFunction): string {
  let s = (subject ?? '').replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, '').trim();
  if (!s) return t('inbox.noSubject', '(no subject)');
  const letters = s.replace(/[^A-Za-z]/g, '');
  if (letters.length > 6 && letters === letters.toUpperCase()) {
    s = s.toLowerCase().replace(/(^|[.!?]\s+)([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
    // State codes come after a comma ("Newport News, VA"); a bare "in" or
    // "or" is a word, so only that position is restored. Then freight acronyms.
    s = s.replace(/,\s*([a-z]{2})\b/g, (m) => m.toUpperCase())
      .replace(/\b(ltl|ftl|bol|pod|eta|usa)\b/g, (m) => m.toUpperCase());
  }
  return s;
}

/** The person, not the mailbox: "brandon.r@acme.com" → "brandon.r". */
export function senderName(email: string | null | undefined): string {
  return (email ?? '').split('@')[0] || '';
}
