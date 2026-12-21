# Edge-case catalogue: the building and the physical property (England & Wales)

Research for CONVEYi, written 21 December 2026. This goes deeper than `docs/eventualities/property.md`. That file already covers these at headline level, mostly as one issue each: 3.1–3.8 (planning, building regs, FENSA, Part P, enforcement, listed, Article 4/TPO, CIL/s106), 4.4–4.13 (flood, contaminated land, mining, radon, HS2/CPO, septic, private water, build-over, knotweed, subsidence), 7.8–7.9 (BSA certificates, EWS1) and 8.1–8.3 (new build, roads and sewers, estate charges). It also covers `spray_foam` / `non_standard_construction` (Something Happened → `survey_defect`) and `building_safety` (one issue kind). This catalogue splits those headlines into the specific cases that need different handling.

**Tags.** **[COMMON]** you will see it on a normal caseload. **[OCCASIONAL]** a few times a year. **[RARE–CATASTROPHIC]** rare, but it can make the property unmortgageable, uninsurable, unsaleable or open-ended in liability.
**"Maps to"** suggests the nearest existing `ISSUE_KINDS` entry and the gate it should hold.
**Form references.** The TA6 is the 5th edition (2024), which added the "material information" questions (construction type, building safety, mining/coalfield, coastal erosion, flood, accessibility). The TA6 question numbers moved between the 2020 and 2024 editions, so the section is named here and each number should be checked against the firm's version. CON29 is the 2016 edition. CON29DW is the drainage and water search. The LPE1 is the Leasehold Property Enquiries form.
**Lenders' Handbook** is UK Finance Mortgage Lenders' Handbook Part 1, cited by topic as the repo does, because its paragraph numbers move. "Tell the lender" means a report under the Part 1 and Part 2 instructions, before the certificate of title.
**Uncertain** marks law that has changed recently or that I could not confirm from a primary source.

---

## A. Building Safety Act 2022: leaseholder protections (Part 5, Schedule 8)

Background that every row below relies on:
- **Relevant building** (s.117): a self-contained building, or a self-contained part of one, in England, with at least 2 dwellings, and at least 11 m high or at least 5 storeys. A **leaseholder-owned** building is excluded (s.117(3)(c); SI 2022/711 reg 2). So are commonhold buildings.
- **Relevant defect** (s.120): a building safety risk (spread of fire, or structural collapse) arising from works done in the 30 years ending 28 June 2022.
- **Qualifying lease** (s.119): a long lease (over 21 years) of a single dwelling in a relevant building, under which the tenant pays a service charge, granted **before 14 Feb 2022**. On 14 Feb 2022 the flat was the tenant's only or principal home, **or** the tenant owned **no more than three** dwellings in the UK in total.
- **Schedule 8 amounts:**
  - Para 2: no service charge at all if the landlord or a linked developer was responsible for the defect.
  - Para 3: nothing if the landlord group's net worth on 14 Feb 2022 was more than N × £2 m.
  - Para 4: nothing for non-cladding defects if the lease was worth ≤ £325k (Greater London) or ≤ £175k (elsewhere) on 14 Feb 2022.
  - Para 6: otherwise capped at £15k (London) / £10k (elsewhere). Higher caps apply to £1 m+ and £2 m+ values. The annual limit is 1/10 of the cap, and costs paid in the 5 years before 28 June 2022 count towards it.
  - Para 8: **cladding remediation is never chargeable** to a qualifying leaseholder.
  - Para 9: legal costs are protected, with the LFRA 2024 exception for RTM companies and RMCs bringing an RCO.
- **Certificates:** the leaseholder deed of certificate and the landlord's certificate (SI 2022/711 as amended in 2023).

Sources for the block: <https://www.legislation.gov.uk/ukpga/2022/30/schedule/8>, <https://www.gov.uk/guidance/qualifying-date-qualifying-lease-and-extent>, <https://www.gov.uk/guidance/definition-of-relevant-building>, <https://www.gov.uk/guidance/leaseholder-protections-deed-of-certificate-frequently-asked-questions>, Law Society BSA guide for conveyancers <https://www.lawsociety.org.uk/topics/property/building-safety-act-2022-guide-for-conveyancers/key-terms-and-definitions>.

### A1. Is it a "relevant building"? Borderline height, storeys or self-contained part [OCCASIONAL]
- **How it shows up:** The LPE1 building-safety section answers "relevant building: yes / no / unknown". The particulars or survey give the storeys. Common cases:
  - a 4-storey block with a mansard or roof-top flat;
  - 5 storeys under 11 m;
  - a low wing attached to a tower;
  - mixed use with a shop below;
  - a conversion of a house into 2+ flats that is 5 storeys counting a lower-ground floor.
- **What it holds up:** Exchange. Whether protections exist at all drives the whole BSA workflow. A wrong "not relevant" answer means the buyer gets no certificates and has an unknown exposure.
- **Handling steps:**
  1. Ask the landlord or managing agent (LPE1) for the measured height and the storey count, using the statutory method. Height is measured to the top of the floor surface of the top storey. Below-ground storeys and roof plant are excluded. Check this against the regs and the gov.uk guidance.
  2. Ask whether the building is a "self-contained building" or "self-contained part". Structural and vertical separation and independent services decide whether a wing counts on its own.
  3. If the answer is "relevant", run A2–A12.
  4. If the building is under 11 m and under 5 storeys, the Sch 8 protections **don't apply**. Go to A24 if it has a cladding or defect history.
  5. Tell the lender if it asks about BSA status.
- **Indemnity:** No. Insurers won't take an unknown remediation liability.
- **Specialist:** A building surveyor or fire engineer only where the landlord can't or won't state the height.
- **Client advice:** The status decides whether the buyer is protected. It's set by the building, not by the flat.
- **Maps to:** `building_safety` (exchange).
- **Source:** <https://www.gov.uk/guidance/definition-of-relevant-building>

### A2. The seller won't or can't give the leaseholder deed of certificate [COMMON]
- **How it shows up:** The LPE1 or the seller's solicitor confirms no deed was served. The landlord's certificate is withheld because the landlord needs the deed first.
- **What it holds up:** Exchange. Without the deed the landlord may treat the lease as **non-qualifying** and pass on full costs. Most lenders on a relevant building want both certificates.
- **Handling steps:**
  1. Ask the seller to complete the deed of certificate in the gov.uk form, signed as a deed. There are separate forms and wording for individuals, joint owners, companies and trustees (check the right version), with evidence of where they lived on 14 Feb 2022 and how many properties they owned.
  2. The seller serves the deed on the landlord.
  3. The landlord then has **4 weeks** to give its landlord's certificate (A3).
  4. If the seller has died or can't be traced, their PRs or attorney give it on the best evidence. Otherwise the buyer is treated as non-qualifying.
- **Indemnity:** No.
- **Client advice:** Explain that the qualifying status follows the lease, not the buyer. Advise against exchanging without it on a building with known defects.
- **Maps to:** `building_safety` (exchange). The repo already raises this on `leasehold_sale` entering pre_contract.
- **Source:** <https://www.gov.uk/guidance/leaseholder-protections-deed-of-certificate-frequently-asked-questions>; SI 2022/711 reg 6

### A3. The landlord's certificate is late, missing or contradictory [COMMON]
- **How it shows up:** The landlord doesn't respond within 4 weeks of notice. Or the certificate contradicts the deed, saying the lease is non-qualifying when the seller lived there. Or it doesn't state whether the landlord meets the contribution condition, or whether the developer is linked.
- **What it holds up:** Exchange on a lender case. Lenders treat a missing certificate as unknown exposure.
- **Handling steps:**
  1. Chase the landlord and agent, citing reg 6 and the 4-week duty.
  2. Explain to the client and lender that while the landlord fails to provide it, the landlord can't recover remediation costs from the leaseholder. My understanding is that the 2023 amendments make a defaulting landlord **presumed** to meet the contribution condition and be responsible. Verify the exact effect in SI 2022/711 as amended before advising.
  3. If the certificate is wrong (for example it ignores the deed), ask the landlord to correct it. A dispute goes to the FTT.
  4. Get the lender's decision on whether it will proceed without the certificate.
- **Indemnity:** No.
- **Client advice:** A buyer can proceed, but their protection rests on an unproved position.
- **Maps to:** `building_safety` + `freeholder_info_outstanding` (exchange).
- **Source:** SI 2022/711 <https://www.legislation.gov.uk/uksi/2022/711>; gov.uk mandatory information page <https://www.gov.uk/guidance/mandatory-information-required-from-leaseholders-and-building-owners>

### A4. Non-qualifying lease: on 14 Feb 2022 the seller owned more than three UK dwellings and didn't live in this one [OCCASIONAL, can be catastrophic]
- **How it shows up:** The deed of certificate answers say it wasn't their main home on 14 Feb 2022, and they owned 4+ UK dwellings. Typical sellers are portfolio landlords or BTL sellers. The landlord's certificate states "non-qualifying".
- **What it holds up:** Exchange. The buyer inherits the **non-qualifying status**, whatever their own circumstances (gov.uk worked example 7). They then face uncapped non-cladding costs, and cladding costs too, because Sch 8 para 8 protects only qualifying leases (confirmed in *Almacantar*).
- **Handling steps:**
  1. Get the landlord's certificate showing the remediation history, costs and estimates.
  2. Find out whether the landlord meets the contribution condition. If it does, even non-qualifying leaseholders may be protected through a developer contract or a government scheme in practice, but **not** by Sch 8.
  3. Ask whether the building is in a funding scheme (A14) or the developer contract (A15). Those can cover non-qualifying leaseholders too.
  4. Get the lender's position. Many refuse non-qualifying flats in buildings with known defects.
  5. Renegotiate the price, or ask for a retention or a seller's indemnity to cover demands up to a set date.
  6. Edge cases to check:
     - Joint ownership: jointly owned dwellings count.
     - Dwellings outside England count towards the "more than three" test, but only English buildings are protected.
     - Overseas property doesn't count.
     - A holiday let or a commercial unit may not be a "dwelling" (gov.uk example 9).
- **Indemnity:** No, not for a known exposure. A seller's covenant or retention is a contractual fix, not insurance.
- **Specialist:** No, but leasehold counsel if the sums are large.
- **Client advice:** Explain the full exposure in writing, with estimates. Expect resale difficulty.
- **Maps to:** `building_safety` (exchange, critical) + `valuation_issue` / `mortgage_at_risk`.
- **Source:** <https://www.gov.uk/guidance/qualifying-date-qualifying-lease-and-extent>

### A5. Lease first granted on or after 14 Feb 2022: never qualifying [OCCASIONAL, can be catastrophic]
- **How it shows up:** The lease date on the register or the lease is on or after 14 Feb 2022. Examples: a developer's unsold stock let late, a flat the freeholder kept and has only now let on a long lease, or a conversion flat. Check that it isn't a **replacement** of an earlier qualifying lease (A6).
- **What it holds up:** Exchange. There are no Sch 8 protections, and the buyer pays uncapped remediation costs for pre-2022 defects.
- **Handling steps:**
  1. Find out from the landlord and the lease recitals whether the lease replaced an earlier lease. If it did, A6 applies and it may still qualify.
  2. If it's a genuine new grant, get the remediation status. On a recent conversion, check whether the developer was the landlord (DPA/BLO routes, A13).
  3. Get the lender's view.
  4. Negotiate the price or a retention.
- **Indemnity:** No.
- **Client advice:** In writing.
- **Maps to:** `building_safety` (exchange, critical).
- **Source:** BSA s.119(2)(a); gov.uk qualifying lease guidance (above)

### A6. Lease extended, varied, or surrendered and regranted after 14 Feb 2022 [OCCASIONAL]
- **How it shows up:**
  - a statutory lease extension (s.56 LRHUDA 1993) or a voluntary deed of surrender and regrant;
  - a deed of variation shown on the register;
  - the repo's `PENDING_LEASE_CHANGE`;
  - the landlord's certificate says "non-qualifying: lease granted after 14 Feb 2022".
- **What it holds up:** Exchange.
- **The law:** Originally a new extended lease counted as granted after the qualifying date, so the leaseholder "sold their protection away" by extending. **LURA 2023 s.243** fixed this **retrospectively** from 26 Dec 2023: an extended, varied or replacement lease of a qualifying lease is treated as qualifying.
- **Handling steps:**
  1. Confirm the old lease qualified on 14 Feb 2022, and get evidence for that date, not for the date of the extension.
  2. If a landlord's certificate wrongly says "non-qualifying" because of the extension, ask for it to be reissued, citing s.243.
  3. Ask about costs already charged under the wrong status between 2022 and 2023. They should be recoverable or credited.
  4. **Uncertain:** whether the fix extends to a replacement lease of a *different* demise (for example one that takes in roof space or merges two flats). Get counsel's view or a landlord confirmation.
- **Indemnity:** No.
- **Client advice:** The protection follows the original lease.
- **Maps to:** `building_safety` (exchange).
- **Source:** <https://www.gov.uk/guidance/qualifying-date-qualifying-lease-and-extent> (paras 8–10); Levelling-up and Regeneration Act 2023 s.243

### A7. Collective enfranchisement or a leaseholder-owned freehold: the building is no longer "relevant" [RARE–CATASTROPHIC]
- **How it shows up:** The freehold is owned by a company of the leaseholders (an RTE or nominee purchaser), or by "the tenants" solely. There is a share-of-freehold shape, or the LPE1 names a residents' freehold company.
- **What it holds up:** Exchange. A leaseholder-owned building is **not a relevant building** (s.117(3)(c), reg 2), so Sch 8 protections don't apply. The leaseholders, as shareholders and as payers of the service charge, fund remediation. An RCO **can't** be sought against the landlord of a leaseholder-owned building. It can still be sought against developers and associated companies.
- **Handling steps:**
  1. Confirm the ownership structure. Reg 2 has its own test, and a building owned by a *single* leaseholder is disputed.
  2. Ask the freehold company for its remediation surveys, FRAEW and EWS1, its funding applications (Building Safety Fund / Cladding Safety Scheme, which do cover leaseholder-owned buildings), and any RCO or DPA claim against the developer.
  3. Ask whether the company is solvent and has reserves.
  4. As shareholder, the buyer takes on the company's position. Review the company's accounts and minutes.
  5. Get the lender's view.
  6. Advise a client who is **considering** enfranchising (on a sale or a lease extension) that buying the freehold can lose the protections.
  7. **Prospective:** the Building Safety (Remediation of Unsafe Cladding etc) Bill, introduced 14 Oct 2026, says its duty to remediate covers enfranchised and commonhold buildings, with government funding. It isn't law yet.
- **Indemnity:** No.
- **Specialist:** Fire engineer for the FRAEW.
- **Client advice:** In writing. Explain that the buyer is effectively both landlord and leaseholder.
- **Maps to:** `building_safety` + `share_of_freehold` (exchange, critical).
- **Source:** <https://www.legislation.gov.uk/uksi/2022/711/regulation/2/made>; <https://www.gov.uk/guidance/definition-of-relevant-building>; Bill guide <https://www.gov.uk/government/publications/guide-to-the-building-safety-remediation-of-unsafe-cladding-etc-bill/guide-to-the-building-safety-remediation-of-unsafe-cladding-etc-bill>

### A8. Commonhold, or a resident-run RMC or RTM company [OCCASIONAL]
- **How it shows up:** Commonhold title, or an RMC that is the landlord or a party to the lease, or an RTM company managing.
- **What it holds up:** Exchange.
- **The law:**
  - Commonhold units are outside the Sch 8 regime.
  - An RMC that is a **party to the lease but not the landlord** doesn't take the building out of scope.
  - Since 24 Jul 2024 an RTM company or RMC can recover RCO litigation costs through the service charge (LFRA s.117). That is an exception to para 9.
- **Handling steps:**
  1. Find out who the landlord is, as distinct from the manager.
  2. Ask the RTM company or RMC for the remediation status, and whether it is bringing or funding an RCO. Litigation costs may come through the service charge.
  3. Get the lender's view.
- **Indemnity:** No.
- **Maps to:** `building_safety` / `commonhold_terms`.
- **Source:** <https://www.gov.uk/guidance/amendments-to-the-building-safety-act-introduced-through-the-leasehold-freehold-reform-act-2024>

### A9. The buyer inherits a partly used cap [COMMON in relevant buildings]
- **How it shows up:** The landlord's certificate lists the remediation costs already paid under this lease. Those include costs from the 5 years before 28 June 2022 and the lease value on 14 Feb 2022.
- **What it holds up:** Exchange (advice). Price.
- **The law:**
  - The cap is **per lease, not per owner**. The buyer gets what remains.
  - The annual limit is 1/10 of the cap.
  - If the lease was worth ≤ £325k (London) / £175k on 14 Feb 2022, non-cladding costs are **nil**.
  - Values ≥ £1 m / £2 m raise the cap to £50k / £100k. Check this against Sch 8 para 6.
- **Handling steps:**
  1. Read the landlord's certificate: the value at the qualifying date, the cap, what has been paid and what is outstanding.
  2. Work out the remaining exposure, and the maximum per year (1/10).
  3. Provide for unpaid demands for the seller's period through a completion-statement apportionment or a retention.
  4. Advise the client.
- **Indemnity:** No.
- **Maps to:** `building_safety` + `service_charge_issue` (exchange advice; a retention if there are demands).
- **Source:** BSA Sch 8 paras 4–6 <https://www.legislation.gov.uk/ukpga/2022/30/schedule/8>

### A10. The landlord is developer-linked, or meets the contribution condition [OCCASIONAL, good news that must be proved]
- **How it shows up:** The landlord's certificate ticks "responsible for the defect / associated with the developer", or "net worth > N × £2 m".
- **What it holds up:** Exchange until confirmed. When confirmed, the qualifying leaseholder pays **nil** for relevant defects.
- **Handling steps:**
  1. Record the certificate.
  2. If the landlord has since sold the freehold, the qualifying-date landlord's position still counts, and the new landlord must certify and pass on the information.
  3. Lenders mostly accept this position.
  4. A non-qualifying lease **doesn't** get this protection (A4).
- **Indemnity:** No (not needed).
- **Maps to:** `building_safety` (resolved by evidence).
- **Source:** BSA Sch 8 paras 2–3

### A11. Cladding versus non-cladding defects; *Almacantar* (2026) [COMMON]
- **How it shows up:** The landlord's certificate or a s.20 notice proposes charging for "external wall" works. Or the building is pre-1992 and the landlord says Sch 8 doesn't apply because the works fall outside the 30-year window.
- **What it holds up:** Exchange advice; any retention.
- **The law:**
  - Para 8 means **no service charge for cladding remediation** under a qualifying lease. *Almacantar Centre Point Nominee No.1 v De Valk* [2026] EWCA Civ 1466 (Nov 2026) held that para 8 **isn't limited to "relevant defects"**, so it can reach buildings outside the 30-year window, and that "unsafe" isn't limited to fire risk.
  - The CA left open whether a cladding system that is the whole external wall falls within para 8(2).
  - Non-cladding defects are capped, not nil. Examples: fire-stopping, compartmentation, timber balconies, missing cavity barriers.
- **Handling steps:**
  1. Classify each proposed cost as cladding or non-cladding.
  2. Challenge any cladding charge to a qualifying leaseholder.
  3. Advise on non-cladding exposure against the cap.
- **Indemnity:** No.
- **Maps to:** `building_safety` / `service_charge_issue`.
- **Source:** <https://gowlingwlg.com/insights-resources/articles/2026/court-of-appeal-rules-leaseholders-protected-from-cladding-costs-on-pre-1992-buildings>; <https://cms.law/en/gbr/legal-updates/building-safety-act-2022-court-of-appeal-takes-a-broad-view-of-cladding-remediation-protections-for-qualifying-leaseholders>

### A12. Shared ownership flat in a relevant building [OCCASIONAL]
- **How it shows up:** The shared ownership shape plus relevant-building answers.
- **What it holds up:** Exchange.
- **Handling steps:**
  1. Protections apply to shared owners. My understanding is that the cap is pro-rated to the share owned. **Uncertain:** verify against the gov.uk shared-ownership guidance and the regs before advising.
  2. The landlord is usually a registered provider. Para 3 (contribution condition) **doesn't apply** where the landlord at the qualifying time was a registered provider or a local authority (Sch 8 para 3(6)), so the leaseholder's protection rests on the cap and on scheme funding.
  3. Get the provider's position and the scheme status.
- **Indemnity:** No.
- **Maps to:** `building_safety` + `shared_ownership_terms`.
- **Source:** BSA Sch 8 para 3(6)

### A13. A Remediation Order, RCO or Building Liability Order is pending or made [OCCASIONAL]
- **How it shows up:**
  - LPE1 or TA7 disputes and notices;
  - the landlord's certificate;
  - the FTT register;
  - news;
  - an RO naming the landlord (s.123); an RCO against the landlord, developer or associates (s.124, e.g. *Triathlon Homes v Stratford Village Development Partnership*, CA 2025);
  - a BLO against associated companies (s.130, e.g. *381 Southwark Park Road RTM v Click St Andrews*, TCC 2024).
- **What it holds up:** Exchange advice. Usually positive, because funds or works are coming, but the scope disruption and the timetable matter.
- **The law:** Since 31 Oct 2024, ROs and RCOs can cover "relevant steps" and interim measures, decant costs and expert reports. The 2026 Bill (if enacted) adds penalties of up to £500k and puts RCO money in trust. It also confirms that no Limitation Act period applies to RO, RCO or BLO claims.
- **Handling steps:**
  1. Get the order or claim and its timetable.
  2. Find out whether the seller has paid anything that the order will refund. Decide who gets a refund made after completion; that needs a contract special condition.
  3. Ask how disruptive the works will be: scaffolding, access to the flat.
  4. Advise the client.
- **Indemnity:** No.
- **Maps to:** `building_safety` + `contract_term` (who gets refunds).
- **Source:** <https://www.gov.uk/guidance/amendments-to-the-building-safety-act-introduced-through-the-leasehold-freehold-reform-act-2024>; Bill guide (above); *URS v BDW* [2025] UKSC 21 on DPA/s.135 retrospectivity

### A14. The building is in a government remediation scheme (Building Safety Fund, Cladding Safety Scheme, ACM fund) [COMMON in 11 m+ blocks]
- **How it shows up:** The LPE1 or landlord says "in BSF/CSS". A pre-tender, grant funding agreement or works-on-site stage is given. An EWS1 is B2 or not yet issued.
- **What it holds up:** Exchange on a lender case, until the lender confirms it will lend. Many lenders now lend where works are funded.
- **Handling steps:**
  1. Ask the landlord, agent or scheme for written proof of eligibility and the stage: application, grant funding agreement, start on site, practical completion, sign-off.
  2. Ask what the scheme doesn't cover. Non-cladding defects go to Sch 8 caps.
  3. Ask for the expected completion. Under the Remediation Acceleration Plan, 18 m+ buildings in government schemes are to be remediated by end-2029.
  4. Ask about interim measures and their cost (A23).
  5. Give the lender the evidence.
  6. Agree an insurance premium and service-charge forecast.
- **Indemnity:** No.
- **Client advice:** The works may disrupt the building for years. Insurance premiums are often inflated until the works are signed off.
- **Maps to:** `building_safety` + `lender_approval`.
- **Source:** <https://www.gov.uk/guidance/cladding-safety-scheme>; Remediation Acceleration Plan (MHCLG, Dec 2024, updated 2025)

### A15. A developer-pledge or Developer Remediation Contract building, or a developer on the Responsible Actors Scheme prohibited list [OCCASIONAL]
- **How it shows up:** The landlord says "developer X is remediating under the Developer Remediation Contract (self-remediation terms)". Or the buyer is buying a **new** home from a developer who is prohibited under the RAS: Building Safety (Responsible Actors Scheme and Prohibitions) Regulations 2023, in force July 2023.
- **What it holds up:** Exchange.
- **Why it matters:** On a developer-contract building, the developer pays even for non-qualifying leases. On a new build, a prohibited developer **can't get planning permission or building control approval** for major development, so the plot may never get a completion certificate.
- **Handling steps:**
  1. Get the developer's written confirmation that the building is in its remediation programme, and the timetable.
  2. For a new build, check the developer against the gov.uk RAS member and prohibited lists. If prohibited, get evidence that building control approval was granted before the prohibition, or treat it as A19-type completion risk.
  3. Give the lender the evidence.
- **Indemnity:** No.
- **Maps to:** `building_safety` / `new_build_pack`.
- **Source:** <https://www.gov.uk/guidance/responsible-actors-scheme>; <https://www.gov.uk/government/publications/developer-remediation-contract>

### A16. Higher-risk building (18 m+ or 7+ storeys, 2+ homes) not registered with the BSR, or no identified Accountable Person [RARE–CATASTROPHIC]
- **How it shows up:** The LPE1 building-safety section; the BSR public register of HRBs; the agent can't name the Principal Accountable Person.
- **What it holds up:** Exchange. Registration has been mandatory since 1 Oct 2023. Allowing occupation of an unregistered HRB is an offence, and an unregistered or non-compliant building is a lender red flag.
- **Handling steps:**
  1. Search the BSR register.
  2. Ask for the AP and PAP names, the registration number, key building information, the resident engagement strategy, and the safety case status.
  3. If it isn't registered, ask the landlord to register before exchange. Report to the lender, who may refuse.
  4. The BSR became a standalone body under MHCLG on 27 Jan 2026. The register and enforcement continue.
- **Indemnity:** No.
- **Client advice:** An unregistered HRB suggests poor management, and the costs to come will be high.
- **Maps to:** `building_safety` (exchange, critical).
- **Source:** <https://www.gov.uk/guidance/register-a-high-rise-residential-building>; <https://www.gov.uk/government/news/bsr-becomes-standalone-body-in-landmark-step-towards-single-construction-regulator>

### A17. HRB Building Assessment Certificate called in, refused, or a compliance notice issued [RARE–CATASTROPHIC]
- **How it shows up:** The LPE1 or AP response says "BSR directed a BAC application on [date]". A compliance notice or urgent action notice is on the BSR or CON29 register. The safety case report has gaps.
- **What it holds up:** Exchange. Costs and disruption are coming. A refused BAC means the BSR has found the building's safety management inadequate.
- **Handling steps:**
  1. Get the BAC status and any notices.
  2. Get the safety case summary and the costed works.
  3. Ask how those costs reach the service charge (A9 caps apply to remediation of relevant defects, but **not** to ordinary safety-management costs).
  4. Report to the lender.
  5. Advise the client. BSR call-ins are on a 5-year reassessment cycle.
- **Indemnity:** No.
- **Maps to:** `building_safety`.
- **Source:** <https://www.gov.uk/guidance/building-assessment-certificates>; Chambers "A year of transition for the BSR" <https://chambers.com/articles/a-year-of-transition-for-the-building-safety-regulator>

### A18. Golden thread and the resident's own duties: buyer's planned works in an HRB, flat entrance doors, AP access [COMMON in HRBs]
- **How it shows up:** The buyer plans works: new doors, a kitchen reconfiguration, cutting through fire-stopping. Or the LPE1 or FRA reports non-compliant FD30S flat entrance doors. Under the Fire Safety (England) Regulations 2022 the RP must make annual best-endeavours checks of flat entrance doors in 11 m+ buildings.
- **What it holds up:** Usually nothing; advice only. A flat entrance door that the lease puts on the leaseholder is a cost to the buyer.
- **Handling steps:**
  1. Ask the AP or managing agent whether the flat's door and fire-stopping are compliant, and who owns the door under the lease.
  2. In an HRB, residents must not interfere with "relevant safety items" and must allow the AP access (BSA ss.95–97). Works need AP and landlord consent, and must be recorded in the golden thread (Higher-Risk Buildings (Keeping and Provision of Information etc.) Regs 2024).
  3. Advise the client before they buy if they plan works.
- **Indemnity:** No.
- **Maps to:** `lease_defect` / advice in the report on title.
- **Source:** <https://www.gov.uk/government/publications/fire-safety-england-regulations-2022>; <https://www.gov.uk/guidance/keeping-information-about-a-higher-risk-building-the-golden-thread>

### A19. New-build flat in an HRB: Gateway 3 completion certificate delayed past the long-stop or the offer expiry [COMMON for 2024–26 HRB new builds]
- **How it shows up:** The developer's practical-completion notice comes without a BSR completion certificate. The developer keeps extending. The mortgage offer is approaching expiry.
- **What it holds up:** Completion. Occupying before the BSR completion certificate is an **offence**. Reported backlogs: average about 22 weeks against a statutory 8, and 5,000+ finished homes empty (2026 FOI).
- **Handling steps:**
  1. Contract review before exchange:
     - insist that "practical completion" includes the BSR completion certificate and HRB registration;
     - a long-stop date with a buyer rescission right;
     - no notice to complete before the certificate.
  2. Track the offer expiry against the expected Gateway 3 date, and extend the offer (a mortgage expiry issue).
  3. If the long-stop passes, advise on rescission against waiting. Return of the deposit depends on the contract terms.
  4. Help to Buy and LISA are not in point; the repo already handles the LISA window.
- **Indemnity:** No.
- **Client advice:** Explain that the BSR's timescale sets the date, not the developer.
- **Maps to:** `new_build_pack` + `mortgage_offer_expiring` (completion).
- **Source:** <https://www.kennedyslaw.com/en/thought-leadership/article/2026/gateway-3-delays-leave-thousands-of-new-homes-empty>; <https://buildingsafety.campaign.gov.uk/building-safety-regulator-making-buildings-safer/the-building-control-authority/gateway-three-the-final-safety-gate-before-occupation>

### A20. The 2026 Remediation Bill: duty to remediate, compliance plans, the medium-rise register [OCCASIONAL, new]
- **What's proposed (not yet law):** The Building Safety (Remediation of Unsafe Cladding etc) Bill was introduced 14 Oct 2026. It would:
  - impose a legal duty to assess and remediate 11 m+ / 5-storey buildings completed before 28 Jun 2022;
  - require a published **Remediation Compliance Plan** 15 months after Royal Assent;
  - create a medium-rise register (11–18 m) about 8–10 months after Royal Assent;
  - add a Remediation Management Order backstop, where a **costs notice becomes a local land charge** on the duty-holder's freehold or superior lease.
- **How it shows up:** Once in force: the LPE1, the published compliance plan, the medium-rise register, and the LLC1 (a costs notice).
- **What it holds up:** Exchange advice. A costs notice registered against a freehold is a charge to deal with on a freehold or share-of-freehold purchase.
- **Handling steps:**
  1. Once in force, ask for the compliance plan and the register entry.
  2. Search the LLC1 for a costs notice. It binds the duty-holder's interest, so a buyer of a share of freehold or a head lease is exposed.
  3. Keep the repo's rules marked "proposed" until Royal Assent.
- **Indemnity:** No.
- **Maps to:** `building_safety` / `search_adverse_entry`.
- **Source:** Bill guide <https://www.gov.uk/government/publications/guide-to-the-building-safety-remediation-of-unsafe-cladding-etc-bill/guide-to-the-building-safety-remediation-of-unsafe-cladding-etc-bill>; <https://bills.parliament.uk/bills/4143> (*uncertain which bill number corresponds; check*). A separate PMB, the Leaseholder Remediation (Building Safety) Bill [HL] 2026-27, would extend protections below 11 m. Its prospects are low.

### A21. Freeholder or head lessee insolvent, dissolved, or the freehold escheated or bona vacantia, with remediation outstanding [RARE–CATASTROPHIC]
- **How it shows up:** The landlord's company is struck off on Companies House. The managing agent says the freeholder is in administration. Official copies show an escheat or a Crown Estate entry.
- **What it holds up:** Exchange. No one can give the landlord's certificate or the consents, and remediation stalls.
- **Handling steps:**
  1. Check Companies House and the official copies.
  2. Since 24 Jul 2024, insolvency practitioners must notify LAs and FRS of 11 m+ buildings (s.125A).
  3. The routes are a s.24 LTA 1987 manager, RTM, or a missing-landlord indemnity for consents. The Bill (if enacted) adds options for escheat and bona vacantia.
  4. Remediation funding: the Cladding Safety Scheme or BSF can still apply where there is no landlord.
  5. Tell the lender.
- **Indemnity:** Yes for the missing-landlord consent and certificate. No for the remediation exposure.
- **Maps to:** `freeholder_info_outstanding` + `building_safety`.
- **Source:** gov.uk LFRA BSA amendments (above); Bill guide

### A22. Non-cladding defects: fire-stopping, compartmentation, cavity barriers, balconies, structural [COMMON]
- **How it shows up:** The FRA (PAS 79), a FRAEW (PAS 9980) recommendation, or a s.20 consultation for "fire-stopping works". The LPE1 lists works planned.
- **What it holds up:** Exchange advice. A retention if a demand is imminent.
- **Handling steps:**
  1. Is it a relevant defect (works within the 30 years to 28 Jun 2022)?
  2. Qualifying lease → capped (A9) or nil (A10 / low value).
  3. Non-qualifying → uncapped.
  4. Agree a retention or price for the seller's share of demands served before completion.
- **Indemnity:** No.
- **Maps to:** `building_safety` + `service_charge_issue`.
- **Source:** BSA s.120, Sch 8

### A23. Interim measures: waking watch, simultaneous evacuation alarm, insurance loading [COMMON in unremediated 11 m+ blocks]
- **How it shows up:** The LPE1 or service charge accounts show waking watch costs. The insurance schedule has a cladding loading.
- **What it holds up:** Exchange advice, a lender query, and a service-charge forecast.
- **Handling steps:**
  1. Interim measures for relevant defects count as remediation, so they are capped or nil for qualifying leases. Since 31 Oct 2024 they are also recoverable from responsible parties by RO or RCO.
  2. Get the costs and the projected end date.
  3. Advise the client.
- **Indemnity:** No.
- **Maps to:** `service_charge_issue`.
- **Source:** gov.uk LFRA amendments page (above)

### A24. A block under 11 m and under 5 storeys with combustible cladding or defects [OCCASIONAL, can be catastrophic]
- **How it shows up:** The survey or valuer notes cladding or timber balconies on a 3–4 storey block. The lender wants an EWS1 (the RICS criteria cover lower buildings with ACM/HPL/MCM or stacked timber balconies).
- **What it holds up:** Exchange. There are **no BSA protections**, so the leaseholders pay under the lease.
- **Handling steps:**
  1. Ask for the FRAEW or EWS1 and any remediation plan.
  2. The Cladding Safety Scheme generally doesn't fund under 11 m.
  3. Get the lender's decision.
  4. Price or retention.
  5. Note the pending PMB that would extend protections. Not law.
- **Indemnity:** No.
- **Maps to:** `building_safety` (exchange).
- **Source:** RICS EWS FAQ <https://www.rics.org/news-insights/current-topics-campaigns/fire-safety/cladding-external-wall-system-ews-faqs>; Leaseholder Remediation (Building Safety) Bill [HL] <https://parallelparliament.co.uk/bills/2026-27/leaseholderremediationbuildingsafety-hl>

### A25. Building completed after 28 June 2022, or the defect comes from works outside the 30-year window [OCCASIONAL]
- **How it shows up:** The completion date, or the date of the works.
- **What it holds up:** Exchange advice.
- **Handling steps:**
  - **Post-2022 build:** Sch 8 doesn't apply. The routes are the warranty, the DPA 1972 (15 years prospective) and the BSR regime.
  - **Pre-1992 works:** not a "relevant defect", so the Sch 8 caps don't apply. Cladding is still protected under para 8 for qualifying leases (*Almacantar*, A11).
  - Advise the client.
- **Indemnity:** No.
- **Maps to:** `building_safety`.
- **Source:** BSA ss.120, 135

---

## B. External walls: EWS1 and PAS 9980

### B1. The lender requires an EWS1 and there isn't one, or it's rated B2 [COMMON in flats]
- **How it shows up:** The lender's Part 2 or the valuer requires an EWS1. The LPE1 says "none", or "B2: remediation required".
- **What it holds up:** Exchange, because the mortgage offer is conditional, or the valuation is at nil.
- **Handling steps:**
  1. Ask the landlord for the EWS1 or FRAEW.
  2. A2 means no remedial works needed. B1 means combustible materials but low risk. A B2 rating means works are needed and the valuer may value as if remediated, but **only where funding is evidenced** (A14 / A15 / landlord's certificate).
  3. Since **1 Nov 2026** the RICS professional standard (2nd edition) applies. Valuers may rely on a suitable **PAS 9980 FRAEW summary** instead of an EWS1 in some cases. Ask the lender whether it accepts one.
  4. If neither exists, the landlord must commission one. That can take months.
- **Indemnity:** No.
- **Specialist:** A chartered fire engineer, through the landlord.
- **Maps to:** `building_safety` + `mortgage_condition_outstanding` (the repo has `requiresEws1`).
- **Source:** <https://rics.org/news-insights/rics-publishes-updated-standard-for-multi-storey-residential-buildings-with-cladding>; RICS 2nd edition PDF <https://www.rics.org/content/dam/ricsglobal/documents/standards/Secured-lending-valuation-of-properties-in-multi-storey-multi-occupancy-residential-buildings-with-cladding_2nd-edition.pdf>

### B2. The EWS1 has expired, or the signatory is unverifiable [OCCASIONAL, rising in 2026]
- **How it shows up:** EWS1 forms (the Dec 2019 original and v2 from 8 Mar 2021) are valid for **5 years**. Many v2 forms from 2021 lapsed during 2026. Or the signatory isn't on a recognised professional register, or lacks PI cover.
- **What it holds up:** Exchange (a lender condition).
- **Handling steps:**
  1. Check the date and the signatory's body (IFE, IStructE, RICS and so on).
  2. If it has expired, ask the landlord for a new EWS1 or a PAS 9980 FRAEW.
  3. A new PAS 9980 assessment supersedes the EWS1 even if the EWS1 is still in date.
- **Indemnity:** No.
- **Maps to:** `building_safety`.
- **Source:** RICS EWS FAQ <https://www.rics.org/news-insights/current-topics-campaigns/fire-safety/cladding-external-wall-system-ews-faqs>

### B3. A PAS 9980 FRAEW shows a "high risk" outcome, or the FRAEW and the EWS1 conflict [OCCASIONAL]
- **How it shows up:** The FRAEW summary rates the building "medium/high – remediation or mitigation recommended". It contradicts an older A1/A2 EWS1.
- **What it holds up:** Exchange.
- **Handling steps:**
  1. The newer assessment governs.
  2. Get the remediation plan and funding (A14).
  3. Report to the lender.
  4. A11 classification and A9 caps for any costs.
- **Indemnity:** No.
- **Maps to:** `building_safety`.
- **Source:** BSI PAS 9980:2022; RICS 2nd edition standard (above)

---

## C. Construction type and materials

### C1. RAAC (reinforced autoclaved aerated concrete) [RARE–CATASTROPHIC]
- **How it shows up:**
  - TA6 2024 building-safety / construction questions (RAAC named);
  - survey, especially roof planks in 1950s–1990s flat roofs, ex-council blocks, bungalow extensions and garages;
  - LPE1 for council-built blocks;
  - a landlord's RAAC survey.
- **What it holds up:** Exchange. Most lenders decline until a structural engineer has confirmed it is safe or remediated.
- **Handling steps:**
  1. Ask the seller, landlord or council for any RAAC survey, using a structural engineer to the IStructE RAAC guidance.
  2. If it's present, get its condition category (critical, high, medium, low) and the remediation or replacement plan and cost. For a block, ask who pays: a structural defect may be a "relevant defect" under the BSA if the building is relevant and the works date from 1992 or later; otherwise the lease decides.
  3. Report to the lender.
  4. Price, retention or withdrawal.
- **Indemnity:** No.
- **Specialist:** Structural engineer (chartered, IStructE).
- **Client advice:** Saleability, insurance (some insurers exclude it), and the risk of sudden failure if it's wet or cracked.
- **Maps to:** `survey_defect` (non_standard_construction) → `survey_further_investigation` (exchange).
- **Source:** <https://www.istructe.org/resources/guidance/raac/>; gov.uk RAAC guidance for building owners <https://www.gov.uk/government/publications/reinforced-autoclaved-aerated-concrete-raac>

### C2. High alumina cement (HAC) concrete beams [RARE]
- **How it shows up:** Survey or structural report. Typically pre-stressed beams in 1950s–1970s floors and roofs, flats over shops, and some 1960s houses.
- **What it holds up:** Exchange (lender).
- **Handling steps:**
  1. A structural engineer inspects to the BRE HAC guidance: conversion, moisture, chemical attack.
  2. The lender decides, usually case by case on the engineer's report.
- **Indemnity:** No.
- **Maps to:** `survey_further_investigation`.
- **Source:** BRE Digest / Information Paper on HAC (BRE, 2002 update); Historic England on concrete

### C3. Mundic (Cornwall and parts of Devon) [OCCASIONAL in the region; can be catastrophic]
- **How it shows up:** The lender requires a mundic test for concrete or concrete-block homes in Cornwall and west Devon, typically built before the 1950s; some lenders set later cut-offs. The valuer or survey flags it. The TA6 is usually silent.
- **What it holds up:** Exchange. A lender won't lend without a satisfactory classification.
- **Handling steps:**
  1. Find out early, at enrolment by postcode and age, whether a mundic screening is needed, and whether one exists. Existing certificates are only accepted if they are recent and by a recognised lab.
  2. The test follows the RICS guidance note *The mundic problem* (3rd ed., from 1 Jan 2016). It is staged: cores taken, then petrographic screening and, if needed, expansion testing.
  3. The classes: **Class A** (A1 sound; A2 and A3 contain increasing proportions of potentially deleterious aggregate but are currently sound) is generally mortgageable, though A3 is at lender discretion and may need re-testing. **Class B** is unsound and generally unmortgageable unless the affected elements are rebuilt.
  4. Class B → price, rebuild cost estimate, or walk away.
- **Indemnity:** No.
- **Specialist:** Surveyor plus mundic lab (Stage 1 sampling to Stage 3 testing).
- **Client advice:** Class B can wipe out the value and the mortgageability.
- **Uncertain:** the exact A1/A2/A3 definitions (the RICS PDF is login- or bot-gated). Confirm against the 3rd edition.
- **Maps to:** `survey_further_investigation` → `valuation_issue` (exchange).
- **Source:** <https://www.rics.org/profession-standards/rics-standards-and-guidance/sector-standards/building-surveying-standards/the-mundic-problem>

### C4. PRC house designated defective under the Housing Defects Act 1984 (now Housing Act 1985 Part XVI) [OCCASIONAL; ex-council estates]
- **How it shows up:** The survey or valuer names the type. Examples: Airey, Boot, Cornish Unit, Dorran, Dyke, Gregory, Myton, Orlit, Reema, Unity, Wates, Woolaway, Parkinson, Smith, Stent, Tarran and others; a total of about 25–30 designated types. The TA6 2024 construction question. The council's Right to Buy history.
- **What it holds up:** Exchange. **Unrepaired** designated PRC is unmortgageable with most lenders. A house repaired under a **PRC Homes Ltd** licensed scheme with a **certificate of structural reinstatement** is generally mortgageable.
- **Handling steps:**
  1. Ask the seller for the PRC Homes Ltd certificate, or the certificate from a licensed repair scheme, and the warranty, if any.
  2. Check that the certificate covers this address and the whole structure.
  3. **Weird edge: a semi-detached pair where only one half is repaired.** Many lenders refuse even the repaired half, because the attached unrepaired half compromises it. Get the lender's view early.
  4. The grant and repurchase rights under Part XVI depended on cut-off dates and claim windows that have now generally passed. Don't advise that they're still available without checking.
  5. An unrepaired house → cash buyer only. Price.
- **Indemnity:** No.
- **Specialist:** Structural engineer to confirm the type if it's uncertain.
- **Maps to:** `survey_defect` (non_standard_construction) → `mortgage_at_risk`.
- **Source:** Hansard written answer 1987 listing designations <https://api.parliament.uk/historic-hansard/written-answers/1987/apr/01/defective-housing>; <https://www.designingbuildings.co.uk/wiki/Housing_Defects_Act_1984>

### C5. BISF and other steel-framed houses (BISF, Howard, Trusteel, Cranwell) [OCCASIONAL]
- **How it shows up:** The survey or valuer, the TA6 construction question, the particulars ("BISF").
- **What it holds up:** Exchange (lender). BISF isn't designated defective, but lenders differ. Many want a structural engineer's report on corrosion at the column bases and on the asbestos-cement roof sheets and render.
- **Handling steps:**
  1. Get the lender's criteria.
  2. Get a structural engineer's report and any past repair certificate.
  3. Check for asbestos, and advise.
- **Indemnity:** No.
- **Maps to:** `survey_further_investigation`.
- **Source:** BRE reports on steel-framed houses (BRE 1980s series); lender criteria pages

### C6. Wimpey No-Fines, Laing Easiform and other in-situ concrete [OCCASIONAL; ex-council]
- **How it shows up:** The survey or valuer.
- **What it holds up:** Exchange (lender). It isn't designated defective. Lenders range from "acceptable" to "case by case with a structural report", especially where there is external wall insulation or a high-rise version.
- **Handling steps:**
  1. Ask the lender early.
  2. Get a structural report if the lender requires one.
  3. Check any external wall insulation guarantee (C11).
- **Indemnity:** No.
- **Maps to:** `survey_defect`.
- **Source:** BRE "Non-traditional houses" (BR 469)

### C7. Large panel system (LPS) tower blocks (the Ronan Point type) [RARE–CATASTROPHIC]
- **How it shows up:** The block's construction is named on the LPE1 or survey. These are 1960s–70s council towers, often bought under Right to Buy.
- **What it holds up:** Exchange. Many lenders refuse. The landlord may have a structural appraisal, strengthening works or a demolition programme.
- **Handling steps:**
  1. Ask the landlord (council or RP) for the structural appraisal, its gas policy (LPS blocks often ban piped gas), any strengthening works, and any planned demolition, decant or regeneration CPO.
  2. Check the BSA status (A1/A16).
  3. Get the lender's decision.
- **Indemnity:** No.
- **Specialist:** Structural engineer.
- **Maps to:** `building_safety` / `survey_further_investigation` / `search_adverse_entry` (if a CPO).
- **Source:** MHCLG letter on LPS blocks (2017–18); BRE "Large panel system dwellings" guidance

### C8. Timber frame (modern, or the 1920s–70s and "Swedish house" types) [COMMON]
- **How it shows up:** The survey; the TA6 construction question.
- **What it holds up:** Generally nothing for modern timber frame with a warranty. Older or non-standard timber frame may need a lender check.
- **Handling steps:**
  1. Most lenders accept modern timber frame.
  2. For older timber frame, ask about moisture and timber decay, cavity barriers (fire), and whether cavity insulation was added later (moisture risk).
  3. Get the lender's view where the type is non-standard.
- **Indemnity:** No.
- **Maps to:** `survey_defect`.
- **Source:** BRE / TRADA timber frame guidance

### C9. Cob, clay lump, wattle and daub, chalk cob, thatch [OCCASIONAL in Devon, Dorset, Norfolk and Suffolk]
- **How it shows up:** The survey, the particulars, the TA6.
- **What it holds up:** Usually not exchange. The lender often requires specialist reports. Insurance for thatch is specialist, with fire, chimney and spark-arrester conditions.
- **Handling steps:**
  1. Get an insurance quote before exchange, especially for thatch.
  2. Check that past repairs used breathable materials. Cement render on cob causes failure.
  3. Most are listed, so check alterations against LBC (F1).
- **Indemnity:** No.
- **Specialist:** Conservation surveyor.
- **Maps to:** `survey_defect` / `environmental_risk` (insurability).
- **Source:** Historic England "Earth, Brick and Terracotta" / thatch guidance <https://historicengland.org.uk/advice/technical-advice/buildings/>

### C10. Spray foam insulation in the roof [COMMON since about 2019]
- **How it shows up:** TA6 alterations and the insulation question; the survey or valuer; a Green Deal or ECO grant history.
- **What it holds up:** Exchange. Many lenders decline or want evidence. Open-cell foam is generally viewed less harshly than closed-cell, but policies vary. Some lenders ban it outright, others decide case by case.
- **Handling steps:**
  1. Ask the seller for the installer, the date, the product (open or closed cell), a BBA or other certificate, the installation guarantee, and a pre-install roof inspection. Ask for a PCA-standard post-install inspection report or a moisture and timber condition survey. (The repo already sends the first query.)
  2. The lender's valuer decides. Under the gov.uk spray foam guidance and the RICS 2023 consumer guide, documentation can help.
  3. If the lender declines: change lender, the seller removes the foam with a removal certificate (costly, and not always enough for lenders), or cash buyer.
  4. Claims against the installer go through trading standards or the guarantee.
- **Indemnity:** No.
- **Specialist:** Surveyor trained to the PCA inspection guidance.
- **Client advice:** Future saleability and remortgage risk. Some insurers have queries.
- **Maps to:** `survey_defect` (spray_foam) → `lender_approval`.
- **Source:** <https://www.gov.uk/government/publications/spray-foam-insulation-remediation-removal-and-lending/spray-foam-insulation-remediation-removal-and-lending>; <https://www.rics.org/news-insights/rics-release-new-spray-foam-consumer-guide>

### C11. Retrofit cavity wall or external wall insulation failure (ECO / Green Deal) [COMMON]
- **How it shows up:** Survey damp; TA6 guarantees (CIGA 25-year guarantee or SWIGA/IAA guarantee); the EPC lists the measure.
- **What it holds up:** Usually not exchange. The lender may want the guarantee.
- **Handling steps:**
  1. Get the CIGA (cavity) or SWIGA/IAA (solid wall) guarantee. They transfer to the buyer, so check the address and the installer.
  2. If there's damp, the claim goes through CIGA.
  3. Badly installed ECO4 external wall insulation (the 2024–25 NAO and Ofgem findings) → ask whether a remediation programme applies.
- **Indemnity:** No.
- **Maps to:** `survey_defect` / `document_missing`.
- **Source:** <https://www.ciga.co.uk/>; NAO report on ECO4 and GBIS (2025)

### C12. A Green Deal plan attached to the electricity meter [OCCASIONAL; weird because it's a charge that passes with the property]
- **How it shows up:** The EPC states a Green Deal plan. TA6 §10 (other charges) or §12/13 (services).
- **What it holds up:** Exchange. The seller must **disclose** it and the contract must contain the buyer's **acknowledgement** that the bill payer pays the instalments. If that doesn't happen, the buyer can seek redress against the seller, including cancellation of the plan or compensation.
- **Handling steps:**
  1. Get the EPC and the Green Deal plan statement (balance, term, early-repayment figure).
  2. Put the statutory acknowledgement in the contract.
  3. Get the lender's view: some ask for the plan to be repaid.
  4. Agree whether the price allows for it, or the seller redeems it on completion.
- **Indemnity:** No.
- **Maps to:** `third_party_encumbrance` / `contract_term`.
- **Source:** Energy Act 2011 ss.12–14; Green Deal Framework (Disclosure, Acknowledgment, Redress etc.) Regulations 2012 <https://www.legislation.gov.uk/uksi/2012/2079>

---

## D. Plants and ground movement

### D1. Japanese knotweed (RICS 2022) [COMMON]
- **How it shows up:** The TA6 environmental knotweed question (yes / no / not known); the survey or valuer; the neighbour.
- **What it holds up:** Exchange. Lenders follow the RICS management categories.
- **The categories (RICS, effective 23 Mar 2022; reissued as a professional standard Oct 2022):**
  - **A**: the plant is causing serious material damage to structures.
  - **B**: it is likely to prevent use of, or restrict access to, amenity space, without material structural damage.
  - **C**: it is present but not causing damage or affecting amenity.
  - **D**: it is on a neighbouring property, not the subject property. That's my reading; confirm against the decision tree at §4.5 of the RICS standard.
  - The 2012 7-metre distance test is **gone**. Distance no longer sets the category.
- **Handling steps:**
  1. Get the specialist's management plan with an **insurance-backed guarantee**, assignable to the buyer and the lender (PCA or INNSA member).
  2. Get the lender's consent.
  3. A retention for treatment, or a price adjustment.
  4. "Not known" → an enquiry plus the survey. A seller's false "no" is misrepresentation (*Downs v Curtis*-type claims).
  5. A neighbour's encroaching knotweed is actionable nuisance (*Network Rail v Williams* [2018] EWCA Civ 1514).
- **Indemnity:** The guarantee, not a title indemnity.
- **Specialist:** Yes.
- **Maps to:** `survey_defect` / `environmental_risk` (repo: categories A/B).
- **Source:** <https://www.rics.org/profession-standards/rics-standards-and-guidance/sector-standards/valuation-standards/japanese-knotweed-and-residential-property>; <https://cms.law/en/gbr/legal-updates/protecting-surveyors-bulletin-8-rics-2022-guidance-on-japanese-knotweed-from-chilling-effect-to-lateral-thinking>

### D2. Other invasive plants: Himalayan balsam, giant hogweed, running bamboo, horsetail [OCCASIONAL]
- **How it shows up:** Survey; neighbour dispute (TA6 §2 disputes).
- **What it holds up:** Usually not. Lenders don't normally restrict, though some ask about bamboo.
- **Handling steps:**
  1. Causing a Schedule 9 plant to grow in the wild is an offence (Wildlife and Countryside Act 1981 s.14). Knotweed, hogweed and balsam are listed; bamboo isn't.
  2. Councils can serve a Community Protection Notice (ASBCPA 2014).
  3. Bamboo is a nuisance risk only.
  4. Get a treatment quote and advise.
- **Indemnity:** No.
- **Maps to:** `survey_defect` (advisory).
- **Source:** <https://www.gov.uk/guidance/prevent-the-spread-of-harmful-invasive-and-non-native-plants>

### D3. Subsidence or heave history, past or ongoing [COMMON in clay areas, can be catastrophic]
- **How it shows up:**
  - TA6 §6 insurance (claims, refusals, higher premiums);
  - TA6 alterations (underpinning);
  - the survey (cracking, monitoring studs);
  - the environmental report (shrink-swell clay, BGS GeoSure);
  - a tree nearby, including TPO trees (F3).
- **What it holds up:** Exchange. The lender needs evidence the movement has stopped, and insurance at normal terms is essential.
- **Handling steps:**
  1. Get the insurer's claim file, the **certificate of structural adequacy** after repair, monitoring results, and any underpinning guarantee (check that it's assignable).
  2. Before exchange, get a buildings insurance quote **from the existing insurer**. Insurers often want the incumbent to keep the risk. Get quotes from others too.
  3. Ongoing monitoring or an open claim → hold exchange. A structural engineer's report, then the lender's view.
  4. Heave after tree removal is a separate risk. Ask whether trees have been removed recently.
- **Indemnity:** No.
- **Specialist:** Structural engineer.
- **Maps to:** `survey_defect` → `survey_further_investigation` (exchange).
- **Source:** ABI subsidence guidance <https://www.abi.org.uk/products-and-issues/choosing-the-right-insurance/home-insurance/subsidence/>; BGS GeoSure

---

## E. Ground, environment and location

### E1. Coal mining: CON29M results (mine entry, shallow workings, claims, gas) [COMMON in coalfields]
- **How it shows up:** CON29M from the **Mining Remediation Authority**, the Coal Authority's operating name since 28 Nov 2024 (its legal name is still the Coal Authority). The results show:
  - past, present or future underground workings;
  - shallow workings;
  - a **mine entry** (shaft or adit) within 20 m of the boundary;
  - opencast;
  - subsidence claims and damage notices;
  - mine gas emissions;
  - a "development high-risk area".
  The TA6 2024 mining question.
- **What it holds up:** Exchange. A mine entry or shallow workings → the lender. Many lenders need a ground stability report.
- **Handling steps:**
  1. Order CON29M at search ordering wherever the MRA's postcode checker says "coal mining reporting area".
  2. A mine entry within 20 m → get a specialist ground stability or mining report (a consulting mining engineer), and get the shaft's treatment status from the MRA. A treated shaft with records is often acceptable.
  3. A past claim → get the repair records.
  4. Report to the lender.
  5. Subsidence damage from past coal mining can be claimed from the MRA (Coal Mining Subsidence Act 1991), so advise the client of the right. Emergency surface hazards: the MRA's 24-hour line.
- **Indemnity:** Some search providers offer mining insurance with the report. A title indemnity isn't the tool here.
- **Maps to:** `environmental_risk` / `search_adverse_entry` (repo: `MINING_AREA`).
- **Source:** <https://www.gov.uk/government/news/new-era-as-coal-authority-becomes-mining-remediation-authority>; <https://www.gov.uk/government/organisations/the-coal-authority> (MRA)

### E2. Cheshire brine subsidence (and Droitwich) [OCCASIONAL in the region]
- **How it shows up:** A brine search from the Cheshire Brine Subsidence Compensation Board, covering its compensation district in Cheshire; the survey.
- **What it holds up:** Exchange if there is a damage history.
- **Handling steps:**
  1. Order the brine search in the compensation district.
  2. If the property is in the district, the Board can compensate for subsidence damage from brine pumping (Cheshire Brine Pumping (Compensation for Subsidence) Act 1952). Find out whether past claims have been settled.
  3. The lender's view.
- **Indemnity:** Not usually needed; the statutory scheme covers it.
- **Maps to:** `environmental_risk`.
- **Source:** <https://www.cheshirebrine.com/> (Board site); 1952 Act

### E3. Cornish and Devon metalliferous mining (tin, copper, arsenic) and china clay [OCCASIONAL in the region; can be catastrophic]
- **How it shows up:** A Cornwall and West Devon mining search; a china clay (kaolin) search in the St Austell and Lee Moor areas; the survey; the environmental report (arsenic in the ground).
- **What it holds up:** Exchange. Shafts and adits within influencing distance → lender.
- **Handling steps:**
  1. Order the mining search at search ordering by postcode. Unlike coal, there's **no statutory compensation scheme** for tin.
  2. A shaft nearby → a site investigation or mining consultant. Advise that remediation (capping) may be the owner's cost.
  3. Arsenic contamination → E7.
  4. The lender's view. Combine with mundic (C3).
- **Indemnity:** Limited specialist products only.
- **Maps to:** `environmental_risk` (repo: `MINING_AREA` with a tin variant).
- **Source:** Cornwall Council / Cornwall mining search guidance <https://www.cornwall.gov.uk/planning-and-building-control/planning-applications/mining-and-ground-stability/>

### E4. Chalk (deneholes, chalk mines), limestone mines, Bath stone mines and natural cavities [RARE–CATASTROPHIC]
- **How it shows up:** The environmental or ground-stability report (natural cavities, mining of other minerals); the CON29M non-coal section; local knowledge; survey cracks. Known areas:
  - chalk mines in Norwich, Reading and Kent/Essex (deneholes);
  - limestone mines in Dudley and the Black Country;
  - Bath stone at Combe Down, stabilised 2009;
  - Peak District lead.
- **What it holds up:** Exchange if there's a positive result.
- **Handling steps:**
  1. Order a non-coal mining or ground-stability search in known areas. Some councils hold their own cavity databases (Norwich, Dudley).
  2. A positive result → a geotechnical investigation.
  3. The lender's view.
  4. Insurance: subsidence cover may exclude it, so get a quote first.
- **Indemnity:** No.
- **Maps to:** `environmental_risk`.
- **Source:** BGS natural cavities and non-coal mining data <https://www.bgs.ac.uk/>; Peter Brett/Mott "Mining instability in Great Britain" (Defra)

### E5. Gypsum dissolution: Ripon and the Harrogate district [RARE–CATASTROPHIC]
- **How it shows up:** The environmental or ground stability report; council (North Yorkshire Council, formerly Harrogate BC) gypsum zones that need a ground-stability report for planning; sinkhole history.
- **What it holds up:** Exchange.
- **Handling steps:**
  1. Get a gypsum or ground stability search.
  2. A sinkhole history or zone A → a geotechnical report.
  3. Get an insurance quote.
  4. The lender's view.
  5. Advise that extensions will need a stability report for planning.
- **Indemnity:** No.
- **Maps to:** `environmental_risk`.
- **Source:** BGS "Gypsum geohazards, Ripon" <https://www.bgs.ac.uk/>; North Yorkshire Council planning guidance

### E6. Radon: affected area, or a test above the action level [COMMON in the South West, Peak District and Northamptonshire]
- **How it shows up:** CON29 Q3.14 (is it in an affected area, and were protective measures built into a new build); the TA6 environmental radon question (test done, result, remedial measures); the environmental report.
- **What it holds up:** Nothing, unless a test is above the **action level of 200 Bq/m³** (UKHSA; target level 100) with no remediation.
- **Handling steps:**
  1. In an affected area, ask whether a test was done and get the result.
  2. Above the action level → remediation (a sump or ventilation, usually a few hundred to about £2k), a retention, or the buyer tests after completion.
  3. For a new build in an affected area, check the radon protection under Building Regs Part C, as CON29 asks.
  4. Advise on testing for 3 months.
- **Indemnity:** No.
- **Maps to:** `environmental_risk` (repo: `RADON_AFFECTED`).
- **Source:** <https://www.ukradon.org/>; <https://www.gov.uk/government/publications/radon-in-homes>

### E7. Contaminated land: a Part 2A determination, or the buyer becoming a "Class B" liable person [RARE–CATASTROPHIC]
- **How it shows up:** CON29 Q3.13 (entries on the contaminated-land register, remediation notices); an environmental desktop report saying "Further Action / Not Passed"; historical land use (gasworks, tannery, landfill, petrol station, munitions).
- **What it holds up:** Exchange.
- **The law:** Under Part 2A EPA 1990, if the original polluter (Class A) can't be found, the **current owner or occupier** can be liable (Class B, s.78F(4)) for remediation of land posing a significant harm risk. Pollution of controlled waters alone is restricted to Class A (s.78J).
- **Handling steps:**
  1. Get the full environmental report.
  2. If it isn't "passed" → an environmental consultant's review. A report with a "passed" or certifying opinion often satisfies lenders.
  3. If the land is determined → get the council's file and the remediation status.
  4. Report to the lender.
  5. Environmental impairment insurance where available.
  6. Price.
- **Indemnity:** Yes, sometimes: contaminated land liability policies are available where the land isn't determined. Not once a remediation notice is served.
- **Specialist:** Environmental consultant.
- **Maps to:** `environmental_risk` (critical; repo: `CONTAMINATED_LAND`).
- **Source:** Contaminated land statutory guidance <https://www.gov.uk/government/publications/contaminated-land-statutory-guidance>; EPA 1990 Part 2A

### E8. Landfill, landfill gas, or a waste site within 250 m [OCCASIONAL]
- **How it shows up:** The environmental report; the survey (a gas membrane on a new build).
- **What it holds up:** Exchange if there's a "further action" result.
- **Handling steps:** As E7. For a new build, check that the gas protection measures were signed off by building control (Part C).
- **Indemnity:** As E7.
- **Maps to:** `environmental_risk`.
- **Source:** EA landfill data; environmental search provider guidance

### E9. Flood risk: a home built after 1 Jan 2009 (no Flood Re), a block of 4+ flats, or a BTL [COMMON]
- **How it shows up:**
  - the flood report (rivers, sea, surface water, groundwater);
  - the TA6 environmental flood questions (has it flooded, what type, a flood risk report, flood defences);
  - CON29DW;
  - the EA flood map;
  - the EPC or build date.
- **What it holds up:** Exchange. The buyer must be able to insure, and the lender requires it.
- **The law:** Flood Re supports homes built **before 1 Jan 2009**. It excludes blocks insured on commercial policies (generally 4+ flats) and other commercial policies. My understanding is that it also excludes most BTL landlord policies; check this against the current Flood Re eligibility page. Flood Re ends in **2039**.
- **Handling steps:**
  1. Get a buildings insurance quote on normal terms **before exchange**.
  2. Get the flood history: claims, PFR (property flood resilience) measures and their certification.
  3. Report to the lender if the Part 2 requires it.
  4. For a post-2009 new build in a flood zone → check the planning flood risk assessment and the finished floor levels.
  5. Advise the client on the 2039 Flood Re end date for long-term resale.
- **Indemnity:** No; insurance is the tool.
- **Maps to:** `environmental_risk` (repo: `FLOOD_RISK_HIGH`; add the eligibility facts).
- **Source:** <https://www.floodre.co.uk/can-flood-re-help-me/>; <https://www.abi.org.uk/products-and-issues/topics-and-issues/flood-re/flood-re-explained/>

### E10. Riparian ownership: a watercourse on or along the boundary [OCCASIONAL]
- **How it shows up:** The title plan; the survey; CON29DW; the environmental report; the TA6 boundaries and flooding sections.
- **What it holds up:** Usually not. Advice.
- **Handling steps:**
  1. Riparian owners must maintain the bed and banks, let water flow, and remove obstructions. Works in, over or near a main river need an **EA flood risk activity permit**. On an ordinary watercourse, **land drainage consent** comes from the LLFA or the internal drainage board.
  2. Check for an IDB drainage rate, which is a charge.
  3. Advise the client.
- **Indemnity:** No.
- **Maps to:** `environmental_risk` (advisory).
- **Source:** <https://www.gov.uk/guidance/owning-a-watercourse>

### E11. Coastal erosion [RARE–CATASTROPHIC]
- **How it shows up:** The environmental or coastal report (EA **NCERM**, updated 2025); the TA6 2024 coastal erosion question; the council's Coastal Change Management Area (NPPF); the Shoreline Management Plan policy (No Active Intervention / Managed Realignment).
- **What it holds up:** Exchange. Many lenders refuse. Insurance **never** covers erosion, and the property may have a limited life.
- **Handling steps:**
  1. Get the NCERM projection for 2055 and 2105, and the SMP policy.
  2. Ask about council rollback or relocation schemes.
  3. Get the lender's decision.
  4. Advise in writing that the asset may be lost without compensation (e.g. Happisburgh, Hemsby).
  5. A cash buyer only, with eyes open.
- **Indemnity:** No.
- **Maps to:** `environmental_risk` (critical).
- **Source:** <https://www.gov.uk/guidance/national-coastal-erosion-risk-map>; EA NCERM2 press release (Jan 2025)

### E12. HS2 and other national infrastructure: safeguarding, DCOs and blight [OCCASIONAL]
- **How it shows up:** CON29 Q3.4 (road schemes) and Q3.5 (railway schemes); an HS2 or infrastructure search; a safeguarding direction; a DCO in examination (Planning Inspectorate NSIP register).
- **What it holds up:** Exchange (advice). A CPO is critical (repo 4.8).
- **Current position (late 2026):**
  - Phase 2a (Birmingham–Crewe) safeguarding was lifted 18 Jan 2024, except Handsacre Junction.
  - Phase 2b East safeguarding has been lifted, and DfT is **selling about 550 properties from 2026 over 5 years**. Former owners may buy back at current value.
  - The Crewe–Manchester status is **uncertain**: HS2's guidance (Jul 2026) still lists property schemes there, while its FAQ says the schemes closed. Check the HS2 property page per address.
  - Other live examples: the Lower Thames Crossing, the East West Rail route, Norwich–Tilbury and other "Great Grid" pylon routes, airport expansions.
- **Handling steps:**
  1. Order an infrastructure search on routes.
  2. Get the scheme status.
  3. If safeguarded, the seller may have a statutory blight or Need to Sell claim. A buyer usually can't benefit.
  4. Advise on noise, disruption and value.
  5. A CPO → critical.
- **Indemnity:** No.
- **Maps to:** `search_adverse_entry` (repo: `ROAD_PROPOSALS`, `COMPULSORY_PURCHASE`).
- **Source:** <https://www.hs2.org.uk/building-hs2/land-affected-by-hs2/project-rescoping-phase-two-cancellation>; <https://www.hs2.org.uk/documents/collections/hs2-property-schemes-guidance/>; <https://national-infrastructure-consenting.planninginspectorate.gov.uk/>

### E13. Nuclear proximity: a detailed emergency planning zone, new build sites, geological disposal facility search areas [RARE]
- **How it shows up:** The environmental report (energy and infrastructure section); local knowledge. Examples: Sizewell C (construction from 2024–25), Hinkley Point C, Sellafield / Copeland GDF community.
- **What it holds up:** Generally not. Lenders rarely restrict. All home insurance excludes nuclear risk.
- **Handling steps:**
  1. Advise the client: emergency planning (KI tablets in the DEPZ), construction traffic, and value effects.
  2. The GDF siting process: **uncertain** which communities remain, because some withdrew in 2024–25. Check the Nuclear Waste Services page.
- **Indemnity:** No.
- **Maps to:** `environmental_risk` (advisory).
- **Source:** <https://www.gov.uk/government/organisations/nuclear-waste-services>; ONR site list <https://www.onr.org.uk/>

### E14. Fracking, oil and gas licences (PEDL), onshore wells [RARE]
- **How it shows up:** The environmental or energy report (PEDL licence areas, existing wells, gas storage).
- **What it holds up:** No.
- **Current position:** An effective **moratorium** on shale fracking in England since Oct 2022 continues to apply to existing licences. The Energy Independence Bill would end **new** onshore exploration licences. Its passage is **uncertain**; I found no confirmation of Royal Assent. Low-volume operations below the fracking thresholds still happen.
- **Handling steps:**
  1. Advise. A nearby existing well site (e.g. the Wytch Farm area) is a nuisance and value point, not a title issue.
  2. Mines and minerals reservations on title (repo 1.19) may matter for deep rights.
- **Indemnity:** No.
- **Maps to:** `environmental_risk` (advisory).
- **Source:** <https://www.gov.uk/government/publications/energy-independence-bill-factsheets/ending-new-oil-and-gas-licences-and-introducing-transitional-energy-certificates>

---

## F. Planning and building control

### F1. Listed building: unauthorised works, and curtilage listing [OCCASIONAL, can be catastrophic]
- **How it shows up:** The LLC1 (listed building entry); the TA6 listed-building / conservation questions and alterations (§4); the Historic England list entry; the survey (uPVC windows, removed walls, cement render).
- **What it holds up:** Exchange. Works without listed building consent are a **criminal offence** (P(LBCA)A 1990 s.9). A listed building enforcement notice has **no time limit** and binds the **current owner**, whoever did the works.
- **Handling steps:**
  1. Check the list entry, including whether it **excludes** curtilage structures (possible since ERRA 2013). Curtilage structures that existed on 1 Jul 1948 are otherwise treated as listed (garden walls, outbuildings, a coach house).
  2. Get the LBC history from the council for every alteration on the TA6 or survey.
  3. Where works lack consent: the seller applies for **retrospective LBC** (which can be refused, with reinstatement ordered), or the buyer takes the risk with a priced reduction. Remember that ongoing reinstatement liability passes to the buyer.
  4. **No indemnity** is generally available for LBC breaches.
  5. Tell the lender.
  6. Note: a Certificate of Lawfulness of Proposed Works (s.26H) covers *future* works only. A Listed Building Heritage Partnership Agreement may exist.
- **Indemnity:** No (criminal and unlimited).
- **Specialist:** A conservation officer or heritage consultant.
- **Maps to:** `planning_permission_missing` (critical) (repo: `listed`).
- **Source:** Planning (Listed Buildings and Conservation Areas) Act 1990 ss.1(5), 9, 38 <https://www.legislation.gov.uk/ukpga/1990/9>; Historic England curtilage advice <https://historicengland.org.uk/images-books/publications/listed-buildings-and-curtilage-advice-note-10/>

### F2. Conservation area: Article 4 direction, unlisted demolition, and trees [COMMON]
- **How it shows up:** The LLC1 (conservation area, Article 4); TA6 §4 alterations.
- **What it holds up:** Usually not. Exchange if works breach Article 4.
- **Handling steps:**
  1. An Article 4 direction removes permitted development (windows, doors, roofing, porches, frontage hardstanding). Works done under "PD" that Article 4 removed are a **planning breach** → F4 time limits.
  2. Relevant demolition of an unlisted building in a conservation area needs **planning permission** (since 2013).
  3. Trees in a conservation area: 6 weeks' notice (s.211 TCPA) before works.
  4. Advise on future works.
- **Indemnity:** Yes for an Article 4 breach where the council isn't aware (planning indemnity). Never contact the council first.
- **Maps to:** `planning_permission_missing` / advisory.
- **Source:** GPDO 2015 art.4; TCPA 1990 s.211

### F3. Tree Preservation Order: a breach, the replanting duty, a TPO tree causing subsidence [OCCASIONAL]
- **How it shows up:** The LLC1 (TPO); the TA6; the survey (a tree near the building); the council.
- **What it holds up:** Exchange if there's a known breach.
- **Handling steps:**
  1. Felling or damaging a TPO tree is an offence, with unlimited fines.
  2. **The duty to replant (s.206 TCPA) passes to the new owner** of the land.
  3. A tree replacement notice can be served on the owner (s.207).
  4. A TPO tree causing subsidence: the owner needs consent to fell. Compensation applies in limited cases.
  5. Ask about any tree works or removals in recent years (heave, D3).
- **Indemnity:** No.
- **Maps to:** `search_adverse_entry`.
- **Source:** <https://www.gov.uk/guidance/tree-preservation-orders-and-trees-in-conservation-areas>; TCPA 1990 ss.206–207

### F4. Planning enforcement time limits: the 10-year rule (LURA 2023), transitional cases, Wales, concealment [COMMON]
- **How it shows up:** TA6 alterations (§4) with the dates of the works; the survey.
- **What it holds up:** Exchange if the breach is inside the window.
- **The law:**
  - **England:** since **25 Apr 2024** every breach is immune after **10 years** (LURA 2023 s.115, amending TCPA s.171B).
  - **Transitional:** operational development substantially completed **before 25 Apr 2024**, and a change of use to a single dwelling that began before then, keep the **4-year** limit.
  - **Wales:** unchanged. 4 years for operational development and changes to a single dwelling, 10 for other breaches.
  - **Concealment:** deliberate concealment defeats immunity (*Welwyn Hatfield v SSCLG* [2011] UKSC 15). A planning enforcement order (s.171BA) extends time.
  - LURA also introduced **enforcement warning notices** and raised penalties.
- **Handling steps:**
  1. Date the works with evidence: photos, invoices, council tax records.
  2. Decide which regime applies: England pre or post 25 Apr 2024, or Wales.
  3. Inside the window → a retrospective application (the council will look), or a planning indemnity (only if the council hasn't been approached). Advise.
  4. Outside the window → a lawful development certificate if the lender wants one (F5).
  5. Tell the lender.
- **Indemnity:** Yes, if the council hasn't been contacted.
- **Maps to:** `planning_permission_missing` (exchange).
- **Source:** <https://www.legislation.gov.uk/ukpga/2023/55/section/115>; <https://www.gov.uk/guidance/ensuring-effective-enforcement>

### F5. Lawful development certificate (CLEUD / CLOPUD) [OCCASIONAL]
- **How it shows up:** A lender or buyer wants proof of immunity, or the use (for example an annexe as a separate dwelling, F10) is outside planning permission.
- **What it holds up:** Exchange if the lender insists.
- **Handling steps:**
  1. A CLEUD under s.191 needs evidence "on the balance of probabilities", usually statutory declarations.
  2. **Warn the client** that applying alerts the council. A refusal can be followed by enforcement, and the indemnity route is then lost. Take an indemnity, or apply only if the evidence is strong.
  3. Allow 8+ weeks.
- **Indemnity:** It's either the CLEUD or an indemnity, not both.
- **Maps to:** `planning_permission_missing`.
- **Source:** <https://www.gov.uk/guidance/lawful-development-certificates>

### F6. Building regulations: no completion certificate, the 10-year s.36 window, regularisation [COMMON]
- **How it shows up:** TA6 §4 (building regs approval and completion certificate for alterations); CON29 Q1.1(h)–(k) (building regs approvals, completion certificates, competent-person notices); CON29 Q3.8 (contravention of building regs).
- **What it holds up:** Exchange.
- **The law:** BSA 2022 extended the **s.36 Building Act 1984 notice window from 12 months to 10 years**, in force 1 Oct 2023 (England; for Wales, verify the commencement). Councils can now act on non-compliant work up to 10 years old. Prosecution windows were also extended.
- **Handling steps:**
  1. Get the completion certificate, or a copy from the council.
  2. If there isn't one, the options are:
     - a **regularisation certificate** (Building Regulations 2010 reg 18, for works after 11 Nov 1985), which needs opening up and an inspection; or
     - a building regs indemnity, which covers the cost of enforcement only, not the safety risk. It's unavailable if the council has been contacted, and many insurers now price in the 10-year window; or
     - a surveyor's report on safety (fire escape in a loft, structural steel).
  3. Tell the lender.
- **Indemnity:** Yes (enforcement only).
- **Specialist:** A surveyor or structural engineer for safety-critical works.
- **Client advice:** The indemnity doesn't make the work safe.
- **Maps to:** `building_regs_missing` (exchange).
- **Source:** <https://www.legislation.gov.uk/ukpga/1984/55/section/36>; Building Safety Act 2022 amendments to the Building Act 1984 (exact BSA section to verify), see <https://www.gov.uk/guidance/building-regulations-and-approved-documents-index>

### F7. Competent person scheme certificates [COMMON]
- **How it shows up:** TA6 §4 and §12 services (electrics tested, boiler serviced).
- **What it holds up:** Usually exchange until answered. Rarely fatal.
- **The schemes:**
  - **FENSA / CERTASS** for replacement windows and doors since **1 Apr 2002**;
  - **Gas Safe** (from Apr 2009; CORGI before then) for gas appliances;
  - **NICEIC / NAPIT / ELECSA** for notifiable electrical work under **Part P since 1 Jan 2005**;
  - **HETAS** for solid-fuel stoves;
  - **OFTEC** for oil boilers and tanks;
  - **MCS** for heat pumps, solar and batteries (needed for the SEG, the Boiler Upgrade Scheme and permitted development);
  - Building Regs compliance certificates for unvented hot water (G3).
- **Handling steps:**
  1. Ask for the certificate. Replacements can be downloaded: FENSA online, or the scheme's register or the council's CON29 1.1(k).
  2. If there isn't one, an EICR, a gas safety check or a HETAS inspection at the buyer's choice, or an indemnity.
  3. **Wood-burner edge:** a stove fitted without HETAS or building control in a smoke control area must be a Defra-exempt appliance (Environment Act 2021 penalties). Check the LLC1 for smoke control.
- **Indemnity:** Yes, a building regs indemnity.
- **Maps to:** `building_regs_missing` (repo: `TA6_WINDOWS`, `TA6_ELECTRICS`, `TA6_GAS`; add HETAS, MCS and G3).
- **Source:** <https://www.gov.uk/guidance/competent-person-scheme-current-schemes-and-how-schemes-are-authorised>

### F8. Heat pumps, solar, batteries and EV chargers: permitted development, building regs and the DNO connection [COMMON and rising]
- **How it shows up:** TA6 §4 alterations and §12 services (heating type, solar panels, EV charger); the EPC; the survey.
- **What it holds up:** Exchange until certificates are produced.
- **Handling steps:**
  1. **Heat pump:**
     - PD under GPDO Part 14 Class G requires MCS installation. The 2025 changes relaxed the 1 m boundary rule; check the current GPDO text.
     - A listed building or Article 4 area → planning or LBC.
     - Ask for the MCS certificate, the BUS grant (the £7,500 Boiler Upgrade Scheme, with no clawback on sale as I understand it; verify), the warranty, and the Part L, Part P and G3 compliance.
  2. **Solar:** MCS, a structural check of the roof, and the leased-panel question (repo 5.5).
  3. **Battery:** Part P and MCS. Ask about fire siting and insurance disclosure.
  4. **EV charger:** Part P electrical cert. Smart-charging regs since 30 Jun 2022. Part S applies to new builds (from 15 Jun 2022). A charger on a leasehold block or car park needs landlord consent.
  5. **DNO connection:** export generation needs DNO notification under **G98** (small, within 28 days of commissioning) or prior **G99** approval (larger, often solar plus battery). No notification means the SEG export and insurance may be at risk.
- **Indemnity:** Limited.
- **Maps to:** `building_regs_missing` / `third_party_encumbrance`.
- **Source:** <https://www.gov.uk/guidance/permitted-development-rights-for-householders-technical-guidance>; <https://www.gov.uk/apply-boiler-upgrade-scheme>; ENA G98/G99 <https://www.energynetworks.org/>

### F9. Unauthorised loft conversion or basement [COMMON (loft) / OCCASIONAL (basement)]
- **How it shows up:** The particulars say "4 bed" but building control records show a 3-bed. TA6 §4. The survey: no fire doors or escape window, inadequate stair headroom, no structural calculations.
- **What it holds up:** Exchange. Valuation too: the lender may value it as a 3-bed and the room can't be marketed as a bedroom.
- **Handling steps:**
  1. Planning (often PD, but check for Article 4, a listed building, or a flat, which has no PD) and building regs (F6).
  2. For a **basement**: London borough basement policies, the Party Wall Act (F10), waterproofing guarantees (BS 8102), flood risk.
  3. Regularisation, or a surveyor's safety report. An indemnity covers enforcement only.
  4. Tell the lender if the valuation is based on it.
- **Indemnity:** Yes (enforcement only).
- **Specialist:** Structural engineer.
- **Maps to:** `building_regs_missing` + `valuation_issue`.
- **Source:** Approved Documents B (fire) and K (stairs) <https://www.gov.uk/government/collections/approved-documents>

### F10. Party wall works: unfinished, no award, or a neighbour's surveyor's claim [OCCASIONAL]
- **How it shows up:** TA6 §4 / §2 disputes ("has any notice been given or received under the Party Wall etc Act 1996?"); TA6 §3 notices; the survey.
- **What it holds up:** Exchange if works are ongoing, or a claim is open.
- **Handling steps:**
  1. Get the notices, the award, the schedule of condition, and confirmation that the works are complete and any damage made good.
  2. **The neighbour's works are ongoing:** the buyer steps into the adjoining owner's position. Ask the surveyors to confirm the award continues.
  3. **Our seller's works with damage claims outstanding:** get a retention or indemnity from the seller, because liability may fall on the "building owner" for the time being. **Uncertain:** how an award binds successors. Take a contractual protection.
  4. Works done without notice → a neighbour's injunction or damages risk.
- **Indemnity:** Rarely.
- **Maps to:** `third_party_consent` / `contract_term`.
- **Source:** <https://www.gov.uk/guidance/the-party-wall-etc-act-1996-explanatory-booklet>

### F11. Agricultural occupancy condition (planning condition) versus a s.106 occupancy obligation [OCCASIONAL, rural]
- **How it shows up:** The LLC1 (s.106 agreement); the planning history (a condition limiting occupation to people "employed or last employed in agriculture/forestry"); the title (a s.106 recorded as a charge or restriction).
- **What it holds up:** Exchange. Lenders restrict lending, and value falls (often 25–35% below open market).
- **Handling steps:**
  1. Find out whether it's a **condition** or a **s.106 obligation**.
  2. **Condition:** breached continuously for **10 years** → immune. Get a CLEUD (F5) with evidence of non-compliant occupation.
  3. **s.106 obligation:** it **doesn't become immune with time**. Apply to modify or discharge it under s.106A (possible 5 years after the agreement) or appeal.
  4. Check that the buyer complies (employment evidence).
  5. Get the lender's decision.
- **Indemnity:** No.
- **Maps to:** `third_party_encumbrance` / `planning_permission_missing`.
- **Source:** TCPA 1990 ss.106, 106A, 171B; NPPF PPG on planning obligations <https://www.gov.uk/guidance/planning-obligations>

### F12. Local occupancy, affordable or discounted sale (s.106, First Homes, discount market sale) [OCCASIONAL]
- **How it shows up:** A title restriction or s.106 entry; the LLC1; the developer pack.
- **What it holds up:** Exchange. Buyer eligibility (local connection, first-time buyer, an income cap) must be proved. Resale is capped at a discount (First Homes: at least 30% in perpetuity). There may be a council consent or nomination period. Lenders want a mortgagee-in-possession exclusion clause.
- **Handling steps:**
  1. Read the s.106 or First Homes restriction.
  2. Get evidence of the buyer's eligibility and the council's **written confirmation** or compliance certificate (which a title restriction may require).
  3. Calculate the discount.
  4. Check the mortgagee protection clause against the lender's requirements.
  5. Advise that the discount carries to resale.
- **Indemnity:** No.
- **Maps to:** `third_party_consent` + `title_restriction` (exchange).
- **Source:** <https://www.gov.uk/guidance/first-homes>

### F13. Holiday-let restrictions, principal-residence conditions, and the Wales use classes [OCCASIONAL, regional]
- **How it shows up:**
  - **A holiday-occupancy condition:** "holiday accommodation only; not as anyone's sole or main residence; register of occupiers". The buyer plans to live there, which is a breach, and lenders won't give residential mortgages.
  - **A principal-residence condition** on new builds under neighbourhood plans (for example St Ives, Cornwall, from 2016): the home can't be a second home or a holiday let.
  - **Wales:** C3 / C5 / C6 use classes and Article 4 directions (for example Gwynedd, in force 2024), requiring planning permission to change between main home, second home and short-term let. Wales also has council tax premiums of up to 300% and the 182-day letting test for business rates.
  - **A lease covenant** "private residence only" breached by Airbnb-type lets (*Nemcova v Fairfield Rents* [2016] UKUT 303 (LC)).
  - **England** short-term let use class or registration: **uncertain**; proposals have not been confirmed.
- **What it holds up:** Exchange.
- **Handling steps:**
  1. Read the planning conditions and s.106.
  2. Match them to the buyer's intended use and ask the buyer what they intend.
  3. Get the lender's decision (a holiday-let mortgage, or residential).
  4. Wales → check the Article 4 and the current use class.
  5. Advise the client.
- **Indemnity:** Yes where the council isn't aware of a past breach. No for the intended future use.
- **Maps to:** `planning_permission_missing` / `lease_defect` / `buy_to_let_conditions`.
- **Source:** <https://www.gov.wales/planning-changes-second-homes-and-short-term-lets>; St Ives Neighbourhood Plan policy H2

---

## G. Services, utilities and rights for apparatus

### G1. Septic tank discharging to surface water: the General Binding Rules [COMMON, rural]
- **How it shows up:** TA6 §12/13 drainage (foul to mains? if not: septic tank, cesspool or treatment plant; shared; discharge point; last emptied; does it comply with the GBR); the drainage search (not connected).
- **What it holds up:** Exchange.
- **The law (England):** A septic tank must not discharge to surface water (a ditch, stream or watercourse). Such systems had to be **replaced or upgraded by 1 Jan 2020**, or on sale if earlier. They're still caught on sale today. Other rules:
  - discharge to ground must go through a **drainage field** to BS 6297;
  - volume limits: 2 m³/day to ground, 5 m³/day to surface water from a treatment plant;
  - no GBR within 50 m of protected habitats, or in source protection zone 1 → an **EA permit**;
  - on sale, the seller must give the buyer **written notice** of the system and its maintenance.
- **Handling steps:**
  1. Find out where it discharges, the tank type, and its location. If it's on a neighbour's land, an easement is needed.
  2. Get the emptying and maintenance records.
  3. If it doesn't comply → replace with a treatment plant or drainage field. Agree in the contract who does it and when: price, retention, or works before completion. The EA expects replacement within a reasonable time after sale; I've seen "12 months" in guidance, so verify.
  4. Get a drainage survey.
  5. Tell the lender.
  6. **Wales:** a different regime (NRW registration and exemptions); don't apply the English GBR.
- **Indemnity:** No.
- **Specialist:** A drainage engineer.
- **Maps to:** `environmental_risk` / `contract_term` (repo 4.9).
- **Source:** <https://www.gov.uk/guidance/general-binding-rules-small-sewage-discharge-to-a-surface-water>; <https://www.gov.uk/guidance/general-binding-rules-small-sewage-discharge-to-the-ground>

### G2. Cesspool, package treatment plant, or a shared system serving several homes [OCCASIONAL]
- **How it shows up:** TA6 §12/13 drainage (shared? who maintains? how are costs shared?); the title (rights to drain, maintenance covenants).
- **What it holds up:** Exchange if there are no rights or no maintenance arrangement.
- **Handling steps:**
  1. **Cesspool:** no discharge, so frequent emptying costs (often monthly). Check its capacity under Building Regs H2 and the emptying contract.
  2. **Package treatment plant:** a service contract, power supply and alarm. The discharge must meet the GBR.
  3. **Shared system:** rights to drain and access for maintenance over the land where the plant sits, a cost-sharing deed, and who the "operator" is. A total over 2 m³/day (more than about 5–6 homes to ground) needs a **permit**.
  4. Missing rights → `missing_easement` (repo 1.12).
- **Indemnity:** Yes for missing easements. No for compliance.
- **Maps to:** `missing_easement` / `environmental_risk`.
- **Source:** GBR (above); <https://www.gov.uk/permits-you-need-for-septic-tanks>

### G3. Private water supply (well, borehole, spring, shared main), especially on a buy-to-let [OCCASIONAL]
- **How it shows up:** TA6 §13 (mains water? if not, what supply); the drainage and water search (not connected to mains water).
- **What it holds up:** Exchange on a lender case.
- **The law:** Under the Private Water Supplies (England) Regs 2016, a single private dwelling is monitored only on request. Where the supply serves a **let property** or commercial use, the council must do a **risk assessment every 5 years** and monitor. A BTL buyer **becomes a "relevant person"** with duties. Abstraction over 20 m³/day needs an EA licence.
- **Handling steps:**
  1. Get a water quality test (bacteria, nitrates, lead).
  2. Get the council's risk assessment if the property is let.
  3. Get easements for the pipe and the source on others' land, and the cost-sharing.
  4. Treatment kit (UV) maintenance.
  5. Tell the lender.
- **Indemnity:** Yes for easements only.
- **Maps to:** `environmental_risk` + `missing_easement` (repo 4.10; add the BTL duty).
- **Source:** <https://www.legislation.gov.uk/uksi/2016/618>; DWI private supplies <https://www.dwi.gov.uk/private-water-supplies/>

### G4. Shared drains after the 2011 transfer, and building over a now-public sewer [COMMON]
- **How it shows up:** CON29DW Q2.5 (public sewer within the boundary), Q2.6 (nearby) and the build-over question; TA6 alterations (an extension); the sewer map.
- **What it holds up:** Exchange if an extension sits over or within 3 m of a public sewer with no agreement.
- **The law:**
  - On **1 Oct 2011** private sewers and lateral drains that connect to the public sewer and serve more than one property (or cross a boundary) **became public** (Water Industry (Schemes for Adoption of Private Sewers) Regs 2011).
  - Private pumping stations followed on **1 Oct 2016**.
  - Drains serving one property inside its boundary, and systems that don't connect to the public network, stay private.
  - So many **pre-2011 extensions now sit over public sewers** that were private when built.
- **Handling steps:**
  1. Read CON29DW.
  2. Find out whether a build-over agreement (H4 consent) exists. If not, the water company may give retrospective consent after a CCTV survey, which tells the company and can cost money. The alternative is a **build-over indemnity** (only if the company hasn't been contacted).
  3. The company's rights of access to the sewer can mean demolition of part of the extension in the worst case.
  4. Tell the lender.
- **Indemnity:** Yes.
- **Maps to:** `search_adverse_entry` (repo: `BUILD_OVER_AGREEMENT`, `PUBLIC_SEWER_WITHIN_3M`).
- **Source:** <https://www.legislation.gov.uk/uksi/2011/1566>; Water UK build-over guidance; Building Regs Part H4

### G5. Electricity wayleaves and easements, pylons and substations [OCCASIONAL]
- **How it shows up:** The title (an easement to the DNO or NGET); the survey (overhead lines, a pole, a pylon); the environmental report; TA6 §8 rights.
- **What it holds up:** Usually not.
- **Handling steps:**
  1. A **wayleave** is personal and terminable, and payments go to the owner. An **easement** is permanent and on the title.
  2. Lines over the house limit extensions and can be a lender query. Ask the DNO for its "lift and shift" position.
  3. A **necessary wayleave** can be imposed (Electricity Act 1989 Sch 4).
  4. New grid routes, such as "Great Grid" pylons: **uncertain** status of announced bill discounts for homes near new pylons. Check.
  5. Advise on EMF only as a perception issue.
- **Indemnity:** No.
- **Maps to:** `third_party_encumbrance` (advisory).
- **Source:** <https://www.legislation.gov.uk/ukpga/1989/29/schedule/4>; Ofgem/DESNZ guidance on wayleaves

### G6. Telecoms masts and code rights (Electronic Communications Code 2017), broadband access to blocks [OCCASIONAL]
- **How it shows up:**
  - the title or lease (a mast lease on the block roof, a code agreement);
  - the LPE1 (rooftop apparatus income or disputes);
  - the survey;
  - a CON29 or LLC1 note of a pending mast application nearby.
- **What it holds up:** Usually not; advice. Exchange if the lease lets the landlord grant rooftop rights that affect the top-floor flat (roof space, noise, access).
- **Handling steps:**
  1. Code rights (Communications Act 2003 Sch 3A, from 28 Dec 2017) bind successors. **Removal is hard** (Part 6), and renewal is on statutory terms.
  2. Find out whether the mast income goes to the service charge or the landlord.
  3. For flats: under the **Telecoms Infrastructure (Leasehold Property) Act 2021** (in force 26 Dec 2022), operators can get tribunal access rights to install broadband where the landlord doesn't respond.
  4. Tell the lender if it's on our client's freehold house (a pole or cabinet code agreement).
- **Indemnity:** No.
- **Maps to:** `third_party_encumbrance`.
- **Source:** <https://www.gov.uk/government/publications/electronic-communications-code>; <https://www.legislation.gov.uk/ukpga/2021/7>

### G7. Heating oil tank: leaks, siting, bunding, OFTEC [OCCASIONAL, rural]
- **How it shows up:** TA6 §12 (central heating type, oil) and §13; the survey; the environmental report (oil contamination).
- **What it holds up:** Usually not; exchange if there's a leak or contamination.
- **Handling steps:**
  1. Ask for the installation certificate (OFTEC CD/10, Building Regs Part J since 2002 for new tanks) and the tank's age (steel tanks over 20 years old are a risk).
  2. Does it need a bund? Within 10 m of a watercourse or 50 m of a borehole, or over 2,500 L, a bund is needed under Part J / OFTEC. Domestic tanks of 3,500 L or less are outside the Oil Storage Regs (England), but a leak triggers pollution liability (E7) and an insurance claim. Check that the policy covers oil escape.
  3. Oil remaining at completion: agree payment for it as a chattel.
- **Indemnity:** No.
- **Maps to:** `survey_defect` / `environmental_risk`.
- **Source:** <https://www.gov.uk/guidance/storing-oil-at-a-home-or-business>; Approved Document J

### G8. Lead water pipes [COMMON in pre-1970 homes]
- **How it shows up:** The survey; the water company.
- **What it holds up:** No.
- **Handling steps:**
  1. Advise. The drinking water standard for lead is 10 µg/l.
  2. The supply pipe from the boundary stop-tap is the **owner's** to replace. Many water companies replace their own communication pipe free or offer grants.
  3. Testing is via the water company.
- **Indemnity:** No.
- **Maps to:** `survey_defect` (advisory).
- **Source:** <https://www.dwi.gov.uk/consumers/advice-leaflets-standards/lead/>

### G9. LPG tank owned by the supplier, with an exclusive supply contract [OCCASIONAL, off-gas rural; weird]
- **How it shows up:** TA6 §12/13 (heating fuel); the survey (a tank above or below ground); the seller's supply agreement.
- **What it holds up:** Completion logistics. The tank belongs to the supplier, not the seller, so it isn't part of the sale. The buyer must sign a new agreement or the supplier may remove it. An underground tank needs an excavation right.
- **Handling steps:**
  1. Get the supply agreement.
  2. Exclude the tank from the fixtures and fittings.
  3. The buyer contacts the supplier before completion.
  4. Check for a supplier's easement or licence for the tank site.
  5. Agree the gas left in the tank (supplier read).
- **Indemnity:** No.
- **Maps to:** `third_party_encumbrance` / `contract_term`.
- **Source:** Supplier terms (Calor, Flogas); CMA LPG market investigation (2006), on contract switching

---

## H. New build

### H1. Warranty type, gaps, and failed warranty insurers [COMMON / RARE–CATASTROPHIC for failed insurers]
- **How it shows up:** The developer pack (the cover note); the lender's list of acceptable warranties (Part 2).
- **What it holds up:** Exchange (lender) and completion (the final certificate).
- **The law and the gaps:**
  - NHBC Buildmark: years 0–2 the builder answers for defects; years 3–10 NHBC covers structure and defined elements; deposit protection is limited.
  - Premier Guarantee, LABC Warranty, Checkmate and others vary.
  - Common gaps: wear and tear, snagging after year 2, minimum claim values, cladding claims, communal areas.
  - **Failed overseas insurers** left owners without cover: Gable Insurance AG (2016) and Alpha Insurance A/S (2018), which underwrote some CRL / Building Guarantee-type policies.
  - A **Professional Consultant's Certificate** (PCC, the UK Finance form, with 6-year liability) is accepted by only some lenders. Check the lender's Part 2.
- **Handling steps:**
  1. Check the provider against the lender's list.
  2. Check the warranty insurer's rating and regulator.
  3. For a self-build or conversion with a PCC: get the lender's acceptance, and check the consultant's PI cover.
  4. Advise on what the warranty doesn't cover.
- **Indemnity:** No.
- **Maps to:** `new_build_pack` (exchange).
- **Source:** <https://www.nhbc.co.uk/homeowners/buildmark>; UK Finance PCC <https://www.ukfinance.org.uk/>; FSCS on Alpha Insurance <https://www.fscs.org.uk/>

### H2. Notice to complete served before building control completion or the final warranty certificate [COMMON]
- **How it shows up:** The developer's notice to complete; there is only a cover note; no BC completion certificate yet.
- **What it holds up:** Completion. The lender usually requires the final warranty certificate, or a cover note plus BC sign-off, before releasing funds.
- **Handling steps:**
  1. Before exchange, check that the contract defines practical completion by the warranty provider's final inspection.
  2. Ask for the BC completion or final certificate and the warranty certificate before completion.
  3. Report to the lender if they're missing.
  4. If the NTC is served early, ask whether it's valid under the contract, and negotiate an extension.
- **Indemnity:** No.
- **Maps to:** `new_build_pack` (completion).
- **Source:** Lenders' Handbook (new properties); New Homes Quality Code (completion) <https://www.nhqb.org.uk/>

### H3. New Homes Quality Code, New Homes Ombudsman, reservation agreements [COMMON]
- **How it shows up:** The reservation agreement; the developer's NHQB registration; snagging complaints.
- **What it holds up:** No, but it is important advice.
- **Handling steps:**
  1. Check the developer is registered with the NHQB, or else uses the Consumer Code for Home Builders.
  2. Reservation terms: the cooling-off period and fee refund rules under the Code, and no pressure selling.
  3. The right to a pre-completion inspection (a buyer's inspector).
  4. Snags and complaints: the developer first, then the **New Homes Ombudsman Service** within 2 years of legal completion.
  5. **Uncertain:** whether the statutory NHO scheme under BSA ss.136–137 has commenced. The NHQB scheme is the operative one; verify.
- **Indemnity:** No.
- **Maps to:** `new_build_pack` (advice).
- **Source:** <https://www.nhqb.org.uk/>; <https://www.newhomesombudsman.co.uk/>

### H4. Long-stop date, a mortgage offer expiring before practical completion, the deposit at risk [COMMON]
- **How it shows up:** The contract's long-stop and the offer expiry (new-build offers are often valid 6 months, sometimes extendable); the developer's delays.
- **What it holds up:** Completion.
- **Handling steps:**
  1. Set a long-stop deadline and an offer-expiry deadline (repo theme E) and compare them.
  2. Ask the lender for an extension early. This may need a re-valuation, and a down-valuation → `valuation_issue`.
  3. Find out how the deposit is held: as stakeholder, or as agent for the developer (in which case it may be spent). Protection is through the warranty's deposit cover (limits apply).
  4. If the long-stop passes → a rescission right. Advise.
- **Indemnity:** No.
- **Maps to:** `new_build_pack` + `mortgage_offer_expiring`.
- **Source:** NHBC Buildmark deposit protection; Lenders' Handbook (new properties)

### H5. Estate roads not adopted: a s.38 agreement with no bond, the Advance Payments Code, the private street works risk [OCCASIONAL, can be catastrophic]
- **How it shows up:** CON29 Q2.1 (is the road adopted? if not, is it subject to an adoption agreement and supported by a bond?); the developer pack.
- **What it holds up:** Exchange.
- **The law:** If there's no s.38 agreement and bond, the frontagers can be charged making-up costs under the **Private Street Works Code** (HA 1980 ss.205–218). The **Advance Payments Code** (ss.219–225) requires the developer to pay or secure the cost before building on a new street, unless exempt (for example where a s.38 agreement is in place).
- **Handling steps:**
  1. Get the s.38 agreement, the bond amount and surety, and the expected adoption date.
  2. No agreement → ask whether the road will remain private, managed by an estate company (H7). Get the right of way plus a maintenance covenant, or an indemnity or retention.
  3. Developer insolvent → the council calls the bond, but bonds are often too small.
  4. Tell the lender.
- **Indemnity:** Yes, a road adoption indemnity.
- **Maps to:** `search_adverse_entry` / `new_build_pack` (repo 8.2).
- **Source:** <https://www.legislation.gov.uk/ukpga/1980/66/part/XI>; CON29 (2016) Q2

### H6. Sewers and pumping station not adopted (s.104 with no bond); unadopted SuDS [OCCASIONAL]
- **How it shows up:** CON29DW (is the sewer subject to an adoption agreement?); the developer pack (SuDS ponds and swales managed by the management company).
- **What it holds up:** Exchange.
- **The law:** The SuDS regime in **Schedule 3 FWMA 2010 is still not commenced in England**. The government has repeated its commitment, but there's no commencement order as of 2026. So SuDS are commonly left with the management company, which is a perpetual estate charge.
- **Handling steps:**
  1. Get the s.104 agreement, the bond, and the adoption timetable.
  2. A private pumping station → who maintains it, the cost, and the power supply.
  3. SuDS → the management company's obligations and the charge.
  4. Get an indemnity or retention if there's no agreement.
  5. Tell the lender.
- **Indemnity:** Yes for sewer adoption.
- **Maps to:** `search_adverse_entry` / `new_build_pack`.
- **Source:** WIA 1991 s.104; <https://www.legislation.gov.uk/ukpga/2010/29/schedule/3>; Cornwall Council SuDS status page <https://www.cornwall.gov.uk/environment/countryside/flood-risk/suds-national-legislation-and-policy/>

### H7. Fleecehold: estate management charges on a freehold estate; LFRA 2024 Part 5 not yet in force [COMMON on post-2010 estates]
- **How it shows up:** The TP1 or transfer (a covenant to pay an estate charge to a management company, or an estate rentcharge); the title (a restriction requiring a deed of covenant or certificate); the TA6 §10 other charges.
- **What it holds up:** Exchange (advice). Plus the certificate of compliance or deed of covenant on completion (repo 1.11).
- **The law:**
  - **LFRA 2024 Part 5** (reasonableness, consultation, tribunal challenge, information rights, the right to challenge the manager) is **not commenced in England**. The consultation closed 12 Mar 2026 and I found no commencement regs. Homeowners currently have limited rights, except through the transfer's terms.
  - An **estate rentcharge** with the LPA s.121 remedies (including the power to grant a lease to a trustee after 40 days' arrears) is a lender risk (repo 1.17).
- **Handling steps:**
  1. Get the charge amount, the last 3 years' accounts, arrears (the management company's pack, often a separate fee), and the deed of covenant requirements.
  2. Ask whether the developer still controls the management company.
  3. Advise on costs that rise with no cap or statutory challenge, pending Part 5.
  4. Check the rentcharge s.121 position against the lender's requirements.
- **Indemnity:** Yes for the s.121 risk.
- **Maps to:** `third_party_encumbrance` / `service_charge_issue`.
- **Source:** <https://www.legislation.gov.uk/ukpga/2024/22/part/5>; Charles Russell Speechlys on LFRA Part 4 timing (2026) <https://www.charlesrussellspeechlys.com/en/insights/expert-insights/real-estate/2026/leasehold-and-freehold-reform-act-2024-service-charge-reforms-government-confirms-when-the-new-regime-will-take-effect/>

### H8. Self-build, custom build or conversion with no warranty [OCCASIONAL]
- **How it shows up:** A recent build date and no warranty; a PCC or nothing; staged-release mortgage history.
- **What it holds up:** Exchange. Most lenders need a warranty or PCC on homes under 10 years old.
- **Handling steps:**
  1. Get the BC completion certificate.
  2. Get the warranty, PCC or architect's certificate (H1).
  3. Planning: self-build CIL exemption conditions. A **CIL clawback** applies if the home is sold or let within 3 years of completion (the self-build exemption, CIL Regs 54A–54D).
  4. Tell the lender.
- **Indemnity:** No.
- **Maps to:** `new_build_pack` / `search_adverse_entry` (CIL).
- **Source:** CIL Regulations 2010 regs 54A–54D <https://www.legislation.gov.uk/uksi/2010/948>; <https://www.gov.uk/guidance/community-infrastructure-levy>

### H9. Developer insolvent mid-estate: roads, landscaping and the management company never handed over [RARE–CATASTROPHIC]
- **How it shows up:** Companies House; snagging unanswered; the estate company is dormant.
- **What it holds up:** Exchange.
- **Handling steps:**
  1. Ask the council about bonds (H5, H6).
  2. The warranty's insolvency cover for the build (years 0–2).
  3. Estate company directors, and whether residents can take control.
  4. Easements to the unfinished common parts.
  5. Tell the lender.
  6. Price.
- **Indemnity:** Partial (road adoption, missing easements).
- **Maps to:** `transaction_at_risk` / `new_build_pack`.
- **Source:** NHBC insolvency cover; Highways Act s.38 bonds

### H10. Building Safety Levy on new residential schemes (from 1 Oct 2026) [CONTEXT]
- **How it shows up:** Developer pricing. The levy applies to building control applications made on or after 1 Oct 2026 for new residential buildings in England, with exemptions for affordable housing and other cases.
- **What it holds up:** Nothing in conveyancing. It's a developer cost. It matters only if a contract tries to pass it to the buyer. Check the price provisions.
- **Maps to:** none (advisory).
- **Source:** Building Safety Levy (England) Regulations 2025; <https://www.taylorwessing.com/de/insights-and-events/insights/2025/05/uc-building-safety-levy-to-start-from-october-2026>

---

## Notes for mapping into the engine

1. **The BSA needs more than one issue kind.** The cases above suggest **facts** on the case:
   - `bsa.relevantBuilding`, `hrb`;
   - `qualifyingLease` (yes / no / unknown, with a reason: `>3_dwellings`, `granted_after_qd`, `leaseholder_owned`, `commonhold`);
   - `leaseValueAtQD`, `capRemaining`;
   - `landlordContributionCondition`, `developerLinked`;
   - `scheme` (BSF / CSS / DRC / none);
   - `ews1` (date and rating), `fraew`.

   One `building_safety` issue can then pick its steps from those facts, the same way `deathPlaybook` picks typed steps.
2. **Regional ordering at the search stage** (repo theme "Search ordering by location"):
   - by postcode: coal (MRA), Cheshire brine, Cornwall/Devon (tin, china clay, mundic), Ripon gypsum, known chalk and limestone cavity areas, radon, coastal NCERM, HS2 and DCO routes;
   - by build year and type: mundic, PRC/BISF/no-fines, RAAC (1950–1990 flat roofs);
   - by tenure: the BSA set on any flat in a block of 5+ storeys or 11 m+.
3. **Never contact the authority before the indemnity decision** applies to F2, F4, F6, F7 and G4. For F1 (listed) there is no indemnity, so contacting the council is the only route.
4. **Wales differs** for F4 (planning immunity still 4/10 years), G1 (septic regime), F13 (C5/C6 use classes), and the BSA (Building Safety (Wales) Act 2026; the English Sch 8 doesn't apply to Welsh buildings).
5. **Recently changed or uncertain law, to re-check before building rules:**
   - the 2026 Remediation Bill (A20, proposed);
   - RICS EWS1 2nd edition (in force 1 Nov 2026);
   - *Almacantar* (Nov 2026; a Supreme Court appeal is possible);
   - LFRA Part 5 (not commenced);
   - FWMA Schedule 3 (not commenced);
   - Energy Independence Bill (fracking; status unknown);
   - HS2 Crewe–Manchester property schemes (sources conflict);
   - mundic sub-class definitions;
   - RICS knotweed category D wording;
   - the shared ownership cap pro-rating;
   - the landlord's-certificate default presumption;
   - the heat pump PD 2025 changes;
   - the statutory New Homes Ombudsman commencement.
