# Title, land and rights oddities: an edge-case catalogue for CONVEYi (England & Wales)

Research date 21 December 2026. Written for the engine team, to go deeper than `docs/eventualities/property.md` J1/J2/J8, `docs/eventualities/parties.md` J4–J6 and `lib/server/engine/findings.ts`.

**What already exists.** These are BUILT or PARTIAL in the repo:
- Title class; stale copies; non-lender charges and Form K; Form A; Form L/N; RTB, pre-emption, option and overage.
- Notices: home rights and UN.
- Restrictive covenant breach; positive covenants; missing easement; unadopted road.
- Boundary; adverse possession (Something Happened); flying freehold (shape only); rentcharge; chancel notice; mines/manorial.
- Split titles; unregistered land and FR1; lost deeds; land charges entries.
- Mortgagee and probate sale shapes; death, capacity and insolvency of parties.

The engine `findings.ts` codes currently cover: CHANCEL_NOTICE, ESTATE_CHARGE, MINES_MANORIAL, MISSING_EASEMENT, POSITIVE_COVENANT, RENTCHARGE, SELLER_IDENTITY_RISK, OWNED_UNDER_SIX_MONTHS and the lease codes.

This file goes past those. For each case it records:
- the exact register entry, document or search that shows it;
- what the case holds;
- the statutory route;
- the indemnity position;
- the traps that a "flag on the title decision" misses.

**Key.**
- **[COMMON]**: seen weekly or monthly in a residential practice.
- **[OCCASIONAL]**: a few times a year.
- **[RARE-CATASTROPHIC]**: unusual, but if missed it gives a void title, a lost deposit, an unmortgageable property or a negligence claim.
- **[CHANGED]**: law or practice changed recently, or the position is uncertain as of late 2026. Verify before you build.

**Abbreviations.**
- Statutes: LRA = Land Registration Act 2002; LRR = Land Registration Rules 2003; LPA = Law of Property Act 1925; TOLATA = Trusts of Land and Appointment of Trustees Act 1996; IA = Insolvency Act 1986; LP(MP)A = Law of Property (Miscellaneous Provisions) Act 1994.
- Guides and forms: PG = HMLR Practice Guide; Handbook = UK Finance Mortgage Lenders' Handbook (Part 1, plus the lender's Part 2). I cite Handbook paragraphs by topic because the numbering was not re-verified. SCS = Standard Conditions of Sale (5th ed., 2018 revision). SCPC = Standard Commercial Property Conditions. CAC = Common Auction Conditions (RICS).
- TA6: the Law Society Property Information Form. The 6th edition (2025) replaced the 4th and 5th editions and is reported mandatory for CQS firms from 30 March 2026 **[CHANGED]**. I cite questions by section topic (Boundaries; Disputes; Notices and proposals; Rights and informal arrangements; Occupiers; Parking; Other charges), not by number, because the numbering moved between editions.

---

## A. Classes of title and registration

### A1. Possessory, qualified and good leasehold title, and upgrading [OCCASIONAL]
**How it shows up.** The property register heading or the B register says "Title possessory", "Title qualified" or "Title good leasehold".
- Possessory: the first registration was on a statutory declaration with no deeds, or was based on adverse possession.
- Qualified: the registrar found a specific defect (s9(4)/s10(5) LRA). This is very rare.
- Good leasehold: the freehold title was not deduced at the first registration of the lease, so the lease's validity is not guaranteed.

**What it holds.**
- Exchange. The client must be advised.
- Lender reporting is required for possessory and qualified titles. Most lenders require defective-title insurance.
- For good leasehold, many lenders accept it only with insurance or with the superior title deduced. Check Part 2.

**Handling steps.**
1. Ask the seller's solicitor why the title is not absolute. Ask for the original deeds, the stat dec and any FR1 correspondence.
2. Possessory freehold: check whether 12 years have passed since first registration. If so, the registrar must upgrade to absolute if the proprietor is in possession and there is no adverse claim (s62(4) LRA, Form UT1, a fee). It can be upgraded earlier if the registrar is satisfied about the title (s62(1)).
3. Good leasehold: obtain official copies of the freehold (if it is now registered) or deduce the superior title. Apply on UT1 to upgrade to absolute leasehold (s62(2)). This is often quick where the freehold has since been registered.
4. If neither route is quick, the seller pays for a defective-title indemnity policy. The policy must name the lender and successors.
5. Make the seller's upgrade a pre-exchange condition, or a special condition with a price retention.
6. Advise the client that the State guarantee is limited to the class.

**Engine note.** `titleClass` is already a fact. Add the "12 years since first registration?" calculation (first registration date from the A register or the edition history) so the issue can offer the UT1 route automatically.

**Sources.**
- https://www.legislation.gov.uk/ukpga/2002/9/section/62
- PG 42 (Upgrading the class of title): https://www.gov.uk/government/publications/upgrading-the-class-of-title

### A2. Caution against first registration [OCCASIONAL]
**How it shows up.**
- The SIM (search of the index map, form SIM) result on unregistered land reveals a "caution against first registration", which has its own cautions register title number.
- On registered land it may appear in the edition history.

**What it holds.**
- Exchange on unregistered land.
- On FR1, HMLR serves notice on the cautioner, who has 15 business days to object. A post-completion objection can derail registration, which is fatal to the two-month FR1 deadline.

**Handling steps.**
1. Order official copies of the cautions register. They name the cautioner and the claimed interest.
2. Ask the seller to procure withdrawal (form WCT) by the cautioner, or the cautioner's written consent, before exchange.
3. If the cautioner will not cooperate, the seller (as owner) applies to cancel (form CCT, s18 LRA). The cautioner has 15 business days to object, and disputes go to the First-tier Tribunal (Property Chamber, Land Registration).
4. A caution lodged without reasonable cause gives a statutory damages claim (s77 LRA).
5. Since 13 October 2005 an owner cannot caution against their own estate (s15(3) LRA), so a caution "by the seller" is anomalous and should be investigated.

**Sources.**
- https://www.legislation.gov.uk/ukpga/2002/9/section/15
- PG 3 (Cautions against first registration): https://www.gov.uk/government/publications/cautions-against-first-registration

### A3. Old-style cautions against dealings and inhibitions (pre-13 Oct 2003) [OCCASIONAL]
**How it shows up.**
- An old caution: a "CAUTION dated … in favour of …" entry in the proprietorship register.
- An inhibition: an "INHIBITION" entry, usually a bankruptcy inhibition or an old court order.
- No new ones can be entered, but existing ones survive (LRA Sch 12 para 2).

**What it holds.**
- Exchange.
- The caution gives the cautioner a warning-off right on any dealing.
- An inhibition blocks registration outright.

**Handling steps.**
1. Identify the cautioner and the interest (obtain the caution and statutory declaration from HMLR).
2. Ask the seller to obtain a withdrawal (form WCT) before exchange.
3. Otherwise, on lodging the dealing, HMLR warns off the cautioner. The cautioner has 15 business days, or the period in the notice, to object. Do not rely on this between exchange and completion.
4. Alternatively, the proprietor applies to cancel (form CCD).
5. Inhibition: you need a court order discharging it, or evidence it has lapsed (for example, the bankruptcy was annulled or discharged and the trustee has released the property). There is no indemnity route that a lender will accept for a live inhibition.

**Sources.**
- LRA Sch 12: https://www.legislation.gov.uk/ukpga/2002/9/schedule/12
- PG 19 (notices and restrictions; old cautions): https://www.gov.uk/government/publications/notices-restrictions-and-the-protection-of-third-party-interests-pg19

### A4. Form A restriction (joint proprietors; survivorship versus tenants in common) [COMMON]
Partly BUILT in the engine. Deeper traps are listed here.

**How it shows up.** The proprietorship register reads "RESTRICTION: No disposition by a sole proprietor of the registered estate (except a trust corporation) under which capital money arises is to be registered unless authorised by an order of the court."

**What it holds.** Exchange, wherever only one proprietor will sign.

**Traps.**
- Form A is entered automatically on a TiC transfer. It can also be entered later, after a severance by notice. A notice of severance served by one joint tenant on the other (s36(2) LPA) can mean a Form A exists that the client does not know about. The reverse also happens: a severance that was never registered. Ask (TA6 Ownership/Occupiers, plus a specific enquiry) whether any notice of severance was ever served or any mutual will made.
- The survivor of tenants in common must appoint a second trustee by deed (s36 Trustee Act 1925). Capital money is then paid to two trustees, which overreaches the deceased's share (ss2, 27 LPA; City of London BS v Flegg [1988] AC 54).
- The second trustee must be someone other than the survivor. An attorney cannot be both trustees (s7 Trustee Delegation Act 1999).
- The PRs of the deceased co-owner do **not** hold the legal estate, which passed to the survivor. Their consent is good practice, because they have the beneficial share, but they are not the second trustee unless appointed.
- If the survivor is also the sole beneficiary of the deceased's share (by will or intestacy), the restriction can be removed with evidence on form RX3, and the survivor sells alone. A conveyancer's certificate or stat dec shows the survivor is solely beneficially entitled.
- If a joint tenancy is shown by **no** Form A, the survivor sells alone with the death certificate.
- Unregistered land: the Law of Property (Joint Tenants) Act 1964 lets the survivor convey as beneficial owner. The conveyance must recite the conditions: no memorandum of severance endorsed, and no bankruptcy registered (K16 against the deceased).

**Handling steps.**
1. Compare the proprietors with the contract sellers.
2. Obtain the death certificate.
3. Draft a deed of appointment of the second trustee. Both trustees sign the TR1.
4. The buyer's solicitor's requisition: the TR1 must be executed by both trustees.

**Sources.**
- PG 24 (Private trusts of land): https://www.gov.uk/government/publications/private-trusts-of-land
- https://www.legislation.gov.uk/ukpga/Eliz2/12-13/63 (Law of Property (Joint Tenants) Act 1964)

### A5. Form B (trustees must act within their trust powers) and Form C (personal representatives) [OCCASIONAL]
**How it shows up.**
- Form B: "No disposition by the proprietors … is to be registered unless one or more of them makes a statutory declaration or statement of truth, or their conveyancer gives a certificate, that the disposition is in accordance with [the trust deed] or some variation of it."
- Form C: a similar restriction for PRs registered as proprietors, requiring the disposition to accord with the will or intestacy or to be needed for administration.

**What it holds.** Registration of the buyer's transfer, so effectively completion. HMLR will requisition the TR1 without the certificate.

**Handling steps.**
1. Ask for a copy of the trust deed or will, and check the power of sale.
2. Is there any consent requirement under s10 TOLATA? A trust deed may require consent of a named beneficiary, which turns this into a Form N case as well.
3. The seller's conveyancer gives the Form B/C certificate in a form panel or a covering letter on the AP1.
4. Watch for trusts excluding the power of sale (s8 TOLATA). Then the trustees cannot sell without court variation (s14 TOLATA).

**Sources.**
- LRR Sch 4, via PG 19 Appendix B.

### A6. Forms J and K (bankruptcy trustee and charging-order notice restrictions) [COMMON for K; OCCASIONAL for J]
**How it shows up.**
- Form J: a restriction requiring a certificate that written notice of the disposition was given to the named trustee in bankruptcy. It protects the TiB's interest in a bankrupt co-owner's beneficial share.
- Form K: the same mechanism for the holder of an interim or final charging order over a judgment debtor's beneficial interest.

**What it holds.**
- In law, neither restriction blocks the sale. It only requires that notice was given.
- In practice it holds **exchange**. The creditor or TiB is entitled to the debtor's share of the proceeds. A buyer's lender will want the restriction gone or the creditor paid. The seller-side client needs advice that the proceeds of their share go to the creditor.

**Handling steps.**
1. Identify the creditor and the court reference (Form K) or the TiB (Form J). Obtain the charging order or the bankruptcy order.
2. Seller side: obtain a redemption figure from the creditor or TiB. Get the co-owner's and the debtor's written authority to pay it from the proceeds. Put it on the completion statement, and undertake to pay.
3. On completion, give the notice in writing, then certify on the AP1 that notice was given.
4. Obtain the creditor's consent to withdrawal (RX4) or the TiB's release. Lodge the RX4 or the court discharge order (RX3) with the AP1. Then the buyer takes free of the restriction.
5. Form J: the TiB may need to join to release the bankrupt's share. Consider the s283A IA "three-year rule" (A27). The non-bankrupt co-owner may be facing an order for sale (s335A IA).
6. Indemnity insurance is not appropriate. Pay it off.

**Sources.**
- PG 19 Appendix B.
- PG 34 (Personal insolvency): https://www.gov.uk/government/publications/personal-insolvency
- PG 76 (Charging orders): https://www.gov.uk/government/publications/charging-orders

### A7. Charging order on the legal estate (interim versus final; notice not restriction) [COMMON]
**How it shows up.**
- A sole owner's debt, or all co-owners jointly owing: a **unilateral or agreed notice** in the charges register ("Interim charging order … made by the County Court at …" or "Final charging order").
- A co-owner's share only: Form K (A6).
- Unregistered land: a Class C(i)? No. It is registered as a writ/order in the Land Charges Department **register of writs and orders** (WO) against the owner's name, shown on the K15.

**What it holds.** Exchange. A charging order on the legal estate binds the buyer like a charge. An interim order can still be made final or set aside, and there may be other creditors (s2 Charging Orders Act 1979; CPR 73).

**Handling steps.**
1. Interim versus final:
   - Interim: the hearing may set it aside, and other creditors may object.
   - Final: it is enforceable. An order for sale is possible through a separate application.
2. Ask the creditor for a redemption figure including interest. Judgment debts carry interest at 8% (s17 Judgments Act 1838). County court debts under £5,000 are usually not interest-bearing unless the agreement says otherwise. **Verify per debt.**
3. Seller's solicitor undertakes to discharge from the proceeds. Obtain the creditor's consent to cancel (UN2 withdrawal of the unilateral notice, CN1 with evidence for an agreed notice), or the court's discharge order (CPR 73.10C).
4. If the debt exceeds the equity, the sale is fatal without the creditor's agreement.
5. A Form K restriction can sit alongside, for the co-owner case.

**Sources.**
- https://www.legislation.gov.uk/ukpga/1979/53
- PG 76.

### A8. Form L and N restrictions (certificate or consent of a named person: management companies, developers, estate companies, landlords) [COMMON]
BUILT for detection. The deeper traps:
- **Defunct company.** The company named in the restriction is dissolved or cannot be traced. You cannot get a certificate. Routes:
  - restore the company (Companies House administrative restoration within 6 years, s1024 CA 2006; court restoration, s1029);
  - apply to HMLR to disapply or modify the restriction (s41(2) LRA, form RX2) with evidence of the efforts made;
  - or a court order.
  RX2 is the right route for an obsolete developer restriction ("no disposition without the consent of X Homes Ltd" where the estate was finished decades ago).
- **Developer restriction during build-out.** "No disposition without a certificate from [developer] that the transferee has entered into a deed of covenant." It is usually about estate roads and open-space contributions. The developer may charge a fee and take weeks.
- **Restriction requiring the buyer to become a member** of a residents' management company, so that a share transfer and stock transfer form are needed. Also get the company's register of members updated.
- **"Consent of the lessor"** on a lease title is a Form N. It is often doubled up with the lease's alienation covenant (cross-check `LEASE_ALIENATION_ABSOLUTE`).

**What it holds.** Exchange (to know the fee and timescale). Registration needs the certificate or consent physically lodged.

**Handling steps.**
1. Obtain the deed referred to.
2. Draft the deed of covenant or ask the company for its form.
3. Pay the fee through the completion statement.
4. Lodge the certificate with the AP1.
5. A conveyancer's certificate is acceptable where the restriction allows "or a conveyancer".

**Sources.**
- PG 19A (Restrictions and leasehold properties): https://www.gov.uk/government/publications/restrictions-and-leasehold-properties-pg19a
- https://www.legislation.gov.uk/ukpga/2002/9/section/41

### A9. Charity restrictions (Forms E and F; Charities Act 2011 statements) [OCCASIONAL]
**How it shows up.**
- Form E (non-exempt charity): the disposition must contain the ss122/125 Charities Act 2011 statements.
- Form F: the official custodian holds the land, and a disposition needs the authority of the court or the Charity Commission.
- Buying **from** a charity, for example church land or an almshouse sold off, or **property formerly charity-owned**, where the transfer to the current seller should have had the statements.

**What it holds.** Exchange (the charity's s117–121 compliance) and registration.

**Handling steps.**
1. Charity seller: a written report from a qualified surveyor (s119), proper advertising, the trustees' resolution, or a Charity Commission order where it is to a connected person (s117(2)).
2. The transfer contains the s122(2)/(3) statements and certificate. Form E is satisfied by those statements.
3. Upstream non-compliance: s117(3)? No, s122(4)? A buyer for value in good faith is protected if the s122 statements were included. Check that the historical transfer had them. If not, insurance may be available. **Uncertain: confirm the exact protection subsections.**
4. Church of England land: the diocesan board and the Church Commissioners. Glebe land sales run under the Glebe Land Measure. Chancel issues arise (A20).

**Sources.**
- https://www.legislation.gov.uk/ukpga/2011/25/part/7
- PG 14 (Charities): https://www.gov.uk/government/publications/charities

### A10. Help to Buy equity loan (England) charge and restriction [COMMON]
**How it shows up.**
- A second charge in favour of the Secretary of State for Levelling Up, Housing and Communities, or Homes England, or the Help to Buy (HCA) agent.
- A matching restriction requiring consent to a disposition.
- TA6 "Other charges".

**What it holds.**
- Exchange on a sale. You need the redemption timing and the valuation.
- Completion: redemption through the ATC.
- On a purchase of a new build with HTB (the scheme closed to new purchases in 2023), not relevant now. Remortgages need a deed of postponement.

**Handling steps (sale).**
1. The client instructs a RICS valuer for a valuation addressed to Homes England. It is valid for 3 months; the 2025 guidance reportedly allowed a desktop review. **Verify.**
2. The client submits a redemption application (an online portal via Homes England's administrator, Target HCE).
3. The redemption statement arrives with draft undertakings, often 10–15 working days.
4. Give the undertaking letter and send the completion statement.
5. Homes England issues the Authority to Complete (ATC). The ATC expires. If completion slips past the valuation or ATC expiry, a re-valuation or extension is needed. **This is a classic completion-day failure point.**
6. Redeem at the percentage of the sale price, or the valuation if higher. Lodge DS1 or the deed of release, plus withdrawal of the restriction.
7. Help to Buy Wales runs a separate scheme (Help to Buy Wales Ltd / DBW) with its own process.

**Sources.**
- https://www.gov.uk/guidance/how-to-repay-your-equity-loan-when-you-sell-your-home
- https://gov.uk/government/publications/help-to-buy-2021-2023-equity-mortgage-lenders-handbook-for-conveyancers/equity-mortgage-lenders-handbook-for-conveyancers-accessible-version

### A11. Section 157 Housing Act 1985 (designated rural area, National Park or AONB right-to-buy resale covenant) [OCCASIONAL; RARE-CATASTROPHIC if missed]
**How it shows up.**
- A restriction in favour of the council in the proprietorship register.
- A covenant in the original RTB transfer that the dwelling may be disposed of only to a person who has, for the 3 years before, had their place of work or main home in the region designated by the Secretary of State.
- Pre-2005 conveyances may also carry an old s157(4) right of first refusal. The Housing Act 2004 s188 removed s157(4)/(5) for later RTB sales, but preserved existing covenants.

**What it holds.** Exchange, absolutely. **A disposal in breach is void** (s157(6) HA 1985). This is catastrophic: the buyer acquires nothing.

**Handling steps.**
1. Read the RTB transfer. Identify the designated region.
2. Obtain evidence of the buyer's 3-year local working or living. The council usually has a form or a certificate process.
3. Obtain the council's certificate or consent to satisfy the restriction.
4. The lender needs disclosure. A mortgagee exception exists: the covenant does not bind a mortgagee's sale, and lenders' Part 2s address this.
5. If the buyer does not qualify, the sale cannot proceed. Ask the council for a waiver; some have discretion in limited cases.
6. Distinguish the 10-year right of first refusal under s156A (England, RTB sales after 18 January 2005), which is an offer-back procedure, not a residence test.

**Sources.**
- https://www.legislation.gov.uk/ukpga/1985/68/section/157
- https://www.legislation.gov.uk/ukpga/1985/68/section/156A
- https://eastdevon.gov.uk/legal-services/s157-housing-act-1985-restriction/

### A12. Section 106 / discounted market sale / local occupancy restrictions (affordable housing) [OCCASIONAL]
**How it shows up.**
- A s106 TCPA 1990 agreement registered as a local land charge (LLC1), and often noted on the title as well.
- Restrictions such as: resale at a percentage discount to market value; buyers must have a local connection or be first-time buyers; the council's nomination period; "First Homes" (a discount of at least 30%, a price cap, and a s106 First Homes restriction).

**What it holds.**
- Exchange.
- Lender acceptability: lenders want a **mortgagee-in-possession (MIP) clause** releasing the restriction on a mortgagee's sale. Without one, many lenders decline.

**Handling steps.**
1. Obtain the s106 and the council's eligibility certificate for the buyer.
2. Check the price meets the discount formula. A council valuation is often needed.
3. Check the MIP clause exists and satisfies the lender's Part 2. Report to the lender.
4. For First Homes, follow the council's compliance certificate and the restriction wording.
5. Advise the client that resale is restricted forever, or until a release.

**Sources.**
- https://www.gov.uk/guidance/first-homes
- the Handbook, Part 1 (restrictions on resale and use).

### A13. Unilateral and agreed notices: options, estate contracts, overage, pre-emption [OCCASIONAL]
Detection is BUILT. The deeper position:
- **An estate contract notice** in favour of a stranger, for example an earlier buyer who exchanged and fell away, or a developer's option. Ask whether the contract was rescinded. The seller obtains the beneficiary's UN2 (unilateral) or proves termination with CN1 (agreed). If the beneficiary will not cooperate, the seller serves UN4. HMLR notifies the beneficiary, who has 15 business days to object with an arguable case.
- **Options to purchase.**
  - Since 13 October 2003, options and pre-emption rights bind successors from creation (s115 LRA), subject to priority rules.
  - Options in instruments taking effect from 6 April 2010 are no longer subject to the rule against perpetuities (Perpetuities and Accumulations Act 2009, ss1–2).
  - Older options to buy freehold land outside a lease were void after 21 years under s9(2) Perpetuities and Accumulations Act 1964. That gives a removal argument. **[Verify per instrument.]**
- **Pre-emption.** The buyer takes subject. The seller must serve the pre-emption notice and let it expire before exchange. Get the grantee's written waiver.
- **Overage**: see C4.
- **An unilateral notice used aggressively** by an ex-partner (beneficial interest claim), a builder or a neighbour. Don't exchange until it is removed. Get a s77 LRA damages warning letter to the beneficiary.

**Sources.**
- https://www.legislation.gov.uk/ukpga/2002/9/section/115
- PG 19 sections on notices (UN2, UN4, CN1).

### A14. Home rights notice (Family Law Act 1996) [OCCASIONAL]
Detection is BUILT. The traps:
- A home rights notice (or a Class F land charge on unregistered land) can be registered by a spouse or civil partner **with no beneficial interest**. It binds the buyer, so vacant possession is impossible. It cannot be overriding (s31(10)(b) FLA 1996).
- Remove it with:
  - the spouse's release (form HR4);
  - or evidence it has ended: decree absolute or final order (unless continued by court order), or the death of either spouse, filed with HR4;
  - or a court order.
- Sch 4 para 3 FLA 1996: on a contract for sale with vacant possession, the seller must procure cancellation before completion. Contract terms implied.
- Separately, the spouse in occupation may have a **beneficial interest** (Boland). Get their consent and release form (occupier's waiver) even without a notice.
- Renewal notices (HR2) may be entered during the marriage, after a court order.

**What it holds.** Exchange.

**Sources.**
- PG 20 (Applications under the Family Law Act 1996): https://www.gov.uk/government/publications/applications-under-the-family-law-act-1996
- https://www.legislation.gov.uk/ukpga/1996/27/schedule/4

### A15. Pending land action notice (lis pendens) [OCCASIONAL; RARE-CATASTROPHIC]
**How it shows up.**
- A unilateral notice or restriction "in respect of a pending land action". This covers claims for an interest in land, a TOLATA s14 claim, a proprietary estoppel claim, a boundary or adverse possession claim, a matrimonial property adjustment application, or a claim for rectification (s87 LRA).
- Unregistered land: a Class PA pending action on the K15.

**What it holds.** Exchange, absolutely. The buyer is bound by the outcome of the litigation.

**Handling steps.**
1. Obtain the claim form and particulars.
2. Matrimonial: has a property adjustment order been sought? You need a consent order or the applicant's written consent.
3. The claimant must withdraw (UN2/RX4), or the court must dismiss or vacate (lis pendens vacated under s? the court's inherent jurisdiction).
4. A settlement must be in place before exchange.
5. Indemnity cover is generally unavailable for a live claim.
6. Advise the client to wait or walk away.

**Sources.**
- https://www.legislation.gov.uk/ukpga/2002/9/section/87
- PG 19.

### A16. Bankruptcy notice, bankruptcy restriction, and the K16 against the proprietor [OCCASIONAL]
Party-level handling is BUILT in parties.md J6. The title-level traps:
- **Bankruptcy notice (petition stage)**: a notice entered under s86(2) LRA when a petition is registered as a pending action. **Bankruptcy restriction (order stage)**: entered under s86(4) when the order is registered as a writ/order. Either entry means the trustee or official receiver has the title (s306 IA, on appointment). The bankrupt cannot sell.
- **No entry but a petition exists**: s86(5) LRA protects a disponee for value in good faith if neither a notice nor a restriction was entered at registration. A buyer's solicitor still runs a K16 bankruptcy search against the **seller** as best practice in high-risk cases, and must against the buyer when a lender requires it. HMLR also searches the proprietor's name on registration. A hit causes a requisition.
- **Dispositions after the petition** are void without court validation (s284 IA), subject to the s86(5) protection above, and to s284(4)/(5) protection for buyers for value without notice of the petition.
- **Name-matching**: K16 results often match a namesake. Resolve with the full name, address history and date of birth, and a certificate from the client.

**What it holds.** Exchange where there is a seller entry. Completion on the buyer's lender K16, for priority.

**Sources.**
- https://www.legislation.gov.uk/ukpga/2002/9/section/86
- PG 34.

### A17. Form LL anti-fraud restriction (owner not living there or company owner) [OCCASIONAL]
**How it shows up.** "No disposition … unless a conveyancer certifies that the conveyancer is satisfied that the person who executed the document … is the same person as the proprietor." Proprietors add it voluntarily, often on an empty or tenanted property (form RQ, free).

**What it holds.** Registration, so completion. The buyer needs the seller's conveyancer to give the certificate. Ask for confirmation before exchange that they will. A refusal is a major red flag.

**Handling steps.**
1. The seller's conveyancer identifies the seller face to face, or to a standard of strong verification.
2. They give the certificate on the AP1 panel.
3. If the seller is unrepresented (rare), a conveyancer must still certify.

**Sources.**
- https://www.gov.uk/government/publications/restriction-on-the-register-to-protect-against-property-fraud (form RQ, Form LL)
- PG 19 Appendix B.

### A18. Overriding interests (Sch 3 LRA 2002) [COMMON for occupiers; OCCASIONAL otherwise]
**How it shows up.** By definition it is not on the register. It shows up in:
- TA6 Occupiers (anyone aged 17 or over living there who is not a seller);
- TA6 Rights and informal arrangements;
- the survey: tracks, pipes, a neighbour's use;
- an inspection;
- the local search (local land charges);
- the Coal Authority search.

**The interests and how to handle each.**
- **Short legal leases of 7 years or less** (para 1). Obtain the tenancy and serve notice. Vacant possession needs it ended, or the buyer takes subject (see the BTL shape).
- **Actual occupation** (para 2: obvious on inspection, or known to the buyer). This covers family members, ex-partners, lodgers, contributors and Boland wives.
  - Overreaching works only on payment to 2 trustees (Flegg).
  - On a sole-proprietor sale, everyone 17 or over in occupation signs an **occupier's release and consent** to the sale and to the buyer's mortgage. Advise them to take independent legal advice.
  - Mortgage Express v Lambert [2016] EWCA Civ 555: an occupier with only a rescission claim may still be bound. **Check.**
  - Even where overreaching works, get occupiers out by vacant possession.
- **Legal easements and profits** (para 3: obvious on inspection, known, or exercised in the last year). This covers neighbours' drains, rights of way and profits. Raise enquiries; there is no fix except advice. Distinguish them from equitable easements, which do not override.
- **Local land charges** (para 6). LLC1, and the HMLR digital Local Land Charges Register as authorities migrate (migration ongoing through 2026 **[CHANGED]**).
- **Mines and minerals** (paras 7–9; see C2), PPP leases, and customary or public rights (para 5).
- **Ended 13 October 2013** (s117 LRA): franchises, manorial rights, chancel repair, crown rents, non-statutory embankment or sea-wall rights, corn rents. After that date they bind only if noted. But: **until the first registered disposition for value after 13 October 2013, an unprotected interest still binds the current registered proprietor.** So a gift, inheritance or assent does not clear chancel liability.

**Sources.**
- https://www.legislation.gov.uk/ukpga/2002/9/schedule/3
- PG 15 (Overriding interests): https://www.gov.uk/government/publications/overriding-interests-and-their-disclosure
- PG 66 (losing overriding status).

### A19. Chancel repair liability [OCCASIONAL; RARE-CATASTROPHIC if caught]
Partly BUILT: a notice raises an issue; a risk-only result is advisory. The deeper position:
- **Registered land:**
  - A notice on the register binds the buyer, so there is real liability (Aston Cantlow PCC v Wallbank [2003] UKHL 37). Liability is unlimited, and several jointly liable owners can be pursued. Tell the client and the lender. Advise and consider insurance, which may be unavailable after a notice. Ask the PCC about its quantum of claims and any history.
  - No notice and no registered disposition for value since 13 October 2013 (the seller inherited, received a gift, or bought before 2013): the liability may still bind the **seller**, and the PCC can register a notice at any time until the buyer's disposition is registered, including in the **registration gap**. A chancel search plus inexpensive insurance is the usual answer.
  - No notice, and a registered disposition for value since 13 October 2013: the risk is defeated.
- **Unregistered land**: the liability binds until there is a registered disposition for value after first registration. The first registration itself does not clear it (Sch 1 para 16 lapsed). **[Nuance; verify against PG 66.]** Insure.
- **Do not contact the PCC before insuring.** Contact invalidates most policies.

**Sources.**
- PG 66 (Overriding interests losing automatic protection in 2013): https://www.gov.uk/government/publications/overriding-interests-losing-automatic-protection-in-2013
- https://www.legislation.gov.uk/ukpga/2002/9/section/117

### A20. Land in two local authorities, or spanning England and Wales [OCCASIONAL]
**How it shows up.**
- The title plan crosses an authority boundary.
- The search provider flags it.
- The address is in one county with the garden in another.
- Border properties (Monmouthshire/Herefordshire, Powys/Shropshire, Flintshire/Cheshire).

**What it holds.** Exchange (searches) and the tax return.

**Handling steps.**
1. Order an LLC1 and CON29 from **each** authority, and read both.
2. Highways: confirm which authority maintains the access road.
3. Planning history: check both authorities.
4. Cross-border England/Wales: apportion the consideration on a just and reasonable basis.
   - The English part takes **SDLT** (FA 2003 Sch 4 para 4).
   - The Welsh part takes **LTT** (Land Transaction Tax and Anti-avoidance of Devolved Taxes (Wales) Act 2017). File it with the Welsh Revenue Authority.
   - Each return is filed separately. Each regime applies its own rates, the higher-rates rules for additional dwellings and first-time-buyer relief (Wales has none).
   - Record the apportionment basis, for example a valuer's split.
5. Wales-only regimes on the Welsh part: tenancy law under the Renting Homes (Wales) Act 2016 for a tenanted property, a Welsh council tax premium for second homes, and Welsh building regulations.
6. HMLR is the same for both, with Welsh-language forms available.

**Sources.**
- https://www.gov.wales/land-transaction-tax-guide
- https://www.legislation.gov.uk/ukpga/2003/14/schedule/4

---

## B. Rights over land

### B1. Easement by prescription (Prescription Act 1832, lost modern grant, common law) [COMMON]
**How it shows up.**
- No express grant on the register.
- TA6 Rights and informal arrangements says the access, drain or parking has been used "for years".
- The survey shows a track over neighbouring land.

**What it holds.**
- Exchange.
- Lender reporting: the Handbook requires that the property has the necessary access and services rights. If they are not on the register, report. Lenders typically accept a stat dec plus insurance.

**The law.**
- 20 years' use as of right: nec vi, nec clam, nec precario (without force, without secrecy, without permission).
- Use must be by or for a fee simple owner, against a fee simple owner. Tenants cannot prescribe against their own landlord.
- Lost modern grant is the usual route.
- The Prescription Act 1832 s2 needs the 20 years to be "next before" an action.
- Permission, even once, defeats it. So does use that is criminal and could not lawfully have been authorised.

**Handling steps.**
1. The seller gives a **statutory declaration** of the user: dates, frequency, no permission, no objection, the route marked on a plan.
2. Option A: a deed of grant from the servient owner. This is best, but approaching them may jeopardise indemnity cover.
3. Option B: apply to HMLR to register the prescriptive easement (form AP1 with the stat dec, PG 52). The servient owner is notified. Do not require this before exchange; it takes months.
4. Option C: a "lack of easement / prescriptive rights" indemnity policy. Do not approach the neighbour first.
5. Advise the client on the risk that the neighbour obstructs, and on proving the use.

**Sources.**
- PG 52 (Easements claimed by prescription): https://www.gov.uk/government/publications/easements-claimed-by-prescription
- https://www.legislation.gov.uk/ukpga/Will4/2-3/71

### B2. Vehicular access over common land or a village green (s68 CROW Act 2000 repealed; Bakewell) [RARE-CATASTROPHIC]
**How it shows up.**
- A CON29O Q22 (Commons Registration) search shows the access drive crosses registered common land or a town or village green.
- TA6 access answers.
- Many rural cottages are affected.

**The law.**
- Driving over common land without lawful authority is an offence (s34 Road Traffic Act 1988).
- Bakewell Management v Brandwood [2004] UKHL 14 held that a prescriptive easement **can** arise despite this, if the landowner could lawfully have granted the right.
- Section 68 CROW Act and the Vehicular Access Across Common Land and Town or Village Greens (England) Regulations 2002 let owners buy a statutory easement for a percentage of value. They are now **repealed** (s51 Commons Act 2006, from 1 October 2006 in England, as Defra considered them redundant after Bakewell). Sources differ on the commencement date: some annotations give 1 October 2007 (England) and 6 September 2007 (Wales). **[Verify.]** Applications already made under s68 continue.

**What it holds.** Exchange, and the lender.

**Handling steps.**
1. Establish 20 years of vehicular use (stat dec).
2. Was the landowner (often the lord of the manor or the council) capable of granting? Where a statute absolutely prohibits a grant, for example under some National Trust or byelaw regimes, Bakewell does not help.
3. Prefer an express deed of easement from the common's owner, often for a fee.
4. Or insure.
5. Report to the lender.
6. Note: on a village green, works on the green also need consent (Commons Act 1876 s29; Inclosure Act 1857 s12).

**Sources.**
- https://www.legislation.gov.uk/ukpga/2006/26/section/51
- https://www.legislation.gov.uk/ukpga/2000/37/section/68
- Bakewell [2004] UKHL 14.

### B3. Unadopted road or private estate road with no maintenance regime [COMMON]
BUILT (search plus register). Deeper points:
- **The road is not adopted, there is no s38 agreement, and the frontagers face the "private street works code"** (Highways Act 1980 ss205–218): the council can make up the road and charge frontagers. CON29 Q2 and Q3.? (road schemes) show this.
- **A private road owned by a dissolved developer.** The title is bona vacantia or in limbo (see D10). Ask for a maintenance deed or a contribution covenant. Advise.
- **Right of way granted only "on foot" or "for agricultural purposes"** but used for cars or a new house. That is excessive use: see McAdams Homes v Robinson [2004] EWCA Civ 214 on intensification. The fix is a deed of variation, or insurance.
- **Right of way granted to a point that is not the property's boundary**, or a "**ransom strip**" (B4).

**Sources.**
- CON29 guidance (Law Society): https://www.lawsociety.org.uk/topics/property/con29-search
- https://www.legislation.gov.uk/ukpga/1980/66/part/XI

### B4. Ransom strip (a gap between the property and the highway, or the right of way) [OCCASIONAL; RARE-CATASTROPHIC]
**How it shows up.**
- The title plan does not reach the adopted highway. A thin strip is shown in another title, sometimes unregistered, often retained by a developer.
- The highway authority's highways extent plan (from the council's highways search, CON29 Q2 plus an "extent of highway" plan) shows a gap between the highway boundary and the title boundary.
- Visibility splay or verge land owned by a third party.

**What it holds.**
- Exchange.
- Lender: "the property must have direct access to an adopted highway or a right of way over private land to one." This must be satisfied.

**Handling steps.**
1. Order a highway extent plan. Overlay it on the title plan. Check the SIM or index map for the strip's owner.
2. If the strip is owned by the seller's predecessor or developer: get it transferred in, or a deed of grant.
3. If it is unregistered and the owner is unknown: consider a prescriptive easement (B1) after 20 years, or adverse possession of the strip (D4). Use ransom-strip insurance only if there is long unchallenged use.
4. Advise that development value may be held to ransom. The Stokes v Cambridge Corp (1961) "one-third uplift" is a negotiating benchmark.
5. Never exchange on a new access without the strip resolved.

**Sources.**
- PG 40 (Land Registry plans): https://www.gov.uk/government/publications/land-registry-plans
- the Handbook, Part 1 (access).

### B5. Public rights of way over the property (footpaths, bridleways, BOATs, the definitive map) [OCCASIONAL]
**How it shows up.**
- CON29 Q2.? and the CON29O Q4 (public paths or byways).
- The definitive map and statement from the county or unitary council's PROW team.
- TA6 Rights and informal arrangements.
- A footpath through the garden or drive.
- A pending **definitive map modification order (DMMO)** application.

**What it holds.**
- Exchange. Advise the client: privacy, security and dogs.
- An obstruction such as a fence or extension on the line of a PROW is unlawful. The council can require its removal.

**Handling steps.**
1. Raise CON29O Q4 plus an enquiry of the PROW team about pending DMMO or diversion applications.
2. If a building or fence is on the path: a diversion order (s119 Highways Act 1980; s257 TCPA 1990 for development) at the owner's cost, taking months. Advise. No indemnity covers enforcement against a public highway in most policies.
3. **[CHANGED]** The 1 January 2026 cut-off for recording historic pre-1949 paths was moved to 1 January 2031 by SI 2023/1126. In December 2024 the Government announced it will **repeal** the cut-off altogether. Whether that repeal has been enacted by December 2026 is **unverified**. Historic routes can therefore still be claimed and added at any time. Advise that a route may appear even if the search is clear.

**Sources.**
- https://defraenvironment.blog.gov.uk/2025/01/03/historic-rights-of-way-saved/
- https://www.legislation.gov.uk/uksi/2023/1126/made

### B6. Rights of light [OCCASIONAL]
**How it shows up.**
- A seller's or buyer's development plans.
- A neighbour's development.
- Old deeds with "no right of light shall be acquired" clauses, or reservations allowing the neighbour to build.
- A **light obstruction notice** registered as a local land charge (Rights of Light Act 1959, LLC1 Part 11).

**The law.**
- Acquired after 20 years of uninterrupted enjoyment (Prescription Act s3). The "as of right" requirement does not apply, but **written** consent defeats it.
- An injunction is possible: HKRUK II (CHC) v Heaney [2010], and Coventry v Lawrence [2014] UKSC 13 on damages in lieu.

**Handling steps.**
1. On a purchase for extension or development: check the deeds for express exclusions and for the existence of LONs.
2. Advise on the risk. Rights-of-light insurance is available for developers.
3. On a purchase near a development site: advise on the prospect of loss of light.

**Sources.**
- https://www.legislation.gov.uk/ukpga/Eliz2/7-8/56 (Rights of Light Act 1959)

### B7. Support rights, flying and creeping freeholds, and party structures [OCCASIONAL]
Flying freehold is BUILT as a shape. Deeper points:
- **Detection.** TA6 asks nothing directly. Look for:
  - the title plan's "**note**" that the title includes or excludes rooms over or under a passage ("the land edged … includes the room over the passageway");
  - the property register: "The first floor of the land tinted … is included";
  - the survey;
  - a terrace with an archway.
  A **creeping freehold** is part of a basement or cellar under a neighbour.
- **Handling.**
  1. Positive covenants do not run (Rhone v Stephens [1994] 2 AC 310). The owner below need not repair the support.
  2. Check for rights of support, entry and repair in the deeds. Easements of support may be implied, but not repair obligations.
  3. Lenders: the Handbook requires reporting. Many lenders accept a flying freehold under 10–15% of floor area, with insurance. Check Part 2.
  4. Use flying freehold indemnity insurance.
  5. Consider a deed of mutual covenant with the neighbour.
- **Party structures**: see D9.

**Sources.**
- https://www.gov.uk/government/publications/land-registry-plans-boundaries (PG 40 supplements)
- the Handbook, Part 1 (flying freehold).

### B8. Drainage rights and sewers (private sewers, s104 agreements, a neighbour's septic tank) [COMMON]
**How it shows up.**
- CON29DW (the water and drainage search):
  - whether foul and surface water drain to a public sewer;
  - public sewers within the boundary (**build-over** risk; the water company's build-over agreement);
  - the transfer of private sewers to the sewerage undertakers on 1 October 2011 (England and Wales).
- The TA6 Services/Drainage section.
- The survey.

**Traps.**
- A **shared private drain** or septic tank on a neighbour's land with no easement.
- An extension **built over a public sewer** without a build-over agreement. The water company can require removal, and works are needed to access the sewer. Ask for a retrospective build-over agreement, a CCTV survey or insurance.
- A **pumping station** that was never adopted.
- Off-mains drainage: see the property.md J4 search register (General Binding Rules for small sewage discharges from 1 January 2020).

**Handling steps.**
1. Easements: as B1.
2. Build-over: the water company's consent, or insurance.
3. Septic tank: Environment Agency compliance, maintenance contributions.

**Sources.**
- https://www.gov.uk/guidance/general-binding-rules-small-sewage-discharge-to-a-surface-water
- The Water Industry (Schemes for Adoption of Private Sewers) Regulations 2011.

### B9. Parking rights (Moncrieff v Jamieson; the ouster test) and parking easements [OCCASIONAL]
**How it shows up.**
- TA6 Parking.
- The register: "the right to park one private motor car in the space numbered …".
- Estate plans.
- A garage on a separate title (D14).

**The law.**
- A right to park can be an easement (Moncrieff v Jamieson [2007] UKHL 42). The question is whether it leaves the servient owner reasonable use. Batchelor v Marlow [2001] is the "ouster" test. Moncrieff doubted it, and the "reasonable use" test is favoured: Kettel v Bloomfold [2012] EWHC 1422 (Ch).
- A right to park in a **specific space** that excludes the owner entirely may be a **lease or a freehold transfer**, not an easement.
- **"Allocated" spaces** on an estate where the management company has no title to grant them create uncertainty.

**Handling steps.**
1. Is the space demised in the lease or transferred? Is a right granted? Is it merely licensed (a permit), which is personal and revocable?
2. Raise enquiries if TA6 says "allocated" but the register is silent.
3. Ask for a deed of grant or variation, or insurance.
4. Advise.
5. The lender: where parking is material to value, report it.

**Sources.**
- https://www.bailii.org/uk/cases/UKHL/2007/42.html
- PG 52 for registration.

### B10. Re Ellenborough Park: is the claimed right even capable of being an easement? [OCCASIONAL]
**How it shows up.** A claimed right:
- to use a communal garden, a swimming pool or a golf course;
- to "the free passage of air";
- to a view;
- to TV reception;
- to store things;
- to use the neighbour's toilet.

**The law.**
- The four tests (Re Ellenborough Park [1956] Ch 131): a dominant and a servient tenement; it accommodates the dominant land; the owners are different; it is capable of grant.
- **Regency Villas v Diamond Resorts [2018] UKSC 57**: recreational and sporting facilities can be easements, so a communal garden or pool right can be one. But there is no positive obligation on the servient owner to maintain or run the facility.
- A right to a view or to general air flow cannot be an easement.
- An "easement" for unlimited storage risks ouster (as B9).

**Handling steps.**
1. Classify the right: easement, licence, a covenant (e.g. restrictive "no building" to protect a view), or nothing.
2. Advise.
3. Where the right relied on is a licence, the client should not rely on it for value.

**Sources.**
- https://www.supremecourt.uk/cases/uksc-2017-0001.html

### B11. Highway boundary disputes and the extent of the highway [OCCASIONAL]
**How it shows up.**
- The front garden or drive is partly highway land (verge, visibility splay).
- A fence or wall has been placed on the verge.
- The highway extent plan does not match the title.
- The council claims land the owner thought was theirs.

**The law.** The "hedge-to-ditch" presumption; the subsoil is usually the frontager's (ad medium filum viae), but the surface is highway; "once a highway, always a highway". Adverse possession of the surface of a highway is not possible.

**Handling steps.**
1. Get a highway extent plan.
2. If the garden, drive or wall encroaches: ask the council for confirmation of what it will require (removal, a licence under s? Highways Act s142/s115E), or apply for a stopping up order (s116 HA 1980; s247 TCPA 1990). This takes months and costs thousands.
3. Advise.
4. Insurance for highway encroachment exists but excludes council action known to be pending.

**Sources.**
- https://www.legislation.gov.uk/ukpga/1980/66/section/116

### B12. Common land and town or village green registration [RARE-CATASTROPHIC]
**How it shows up.**
- CON29O Q22.
- Part of the garden, a paddock or the access is registered common or green.
- A **pending TVG application** (Commons Act 2006 s15).

**The law.**
- Land on the green register cannot be developed. Fencing and building are criminal or actionable (Inclosure Act 1857 s12; Commons Act 1876 s29).
- **Trigger and terminating events** (England, Growth and Infrastructure Act 2013, CA 2006 s15C and Sch 1A): a planning application, a local plan allocation and similar block new TVG applications.
- Statutory incompatibility: R (Newhaven Port) v East Sussex CC [2015] UKSC 7; TW Logistics v Essex CC [2021] UKSC 4 (a green can coexist with commercial use).
- **Deregistration and exchange** under s16 (application to Defra or the Planning Inspectorate).
- Correcting historic **wrong registrations** under Sch 2 paras 6–9 CA 2006, for buildings or a curtilage mistakenly registered. This is available in pioneer areas and now more widely. **[Verify the roll-out of Part 1 CA 2006 in each area.]**

**Handling steps.**
1. Order the commons register entries.
2. Garden mistakenly registered: apply for correction under Sch 2 para 6/7 before the sale, or price it in.
3. Access over a green: B2.
4. Pending TVG application: halt. Advise.

**Sources.**
- https://www.gov.uk/guidance/register-common-land-and-town-or-village-greens
- https://www.legislation.gov.uk/ukpga/2006/26

### B13. Tithes and corn rents [RARE]
**How it shows up.**
- Old deeds.
- A "corn rent" or "tithe rentcharge" reference.
- The chancel search (a former tithe-related chancel liability).

**The law.**
- Tithe rentcharge was extinguished by the Tithe Act 1936, with redemption annuities ending in 1977 (Finance Act 1977 s56).
- Residual **corn rents** may linger. They lost overriding status on 13 October 2013.
- Most tithe references now matter only as historic background to chancel liability.

**Handling steps.** Advise there is no ongoing liability other than chancel (A19). Use a corn-rent indemnity if raised by a lender.

**Sources.**
- https://www.legislation.gov.uk/ukpga/Edw8and1Geo6/26/43

### B14. Sporting rights, fishing rights and profits à prendre [OCCASIONAL, rural]
**How it shows up.**
- The property register: "except and reserved … all rights of shooting, hunting and fishing".
- A separate title for the profit (profits can be registered with their own title, s3 LRA).
- TA6 Rights and informal arrangements.

**What it holds.** Exchange, for advice.

**Handling steps.**
1. Identify the holder: often the former estate or lord, sometimes a syndicate.
2. Advise: a stranger may enter to shoot or fish. The rights may include rearing birds, and access over the land. Restrictions on the client's use may follow, e.g. no felling of game coverts.
3. Purchase or release of the reservation, if valuable.
4. Insurance is not usual. It is a disclosure matter.

**Sources.**
- PG 65 (Registration of manors and the like) / PG 16 (profits): https://www.gov.uk/government/publications/profits-a-prendre

### B15. Manorial rights (beyond mines and minerals) [OCCASIONAL]
Mines/manorial is BUILT as a finding. Deeper points:
- Manorial rights that may be noted (by unilateral notice, as many lords did before 13 October 2013): sporting rights, fairs and markets, rights to mines, and fishing rights.
- The proprietor **can apply to cancel a unilateral notice** (UN4). The lord must show a valid claim within 15 business days.
- Unprotected rights do not bind after the next registered disposition for value (A18).
- Many claimed notices are speculative, so cancellation is realistic.
- Advise. Use insurance where entry is a risk.

**Sources.**
- PG 22 (Manors): https://www.gov.uk/government/publications/manors

---

## C. Covenants and burdens

### C1. Restrictive covenants against works or use (and the indemnity-before-approach rule) [COMMON]
BUILT for building and alterations against TA6 works. Deeper sub-cases:
- **Covenants against business use, B&B, holiday lets, Airbnb or short lets**:
  - "Not to use the property other than as a private dwelling house in the occupation of one family."
  - "Not to carry on any trade or business."
  Short-term letting can breach a "private dwellinghouse" covenant: Nemcova v Fairfield Rents [2016] UKUT 303 (LC) (leasehold, but the same reasoning). Running a childminding nursery, hairdressing or a home office with visitors is a fact question.
  - Detect: the client's stated intended use. Add a question at onboarding: intends to let short-term, run a business, or keep a caravan or boat.
- **Covenants against caravans, boats, commercial vehicles, washing lines, satellite dishes, fences in open-plan front gardens.** These are common on 1960s–90s estates. They are enforceable by the developer only while it retains land, unless there is a building scheme (C2).
- **Covenants requiring the developer's or estate company's approval of plans**, where the developer is defunct (A8). Insure.
- **Old covenants with no identifiable beneficiary** ("the vendor's adjoining land") are often unenforceable in practice. Insurance is cheap if not approached.
- **Process:** decide the indemnity first. Most policies void if the covenantee is contacted, or after a planning application in some cases.

**What it holds.** Exchange where the breach is existing or intended. Report to the lender if the breach affects value or security.

**Sources.**
- https://www.gov.uk/government/publications/restrictive-covenants (PG 19 / covenants)
- the Law Society indemnity insurance guidance.

### C2. Building schemes and covenants enforceable by every owner on the estate [OCCASIONAL]
**How it shows up.**
- Estate developments with uniform covenants in every transfer.
- A common vendor.
- The plan defining the estate (Elliston v Reacher [1908] 2 Ch 374; Emile Elias v Pine Groves [1993] 1 WLR 305, which needs a defined area).

**Why it matters.**
- Every neighbour can enforce, so the covenant never becomes "spent" when the developer sells out.
- Indemnity policies may decline, or price higher, where a scheme exists and neighbours are active, e.g. residents' associations on Victorian/Edwardian estates and garden suburbs.
- The Hampstead Garden Suburb Trust has a scheme of management under the Leasehold Reform Act 1967 s19, a statutory equivalent.

**Handling steps.**
1. Check whether neighbours have objected before (TA6 Disputes).
2. Insure if possible.
3. Otherwise, a release or variation by the neighbours or the residents' body.
4. Or a s84 application (C3).

### C3. Obsolete covenants: the s84 LPA application to the Upper Tribunal (Lands Chamber) [RARE]
**Grounds (s84(1)):**
- (a) obsolete because of changes in the character of the property or neighbourhood;
- (aa) impedes some reasonable use of the land, and money is adequate compensation;
- (b) the persons entitled have agreed, expressly or by implication;
- (c) the discharge will not injure the persons entitled.

**Practice.**
- Alexander Devine Children's Cancer Trust v Housing Solutions [2020] UKSC 45: a cynical breach can defeat a ground (aa) application on discretion.
- Applications take 6–18 months. Fees, publicity and objector costs apply.
- s84(2) also lets the **court** declare whether a covenant binds or is enforceable at all. This is useful where there is no identifiable beneficiary.

**Handling.** This is not a pre-exchange step for a residential buyer. Advise the client that it is a post-completion option. Insurance is usually better unless the planned works are large.

**Sources.**
- https://www.legislation.gov.uk/ukpga/Geo5/15-16/20/section/84
- https://www.supremecourt.uk/cases/uksc-2018-0187

### C4. Overage and clawback deeds [OCCASIONAL]
Detected (`third_party_encumbrance`). Deeper position:
- **Forms.** A positive covenant to pay a share of any planning uplift. It is protected by a restriction (Form N: consent of the overage beneficiary, with a deed of covenant from the buyer), a legal charge, or a positive covenant chain (C5).
- **Triggers** include planning permission, a disposal, or implementation. Ex-council sales (s? RTB is separate), ex-MOD and ex-NHS land often carry overage.
- **Handling.**
  1. Read the overage deed: the trigger, the percentage, the period (typically 15–80 years), and whether disposals of a single dwelling are excluded (most residential plot sales are).
  2. Get the beneficiary's certificate of compliance or release.
  3. If the buyer must give a deed of covenant, explain it.
  4. Lenders: a mortgagee-protection clause is needed.
  5. If the client plans an extension or an additional dwelling, quantify the exposure.

### C5. Positive covenants and the chain of indemnity covenants [COMMON]
BUILT (the indemnity covenant in the TR1). Deeper position:
- **Positive covenants do not bind successors at law** (Rhone v Stephens). They are kept alive by:
  - a chain of indemnity covenants, which weakens with every link; enforcement of an original covenantor against a long-dead person fails;
  - Halsall v Brizell [1957] Ch 169 benefit and burden: you can't use the road without paying for it (Thamesmead Town v Allotey [1998]: the benefit must be "relatively" related to the burden, and the successor must have a choice);
  - a rentcharge (estate rentcharge; D2);
  - a Form L/N restriction requiring a deed of covenant (A8).
- **Handling.** The TR1 indemnity covenant (panel 11 or 12: "the Transferee covenants … to observe and perform … and to indemnify the Transferor") is needed only where the seller gave one. Check the seller's own transfer.
- **Fence maintenance covenants** ("T marks"): these are not legally binding on successors as positive covenants. Advise.

### C6. Estate management charges / estate rentcharges / "fleecehold" [COMMON on post-2000 estates]
BUILT (`ESTATE_CHARGE`). Deeper position:
- **Detection**:
  - the TP1 (the transfer of part from the developer) or later transfers;
  - an "estate rentcharge" under s2(4) Rentcharges Act 1977 (to secure the costs of maintaining open spaces and roads);
  - a management company as a party;
  - TA6 Other charges.
- **[CHANGED / uncertain]** Leasehold and Freehold Reform Act 2024 Part 5 (ss75–113, estate management) will give freehold estate payers rights: transparency, challenge at the tribunal, management changes, and a redress scheme. As of late 2026, secondary sources say these provisions are drafted but **not commenced**. The Government's 15 July 2026 statement on next implementation phases was not checked for Part 5. Verify the commencement before telling clients they have statutory rights.
- **s121 LPA remedies for estate rentcharges** are **unchanged** by s113 LFRA 2024, which reaches only "regulated" rentcharges (see D1). Arrears of an estate rentcharge for 40 days can still found possession or a lease to trustees. Lenders hate this. The Handbook requires the s121 position to be reported. Get the deed of variation excluding s121, or insurance.
- **Handling steps.**
  1. Get the management company's estate pack: charges, arrears, accounts and reserve.
  2. Get the deed of covenant to the company (Form L/N).
  3. Check the s121 exposure and get insurance.
  4. Advise on cost rises.

**Sources.**
- https://www.legislation.gov.uk/ukpga/2024/22/contents
- https://www.legislation.gov.uk/ukpga/1977/30/section/2

---

## D. Ownership and boundaries

### D1. Rentcharges (non-estate) [OCCASIONAL; regionally COMMON in Manchester, Bristol, Bath and Lancashire]
BUILT (`RENTCHARGE`). Key **[CHANGED]** law:
- **The Rentcharges Act 1977.**
  - No new rentcharges after 22 August 1977, except estate rentcharges and family trust charges.
  - Every remaining rentcharge is **extinguished 60 years after the Act came into force or after the date it first became payable, whichever is later.** Most will be extinguished on **22 August 2037** (s3).
  - Owners can apply to **redeem** using the Secretary of State's formula (MHCLG redemption, form and fee; s8).
- **The LFRA 2024 s113, in force 24 July 2024**, inserts ss120A–122A LPA:
  - A "**regulated rentcharge**" is one that could not be created under s2 RA 1977, so in practice an ordinary rentcharge, not an estate rentcharge.
  - For regulated rentcharges, the s121 remedies (entry into possession, a lease to trustees) are **removed** on and after **27 November 2023**. They are replaced by a debt claim only.
  - A demand notice must be served 30 days before any action. It must state the arrears calculation and a copy of the creating instrument (s120B/C).
  - Regulations may cap administration charges (s120D).
- **Handling steps.**
  1. Last receipt or apportionment. Advise on the 2037 extinguishment.
  2. A **regulated** rentcharge is now **less of a lender problem**, but Part 2s may lag. Report as the Handbook still requires.
  3. Offer redemption (often small sums), or insurance for an untraceable owner. Rentcharge collection companies may charge fees. Section 120D caps are pending.
  4. Watch for a **lease granted under s121 before 27 November 2023** (a "rentcharge lease"), which may be registered on the title. It is fatal until surrendered.

**Sources.**
- https://www.legislation.gov.uk/ukpga/2024/22/section/113
- https://www.legislation.gov.uk/ukpga/1977/30
- https://www.gov.uk/guidance/redeem-a-rentcharge

### D2. General boundaries rule, determined boundaries, and plan discrepancies [COMMON]
BUILT (Something Happened). Deeper position:
- **The general boundaries rule** (s60 LRA): the title plan shows the general position, not the exact line. Discrepancies of a few centimetres are not a defect. Advise, and don't escalate.
- **A larger discrepancy**: the garden or garage is outside the red edging, or the fence line differs by a metre or more. Overlay the Ordnance Survey map against what is on the ground and the survey. Ask why. The routes:
  - an alteration of the register (Sch 4 LRA) where a **mistake** was made at first registration; HMLR's "mapping correction";
  - **determined boundary** application (s60(3), form DB) with a surveyor's plan accurate to OS standards. Notice goes to the neighbour. A dispute goes to the FTT;
  - a boundary agreement with the neighbour (it can be noted). This is not a disposition if it only clarifies, but it is a transfer of land if it moves the line;
  - possessory title (D4).
- **The Supreme Court in Brown v Ridley [2025] UKSC 7** suggests determining the s60 boundary first can sidestep an adverse possession fight.

**Sources.**
- PG 40 Supplement 3 (Boundaries): https://www.gov.uk/government/publications/land-registry-plans-boundaries
- https://www.legislation.gov.uk/ukpga/2002/9/section/60

### D3. Adverse possession (registered land: Sch 6 LRA, 10 years; unregistered: 12 years under the Limitation Act) [OCCASIONAL]
BUILT (stat dec, possessory application, indemnity). Deeper and **[CHANGED]** points:
- **Registered land.**
  - After **10 years'** adverse possession, the squatter applies (form ADV1). HMLR notifies the proprietor, who has 65 business days to serve a counter-notice (form NAP).
  - If a counter-notice is served, the application fails unless one of three conditions applies (para 5): estoppel; some other right; or the **boundary condition**. The boundary condition requires that:
    - the land is adjacent;
    - the boundary has not been determined;
    - for at least 10 years of the possession the squatter reasonably believed the land was theirs.
  - **[CHANGED] Brown v Ridley [2025] UKSC 7** held that the 10 years of reasonable belief need **not** end at the application date. Any 10-year window within the possession period suffices. This makes boundary-condition claims viable more often.
  - If the proprietor does not evict within 2 years of a rejection, the squatter can reapply and **must** be registered (para 6).
- **Transitional.** Where 12 years were completed **before 13 October 2003** on registered land, the proprietor held on trust for the squatter (s75 LRA 1925). The squatter is entitled to be registered (Sch 12 para 18).
- **Unregistered land.** 12 years (s15 Limitation Act 1980) extinguishes the paper owner's title. Apply for first registration with possessory title.
- **Lender reality.** The strip is often excluded from the valuation. Many lenders won't lend against possessory land, so treat it as unsecured garden. Insure.
- **Crown land** needs 30 years; the foreshore 60.

**Sources.**
- PG 4 (Adverse possession of registered land): https://www.gov.uk/government/publications/adverse-possession-of-registered-land
- PG 5 (Adverse possession of unregistered land).
- https://supremecourt.uk/cases/press-summary/uksc-2024-0044

### D4. Possessory title on a garden strip, or a separately registered strip [COMMON on older estates]
**How it shows up.**
- A second title number covering only a strip, with "Title possessory".
- Or the main title includes land added later by possessory application.

**Handling.**
- Combine A1 (upgrade after 12 years: is it already over 12 years?) and D3.
- Insure.
- The lender is told and may exclude the strip.
- Make sure the strip is in the contract and transfer. Engine: `additional_title_read`.

### D5. Coastal, riverbank and lake land (riparian rights, accretion and diluvion, erosion) [OCCASIONAL; RARE-CATASTROPHIC for clifftop]
**How it shows up.**
- Title plans show the "mean high water" or the "centre of the river".
- The TA6 6th edition reportedly asks about coastal erosion and flooding **[CHANGED; verify the wording]**.
- The flood and environmental search.
- The Environment Agency's National Coastal Erosion Risk Map (NCERM, updated 2024).

**The law.**
- **Riparian owners** own to the centre (ad medium filum aquae) by presumption. They have the right to water flow and fishing, and duties to maintain the bank and not obstruct flow (Land Drainage Act 1991).
- Consent is needed for works near a main river (a flood risk activity permit).
- **Accretion and diluvion**: gradual change moves the boundary (Southern Centre of Theosophy v South Australia [1982] AC 706). A sudden avulsion does not.
- The **foreshore** is presumed Crown Estate property.
- Coastal erosion: no compensation is available, and there is no duty on the state to protect. Insurance does not cover erosion.

**Handling steps.**
1. Get the erosion risk (NCERM) and the shoreline management plan policy ("no active intervention" is a red flag).
2. Lenders may decline. Report.
3. Get the riparian obligations (EA guidance "Living on the edge").
4. Riverside moorings: check the right to moor, and Crown Estate or navigation authority (CRT) licences.

**Sources.**
- https://www.gov.uk/guidance/owning-a-watercourse
- https://www.gov.uk/check-coastal-erosion-risk

### D6. Land Registry indemnity and rectification of the register [RARE]
**The law.**
- Sch 4 LRA: alteration (including **rectification**, which is an alteration correcting a mistake that **prejudicially affects** a registered proprietor).
- Against a proprietor in possession, rectification needs their consent, or that they caused or contributed to the mistake by fraud or lack of care, or that it would be unjust not to rectify (Sch 4 paras 3 and 6).
- Sch 8: an indemnity for loss from rectification, or from a mistake whose correction would involve rectification.
- There is no indemnity where the claimant caused the loss by fraud, or wholly by lack of care. It is reduced for contributory carelessness.
- Swift 1st v Chief Land Registrar [2015] EWCA Civ 330: a lender under a forged charge gets an indemnity. Antoine v Barclays [2018] EWCA Civ 2846; NRAM v Evans [2017] on void and voidable.

**Practical.**
- **A buyer is protected**: a registered disposition for value takes free of unprotected interests (s29).
- **But** a forged transfer **to** your seller (an "upstream" fraud) can be rectified against your client. The client is then indemnified in money, not land.
- A conveyancer whose lack of care contributed to the mistake may face HMLR **recourse** (Sch 8 para 10).

**Sources.**
- https://www.legislation.gov.uk/ukpga/2002/9/schedule/4
- https://www.legislation.gov.uk/ukpga/2002/9/schedule/8
- PG 39 (Rectification and indemnity): https://www.gov.uk/government/publications/rectification-and-indemnity

### D7. Title fraud and seller impersonation (Dreamvar, P&P, empty unmortgaged property) [RARE-CATASTROPHIC]
**How it shows up.** The risk markers, extending `SELLER_IDENTITY_RISK`:
- The property is mortgage-free.
- It is empty, tenanted or a second home, or the owner is abroad, elderly or deceased.
- The seller is not living there.
- The sale is fast or below market value.
- The seller insists on a quick exchange and completion.
- The seller has a new email or phone, or a newly instructed seller's solicitor with no history.
- The seller's solicitor was instructed remotely. Their firm is new or a branch office (the cloned-firm risk).
- The proceeds go to an account not in the seller's name, or abroad.
- The register address for service is the property itself, which is empty.
- No Form LL is in place.

**What it holds.** Exchange. The buyer's lender and the buyer must be protected.

**The law.**
- **Dreamvar (UK) v Mishcon de Reya; P&P Property v Owen White & Catlin [2018] EWCA Civ 1082.** The buyer's solicitor was not negligent but was in **breach of trust** for releasing money to a fraudster. It was **refused** s61 Trustee Act relief. The seller's solicitors were also liable: breach of the Code for Completion by Post undertaking and breach of trust. Innocent firms can bear the loss.
- **The 2019 Code for Completion by Post** (from 1 May 2019): the seller's solicitor's undertaking about authority is to be read as the authority of the **true** seller, the person entitled to convey. **[Sources differ on how much this extends liability.]**

**Handling steps.**
1. Buyer side: requisitions on the seller's solicitor's identity checks. Check the SRA register and the Law Society Find a Solicitor, and the firm's bank details by independent call.
2. Ask the seller's solicitor to confirm they have met the seller, verified identity to Law Society property fraud standards, and checked ownership against the register (prior registered transfer, mortgage history).
3. Ask the seller to answer questions only the true owner would know.
4. Consider a seller-ID verification service, for example an HMLR-compliant digital identity standard.
5. Seller side (our client): advise on **HMLR Property Alert** (free alerts) and a Form LL restriction (A17) for empty or rented property.
6. Report to the lender any risk factor the Handbook lists. This covers, among others, a seller owning less than 6 months, a sale at undervalue, and unusual payment routes (Handbook Part 1 on "Fraud" and "Sale at undervalue/back-to-back").

**Sources.**
- https://www.lawsociety.org.uk/topics/property/property-and-registration-fraud
- https://www.lawsociety.org.uk/topics/property/code-for-completion-by-post
- https://www.gov.uk/guidance/property-alert
- https://www.legalfutures.co.uk/latest-news/dreamvar-ca-finds-sellers-solicitor-liable-for-imposter-fraud-but-buyers-conveyancer-still-on-the-hook-too

### D8. Lost or forged deeds; forged previous transfer [OCCASIONAL]
Lost deeds are BUILT for unregistered land. Deeper position:
- **Registered land**: lost deeds don't matter, because the register is the title. The exception is documents referred to on the register ("a Conveyance dated … contains covenants, but no copy was supplied on first registration"). That gives the "**copy covenants not supplied**" entry: "No copy of the deed … was supplied on first registration".
  - Handling: advise. Insurance is for unknown covenants.
- **A forged earlier transfer** (an upstream fraud) found on investigation: halt. HMLR can rectify (D6).
- **Unregistered land, deeds lost**: a stat dec of loss, a reconstituted epitome from copies held by lenders or old solicitors, a possessory first registration or an application for absolute title with the registrar's discretion (PG 2: "first registration of title where deeds have been lost or destroyed").

**Sources.**
- PG 2: https://www.gov.uk/government/publications/first-registration-of-title-where-deeds-have-been-lost-or-destroyed

### D9. Party walls and party structures (Party Wall etc. Act 1996) [OCCASIONAL]
**How it shows up.**
- TA6 Notices and proposals (has a party wall notice been served or received?).
- TA6 Alterations (loft or basement works).
- A neighbour's ongoing works.

**What it holds.** Exchange (to know the obligations).

**Handling steps.**
1. Get any party wall notice, **award** and schedule of condition. Award obligations (e.g. making good damage, security for expenses) attach to the "owner" for the time being. An incoming buyer may inherit an obligation or a benefit. **[Successor liability under awards is debated. Advise and take an indemnity or retention from the seller.]**
2. Works were done by the seller without notice: the neighbour has a common-law claim (nuisance or trespass). There is no statutory penalty, but there may be a claim for damage. Use insurance, or the seller's indemnity.
3. A neighbour's notice is pending: the buyer inherits the right to appoint a surveyor. Transfer the role formally.

**Sources.**
- https://www.gov.uk/guidance/party-wall-etc-act-1996-guidance

### D10. A proprietor that is a dissolved company (bona vacantia; Crown disclaimer and escheat) [OCCASIONAL; RARE-CATASTROPHIC where the dissolved company is the freeholder of a block or the owner of the access road]
**How it shows up.**
- The registered proprietor is a company. Companies House shows it as "dissolved".
- A strip, road or freehold reversion is owned by a dissolved developer.
- **[CHANGED]** The PG 78 August 2026 update adds a section on the **dissolution of overseas entities**: dissolution abroad can end a registered title, and foreign restoration does not necessarily revive it in English law.

**The law.**
- On dissolution, all property vests in the Crown as **bona vacantia** (s1012 CA 2006). This means the Government Legal Department's Bona Vacantia Division, or the Duchy of Lancaster or Cornwall in their areas.
- The Crown may **disclaim** (s1013). A disclaimed freehold **escheats** to the Crown Estate. A disclaimed **lease** is extinguished, so a flat lease held by a dissolved company disappears. Vesting orders are possible (s1017).
- Restoration of the company reverses the vesting (s1028/1034).

**Handling steps.**
1. Sale by a dissolved company: impossible. The company must be restored first (administrative restoration s1024 within 6 years; court restoration s1029), or the buyer buys from the BVD. The BVD sells at market value, gives no title guarantee, and insists on its own contract.
2. A dissolved landlord or management company: see the leasehold domain. Restoration, or a Right to Manage, or a collective enfranchisement.
3. A dissolved owner of an access strip: get a deed of easement from the BVD, or insure.
4. A dissolved chargee: a DS1 from the BVD, or a court order.

**Sources.**
- https://www.gov.uk/guidance/bona-vacantia-dissolved-companies-and-limited-liability-partnerships
- https://www.legislation.gov.uk/ukpga/2006/46/part/31/chapter/2
- https://www.lexisnexis.co.uk/legal/news/hmlr-updates-practice-guide-78

### D11. A deceased sole proprietor (sale by PRs) [COMMON]
BUILT. Traps:
- The buyer needs the **grant** (probate or letters of administration). Exchange is possible pre-grant only with a long-stop.
- PRs sell direct, without an assent to themselves (s36 AEA 1925; LRR r162). All proving PRs sign (s2(2) AEA for land, unless one is a trust corporation).
- The PRs' title guarantee is usually **limited**.
- The s36(6) AEA statement in the transfer protects the buyer if there was an earlier assent.
- A buyer from PRs is protected even if the grant is later revoked (s37 AEA, s27 AEA 1925).
- Where the will creates a trust, a **Form B or C restriction** may be on the register (A5).
- **A "grant de bonis non"** is needed if the sole PR died before finishing.
- **Inheritance Act claims**: a caveat or standing search. A claim under the Inheritance (Provision for Family and Dependants) Act 1975 is possible within 6 months of the grant. A buyer is protected (s? the PRs are protected only after distribution). A buyer for value is not affected.
- **The house is in the estate but the beneficiary is in occupation** (A18).

**Sources.**
- PG 62 (Personal representatives): https://www.gov.uk/government/publications/personal-representatives

### D12. A deceased joint proprietor (survivorship versus TiC; second trustee) [COMMON]
See A4. Additional traps:
- Inheritance by the survivor: the survivor becomes sole proprietor by applying with the death certificate (form? no AP1 fee? ASM? Actually just an application with the death certificate). This is good practice before sale but not essential.
- **Severance by conduct or a will**: a will cannot sever a joint tenancy. A **notice in writing** (s36(2)) can, even if never received, if posted to the last known address (Kinch v Bullard [1999]).
- If the deceased joint tenant had petitioned for divorce with a property adjustment pending, check the K16 and the court file. Severance may be argued.

### D13. An Overseas Entity proprietor (the ROE restriction) [OCCASIONAL]
**How it shows up.**
- The proprietor is an overseas company or other legal entity.
- The register has a restriction (entered automatically for registrations from 1 January 1999). It reads: no disposition by the proprietor unless the entity is registered with Companies House as an overseas entity (an OE ID), or an exception applies (Economic Crime (Transparency and Enforcement) Act 2022 Sch 4A LRA).

**What it holds.**
- Exchange (an OE ID check).
- Registration: a **transfer to an overseas entity buyer** is not registered unless the buyer has an OE ID and is up to date.
- Disposing without complying is a **criminal offence**.

**Handling steps.**
1. Seller is an OE: check the Companies House OE ID is live and the annual update is not overdue. An overdue update blocks the disposition.
2. Buyer is an OE: it must register first, which takes weeks (verification by a UK-regulated agent).
3. **[CHANGED]**
   - Trust information has been accessible on application since 2025.
   - Further targeted amendments came into force 9 July 2026, including pre-registration-period beneficial-owner disclosures.
   - The PG 78 August 2026 update covers dissolution (D10).
   Re-check PG 78 before building rules.

**Sources.**
- PG 78: https://www.gov.uk/government/publications/overseas-entities-pg78
- https://www.gov.uk/government/publications/register-of-overseas-entities-guidance-on-registration-and-verification

### D14. A garage or parking space on a separate title [COMMON]
BUILT (additional titles). Traps:
- The garage title is in **another name**, often a spouse, a parent or an old estate company. It needs that proprietor to transfer it.
- The garage is **leasehold** while the house is freehold. A short lease, a ground rent and its own management may apply.
- The garage is in a **block on a different estate** with no right of way to reach it.
- The garage is **unregistered** (bought in 1965 and never triggered). It needs its own epitome and FR1.
- The garage was never transferred: the seller uses it "by licence".
- The contract and TR1 must list **every** title. The SDLT return covers the total. For a mixed use or a separate dwelling, **linked transactions** apply.

### D15. Compulsory purchase orders, blight and safeguarding [RARE-CATASTROPHIC]
**How it shows up.**
- CON29 (road and rail schemes within 200m).
- The LLC1 (compulsory purchase orders are local land charges in some cases).
- HS2 and major-scheme safeguarding directions (the CON29 planning section, plus a separate HS2 search where relevant; HS2 Phase 2b cancelled in October 2023 and the safeguarding progressively lifted).
- A planning blight search.
- TA6 Notices and proposals.

**Handling steps.**
1. Get the order and scheme details. Advise on compensation (the Land Compensation Act 1961 and 1973; the home loss payment).
2. **A blight notice** (TCPA 1990 ss149–171). An owner-occupier whose property is blighted, who has made reasonable efforts to sell and could only sell at a substantially lower price, can serve a notice requiring the authority to purchase. A buyer who buys knowingly may not qualify for some schemes. Advise.
3. Lenders: report.
4. HS2: discretionary "Need to Sell" schemes exist.

**Sources.**
- https://www.gov.uk/guidance/compulsory-purchase-process-and-the-crichel-down-rules-guidance
- https://www.legislation.gov.uk/ukpga/1990/8/part/VI/chapter/II

### D16. First registration requisitions and an unregistered root that won't satisfy HMLR [OCCASIONAL]
BUILT (FR1 clock). Deeper position:
- Common requisitions are:
  - a missing link in the chain;
  - an unstamped or unexecuted document;
  - an unvacated pre-1926 mortgage (D17);
  - incomplete land charges searches against estate owners;
  - a plan too poor to identify the land.
- **Handling:** ask the seller to fix the epitome pre-exchange, using stat decs for gaps. Keep the FR1 clock with a contingency for requisitions, which extend the time but don't stop the 2 months from mattering for the transfer's validity (the application has to be **made** within 2 months, s6 LRA).

### D17. Old-system mortgages and pre-1926 mortgages [OCCASIONAL]
**How it shows up.**
- An unregistered epitome shows a mortgage with no receipt.
- A pre-1926 mortgage by conveyance of the fee simple: the LPA 1925 Sch 1 Part VII converted these into a 3,000-year term.
- Building society mortgages are discharged by a receipt (Sch 4 BSA 1986). Others are discharged by a statutory receipt endorsed (s115 LPA), which, if it names a payer who is not the mortgagor, may **transfer** the mortgage rather than discharge it (s115(2)).

**Handling steps.**
1. Check the receipt's form and who paid.
2. If it is missing, use a stat dec of repayment and the lender's confirmation, or a successor bank's confirmation.
3. Where the mortgage is ancient and the lender is defunct, HMLR may accept it under PG? with evidence. Insurance is possible.

### D18. Mines and minerals reserved, no surface entry, coal and brine [OCCASIONAL]
BUILT (`MINES_MANORIAL`). Deeper position:
- **Overriding.** Mines and minerals **remain** overriding in some cases (Sch 3 paras 7–9): coal; rights to mines and minerals created before 1898 on first registration; and those created before 1926 on first registration.
- **Detection**:
  - "except mines and minerals" in the property register;
  - "the mines and minerals are excepted" (the entire mineral estate is held by another title).
  Note whether the exception includes **rights of working, with or without compensation, and with or without surface entry**.
- **Searches**: the Coal Authority CON29M; cheshire brine (the Cheshire Brine Subsidence Compensation Board); tin mining (Cornwall); limestone and chalk (where relevant); and HMLR searches of the mineral title.
- **Handling steps.**
  1. Surface entry plus the power to work without compensation is a lender issue. Report it.
  2. Insure, e.g. a mines and minerals policy.
  3. A mining search is needed where the surface is at risk.

**Sources.**
- PG 65 (Registration of mines and minerals): https://www.gov.uk/government/publications/registration-of-mines-and-minerals

---

## E. Contracts and sales by unusual sellers

### E1. Sale by trustees (non-family trust or bare trust) [OCCASIONAL]
**Handling.**
- The trustees' authority comes from the trust deed (Form B certificate) and from TOLATA s6 powers.
- At least 2 trustees, or a trust corporation, receive the capital money (s27 LPA).
- Any consents required under s10 TOLATA must be obtained.
- Title guarantee: usually **limited**. Trustees may refuse a full guarantee.
- If one trustee is abroad, use a delegation under s25 Trustee Act 1925 (12 months maximum, notice to co-trustees), or a TDA 1999 s1 power where the trustee has a beneficial interest.

### E2. Sale by personal representatives [COMMON]
See D11. Title guarantee: **limited** or none. No TA6 personal knowledge: the 6th edition has guidance for PRs **[verify]**. Vacant possession: the property may have a resident family member.

### E3. Sale by an attorney (LPA or EPA) [OCCASIONAL]
BUILT (parties). Title traps:
- **Registered LPA**: get a certified copy of the LPA (OPG registration stamp). Check for restrictions on selling the home. The **"two trustees" trap**: an attorney who is also co-owner cannot be both trustees (s7 TDA 1999).
- **A pre-2007 EPA**: is it registered? Registration is required on mental incapacity.
- **A Financial Conduct "General Power of Attorney" (s10 PAA 1971)** ends on incapacity.
- **Gift to the attorney** or a sale at an undervalue to a family member: is it within the attorney's authority (s12 MCA, limited gift power)? Court of Protection approval may be needed.
- HMLR requires evidence of non-revocation: a certificate under s? (PG 9) if the transfer is more than 12 months after the power's date.
- Title guarantee: the **donor's** (usually full).

**Sources.**
- PG 9 (Powers of attorney and registered land): https://www.gov.uk/government/publications/powers-of-attorney-and-registered-land

### E4. Sale by a Court of Protection deputy [OCCASIONAL]
- The deputy order must authorise sale of the property; otherwise apply to the CoP. **A Form RR restriction** may be entered.
- Jointly owned property where a co-owner lacks capacity: the CoP must appoint a replacement trustee (s36(9) Trustee Act 1925). A **Form SS** restriction requires the CoP's consent to a disposition. Timescales are often 3–6 months or more. Exchange cannot happen until this is done.
- Title guarantee: the person lacking capacity's, given by the deputy (usually limited, in practice).

**Sources.**
- PG 19 Appendix B (RR, SS)
- https://www.gov.uk/become-deputy

### E5. Sale by an LPA receiver (receiver appointed under the mortgage's or LPA 1925's powers) [OCCASIONAL]
**Handling.**
- Get the deed of appointment.
- Check the mortgage's power to appoint, and that the power of sale arose (mortgage money due) and became exercisable (s101/s103 LPA as modified by the mortgage).
- The receiver usually sells **as agent of the borrower**, signing the TR1 in the borrower's name, with the **lender joining** to release its charge. Alternatively the lender sells as mortgagee (E6).
- **No title guarantee**. There are no replies to enquiries beyond the receivers' "no knowledge".
- Vacant possession is uncertain. There may be tenants or occupiers.
- The buyer must check that the receiver has the power to sell **free of subsequent charges**. The receiver often doesn't, unless the lender sells as mortgagee (s104(1)). Subsequent charges need discharge or the mortgagee's sale.
- Get the buyer's lender's acceptance.

### E6. Sale by a mortgagee in possession (repossession) [OCCASIONAL]
Shape BUILT. Title detail:
- The TR1 is executed by the mortgagee "**in exercise of its power of sale**". It overreaches the borrower's equity of redemption and **subsequent** charges (s104(1), s2 LPA). **Prior** charges are not cleared.
- A buyer need not inquire whether the power became exercisable (s104(2)). But if the buyer knows of an impropriety, the buyer is not protected.
- HMLR cancels the subsequent charges on the mortgagee's application (with a certificate that the power arose).
- **No title guarantee**. No TA6.
- **Occupiers**: a borrower's family may still be in occupation. Possession orders and warrant execution apply.
- Tenants: unauthorised tenancies may not bind the mortgagee (Britannia BS v Earl [1990]), but an authorised one will.

### E7. Sale by a trustee in bankruptcy [OCCASIONAL]
- The TiB's title comes from the vesting on appointment (s306 IA). Register the TiB or produce the certificate of appointment (a Form J or bankruptcy restriction on the register).
- **Jointly owned home**: the TiB has only the bankrupt's share. The co-owner must agree, or the TiB applies for an order for sale (s14 TOLATA; s335A IA: after one year, the creditors' interests prevail unless the circumstances are exceptional).
- **The three-year rule** (s283A IA): the bankrupt's home re-vests in the bankrupt if the TiB has not realised it or applied within 3 years of the bankruptcy. Check the dates. If it has re-vested, the bankrupt sells.
- **No title guarantee**.

### E8. Sale by a liquidator or administrator (corporate seller) [OCCASIONAL]
- **Liquidator**: the company sells acting by its liquidator (IA Sch 4). Get the certified appointment.
- **Compulsory liquidation**: dispositions after the petition are void unless validated by the court (s127 IA). Check the petition date.
- **Administrator** (Sch B1 para 59/60): an administrator can sell free of floating-charge assets (para 70). Fixed-charge assets need the chargee's consent or a court order (para 71).
- **No title guarantee**. There may be no personal knowledge. Get "no-liability" clauses in the contract.
- Check a dissolved company (D10) has not been dissolved since.

### E9. Title guarantee: full, limited or none, in each case [COMMON; the reference table]
| Seller | Usual guarantee | Notes |
|---|---|---|
| Owner-occupier | Full | s2, s3(1) LP(MP)A: right to dispose, further assurance, free from all charges other than ones the seller doesn't and couldn't reasonably know about |
| Trustees | Limited | s3(3): only that the seller has not encumbered it since the last disposition for value |
| PRs | Limited (or none) | |
| Attorney | Donor's (usually full) | |
| Deputy | Limited (usually) | |
| LPA receiver | None | |
| Mortgagee | None | |
| TiB / liquidator / administrator | None | |
| Bona vacantia (Crown) | None | |
| Company (solvent) | Full | |

**Handling.**
- The buyer's solicitor advises the client that a reduced or no guarantee means less recourse.
- Insurance for title defects is sometimes required by the buyer's lender.
- Modifications in the contract (SCS 4.6.2) cut down the covenants for known matters. Check that the contract does not excessively exclude.

**Sources.**
- https://www.legislation.gov.uk/ukpga/1994/36/part/I

### E10. Sub-sales, back-to-back transactions and transfers of rights [OCCASIONAL; RARE-CATASTROPHIC as a fraud vehicle]
**How it shows up.**
- The seller is not the registered proprietor but has exchanged to buy it.
- The proprietor and seller differ.
- `OWNED_UNDER_SIX_MONTHS`.

**What it holds.**
- Exchange.
- **The lender must be told** (Handbook: the seller does not own the property, or has owned it for less than 6 months; back-to-back). Many lenders refuse.

**Handling steps.**
1. Get the head contract. Check it permits a sub-sale or assignment (SCS 1.5 prohibits transfer of the benefit unless waived).
2. The transfer comes **direct** from the registered proprietor to our client, at their direction (both prices disclosed).
3. SDLT: since 2013, sub-sale relief has been replaced by **FA 2003 Sch 2A (transfer of rights)**. This is relevant to the middle party, not the end buyer. The end buyer pays SDLT on its own consideration.
4. Report the uplift to the lender and to the client's valuer.
5. Consider AML and mortgage fraud indicators.

**Sources.**
- https://www.legislation.gov.uk/ukpga/2003/14/schedule/2A

### E11. Options and pre-emption rights in favour of others [OCCASIONAL]
See A13. On a sale where the seller is bound by a pre-emption, the **pre-emption notice must be served and declined or expired** before exchange. A purchase in breach gives the grantee priority (s115 LRA). Options granted on new estates for unbuilt land can affect a plot: these are developer options over adjoining land, and are usually harmless to the plot.

### E12. Auctions: the special conditions trap, the buyer's premium and SDLT [OCCASIONAL]
Shape BUILT. Deeper position:
- **Pack review** before bidding. The Common Auction Conditions (4th edition) or the auctioneer's conditions apply; the **special conditions** often:
  - make the buyer pay the seller's legal costs, search costs and an "**administration fee**";
  - impose arrears of ground rent or service charge;
  - include a "buyer deemed to know" clause;
  - exclude replies to enquiries.
  Exchange happens at the **hammer** (or on signing the memorandum). There is no cooling off. Completion is typically 20 business days, and the deposit is 10% plus the buyer's fee.
- **SDLT** (HMRC SDLTM03740): a buyer's premium that is really the vendor's auction fee, which the buyer agrees to pay, **is chargeable consideration**. A genuine participation or registration fee that is not for the property is not. Reimbursement of **the seller's** legal costs or search fees under the special conditions is likely chargeable consideration (given for the property; SDLTM03720). **[Note the HMRC manual updates of 27 January 2026 after the Court of Appeal's Mudan decision; verify their effect on fees.]**
- **Modern Method of Auction** (the "reservation fee", 28/56 days to exchange or complete): this is a reservation agreement, not a contract. Check the fee's refundability. Its SDLT treatment depends on whether it is paid to the seller or to the auctioneer.
- **Lender**: most mortgage offers will not be ready by the hammer. Advise the client on funding risk and bridging.
- **Unregistered or defective title** is common at auction. Insure in the pack.

**Sources.**
- https://www.gov.uk/hmrc-internal-manuals/stamp-duty-land-tax-manual/sdltm03740
- https://www.gov.uk/hmrc-internal-manuals/stamp-duty-land-tax-manual/sdltm03720
- RICS Common Auction Conditions.

### E13. Contract races [OCCASIONAL]
- The seller's solicitor must tell every prospective buyer's solicitor, at once, that a race is happening and its terms (Law Society practice note: contract races, which reflects the old Solicitors' Practice Rule 6A, now a good-practice and professional-conduct expectation). Confirm in writing.
- The buyer's solicitor advises the client of the costs risk (searches, survey).
- The first to present a signed contract with the deposit wins, on the terms set.
- Engine: this is a typed event that is already BUILT according to commit 4c81cc4c. Here the title-level point is: **don't** commit search costs until the client accepts the risk.

**Sources.**
- https://www.lawsociety.org.uk/topics/property/contract-races

---

## F. Further oddities worth their own cases

### F1. A title with a registered lease or rights for a phone mast, solar panels or a wayleave [OCCASIONAL]
**How it shows up.**
- The charges register: "Lease dated … to [solar provider] for 25 years of the roof space".
- Electricity Act 1989 Sch 4 wayleaves.
- Electronic Communications Code (telecoms masts) agreements.

**Handling.**
- A **rent-a-roof** solar lease is a lender red flag. Lenders require compliance with RICS or the Council of Mortgage Lenders' (now UK Finance) solar panel requirements, and a deed of variation if the lease doesn't meet them.
- Buy out or transfer the solar lease.
- Check the TA6 Services answers. Get the provider's consent.

### F2. A shared driveway or turning area held in common, owned by both neighbours [COMMON]
- The title plan shows a "**tenancy in common**" of the driveway, or the drive is in a separate title jointly owned.
- Check: a trust of land between the two owners, rights of way over the drive, maintenance contributions.
- On sale, the seller's share must be transferred with the house.

### F3. Pending application or a cancelled AP1 that would change the title [OCCASIONAL]
BUILT for pending. Note also:
- The seller's **own** application to remove a restriction or note an easement, still pending.
- Ask for the application reference. An HMLR "**early completion**" policy can complete an application with outstanding requisitions on a discharged charge in some cases.

### F4. A freehold house with a lease of part (the garden or a cellar)
- **A long lease of part of the plot from the council or a utility**: the garden is held on a separate leasehold title (e.g. a railway-side strip leased from Network Rail, or a canal-side strip from the Canal & River Trust).
- Handle as D14.

### F5. Proprietor's name differs from the seller (marriage, deed poll, transliteration, typo) [COMMON]
- Get evidence (a marriage certificate, a deed poll or enrolled deed, or a stat dec of identity). Send it with the AP1. HMLR may update the name (form AP1 with evidence) so that the TR1 is executed in the new name "formerly known as".

### F6. A property subject to a court order for sale or a freezing injunction [RARE-CATASTROPHIC]
**How it shows up.**
- A restriction in favour of the court (a freezing order).
- A pending land action.
- An HMLR "restriction under a freezing order".
- A POCA 2002 restraint order (a restriction by the CPS or a receiver).

**Handling.** No disposition without the court's consent. A POCA restraint is criminal. Halt and advise. Variation of the order needs the court and the prosecutor.

### F7. Agricultural property: a tenancy under the Agricultural Holdings Act 1986, or a farm business tenancy [RARE for residential]
- A farmhouse sale with land subject to an AHA 1986 tenancy (security of tenure, succession rights for two generations).
- Handle with the BTL tenancy pattern, plus specialist advice.

### F8. Property in a conservation area, listed building or Article 4 direction
This belongs to the planning domain, but the title-related part is: the listed building entry is a local land charge; the "curtilage listing" of outbuildings; and the Planning (Listed Buildings) Act 1990 s9 criminal liability attaches to the owner at the time of works, while the enforcement notice binds the new owner. Indemnity insurance is unavailable for listed building consent breaches. Covered in commit 4c81cc4c.

### F9. Overlapping title (double registration) [RARE-CATASTROPHIC]
- HMLR has occasionally registered the same land in two titles, e.g. a strip in two neighbours' titles.
- Detect: the index map search (SIM) shows "the land is affected by another registered title".
- Handle: HMLR rectifies through Sch 4. Indemnity under Sch 8 is possible.

### F10. Undervalue transactions (IA s339/s423) in the title history
- **How it shows up**: a previous transfer within the last 2 years (5 years for an insolvency 'connected person'), or a **gift**: "transfer for no value" or "consideration £1" on the register (the price-paid entry shows "for no consideration" or nothing).
- **Risk**: if the donor becomes bankrupt within 5 years of the gift, the TiB can apply to set it aside (s339). A buyer in good faith for value is protected (s342(2)), but **lenders require** insurance (transaction-at-undervalue indemnity, often required by the Handbook if the gift was in the last 2 or 5 years).
- **Handling**: a statutory declaration of solvency from the donor, plus insurance.

---

## Summary table (case → class → one-line handling)

Each entry gives the case name, its class (see the key at the top), and the handling.

### A. Classes of title and registration
- **A1 Possessory, qualified or good leasehold title** (OCCASIONAL): UT1 upgrade (s62: possessory is upgradeable after 12 years; good leasehold by deducing the freehold) or defective-title insurance; report to the lender.
- **A2 Caution against first registration** (OCCASIONAL): WCT withdrawal before exchange, or CCT cancellation (15 business days); s77 damages for a caution lodged without cause.
- **A3 Old caution against dealings or inhibition** (OCCASIONAL): WCT withdrawal or CCD cancellation; an inhibition needs a court order or proof it has lapsed.
- **A4 Form A and deceased tenants in common** (COMMON): a second trustee appointed by deed and both trustees sign, or RX3 with sole-entitlement evidence; check for an unregistered severance; the 1964 Act on unregistered land.
- **A5 Form B and Form C** (OCCASIONAL): a conveyancer's certificate on the AP1; check the trust deed's power of sale and any s10 consents.
- **A6 Form J and Form K** (COMMON): get the redemption figure, the co-owner's authority, an undertaking, the notice given and RX4 withdrawal; no indemnity route; check s283A.
- **A7 Charging order on the legal estate** (COMMON): note whether it is interim or final; redeem with interest; UN2, CN1 or a court discharge; the case is fatal if the debt exceeds the equity.
- **A8 Form L/N restriction where the named company is defunct** (COMMON): restore the company, or disapply with RX2 (s41(2)); a deed of covenant and membership transfer; the fee on the completion statement.
- **A9 Charity restriction (Forms E/F)** (OCCASIONAL): s117–122 Charities Act compliance and the transfer statements; check the historical transfers.
- **A10 Help to Buy equity loan** (COMMON): RICS valuation, redemption statement, undertaking, then the ATC; the ATC or valuation expiring at completion is the trap; DS1 or the deed of release.
- **A11 s157 HA 1985 rural resale covenant** (RARE-CATASTROPHIC): a breach makes the disposal void; get evidence of the buyer's 3 years locally and the council's certificate; tell the lender.
- **A12 s106, First Homes or a discounted sale** (OCCASIONAL): the eligibility certificate, the discount check, a mortgagee-in-possession clause for the lender.
- **A13 Unilateral or agreed notices (options, pre-emption, estate contracts)** (OCCASIONAL): UN2, UN4 or CN1; pre-emption notice served and expired; check perpetuity on older options.
- **A14 Home rights notice** (OCCASIONAL): HR4 release or evidence of the decree or death before exchange; an occupier's waiver separately.
- **A15 Pending land action** (RARE-CATASTROPHIC): halt; withdrawal or court discharge before exchange; uninsurable.
- **A16 Bankruptcy notice or restriction and the K16** (OCCASIONAL): the TiB is the seller; s86(5) and s284 protection; resolve namesake hits.
- **A17 Form LL anti-fraud restriction** (OCCASIONAL): the seller's conveyancer's certificate; confirm before exchange that they will give it.
- **A18 Overriding interests (Sch 3)** (COMMON): occupiers' releases; overreach by two trustees; the post-2013 interests still bind until the next disposition for value.
- **A19 Chancel repair** (OCCASIONAL): a notice is real liability; with no notice, insure if no disposition for value since 13 October 2013 or the land is unregistered; never contact the PCC first.
- **A20 Land in two authorities or across England/Wales** (OCCASIONAL): searches with both councils; apportion SDLT and LTT on a just and reasonable basis with two returns.

### B. Rights over land
- **B1 Prescriptive easement** (COMMON): a statutory declaration plus insurance, or a deed of grant; HMLR application later; don't approach the neighbour first.
- **B2 Vehicular access over common land or a green** (RARE-CATASTROPHIC): s68 is repealed, so rely on Bakewell prescription (20 years, a grantable right) or an express deed; report to the lender.
- **B3 Unadopted or private road** (COMMON): watch for private street works liability, a dissolved road owner and excessive use; deed of variation or insurance.
- **B4 Ransom strip** (RARE-CATASTROPHIC): overlay the highway extent plan; the strip transferred in or a grant; never exchange without it.
- **B5 Public right of way and the definitive map** (OCCASIONAL): diversion order if it is obstructed; the 2031 cut-off is announced for repeal (verify).
- **B6 Rights of light** (OCCASIONAL): check for exclusion clauses and light obstruction notices; advise; insurance for developers.
- **B7 Support, flying and creeping freehold** (OCCASIONAL): detect from plan notes; rights of support and entry; the lender's percentage limit; insurance.
- **B8 Drainage, build-over or a shared private drain** (COMMON): a retrospective build-over agreement or a CCTV survey or insurance; easement per B1.
- **B9 Parking rights** (OCCASIONAL): classify as easement, lease, transfer or licence (Moncrieff, the reasonable-use test); a deed or insurance.
- **B10 Whether a right can be an easement at all (Ellenborough, Regency Villas)** (OCCASIONAL): classify; recreational rights can be easements, but there is no maintenance duty.
- **B11 Highway encroachment** (OCCASIONAL): the extent plan; council position; a stopping-up order.
- **B12 Common land or village green** (RARE-CATASTROPHIC): correction under Sch 2 CA 2006 for mistaken registration; trigger events; halt if an application is pending.
- **B13 Tithes and corn rents** (RARE): no live liability other than chancel.
- **B14 Sporting rights and profits** (OCCASIONAL): advise; buy out a valuable reservation.
- **B15 Manorial rights notices** (OCCASIONAL): UN4 cancellation challenge; advise or insure.

### C. Covenants and burdens
- **C1 Restrictive covenants on use (business, Airbnb, caravans)** (COMMON): ask the client's intended use at onboarding; insure before any approach.
- **C2 Building scheme** (OCCASIONAL): any neighbour can enforce; check the dispute history; insurance may decline.
- **C3 s84 discharge or modification** (RARE): a post-completion option taking 6–18 months; s84(2) declaration where the beneficiary is unclear.
- **C4 Overage** (OCCASIONAL): read the trigger and the dwelling exclusion; certificate or deed of covenant; mortgagee protection.
- **C5 Positive covenants and the indemnity chain** (COMMON): Rhone, Halsall and the deed-of-covenant restriction; indemnity covenant in the TR1 only if the seller gave one.
- **C6 Estate charges and estate rentcharge** (COMMON): s121 still applies, so a deed of variation or insurance; LFRA Part 5 rights are not commenced (verify).

### D. Ownership and boundaries
- **D1 Rentcharge (regulated)** (OCCASIONAL, regionally COMMON): s121 remedies removed from 27 November 2023 (in force 24 July 2024); extinguished in 2037; redeem or insure; check for a pre-2023 s121 lease.
- **D2 General or determined boundaries, plan discrepancy** (COMMON): small differences are advice only; large ones go to alteration, a DB application, a boundary agreement or possessory title.
- **D3 Adverse possession** (OCCASIONAL): 10 years under Sch 6, 12 years on unregistered land; Brown v Ridley widens the boundary condition; lenders exclude the strip.
- **D4 Possessory strip title** (COMMON): check whether 12 years have run, so upgrade; insure; include it in the contract.
- **D5 Coastal and riverbank land** (OCCASIONAL, RARE-CATASTROPHIC on clifftops): NCERM and the shoreline policy; riparian duties; lender.
- **D6 Rectification and indemnity** (RARE): Sch 4 and Sch 8 LRA; an upstream forgery can be rectified against the client, who is compensated in money.
- **D7 Seller impersonation** (RARE-CATASTROPHIC): red-flag scoring; verify the seller's solicitor; Dreamvar breach of trust; Property Alert and Form LL.
- **D8 Lost or forged deeds, copy covenants not supplied** (OCCASIONAL): insurance; PG 2 route; halt if a forgery is found.
- **D9 Party wall award or notice** (OCCASIONAL): get the award; seller's indemnity or retention; assign the surveyor role.
- **D10 Dissolved company proprietor** (OCCASIONAL, RARE-CATASTROPHIC): bona vacantia; restoration or buy from the BVD; a disclaimed lease is extinguished; PG 78 dissolution of overseas entities.
- **D11 Deceased sole proprietor** (COMMON): the grant; all proving PRs sign; limited guarantee; s36(6) statement; Form B or C.
- **D12 Deceased joint proprietor** (COMMON): A4 plus Kinch v Bullard severance by notice.
- **D13 Overseas entity** (OCCASIONAL): a live OE ID and an up-to-date annual update, or the disposition is blocked; criminal offence; changes in 2025–2026.
- **D14 Separate garage title** (COMMON): another proprietor, leasehold, unregistered or licence-only; every title in the TR1.
- **D15 Compulsory purchase or blight** (RARE-CATASTROPHIC): compensation advice; blight notice; HS2 schemes; lender.
- **D16 First registration requisitions** (OCCASIONAL): fix the epitome before exchange; the FR1 must be made within 2 months.
- **D17 Pre-1926 or old-system mortgage** (OCCASIONAL): check the receipt form (s115(2) transfer trap); stat dec plus insurance.
- **D18 Mines and minerals** (OCCASIONAL): rights of working and surface entry; Coal Authority, brine and tin searches; lender.

### E. Contracts and sales
- **E1 Trustees selling** (OCCASIONAL): two trustees; s10 consents; limited guarantee.
- **E2 Personal representatives selling** (COMMON): limited guarantee; no personal knowledge in replies.
- **E3 Attorney selling** (OCCASIONAL): the registered LPA; the s7 TDA trap; a CoP order for gifts; the donor's guarantee.
- **E4 Deputy selling** (OCCASIONAL): the deputy order authorising sale; Form RR or SS; s36(9) replacement trustee.
- **E5 LPA receiver selling** (OCCASIONAL): the appointment deed and powers; the lender joins; no guarantee.
- **E6 Mortgagee in possession selling** (OCCASIONAL): s101–104; subsequent charges cleared, prior charges not; occupiers.
- **E7 Trustee in bankruptcy selling** (OCCASIONAL): s306 vesting; the co-owner or s335A; the s283A three-year re-vesting.
- **E8 Liquidator or administrator selling** (OCCASIONAL): s127 validation; para 71 for fixed charges; no guarantee.
- **E9 Title guarantee table** (COMMON): advise on the reduced recourse; check the contract's modifications.
- **E10 Sub-sale or back-to-back** (OCCASIONAL, RARE-CATASTROPHIC): transfer direct from the proprietor; lender disclosure; Sch 2A SDLT.
- **E11 Options or pre-emption binding the seller** (OCCASIONAL): the notice served and expired before exchange.
- **E12 Auction** (OCCASIONAL): review the special conditions before bidding; a buyer's premium that is the vendor's fee and the seller's costs are chargeable for SDLT; MMoA reservation fee.
- **E13 Contract race** (OCCASIONAL): written disclosure to all buyers; advise the client before spending on searches.

### F. Further oddities
- **F1 Solar roof lease or telecoms** (OCCASIONAL): the lender's solar requirements; deed of variation or buy-out.
- **F2 Driveway owned in common** (COMMON): transfer the share; maintenance terms.
- **F3 The seller's own pending HMLR application** (OCCASIONAL): get the reference; hold until it completes.
- **F4 Lease of part of the garden** (OCCASIONAL): handle as D14.
- **F5 Name mismatch** (COMMON): evidence with the AP1.
- **F6 Freezing or POCA restraint order** (RARE-CATASTROPHIC): halt; a court order is needed.
- **F7 Agricultural tenancy** (RARE): specialist advice.
- **F8 Listed building (title part)** (OCCASIONAL): uninsurable for consent breaches; enforcement binds the new owner.
- **F9 Double registration** (RARE-CATASTROPHIC): HMLR rectification and indemnity.
- **F10 Gift or undervalue in the title history** (COMMON): solvency declaration plus insurance; s342 protection.

## Flags: uncertain or recently changed (verify before building)
1. **The TA6 6th edition (2025)** reportedly replaced the 4th and 5th editions, and CQS firms were reportedly required to use it from 30 March 2026. The question wording and numbering (coastal erosion, mining, rights) were not verified.
2. **Rentcharges.**
   - LFRA 2024 s113: "regulated rentcharge" means one that could not be created under s2 RA 1977, so estate rentcharges are excluded. It has been in force since 24 July 2024 with effect back to 27 November 2023.
   - Lenders' Part 2s may still require s121 cover for regulated rentcharges. Check each lender.
3. **LFRA 2024 Part 5** (estate management charges) is believed **not commenced** as of late 2026. The July 2026 ministerial statement was not checked.
4. **The rights of way cut-off.** The 1 January 2031 date (SI 2023/1126) was announced in December 2024 to be repealed. Enactment status is unverified.
5. **s68 CROW repeal date.** Sources differ between 1 October 2006 and 1 October 2007 for England.
6. **Brown v Ridley [2025] UKSC 7** changes the boundary condition. Firm templates and the engine's adverse possession advice text may predate it.
7. **ROE.** Amendments came into force 9 July 2026, and PG 78 was updated in August 2026 (dissolution of overseas entities). Re-read PG 78.
8. **The 2019 Code for Completion by Post**: how far the seller's solicitor's "true seller authority" undertaking extends is debated.
9. **SDLT on auction fees.** HMRC SDLTM was updated on 27 January 2026 after Mudan. The effect on fees and reimbursements was not verified.
10. **Chancel on unregistered land** (A19) and **successor liability under party wall awards** (D9): both verified only by secondary reasoning.
11. **HTB valuation and ATC timings.** Process details (portal, desktop valuation) are from 2024–25 guidance.
12. **Local Land Charges migration** to the HMLR register is ongoing; it varies by authority.
13. **Charities Act purchaser protection subsections** (A9) and the **s? references marked with "?"** throughout are not pinned down.
