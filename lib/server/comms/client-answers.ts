/**
 * What CONVEYi answers itself when a client writes on WhatsApp, and how (docs/whatsapp.md, "Answered at once").
 *
 * Six questions only, each answered from what the client's own portal already shows them, in fixed words:
 *   - their portal link,
 *   - when we chase next (who we are waiting on, and when the next chaser goes),
 *   - where things are (the stage, what is done, who has what),
 *   - how long things usually take (typical times, never a promised date),
 *   - what is waiting on them (their portal's To Do),
 *   - a file already sent to them (pointed to on their portal; nothing they have not been sent).
 *
 * Never legal advice. Anything asking what something means for them, whether to do something, about a document their
 * lawyer wrote, money, a problem or a complaint is not answered here: it goes to their fee earner as a task, as every
 * other message does. A message that mixes a plain question with one of those goes to the fee earner too.
 */
import type { ClientPortalView } from '../engine/client-portal';
import type { PortalDocument } from '../client-portal';

export type ClientIntent = 'status' | 'timing' | 'waiting_on_me' | 'files' | 'portal' | 'chasing';

/** Anything a person must answer: advice, meaning, money, documents' contents, problems, complaints. */
const FOR_A_PERSON: RegExp[] = [
  /\b(should (i|we)|shall (i|we)|do you (think|recommend|advise|suggest)|would you|what would you|is (it|this|that) (safe|wise|ok|okay|normal|fine|worth|a problem|bad|good)|are (we|you) sure)\b/i,
  /\b(advice|advise|recommend|opinion|explain|what does .{1,60} mean|what do .{1,40} mean|meaning of|means for (me|us)|understand)\b/i,
  /\b(can (i|we) (pull out|withdraw|negotiate|reduce|change|cancel|delay|still)|pull out|back out|walk away|renegotiat)/i,
  /\b(risk|risky|problem|issue|worried|worry|concern|dispute|complain|complaint|unhappy|disappointed|not happy|sue|liab|wrong|mistake|error|urgent|asap)\b/i,
  /\b(clause|condition|covenant|restriction|easement|indemnity|boundary|right of way|flood|subsidence|knotweed|damp|planning|building reg|enforcement|lease term|ground rent|service charge)\b/i,
  /£\s?\d|\b\d+\s?(k|grand|pounds?)\b|\bhow much\b|\b(price|deposit amount|fees?|costs?|refund|discount|stamp duty|sdlt|tax)\b/i,
  /\b(review|check|read|look (at|over)|go through|comment on|approve|sign off)\b.{0,40}\b(report|contract|transfer|tr1|lease|mortgage offer|offer|document|draft|replies|searches?|title)\b/i,
  /\b(report|contract|transfer|lease|draft|document)\b.{0,40}\b(say|says|said|mean|means|ok|okay|right|correct|wrong)\b/i,
  /\b(gift|source of funds|inheritance|crypto|bank details|account details|sort code|change of bank)\b/i,
];

const STATUS = /\b(any (news|update|updates|progress)|an update|update (me|please)|latest|where (are|do) (we|things)|how('?s| is| are) (it|things|everything|my|our) (going|progressing|coming along|looking)|what('?s| is) (happening|going on|the status|the latest)|status|progress|what stage|which stage|how far)\b/i;
const TIMING = /\b(how long|how soon|when (will|do|should|can|might|could)|when('?s| is) (it|that|the)|timescale|time ?frame|time ?line|eta|how many (days|weeks)|roughly when|expect(ed)? (to|it|back)|still waiting|taking (so )?long)\b/i;
const WAITING_ON_ME = /\b(what do (you|u) need( from (me|us))?|anything (you need|needed|outstanding|else) (from|for) (me|us)|do (you|u) need anything|what('?s| is) (outstanding|left) (for|from) (me|us)|waiting (on|for) (me|us)|what (else )?(should|do|can) (i|we) (do|send)|is there anything (i|we) (need|have) to do|to ?do list|my to ?dos?)\b/i;
const FILES = /\b(send|resend|re-send|forward|email|share|copy of|copies of|link (to|for)|where (is|are|can i find|do i find)|can i (have|get|see)|could (i|you) (have|get|send|see))\b.{0,50}\b(document|documents|file|files|copy|copies|report|contract|transfer|tr1|completion statement|statement|invoice|bill|letter|form|forms|paperwork|papers|pdf)\b/i;

const PORTAL = /\b(portal|log ?in|sign ?in|my (link|account)|the link|access code|login code)\b/i;
const CHASING = /\b(chase|chasing|chased|chaser|chasers|follow(ing)?[ -]?up|followed up|nudge|hurry (them|it) up|push (them|it))\b/i;

/** The one plain question a message asks, or null when it needs a person (or asks nothing CONVEYi answers). */
export function clientIntent(text: string): ClientIntent | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t || t.length > 400) return null; // a long message is never only a plain question
  if (FOR_A_PERSON.some((re) => re.test(t))) return null;
  // Asking for a file names the file: checked first, so "can you send the contract over, how long will it take" goes to files only when nothing else is asked.
  const hits: ClientIntent[] = [];
  if (PORTAL.test(t)) hits.push('portal');
  else if (FILES.test(t)) hits.push('files');
  if (CHASING.test(t)) hits.push('chasing');
  if (WAITING_ON_ME.test(t)) hits.push('waiting_on_me');
  if (TIMING.test(t)) hits.push('timing');
  if (STATUS.test(t)) hits.push('status');
  if (!hits.length) return null;
  // "When will you chase them" is about chasing, not how long things take.
  if (hits.length === 2 && hits.includes('chasing') && (hits.includes('timing') || hits.includes('status'))) return 'chasing';
  // "When will we exchange, where are we" is one ask (status with timings); files or to-dos with anything else is two, and a person answers.
  if (hits.length > 1 && !(hits.length === 2 && hits.includes('status') && hits.includes('timing'))) return null;
  return hits.includes('timing') ? 'timing' : hits[0];
}

export interface AnswerContext {
  view: ClientPortalView;
  firstName: string | null;
  feeEarner: string;
  portalUrl: string | null;
  /** What the client's portal lists as sent to them (and what they gave us). */
  documents: PortalDocument[];
  /** Why the case's own state should not be described by a machine now (an open issue, a payment hold), else null. */
  quietReason: string | null;
  /** What we are waiting on from others, and when the next chaser goes (ISO date; null when no more are due). */
  chasing?: Array<{ who: string; what: string; next: string | null; chasesSent: number }>;
  now?: Date;
}

const LONG = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' });
const day = (iso: string) => LONG.format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso));
/** A Title Case label inside a sentence: "Source Of Funds" → "source of funds"; ID, SDLT, TR1 stay as they are. */
const lower = (s: string) => s.split(/(\s+)/).map((w) => (/^[A-Z0-9&]{2,}$/.test(w) || /\d/.test(w) ? w : w.toLowerCase())).join('');

function portalLine(c: AnswerContext, what: string): string {
  return c.portalUrl ? `${what}: ${c.portalUrl}` : '';
}

/** What this number is: an automatic line about the case, never an invitation to ask the lawyer things here. */
const WHAT_I_DO = 'This is an automatic reply. Here I can tell you where your case is, what we need from you, and send your documents.';
function closing(_c: AnswerContext): string {
  return WHAT_I_DO;
}

const join = (...parts: Array<string | null | false | undefined>) => parts.filter(Boolean).join('\n\n');

/** The answer, in the firm's words from the client's portal; null when this needs a person after all. */
export function answerClient(intent: ClientIntent, c: AnswerContext): string | null {
  const v = c.view;
  const hello = `Hi ${c.firstName?.trim() || 'there'},`;
  if (v.closed) return null; // a finished case: a person says so

  if (intent === 'waiting_on_me') {
    if (!v.tasks.length) return join(hello, 'There is nothing waiting on you at the moment. We will let you know here as soon as we need anything.', portalLine(c, 'Your case is on your portal'), closing(c));
    const lines = v.tasks.slice(0, 6).map((t) => `• ${t.title}`);
    return join(hello, `${v.tasks.length === 1 ? 'There is one thing' : `There are ${v.tasks.length} things`} waiting on you:`, lines.join('\n'), portalLine(c, 'You can do each of them from your portal'), closing(c));
  }

  if (intent === 'portal') {
    if (!c.portalUrl) return null;
    return join(hello, `Here is your portal: ${c.portalUrl}`, 'It shows where your case is, what we need from you, and the documents we have sent you.', WHAT_I_DO);
  }

  if (intent === 'files') {
    const ours = c.documents.filter((d) => d.from === 'us');
    if (!ours.length || !c.portalUrl) return null; // nothing sent yet: they may want something new, which a person decides
    const names = ours.slice(0, 6).map((d) => `• ${d.name} (${day(d.at)})`);
    return join(hello, `Everything we have sent you is under Documents on your portal:`, names.join('\n'), portalLine(c, 'Open it here'), WHAT_I_DO);
  }

  // Where things are, and how long things take, describe the case: not while something a person should explain is open.
  if (c.quietReason) return null;
  const doing = v.progress.filter((p) => p.state === 'in_progress' || p.state === 'with_you');
  const withOthers = doing.filter((p) => p.withWho && !/^you$/i.test(p.withWho));
  const done = v.progress.filter((p) => p.state === 'done');

  if (intent === 'chasing') {
    const ch = (c.chasing ?? []).slice(0, 6);
    if (!ch.length) return join(hello, 'We are not waiting on anyone else at the moment, so there is nobody to chase.', closing(c));
    const lines = ch.map((x) => `• ${x.what}, from ${x.who}: ${x.next ? `we chase ${x.next <= new Date((c.now ?? new Date()).getTime()).toISOString().slice(0, 10) ? 'today' : `on ${day(x.next)}`}` : 'we are following it up'}${x.chasesSent ? ` (chased ${x.chasesSent === 1 ? 'once' : `${x.chasesSent} times`} so far)` : ''}`);
    return join(hello, 'What we are waiting on, and when we chase it:', lines.join('\n'), 'We keep chasing until it comes in, and will tell you here when it does.', closing(c));
  }

  if (intent === 'status') {
    const parts = [hello, `Your ${lower(v.transaction)} is at the ${lower(v.stageLabel)} stage.`];
    if (done.length) parts.push(`Done so far: ${done.map((p) => lower(p.label)).join(', ')}.`);
    if (withOthers.length) parts.push(`In hand now:\n${withOthers.slice(0, 6).map((p) => `• ${p.label}, with ${lower(p.withWho!)}${p.chased ? ' (we are chasing it)' : ''}`).join('\n')}`);
    if (v.tasks.length) parts.push(`${v.tasks.length === 1 ? 'One thing is' : `${v.tasks.length} things are`} waiting on you: ${v.tasks.slice(0, 3).map((t) => lower(t.title)).join('; ')}.`);
    if (v.dates.exchanged && v.dates.completion) parts.push(`Contracts are exchanged and completion is set for ${day(v.dates.completion)}.`);
    parts.push(portalLine(c, 'Everything is on your portal'), closing(c));
    return join(...parts);
  }

  // timing
  if (v.dates.exchanged && v.dates.completion) {
    return join(hello, `Contracts are exchanged, so the date is fixed: completion is on ${day(v.dates.completion)}.`, portalLine(c, 'Everything is on your portal'), closing(c));
  }
  if (!doing.length) return null;
  const lines = doing.slice(0, 6).map((p) => {
    const back = p.expected && !p.longerThanUsual ? `, so we expect it around ${day(p.expected)}` : p.longerThanUsual ? ', and it is taking longer than usual, so we are chasing it' : '';
    return `• ${p.label}: ${p.usually ? lower(p.usually) : 'in hand'}${back}`;
  });
  return join(
    hello,
    `Here is how long the parts in hand usually take:`,
    lines.join('\n'),
    `These are typical times, not promises: the dates for exchange and completion are agreed between everyone once all of this is done. We will tell you here as each part comes in.`,
    portalLine(c, 'You can follow each part on your portal'),
    closing(c)
  );
}

/**
 * The reply to anything the automatic line does not answer: what it is for, and that other questions go by email.
 * It never says a person will answer here, so the number does not become a second inbox for the lawyer.
 */
export function botOnlyReply(firstName: string | null, feeEarner: string): string {
  return `Hi ${firstName?.trim() || 'there'}, this is an automatic line for updates on your case. I can tell you where things are, what we need from you, how long things usually take, and send your documents. For anything else, please email ${feeEarner}.`;
}
