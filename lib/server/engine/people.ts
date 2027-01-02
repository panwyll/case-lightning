/**
 * People events (docs/eventualities/parties.md J4-J7; theme G).
 *
 * A client or the other side dies, loses capacity or becomes bankrupt; the firm's MLRO makes a suspicious
 * activity report; a sanctions screen matches. Each changes who can give instructions, sign and be paid, and
 * whether money may move at all. Pure: the consequences as issues (the machine raises them), and the holds the
 * machine enforces.
 */
import type { IssueGate, IssueKind, IssueSeverity } from './issues';
import { addWorkingDays, EW_CALENDAR } from './working-days';
import type { MatterState } from './types';

export type PartyEvent = 'died' | 'capacity_lost' | 'bankrupt' | 'instructing_for_client' | 'confidence' | 'refuses_to_sign' | 'capacity_doubt' | 'cdd_refused' | 'complaint' | 'withhold_from_lender' | 'gift_withdrawn' | 'uncontactable' | 'moving_firm' | 'ceasing_to_act' | 'donor_died' | 'gift_donor_died' | 'company_insolvent' | 'sanctions_designated' | 'contributions_changed' | 'fee_dispute' | 'third_party_payment' | 'cash_paid_in';
export interface Consequence { kind: IssueKind; title: string; detail: string; gate: IssueGate; severity: IssueSeverity; /** Whose steps it offers (issues.ts STEPS_BY_EVENT); none, the kind's own. */ event?: string }

/** What a person's death, loss of capacity or bankruptcy means for this case, before or after exchange. */
export function partyEventConsequences(s: MatterState, e: { event: PartyEvent; party: string; hasAttorney: boolean | null }, side: 'buyer' | 'seller' | 'owner'): Consequence[] {
  const exchanged = !!s.exchange.exchangedAt;
  const gate: IssueGate = exchanged ? 'completion' : 'exchange';
  const ours = (s.partyNames ?? []).some((n) => n.trim().toLowerCase() === e.party.trim().toLowerCase());
  const sole = ours && (s.partyNames ?? []).length <= 1;
  const borrower = ours && s.hasLender && (side === 'buyer' || side === 'owner');
  const out: Consequence[] = [];
  const ex = exchanged ? 'completion' as const : 'exchange' as const;
  const lender = (why: string) => { if (borrower) out.push({ kind: 'lender_approval', title: `Lender approval required: ${e.party} ${why}`, detail: `${e.party} is a borrower under the offer. Report to the lender now: most offers end on a borrower's death or bankruptcy, and a borrower who lacks capacity cannot sign the mortgage deed. Do not draw the advance until the lender confirms in writing.`, gate, severity: 'critical' }); };
  if (e.event === 'died') {
    // What follows is done, not described: the notices are drafted for approval (deathPlaybook) and the case closes or waits for the estate.
    const how = deathCase(s, e.party, side);
    if (how === 'other_side') out.push({ event: 'died_other', kind: 'probate_issue', title: `Death on the other side: ${e.party} (grant awaited)`, detail: exchanged ? "The contract binds the estate; the personal representatives complete once they have the grant. Ask the other side for the expected timing and agree a new date." : "Nothing can be signed on their side until the grant. Ask the other side for the expected timing; the client decides whether to wait.", gate, severity: 'critical' });
    else if (how === 'await_grant') out.push({ kind: 'probate_issue', title: `Grant awaited: estate of ${e.party}`, detail: "Send nothing to the client. When the grant is issued: inspect it, identify the personal representatives (ID and AML), record them as the clients, and agree the dates with the other side.", gate, severity: 'critical' });
    else if (how === 'survivor') out.push({ kind: 'client_change', title: `Death of joint client: ${e.party} (instructions of ${(s.partyNames ?? []).filter((n) => n.trim().toLowerCase() !== e.party.trim().toLowerCase()).join(' and ')} required)`, detail: side === 'seller' ? `Joint tenants (no Form A restriction, no severance): the survivor sells alone with the death certificate; the contract${exchanged ? ' binds the estate and the transfer is' : ' and transfer are'} redrawn with the survivor as seller. Tenants in common (a Form A restriction): the survivor appoints a second trustee to receive the money, or the personal representatives join after the grant (LPA 1925 s.27). Unregistered: the survivor's statutory declaration (Law of Property (Joint Tenants) Act 1964). Then record the clients now on the case.` : exchanged ? "The contract binds the estate with the surviving client. Take their instructions, then record the clients now on the case." : "Take the surviving client's instructions. If proceeding: record the clients now on the case (the funding, the lender and the SDLT are redone). If not: close the case.", gate, severity: 'critical' });
  } else if (e.event === 'capacity_lost') {
    if (e.hasAttorney) out.push({ event: ours ? 'capacity_lost' : 'capacity_other', kind: 'power_of_attorney_issue', title: `Loss of capacity: ${e.party} (attorney to instruct)`, detail: "Inspect the registered lasting power of attorney and check it covers property. Identify the attorney as a client; they sign in the donor's name. For a co-owner, the attorney can use the power only if the donor has a beneficial interest in the property (TDA 1999 s.1), and cannot sign as both trustees: with one other owner also acting through them, appoint another trustee.", gate, severity: 'critical' });
    else out.push({ event: ours ? 'capacity_lost' : 'capacity_other', kind: 'power_of_attorney_issue', title: `Loss of capacity: ${e.party} (no power of attorney)`, detail: `No one can give instructions or sign for ${e.party} until the Court of Protection appoints a deputy (usually months).${ours && !sole && side === 'seller' ? ' As a co-owner they are also a trustee of the land: a replacement trustee must be appointed (TDA 1999 s.20 direction, or the Court of Protection under s.36(9) Trustee Act 1925) before the sale can complete.' : ''} ${exchanged ? 'The contract binds: notify the other side at once and plan for a delayed completion.' : 'Do not exchange. Notify the other side and revise the dates, or abandon if the delay is unacceptable.'}`, gate, severity: 'critical' });
    lender('has lost capacity');
  } else if (e.event === 'instructing_for_client') {
    out.push({ event: 'instructing_for_client', kind: 'aml_kyc_problem', title: `Third-party instructions: ${e.party}`, detail: `Before acting on anything from ${e.party}, confirm instructions with the client by a call to the verified number or in writing. If the client wants ${e.party} to speak for them, obtain the client's written authority. Watch for pressure or undue influence.`, gate: ex, severity: 'warning' });
  } else if (e.event === 'confidence') {
    out.push({ kind: 'joint_client_conflict', title: `Confidential disclosure affecting joint client: ${e.party}`, detail: "Joint clients have no confidentiality from each other: tell them we cannot withhold it from the other client. If they do not agree to disclosure, there is a conflict and we may be unable to act for either (SRA Code 6.2, 6.3).", gate: ex, severity: 'critical' });
  } else if (e.event === 'refuses_to_sign') {
    out.push({ kind: 'joint_client_conflict', title: `Refusal to sign: ${e.party}`, detail: `Every legal owner must sign${exchanged ? ', and the contract binds them: the buyer may serve a notice to complete' : ''}. Establish the reason. Where a co-owner will not sell, a court order for sale may be needed (TLATA 1996 s.14). Consider whether we can still act for both.`, gate: ex, severity: 'critical' });
  } else if (e.event === 'capacity_doubt') {
    out.push({ event: 'capacity_doubt', kind: 'power_of_attorney_issue', title: `Capacity in doubt: ${e.party}`, detail: "See the client alone, record how they understood the transaction, and obtain medical evidence of capacity if there is doubt. Watch for a family member directing the sale (undue influence). Do not proceed until satisfied. If they lack capacity, instructions come from an attorney or a deputy.", gate: ex, severity: 'critical' });
  } else if (e.event === 'cdd_refused') {
    out.push({ kind: 'aml_kyc_problem', title: `Due diligence refused: ${e.party}`, detail: "We cannot proceed without customer due diligence (MLR 2017 reg 31). Stop work, do not receive or pay money, and consider with the MLRO whether a report is needed. Do not tell the client a report is being considered.", gate: ex, severity: 'critical' });
  } else if (e.event === 'complaint') {
    out.push({ kind: 'complaint', title: `Complaint from ${e.party}`, detail: "Acknowledge in writing now and follow the firm's complaints procedure. The full response is due within eight weeks and must name the Legal Ombudsman.", gate: 'none', severity: 'warning' });
  } else if (e.event === 'withhold_from_lender') {
    // On a sale the lender is only being repaid and is not our client: what matters is that nobody is misled.
    if (side === 'seller') out.push({ event: 'withhold_from_lender', kind: 'lender_approval', title: `Disclosure to lender refused: ${e.party} (existing lender)`, detail: "We do not act for the lender being repaid, so what the client tells us is confidential. We must not mislead the lender or the buyer: if it affects the amount owed, release of the charge or an answer we must give, the client agrees to disclosure or we cannot continue.", gate: ex, severity: 'critical' });
    else out.push({ event: 'withhold_from_lender', kind: 'lender_approval', title: `Disclosure to lender refused: ${e.party}`, detail: "We also act for the lender and must report anything affecting its security or the offer (Lenders' Handbook). If the client does not agree to disclosure, we must cease acting for the lender (and usually for the client on this purchase).", gate: ex, severity: 'critical' });
  } else if (e.event === 'gift_withdrawn') {
    out.push({ event: 'gift_lost', kind: 'completion_funds_shortfall', title: `Gift withdrawn: ${e.party}`, detail: `${exchanged ? 'The client is bound to complete: replacement money is needed now, or they face a notice to complete and loss of the deposit.' : 'Revise the funding before exchange.'} Any new source needs its own proof of funds. Tell the lender (the deposit reported to it has changed).`, gate: ex, severity: exchanged ? 'critical' : 'warning' });
  } else if (e.event === 'uncontactable') {
    out.push({ event: 'uncontactable', kind: 'transaction_at_risk', title: `Client uncontactable: ${e.party}`, detail: "Try every contact on file and the agent, and write to the address on file. Take no step that needs their instructions (exchange, signing, money) until they respond. Notify the other side if dates are at risk.", gate: ex, severity: 'warning' });
  } else if (e.event === 'moving_firm') {
    out.push({ event: 'moving_firm', kind: 'other', title: `Transfer to another firm: ${e.party}`, detail: "Obtain their written authority to transfer the file and the new firm's details, and settle the bill. Send the file and any money on account to the new firm. Notify the other side and the lender. Obtain release of any undertakings given, or have the new firm take them on.", gate: 'none', severity: 'warning' });
  } else if (e.event === 'ceasing_to_act') {
    out.push({ event: 'ceasing_to_act', kind: 'other', title: `Ceasing to act for ${e.party}`, detail: "Give the client reasonable written notice with the reason (in an AML matter, give no reason). Notify the other side and the lender, deal with money on account and undertakings, and keep the file.", gate: 'none', severity: 'warning' });
  } else if (e.event === 'donor_died') {
    out.push({ event: 'donor_died', kind: 'probate_issue', title: `Death of donor of power of attorney: ${e.party}`, detail: `The power ended on the death: the attorney may no longer sign or instruct. The personal representatives take over on the grant of probate or letters of administration. ${exchanged ? 'The contract binds the estate: notify the other side and set a new completion date around the grant.' : 'Do not exchange. Notify the other side and revise the dates.'}`, gate, severity: 'critical' });
  } else if (e.event === 'gift_donor_died') {
    out.push({ event: 'gift_lost', kind: 'completion_funds_shortfall', title: `Death of gift donor: ${e.party}`, detail: `A gift not yet paid is part of ${e.party}'s estate: only the personal representatives can pay it, after the grant. Ask the client how the money will be found, reopen the proof of funds for any new source, and tell the lender (the deposit reported to it has changed). A gift already paid may be relevant to inheritance tax (seven years), not to this purchase.`, gate: ex, severity: exchanged ? 'critical' : 'warning' });
  } else if (e.event === 'company_insolvent') {
    out.push({ event: ours ? 'insolvent_ours' : 'insolvent_other', kind: 'bankruptcy_insolvency', title: `Company in liquidation or struck off: ${e.party}`, detail: `Check Companies House now. In liquidation: only the liquidator can sell or complete (inspect their appointment; they give no warranties). Struck off: its property passes to the Crown as bona vacantia, and only the Crown (Bona Vacantia Division / the Duchies) can deal with it until the company is restored. ${exchanged ? 'Completion cannot proceed as planned: notify the client and the other side.' : 'Do not exchange.'}`, gate, severity: 'critical' });
  } else if (e.event === 'sanctions_designated') {
    out.push({ event: 'sanctions_designated', kind: 'aml_kyc_problem', title: `${SANCTIONS_PREFIX}: ${e.party} designated during the matter`, detail: "A designated person's funds and economic resources are frozen (SAMLA 2018). Stop at once: no money in or out, no exchange, no completion, no work that benefits them. Report to OFSI and take no further step without an OFSI licence. Do not tell the client a report is made.", gate, severity: 'critical' });
  } else if (e.event === 'fee_dispute') {
    out.push({ event: 'fee_dispute', kind: 'complaint', title: `Bill disputed: ${e.party}`, detail: "Fees may be taken from client money only after a bill has been sent and the client has agreed (or not objected) to the deduction. Hold back only the disputed amount and pay on the rest. Follow the complaints procedure (the client can ask the court to assess the bill, Solicitors Act 1974 s.70).", gate: 'none', severity: 'warning' });
  } else if (e.event === 'third_party_payment') {
    out.push({ event: 'third_party_payment', kind: 'aml_kyc_problem', title: `Third-party payment requested: ${e.party}`, detail: "Payments out are limited to the transaction (the seller, the lender, the agent's fee, SDLT, the registry). Paying a builder, a relative or anyone else is a banking service prohibited by the SRA Accounts Rules (rule 3.3): pay the balance to the client's own account. A request to pay a third party is also a money-laundering red flag.", gate: 'none', severity: 'warning' });
  } else if (e.event === 'cash_paid_in') {
    out.push({ event: 'cash_paid_in', kind: 'aml_kyc_problem', title: `Cash payment: ${e.party}`, detail: "The firm's policy is no cash into client account (above the small limit it sets). Refuse it. If already paid in, return it only to the person who paid it, after the MLRO has considered it. Ask where the cash came from and record the answer. Consider whether a report is needed (and do not tell the client about one).", gate: ex, severity: 'critical' });
  } else if (e.event === 'contributions_changed') {
    out.push({ kind: 'co_ownership_advice', title: `Buyers' contributions changed: ${e.party}`, detail: "Recalculate the shares and advise both buyers, separately if their interests differ. Joint tenants own equally whatever they paid; tenants in common hold the shares in a declaration of trust (fixed shares, by contribution, or a floating formula). Update the declaration of trust before exchange, and the proof of funds if a source changed.", gate: ex, severity: 'warning' });
  } else {
    out.push({ event: ours ? 'insolvent_ours' : 'insolvent_other', kind: 'bankruptcy_insolvency', title: `Bankruptcy: ${e.party}`, detail: ours ? (side === 'seller' ? ((s.parties ?? 1) > 1 ? "The legal title stays with the co-owners: only the bankrupt's share of the value vests in their trustee in bankruptcy. Both owners still sign the contract and transfer. The trustee agrees to the sale and is paid that share; the other owner keeps theirs." : "The property vests in the trustee in bankruptcy, who is now the seller: the trustee must consent and sign, and the proceeds go to the trustee. Money on account is frozen.") : "Property a bankrupt acquires vests in the trustee, and dispositions after the petition are void: do not exchange or complete without the trustee's position in writing. Money on account is frozen.") : (side === 'buyer' ? "Sole owner: the trustee in bankruptcy is now the seller. Check their appointment and that they can give vacant possession. Co-owner: both owners still sign the contract and the transfer, and the trustee must agree to the sale because the bankrupt's share of the money is theirs. Obtain that agreement in writing." : "The buyer's trustee may complete or disclaim the contract. Notify the client and await the trustee."), gate, severity: 'critical' });
    lender('is bankrupt');
  }
  return out;
}

/** Every client has died: nothing more is sent to them. */
export const clientMessagesStopped = (s: MatterState): string | null => {
  const names = s.partyNames ?? [];
  const dead = new Set((s.partyEvents ?? []).filter((p) => p.event === 'died').map((p) => p.party.trim().toLowerCase()));
  return names.length && names.every((n) => dead.has(n.trim().toLowerCase())) ? `${names.join(' and ')} ${names.length === 1 ? 'has' : 'have'} died. Messages to the client are stopped.` : null;
};

/** The notice period after a DAML request: seven working days (POCA 2002 s.335). */
export const damlNoticeEnds = (from: Date): string => addWorkingDays(from, 7, EW_CALENDAR).toISOString();
/** The moratorium after a refusal: 31 days (POCA 2002 s.335(6)). */
export const damlMoratoriumEnds = (from: Date): string => new Date(from.getTime() + 31 * 86_400_000).toISOString();

/** A consent request is pending, or refused and inside the moratorium: no money moves and nothing exchanges. */
export function amlHoldActive(s: MatterState, now: Date): boolean {
  const h = s.amlHold;
  if (!h) return false;
  if (h.status === 'granted') return false;
  if (h.status === 'awaiting') return now.getTime() < Date.parse(h.noticeEnds); // no reply in the notice period: consent is deemed
  return !!h.moratoriumEnds && now.getTime() < Date.parse(h.moratoriumEnds);
}

export const SANCTIONS_PREFIX = 'Sanctions match';
/** An uncleared sanctions match: a hard stop on money, exchange and completion that no gate change releases. */
export const sanctionsHold = (s: MatterState): boolean => Object.values(s.issues).some((i) => i.kind === 'aml_kyc_problem' && i.title.startsWith(SANCTIONS_PREFIX) && (i.status === 'open' || i.status === 'negotiating'));

// ── What happens next, not only what it means (a death: the people told, tactfully; the case closed or handed on) ──

export type PlaybookParty = 'seller_solicitor' | 'estate_agent' | 'lender' | 'client' | 'family';
export interface PlaybookMessage { key: string; to: PlaybookParty; subject: string; body: string }

/** Whose death it is and what follows, from the case (deathPlaybook and due.ts read the same). */
export function deathCase(s: MatterState, party: string, side: 'buyer' | 'seller' | 'owner'): 'close' | 'await_grant' | 'survivor' | 'other_side' {
  const names = (s.partyNames ?? []).map((n) => n.trim().toLowerCase());
  const ours = names.includes(party.trim().toLowerCase());
  // A remortgage has no other side: whoever has died is the client, however the name was typed.
  if (!ours && !(side === 'owner' && s.transactionType === 'remortgage')) return 'other_side';
  if (names.length > 1) return 'survivor';
  return side === 'buyer' && !s.exchange.exchangedAt ? 'close' : 'await_grant';
}

/**
 * The letters a death calls for, worded with care (each is a draft a person approves before it goes). A sole client buying
 * before exchange: the purchase ends, the other side, the agent and the lender are told, and a letter of condolence goes
 * to the family with what happens to the money we hold. Otherwise the transaction carries on through the personal
 * representatives (or the surviving client), and everyone is told what that means for the timetable.
 */
export function deathPlaybook(s: MatterState, party: string, side: 'buyer' | 'seller' | 'owner', property: string): PlaybookMessage[] {
  const how = deathCase(s, party, side);
  const exchanged = !!s.exchange.exchangedAt;
  const remo = s.transactionType === 'remortgage';
  const deal = side === 'seller' ? 'sale' : remo ? 'remortgage' : side === 'owner' ? 'transaction' : 'purchase';
  const out: PlaybookMessage[] = [];
  const subject = `${property}: ${how === 'other_side' ? `the death of ${party}` : `our client, ${party}`}`;
  if (how === 'other_side') {
    out.push({ key: 'client', to: 'client', subject: `${property}: death of ${party}`, body: `We are sorry to inform you that ${party} has died. ${exchanged ? `The contract remains binding on the estate. Completion will be delayed, as the personal representatives cannot sign until the grant of probate (or letters of administration) is issued. We will agree a new date with the other side and report to you.` : `Nothing can be signed on their side until the personal representatives have the grant of probate (or letters of administration), which usually takes some months. We are asking the other side's solicitor for the expected timing and will then take your instructions on whether to wait.`}` });
    return out;
  }
  if (how === 'close') {
    out.push({ key: 'seller_solicitor', to: 'seller_solicitor', subject, body: `We are sorry to inform you that our client, ${party}, has died. The purchase of ${property} will not proceed and we are closing our file. Please inform your client.` });
    out.push({ key: 'estate_agent', to: 'estate_agent', subject, body: `We are sorry to inform you that our client, ${party}, has died. The purchase of ${property} will not proceed. We have informed the seller's solicitor.` });
    if (s.hasLender) out.push({ key: 'lender', to: 'lender', subject, body: `Your applicant, ${party}, has died. The purchase of ${property} will not proceed and the mortgage offer is no longer required. Please close your file. We hold none of your funds.` });
    out.push({ key: 'family', to: 'family', subject: `${party}`, body: `We were sorry to learn of ${party}'s death and send our condolences to you and the family.\n\nThe purchase of ${property} will not proceed. We have informed the seller's solicitor and are closing our file. You do not need to take any action. ${s.deposit.received || Object.keys(s.money?.received ?? {}).length ? `We hold money on account for ${party}, which now belongs to their estate. We will return it to the personal representatives on receipt of the grant of probate (or letters of administration).` : 'We hold no money for them.'}\n\nIf you have any questions, please telephone us.` });
    return out;
  }
  if (how === 'survivor') {
    const left = (s.partyNames ?? []).filter((n) => n.trim().toLowerCase() !== party.trim().toLowerCase());
    if (!remo) out.push({ key: 'seller_solicitor', to: 'seller_solicitor', subject, body: `We are sorry to inform you that our client, ${party}, has died. ${exchanged ? `The contract binds their estate with ${left.join(' and ')}. We will write to you about completion, which may need to be postponed.` : `We are taking ${left.join(' and ')}'s instructions on whether to proceed and will write to you once we have them.`}` });
    if (s.hasLender && side !== 'seller') out.push({ key: 'lender', to: 'lender', subject, body: `One of your borrowers, ${party}, has died. Please confirm whether the offer can stand in the sole name of ${left.join(' and ')}, or what you require. We will not draw down funds until we hear from you.` });
    out.push({ key: 'family', to: 'family', subject: `${party}`, body: `We were sorry to learn of ${party}'s death and send our condolences.\n\nWe will need instructions from ${left.join(' and ')} on whether to proceed with the ${deal} of ${property}. Please contact us when you are ready and we will explain what each option involves.` });
    return out;
  }
  // A sole client remortgaging: nobody is left to borrow, so the new loan ends. The mortgage being repaid is the estate's.
  if (remo) {
    if (s.hasLender) out.push({ key: 'lender', to: 'lender', subject, body: `Your applicant, ${party}, has died. The remortgage of ${property} will not proceed. Please do not release any funds, and confirm whether you require anything from us to close your file.` });
    out.push({ key: 'family', to: 'family', subject: `${party}`, body: `We were sorry to learn of ${party}'s death and send our condolences.\n\nThe remortgage of ${property} will not proceed. The existing mortgage remains on the property and its lender should be informed of the death. When you are ready, please confirm who the personal representatives are.\n\nIf you have any questions, please telephone us.` });
    return out;
  }
  // A sole client, but the transaction goes on: a sale (the estate sells), or a purchase already exchanged (the estate is bound).
  out.push({ key: 'seller_solicitor', to: 'seller_solicitor', subject, body: `We are sorry to inform you that our client, ${party}, has died. ${exchanged ? `The contract binds their estate, and the personal representatives will complete once they have the grant of probate (or letters of administration).` : `The ${deal} can proceed once the personal representatives have the grant of probate (or letters of administration).`} We will confirm the expected timing when we have it. Please inform your client.` });
  if (side !== 'owner') out.push({ key: 'estate_agent', to: 'estate_agent', subject, body: `We are sorry to inform you that our client, ${party}, has died. The ${deal} of ${property} will be delayed until the grant is issued. We will confirm the expected timing when we have it.` });
  if (s.hasLender && side !== 'seller') out.push({ key: 'lender', to: 'lender', subject, body: `Your borrower, ${party}, has died${exchanged ? ' after exchange of contracts' : ''}. The property is ${property}. Please confirm your requirements. We will not draw down funds without your written instructions.` });
  out.push({ key: 'family', to: 'family', subject: `${party}`, body: `We were sorry to learn of ${party}'s death and send our condolences.\n\nThe ${deal} of ${property} ${exchanged ? 'is contractually binding and will proceed' : 'can still proceed'} through the personal representatives (the executors named in the will, or the next of kin if there is no will). No immediate action is required. When you are ready, please confirm who the personal representatives are, and send us the grant of probate (or letters of administration) once it is issued.` });
  return out;
}
