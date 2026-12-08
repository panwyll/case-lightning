/**
 * How one approved message goes, as the person chose on its task (DecisionPanel: Attach, Open In Outlook): files from
 * the case attached to it, and whether it goes as a draft in the fee earner's Outlook for them to finish and send there
 * instead of being sent. Set by the engine around the one send (service.ts perform) and read where the email is made
 * (comms/adapters.ts mailbox, client-comms.ts deliver), so the engine's own record of the send is unchanged.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export interface SendHow {
  tenantId: string;
  /** Case documents to attach, by id. */
  attach: string[];
  /** As a draft in Outlook, not sent. */
  outlook: boolean;
}

const store = new AsyncLocalStorage<SendHow>();

export const sendHow = (): SendHow | undefined => store.getStore();

export function withSendHow<T>(how: SendHow, fn: () => Promise<T>): Promise<T> {
  return store.run(how, fn);
}

/** What a task's approval asked for, on the action's detail (as edited, or carried on a note's message). */
export function sendHowOf(detail: Record<string, unknown>): { attach: string[]; outlook: boolean } | null {
  const e = (detail.edited ?? null) as { attach?: unknown; outlook?: unknown } | null;
  const h = (detail.sendHow ?? null) as { attach?: unknown; outlook?: unknown } | null;
  const attach = [...new Set([...(Array.isArray(e?.attach) ? e.attach : []), ...(Array.isArray(h?.attach) ? h.attach : [])].filter((x): x is string => typeof x === 'string'))];
  const outlook = e?.outlook === true || h?.outlook === true;
  return attach.length || outlook ? { attach, outlook } : null;
}
