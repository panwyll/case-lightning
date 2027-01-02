/**
 * One letter of ours asks several numbered questions; the reply comes back as one document, often to more than one
 * letter at once and numbered its own way. Each question is matched to the reply that deals with it, so the review shows
 * what was answered, what was not, and what to ask again.
 */
import type { EnquiryAnswer, EnquiryReplyFacts, Flag } from './types';
import { enquiryAbout } from './proposal-words';

export interface AskedQuestion { n: number; text: string }

/** The questions in an enquiry as we sent it: its numbered lines, or the whole of it where it asks one thing. */
export function questionsIn(subject: string): AskedQuestion[] {
  const out: AskedQuestion[] = [];
  for (const line of subject.split('\n')) {
    const m = /^\s*(\d{1,3})[.)]\s+(.+)$/.exec(line);
    if (m) out.push({ n: Number(m[1]), text: m[2].trim() });
    else if (out.length && line.trim()) out[out.length - 1].text += ` ${line.trim()}`;
  }
  return out.length > 1 && new Set(out.map((q) => q.n)).size === out.length ? out : [{ n: 1, text: subject.trim() }];
}

/** What a question is about, for a heading. */
export const questionAbout = (text: string): string => {
  const t = (enquiryAbout(text) ?? text).replace(/\s+/g, ' ').trim().replace(/^(whether|that|if|there (is|are)|a copy of|copies of|details of|the)\s+/i, '').replace(/^(there (is|are)|a copy of|the)\s+/i, '');
  const cut = t.length <= 70 ? t : `${t.slice(0, 70).replace(/\s+\S*$/, '').replace(/[,;:.]+$/, '')}…`;
  return cut.replace(/^./, (c) => c.toUpperCase());
};

export interface ReadReply { question: number; status: EnquiryReplyFacts['status']; replyText: string; issues: Flag[]; confidence: number; locator: EnquiryReplyFacts['locator'] }

/**
 * The replies set against our questions. `share` is how much of the letter a document must deal with to be its reply:
 * with several letters open, one that touches a single question of another letter is not the answer to that letter.
 * Null when it is not a reply to this one.
 */
export function answersTo(questions: AskedQuestion[], replies: ReadReply[], share = 0): EnquiryAnswer[] | null {
  const answers = questions.map((q): EnquiryAnswer => {
    const rs = replies.filter((r) => r.question === q.n);
    if (!rs.length) return { n: q.n, question: q.text, status: 'none', reply: null };
    const best = rs.find((r) => r.status === 'answered') ?? rs.find((r) => r.status === 'partial') ?? rs[0];
    return { n: q.n, question: q.text, status: best.status, reply: [...new Set(rs.map((r) => r.replyText.trim()).filter(Boolean))].join(' ').slice(0, 600) || null, locator: best.locator };
  });
  const dealt = answers.filter((a) => a.status !== 'none').length;
  return dealt && dealt >= questions.length * share ? answers : null;
}

/** A question not fully answered is a point of its own. */
export const answerFlags = (answers: EnquiryAnswer[]): Flag[] =>
  answers.filter((a) => a.status !== 'answered').map((a) => ({
    code: `REPLY_QUESTION:${a.n}`, severity: 'medium',
    description: `${questionAbout(a.question)}: ${a.status === 'none' ? 'no reply' : a.status === 'refused' ? `the seller's solicitor has declined to answer${a.reply ? ` (“${a.reply}”)` : ''}` : `not fully answered${a.reply ? ` (“${a.reply}”)` : ''}`}`,
    locator: a.locator,
  }));
