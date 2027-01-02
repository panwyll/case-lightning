/**
 * The papers that come back in the second half of a case (a K16, an OS1 result, a signed deed, a redemption statement, an
 * SDLT5): what each is, and the step it answers (docs/spec/case-systems.md "Papers"). They arrive in the firm's case
 * system folder (InfoTrack inside InTouch puts them there), by email or by upload, and every one is handled the same way:
 * named, its order recorded if nobody had, and its step put on the Tasks list with the form filled in from it. A paper
 * never records its step: a person checks the form and does.
 */
import type { MatterState, SignedDocument } from './types';
import { profileOf } from './transactions';

export const PAPERS = ['OS1', 'K16', 'SDLT5', 'DRAFT_TRANSFER', 'SIGNED_TRANSFER', 'MORTGAGE_DEED', 'SIGNED_MORTGAGE_DEED', 'SIGNED_CONTRACT', 'SIGNED_DEED_OF_TRUST', 'REDEMPTION_STATEMENT', 'COMPLETION_STATEMENT', 'TA13', 'DISCHARGE', 'INSURANCE', 'SIGNED_TERMS', 'LENDER_CONSENT', 'NEW_REGISTER'] as const;
export type Paper = (typeof PAPERS)[number];

/** What a person reads it as. */
export const PAPER_LABEL: Record<Paper, string> = {
  OS1: 'a priority search result (OS1)', K16: 'a bankruptcy search result (K16)', SDLT5: 'an SDLT certificate (SDLT5)', DRAFT_TRANSFER: 'a transfer (TR1)', SIGNED_TRANSFER: 'a signed transfer (TR1)', MORTGAGE_DEED: 'a mortgage deed', SIGNED_MORTGAGE_DEED: 'a signed mortgage deed',
  SIGNED_CONTRACT: 'a signed contract', SIGNED_DEED_OF_TRUST: 'a signed declaration of trust', REDEMPTION_STATEMENT: 'a redemption statement', COMPLETION_STATEMENT: 'a completion statement', TA13: 'completion information (TA13)', DISCHARGE: 'a discharge (DS1)', INSURANCE: 'a buildings insurance schedule',
  SIGNED_TERMS: 'signed terms of engagement', LENDER_CONSENT: "the lender's consent", NEW_REGISTER: 'the new register',
};
/** The type it is filed under: what its form looks for (completion.ts documentRoles). */
export const PAPER_TYPE: Record<Paper, string> = {
  OS1: 'OS1', K16: 'K16', SDLT5: 'SDLT5', DRAFT_TRANSFER: 'TR1', SIGNED_TRANSFER: 'TRANSFER_DEED', MORTGAGE_DEED: 'MORTGAGE_DEED', SIGNED_MORTGAGE_DEED: 'MORTGAGE_DEED', SIGNED_CONTRACT: 'SIGNED_CONTRACT', SIGNED_DEED_OF_TRUST: 'DEED_OF_TRUST', REDEMPTION_STATEMENT: 'REDEMPTION_STATEMENT',
  COMPLETION_STATEMENT: 'COMPLETION_STATEMENT', TA13: 'TA13', DISCHARGE: 'DS1', INSURANCE: 'INSURANCE', SIGNED_TERMS: 'CLIENT_CARE', LENDER_CONSENT: 'LENDER_CONSENT', NEW_REGISTER: 'OFFICIAL_COPY',
};

/** What a file's own name (and its folder in the case system) says it is, where that is plain. Null leaves it to the reader. */
export function paperNamed(fileName: string | null | undefined, folder?: string | null): Paper | null {
  const n = `${fileName ?? ''} ${folder && !/^client[\s_]?upload$/i.test(folder) ? folder : ''}`.replace(/[_\-.]+/g, ' ').toLowerCase();
  const signed = /\b(signed|executed|completed|dated|engross\w*)\b/.test(n) && !/\b(unsigned|to sign|for signature|to be signed)\b/.test(n);
  // An application form or a request is not the result.
  const asked = /\b(application|request|order form|receipt|invoice|guidance|guide|blank|template)\b/.test(n);
  if (/\bos ?[12]\b|\bk15\b|\b(official|priority) search\b|\bsearch with priority\b/.test(n)) return asked ? null : 'OS1';
  if (/\bk16\b|\bbankruptcy( only)? search\b/.test(n)) return asked ? null : 'K16';
  if (/\bsdlt ?5\b|\b(sdlt|stamp duty|ltt) certificate\b/.test(n)) return 'SDLT5';
  if (/\b(e ?)?ds ?[13]\b/.test(n) && !asked) return 'DISCHARGE';
  if (/\bredemption (statement|figure)s?\b/.test(n) && !asked) return 'REDEMPTION_STATEMENT';
  if (/\bta ?13\b|\bcompletion information\b/.test(n)) return 'TA13';
  if (/\bcompletion statement\b/.test(n)) return 'COMPLETION_STATEMENT';
  if (/\b(mortgage|charge) deed\b/.test(n)) return signed ? 'SIGNED_MORTGAGE_DEED' : 'MORTGAGE_DEED';
  if (/\b(declaration|deed) of trust\b|\btrust deed\b/.test(n)) return signed ? 'SIGNED_DEED_OF_TRUST' : null;
  if (/\btr ?1\b|\btp ?1\b|\btransfer deed\b/.test(n)) return signed ? 'SIGNED_TRANSFER' : 'DRAFT_TRANSFER';
  if (signed && /\bcontract\b/.test(n) && !/\bpack\b/.test(n)) return 'SIGNED_CONTRACT';
  if (signed && /\b(client care|terms of (business|engagement)|engagement letter|retainer)\b/.test(n)) return 'SIGNED_TERMS';
  if (/\b(buildings?|home|house|property) insurance\b/.test(n) && !/\bindemnity\b/.test(n)) return 'INSURANCE';
  if (/\bcompletion of registration\b|\bregistration complete\w*\b|\bupdated (register|title)\b|\bnew register\b/.test(n)) return 'NEW_REGISTER';
  return null;
}

/** The deed a signed paper is, as the signing pack names it. */
const DEED: Partial<Record<Paper, SignedDocument>> = { SIGNED_CONTRACT: 'contract', SIGNED_TRANSFER: 'transfer', SIGNED_MORTGAGE_DEED: 'mortgage_deed', SIGNED_DEED_OF_TRUST: 'deed_of_trust' };

/**
 * What a paper does on this case: the deed our client has signed, the search it is the result of, and the step it answers
 * (case-system-steps.ts). Everything null: nothing is waiting for it, and it is filed.
 */
export function paperMeans(p: Paper, s: MatterState): { deed: SignedDocument | null; search: 'os1' | 'k16' | null; step: string | null } {
  const side = profileOf(s.transactionType).side;
  const deed = DEED[p] ?? null;
  const signedFor: Record<SignedDocument, string | null | undefined> = { contract: s.readiness.signedContractHeldAt, transfer: s.deeds.transferDeedAt, mortgage_deed: s.deeds.mortgageDeedAt, deed_of_trust: s.deeds.deedOfTrustAt } as never;
  // The dated transfer after completion is the seller's, not our client's to sign.
  const ours = !!deed && !(deed === 'transfer' && side === 'buyer' && !!s.completion.confirmedAt) && !signedFor[deed] && !s.signing.received?.[deed];
  const pre = s.preCompletion;
  const STEP: Record<Paper, string | null> = {
    OS1: 'priority_result', K16: 'bankruptcy_result', SDLT5: 'sdlt', DRAFT_TRANSFER: 'transfer_approved', SIGNED_TRANSFER: side === 'buyer' && s.completion.confirmedAt ? 'transfer_received' : null,
    MORTGAGE_DEED: 'mortgage_deed', SIGNED_MORTGAGE_DEED: null, SIGNED_CONTRACT: null, SIGNED_DEED_OF_TRUST: null, REDEMPTION_STATEMENT: 'redemption_figure', COMPLETION_STATEMENT: null, TA13: side === 'seller' ? 'completion_information_sent' : 'completion_information',
    DISCHARGE: 'discharge', INSURANCE: 'insurance', SIGNED_TERMS: 'client_care', LENDER_CONSENT: 'lender_consent', NEW_REGISTER: 'registration_done',
  };
  return {
    deed: ours ? deed : null,
    search: p === 'OS1' && !pre.ordered?.os1 && !pre.prioritySearchAt ? 'os1' : p === 'K16' && !pre.ordered?.k16 && !pre.bankruptcySearchAt ? 'k16' : null,
    step: STEP[p],
  };
}
