/** Papers that are ours or our client's alone: working notes and drafts, and the client's identity and money evidence. Kept out of file pickers, and refused on a letter to anyone else. */
export const OWN_PAPERS = new Set(['PROPOSAL', 'FILE_NOTE', 'ESCALATION_DOSSIER', 'DEADLINE_DOSSIER', 'BANK_DETAILS_NOTE', 'SANDBOX_EMAIL', 'EMAIL', 'REPORT_ON_TITLE', 'REPORT_ON_TITLE_DRAFT', 'COMPLETION_STATEMENT', 'SIGNING_PACK', 'CLIENT_UPDATE', 'SDLT_RETURN', 'AP1_APPLICATION', 'FINAL_BILL']);
const CLIENT_ONLY = new Set(['ID_CHECK', 'BANK_STATEMENT', 'BANK_LETTER', 'GIFT_LETTER', 'PROOF_OF_FUNDS', 'PROOF_OF_FUNDS_DECLARATION', 'SOURCE_OF_FUNDS', 'MORTGAGE_OFFER']);
const key = (t: string | null | undefined) => (t ?? '').toUpperCase();
export const ownPaper = (docType: string | null | undefined): boolean => OWN_PAPERS.has(key(docType));
export const notForOthers = (docType: string | null | undefined): boolean => ownPaper(docType) || CLIENT_ONLY.has(key(docType));
