/** The tax questions the client answers themselves (sdlt-facts.ts), in their portal; shared with the preview the firm sees before sending. */
export const SDLT_QUESTIONS: Array<{ key: string; q: string }> = [
  { key: 'mainResidence', q: 'Will it be your only or main home?' },
  { key: 'anyEverOwned', q: 'Has any of you ever owned a home, or a share of one, anywhere in the world (including one you inherited)?' },
  { key: 'anyOwnsOther', q: 'At the end of the completion day, will any of you (or your husband, wife or civil partner) own another home, or a share of one, worth £40,000 or more, anywhere in the world?' },
  { key: 'inheritedShare', q: 'If so, is that only a share you inherited in the last three years, with you (and your husband, wife or civil partner) owning half or less of it between you?' },
  { key: 'soldMainHome', q: 'If so, has each person who will own another home (or their husband, wife or civil partner) sold or given away their main home in the last three years, kept no share of it, and not bought another main home since?' },
  { key: 'replacing', q: 'Are you selling the home you live in now?' },
  { key: 'replacingFirst', q: 'If so, will that sale complete on or before the day you buy?' },
  { key: 'anyNonResident', q: 'Has any of you spent fewer than 183 days in the UK in the last 12 months?' },
  { key: 'nonResidentCouple', q: 'If so, is each of them buying with a husband, wife or civil partner they live with, who did spend 183 days or more in the UK?' },
  { key: 'wales', q: 'Is the property in Wales?' },
];
/** What to ask on this case: Wales only when the address and the title do not already say. */
export const sdltQuestions = (walesKnown: boolean) => (walesKnown ? SDLT_QUESTIONS.filter((q) => q.key !== 'wales') : SDLT_QUESTIONS);
export const CGT_QUESTIONS: Array<{ key: string; q: string }> = [
  { key: 'mainResidenceThroughout', q: 'Has it been your only or main home for the whole time you have owned it?' },
  { key: 'ukResident', q: 'Are you UK resident for tax?' },
];

/** For the return itself: HMRC asks for the first buyer's National Insurance number and date of birth. Left blank, we ask for them later. */
export const SDLT_IDENTITY: Array<{ key: 'name' | 'niNumber' | 'born'; q: string; type: 'text' | 'date' }> = [
  { key: 'name', q: "One buyer's full name", type: 'text' },
  { key: 'niNumber', q: 'Their National Insurance number', type: 'text' },
  { key: 'born', q: 'Their date of birth', type: 'date' },
];
/** HMRC's format, never one of its temporary TN numbers. */
export const isNiNumber = (v: string): boolean => /^(?!TN|BG|GB|KN|NK|NT|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]\d{6}[A-D]$/.test(v.replace(/\s/g, '').toUpperCase());
/** Why the identity answers cannot go: all three or none, and a number in the right form. */
export function identityProblem(x: Partial<Record<'name' | 'niNumber' | 'born', string>>): string | null {
  const given = SDLT_IDENTITY.filter((q) => x[q.key]?.trim()).length;
  if (!given) return null;
  if (given < SDLT_IDENTITY.length) return 'Enter the name, National Insurance number and date of birth, or leave all three blank.';
  return isNiNumber(x.niNumber!) ? null : 'Check the National Insurance number. It is two letters, six numbers and a letter.';
}
