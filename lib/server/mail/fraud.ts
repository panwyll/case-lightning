import { bankDetailsIn } from '../engine/notes';

/** The words that make an email ask for money to go somewhere new. */
const BANK_CHANGE = /\b(chang(e|ed|ing)|new|updated?|different)\b[^.\n]{0,40}\b(bank|account)( details)?\b|\bchanged banks?\b|\bsend (the |my |our )?(money|funds|proceeds|deposit)\b[^.\n]{0,40}\b(new|this|following) account\b/i;

/**
 * Why an email in the filing queue may be a fraud attempt, or [] when nothing points that way: a sender that fails the
 * checks (mail/sender-check.ts) and any email asking for money to go to bank details it gives. The Email page puts such
 * an email behind a warning, with Ignore and Escalate To Fee Earner, before anything can file it.
 */
export function fraudSigns(row: { sender?: { verdict?: string; warnings?: string[] } | null; subject?: string | null; body_preview?: string | null }): string[] {
  const signs: string[] = row.sender?.verdict === 'suspicious' ? [...(row.sender.warnings ?? [])] : [];
  const text = `${row.subject ?? ''}\n${row.body_preview ?? ''}`;
  if (BANK_CHANGE.test(text) || bankDetailsIn(text)) signs.push('It asks for money to go to bank details given in an email: the classic way conveyancing money is stolen.');
  return signs;
}
