/** The tax questions the client answers themselves (sdlt-facts.ts), in their portal; shared with the preview the firm sees before sending. */
export const SDLT_QUESTIONS: Array<{ key: string; q: string }> = [
  { key: 'mainResidence', q: 'Will it be your only or main home?' },
  { key: 'anyEverOwned', q: 'Has any of you ever owned a home, or a share of one, anywhere in the world (including one you inherited)?' },
  { key: 'anyOwnsOther', q: 'At the end of the completion day, will any of you (or your husband, wife or civil partner) own another home, or a share of one, worth £40,000 or more, anywhere in the world?' },
  { key: 'replacing', q: 'Are you selling the home you live in now?' },
  { key: 'replacingFirst', q: 'If so, will that sale complete on or before the day you buy?' },
  { key: 'anyNonResident', q: 'Has any of you spent fewer than 183 days in the UK in the last 12 months?' },
];
export const CGT_QUESTIONS: Array<{ key: string; q: string }> = [
  { key: 'mainResidenceThroughout', q: 'Has it been your only or main home for the whole time you have owned it?' },
  { key: 'ukResident', q: 'Are you UK resident for tax?' },
];
