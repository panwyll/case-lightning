# CONVEYi: rules the engine applies to inbound documents

The file:line references were checked against the source.

**The three outcomes.** After a document is read, the rule layer either CLEARS it or FLAGS it.
- **FLAG** creates a decision for a person (`verdictEvents`, `lib/server/engine/machine.ts:872-918`).
- **CLEAR** depends on the trust level set for `auto_clear` (`levelFor`, `types.ts:1521`). The default for every subject is `'propose'` (`DEFAULT_LEVELS`, `types.ts:1518`). The subjects are `id_check`, `search`, `enquiry`, `mortgage` and `title`; the lease uses `title` (`types.ts:1497-1503`).
  - `propose`: nothing is cleared. An `auto_clear_proposed` decision is raised (options approve / escalate) and the cleared event is held until a person approves it (`machine.ts:892-902`, `3660-3665`).
  - `assist`: the document is cleared, and an `auto_clear_review_raised` confirm-or-escalate decision follows. This does not block (`machine.ts:904-913`).
  - `auto`: cleared silently (`machine.ts:889`).
- **Separately from the verdict**, findings rules (`lib/server/engine/findings.ts`) and machine handlers raise **issues**. Each issue has a kind, a severity (`info` / `warning` / `critical`) and a gate (`exchange` / `completion` / `none`).
  - Every open issue whose gate is `exchange` or `completion` holds that gate, whatever its severity. Only `seller_delay` and `buyer_delay` are exempt (`types.ts:2164-2168`).
  - `findingEvents` raises each finding code once per case. A finding gated `exchange` becomes `completion` if contracts are already exchanged (`machine.ts:3513-3516`).
  - Issues raised with the plain `issue()` helper take the default severity of their kind from `ISSUE_KIND_SPEC` (`machine.ts:3428`; `issues.ts:346-427`). Defaults used below: `aml_kyc_problem` critical, `minor_party` critical, `short_lease` critical, `completion_funds_shortfall` critical, `document_missing` info, and every other kind cited here warning.

---

## 0. Universal pipeline rules

| Rule | Detail | Where |
|---|---|---|
| Routing threshold | A classification with confidence `< 0.8` (`MIN_CLASSIFICATION_CONFIDENCE`) is not acted on (skipped). | `ingest.ts:24,47` |
| Routing skips | Not enrolled; **matter in manual handling, so every document is skipped**; plus per-role skips (see each section). | `ingest.ts:44-112` |
| Email bodies | An email's own text can only be an `enquiry_reply` or `other`; any other role becomes `other`. | `ingest.ts:123,147` |
| Low confidence always flags | `MIN_EXTRACTION_CONFIDENCE = 0.85`. Below it the code is `LOW_EXTRACTION_CONFIDENCE`, severity **medium**. | `rules.ts:37,76-82` |
| What blocks auto-clear | `FLAG_SEVERITY_THRESHOLD = 'low'`: a flag of `low` or above blocks a clear; `info` is only noted (`actionable()`). | `rules.ts:40-43,84` |
| Overall confidence | min(document confidence, every item or flag confidence), capped by scan quality: good 1, fair 0.9, poor 0.6, unreadable 0. | `extraction.ts:422,457-460` |
| Severity floor | The model may raise a severity, never lower it below `MIN_SEVERITY` (table below). Codes are normalised to UPPER_SNAKE, max 60 characters, else `UNSPECIFIED`. | `extraction.ts:361-417,442-454` |
| "Clear" entries | A taxonomy code reported at `info` whose description and quote both match `CLEAR_WORDS` and do not match `ADVERSE_WORDS` is renamed `<CODE>_CLEAR`, kept at `info`, and gets no floor. | `extraction.ts:427-440,447-449` |
| AI summaries | The AI can rewrite the decision text but never changes the verdict. | `rules.ts:15-18` |
| Resolving a decision | Only a person resolves a decision, and must open the source document first. The exceptions are `proposal`, `auto_clear` and acknowledgement-only note tasks. Any option other than approve or verify needs a reason. Escalate needs a named person who is not themselves. | `machine.ts:1409-1424` |
| Decision options | `id_check`: approve / request_further / escalate. `search` and `title`: approve / refer_to_client / request_further / indemnity / escalate. `enquiry` and `mortgage`: approve / refer_to_client / request_further / escalate. `contract`: approve / request_further / escalate. `bank_details`: verify / reject / escalate. `requisition`: approve / escalate. `proof_of_funds`: approve / request_further / escalate. `management_pack`: approve / refer_to_client / request_further / escalate. | `rules.ts:51-74` |
| What resolution triggers | `request_further` on a search, enquiry, title or mortgage decision raises a follow-up enquiry with id `<BASE>-F<n>`. `indemnity` on a search, title or enquiry decision, with a lender and before exchange, raises a `lender_approval` issue gated exchange. | `machine.ts:3817-3826` |
| Status after review | Any option except escalate sets the sub-flow to `reviewed`. `isResolved` means cleared, reviewed or withdrawn. | `projection.ts:207-404`; `types.ts:1614` |

**`MIN_SEVERITY` floors** (`extraction.ts:361-406`):

| Floor | Codes |
|---|---|
| high | GROUND_RENT_DOUBLING, LEASE_ALIENATION_ABSOLUTE, NO_BUILDINGS_INSURANCE, LEASEHOLD_DISPUTE, PLANNING_ENFORCEMENT, BREACH_OF_CONDITION, CONTAMINATED_LAND, FLOOD_RISK_HIGH, COMPULSORY_PURCHASE, STOP_NOTICE, SANCTIONS_MATCH, MINOR_PARTY, DOCUMENT_FAILED |
| medium | SHORT_LEASE, GROUND_RENT_HIGH, ONEROUS_COVENANT, FORFEITURE_ON_BANKRUPTCY, SERVICE_CHARGE_ARREARS, MAJOR_WORKS_PLANNED, SECTION_20_NOTICE, LISTED_BUILDING, ARTICLE_4_DIRECTION, ROAD_UNADOPTED, ROAD_PROPOSALS, CIL_LIABILITY, S106_AGREEMENT, PRIVATE_WATER_SUPPLY, FINANCIAL_CHARGE, DRAINAGE_NOT_CONNECTED, BUILD_OVER_AGREEMENT, FLOOD_RISK_MEDIUM, MINING_AREA, CHANCEL_LIABILITY, PEP_MATCH, ADDRESS_MISMATCH |
| low | RESERVE_FUND_NONE, ACCOUNTS_MISSING, HIGH_LANDLORD_FEES, CONSERVATION_AREA, TREE_PRESERVATION_ORDER, PUBLIC_SEWER_WITHIN_3M, FLOOD_RISK_LOW, RADON_AFFECTED |

Codes the model invents keep the model's own severity.

---

## 1. ID/AML provider report (`id_check`, `documentKind = provider_report`)

**Facts read** (`extraction.ts:336-356`, `650-658`): provider, subjectNames, outcome (`clear` / `refer` / `fail`), checkDate, flags (PEP, sanctions, address mismatch, document failure), scanQuality, confidence.

**Routing** (`ingest.ts:72-79`): if exactly one check is awaiting a result, it goes to that check; if several are awaiting, it is skipped. A result already on file is ignored (`service.ts:699-702`). If the read fails, the fallback is provider `'unknown'`, outcome `refer`, confidence 0 (`service.ts:704-707`).

**Rules** (`evaluateIdCheck`, `rules.ts:241-251`):

| Code | Trigger | Severity |
|---|---|---|
| `LOW_EXTRACTION_CONFIDENCE` | confidence < 0.85 | medium |
| `ID_FAIL` | outcome = fail | high |
| `ID_REFER` | outcome = refer | medium |
| provider flags | each flag at low or above (floors as in the table) | as read |

- **Auto-clear:** only when outcome = clear, confidence ≥ 0.85 and there is no flag at low or above. The reason recorded is "`<provider>` passed the check". Without a clear, the result becomes an `id_check` decision.

**Issues raised by the handler** (`machine.ts:1194-1223`); these apply to a document photo as well:

| Flag | Issue | Gate | Note |
|---|---|---|---|
| `PEP_MATCH` | `aml_kyc_problem` "Politically exposed person: …" | exchange (completion if exchanged) | requires senior approval, source of wealth and of funds |
| `SANCTIONS_MATCH` | `aml_kyc_problem` "Sanctions match: …" | exchange (completion if exchanged) | "Never cleared by automation". While open (`sanctionsHold`, `people.ts:104`), `moneyMayMove` refuses exchange, funds requests and payments with HTTP 423 (`machine.ts:3487-3490`) |
| `MINOR_PARTY` | `minor_party` "… is under 18" | exchange (completion if exchanged) | |

**What it holds:** an unresolved check holds the Instruction stage, for every party except donors (`machine.ts:588-589`). It also holds exchange (`machine.ts:1490-1491`).

---

## 2. Photo or scan of an ID document (`id_check`, `documentKind = identity_document` or `other`)

**Facts read** (`extraction.ts:339-348`, `653-656`): documentType, fullName, dateOfBirth, expiryDate, issuingCountry, photoPresent, wholeDocumentVisible, signsOfAlteration[]. Legibility comes from scanQuality. Facts are recorded as `source: 'document'` and `outcome: 'refer'`. `notIdentity` is set when `documentKind = other`. The document number is never recorded.

**Rules** (`reviewIdDocument`, `id-document.ts:35-53`). The name is checked against the named party, or else the clients on our side: seller names on a sale, buyer names otherwise (`service.ts:712-716`).

| Code | Trigger | Severity |
|---|---|---|
| `ID_NOT_IDENTITY_DOCUMENT` | `notIdentity`, or no identity read | high |
| `ID_NAME_MISMATCH` | no client whose surname AND first given name both appear on the document (titles ignored; "A & B Smith" is split into two names) | high |
| `ID_DOCUMENT_EXPIRED` | expiryDate before now | high |
| `MINOR_PARTY` | under 18 today | high (also raises the `minor_party` issue, §1) |
| `ID_DOCUMENT_ALTERED` | any `signsOfAlteration` | high |
| `ID_DOCUMENT_UNCLEAR` | no photo, OR not the whole document, OR legibility poor or unreadable | medium |

`evaluateIdCheck` for a document (`rules.ts:236-240`) adds `LOW_EXTRACTION_CONFIDENCE` if confidence < 0.85, adds every flag above without filtering, and **always** adds `ID_DOCUMENT_ONLY` (low). **A photo never auto-clears.**

---

## 3. Search results: LLC1, CON29, DRAINAGE_WATER, ENVIRONMENTAL, CHANCEL, MINING, FLOOD, HIGHWAYS, PLANNING

**Search types:** `types.ts:307`.

**Facts read** (`extraction.ts:68-78`, `462-472`): searchType, provider, searchDate, propertyAddressAsSearched, flags[] (code, severity, description, locator, confidence), summaryFields, scanQuality, confidence.

**Routing** (`ingest.ts:50-55`): skipped if the type cannot be read, or the search is already past `ordered`. A duplicate is ignored (`service.ts:738-741`). If the read fails, confidence is 0 (`service.ts:745-749`).

**Rules** (`evaluateSearch`, `rules.ts:88-95`):

| Code | Trigger | Severity |
|---|---|---|
| `SEARCH_TYPE_MISMATCH` | the document reads as a different type than expected (added at extraction) | medium (`extraction.ts:466-469`) |
| `LOW_EXTRACTION_CONFIDENCE` | confidence < 0.85 | medium |
| any extracted flag | severity low or above, after the floors | as read |

- **Auto-clear:** no flag at low or above and confidence ≥ 0.85. Reasons recorded: "Nothing in it needs action" and "N entries noted for information".
- **Placeholder result:** when no search provider is connected, the placeholder result has no flags and confidence 1, so it takes the clear path (subject to the trust level). Its summary says "Order the real search before exchange" (`mocks.ts:192-208`; `service.ts:750`).

**Findings to issues** (`searchFindings`, `findings.ts:165-195`). Buyer side only. Each is gated exchange, with code `<searchType>:<CODE>`:

| Code | Issue kind | Issue severity |
|---|---|---|
| PLANNING_ENFORCEMENT | planning_permission_missing | critical |
| BREACH_OF_CONDITION | planning_permission_missing | warning |
| CONTAMINATED_LAND | environmental_risk | critical |
| FLOOD_RISK_HIGH | environmental_risk | warning |
| COMPULSORY_PURCHASE | search_adverse_entry | critical |
| ROAD_PROPOSALS | search_adverse_entry | warning |
| ROAD_UNADOPTED | missing_easement | warning |
| FINANCIAL_CHARGE | search_adverse_entry | warning |
| DRAINAGE_NOT_CONNECTED | search_adverse_entry | warning |
| BUILD_OVER_AGREEMENT | search_adverse_entry | warning |
| CIL_LIABILITY | search_adverse_entry | warning |
| MINING_AREA | environmental_risk | warning |
| LISTED_BUILDING | planning_permission_missing | warning |
| S106_AGREEMENT | search_adverse_entry | warning |
| STOP_NOTICE | planning_permission_missing | critical |
| PRIVATE_WATER_SUPPLY | environmental_risk | warning |
| CHANCEL_LIABILITY | search_adverse_entry | info — **skipped** (no issue raised) |

**Other gates:**
- An unresolved required search holds pre-contract, contract review and pre-exchange, and exchange itself (`machine.ts:592,599,606,1478-1479`).
- Exchange is refused if the lender's `maxSearchAgeMonths` is exceeded on the completion date. Age runs from `searchDate`, else from the date returned, using 30.44 days per month (`machine.ts:1481-1485`; `dates.ts:26-43`).
- A search ordered with a provider matching `/seller|pack|auction|personal search/i`, on a buyer-side matter with a lender, raises a `lender_approval` issue gated exchange (`machine.ts:1236`).

---

## 4. Replies to pre-contract enquiries

**Facts read** (`extraction.ts:80-94`, `474-480`): for each reply, enquiryReference, status (`answered` / `partial` / `refused` / `unclear`), replyText (up to 600 characters), issues[] (flags), locator and confidence.
- Matching: `referencesMatch` treats E1, 1, "Enquiry 1" and `ISS-n-E1` as the same, but E1 ≠ E11 and E2 ≠ E2-F1 (`extraction.ts:482-497`).
- If no reply matches and there is more than one, the facts are null.

**Routing** (`ingest.ts:56-63`): to exactly one matched open enquiry, or to the single open enquiry when the document names no references. Otherwise skipped.

**Rules** (`evaluateEnquiryReply`, `rules.ts:99-125`):

| Code | Trigger | Severity |
|---|---|---|
| `REPLY_NOT_EXTRACTED` | facts null (read failed or not matched) | low |
| `LOW_EXTRACTION_CONFIDENCE` | confidence < 0.85 | medium |
| `REPLY_PARTIAL` | status partial | medium |
| `REPLY_REFUSED` | status refused | high |
| `REPLY_UNCLEAR` | status unclear | medium |
| reply issues | each issue flag at low or above | as read |

- **Auto-clear:** status answered, no flag at low or above, and confidence ≥ 0.85. Otherwise an `enquiry` decision is raised.
- An unresolved enquiry holds pre-contract and contract review (`machine.ts:594,603`).

---

## 5. Mortgage offer

**Facts read** (`extraction.ts:96-115`, `499-511`): lender, borrowerNames, propertyAddress, purchasePricePennies, amountPennies, expiryDate, and conditions[] with code, text, `standard` (true only for the lender's boilerplate) and locator.

**Routing** (`ingest.ts:64-67`; `machine.ts:1309-1314`): rejected or skipped on a cash purchase, or while a mortgage decision is pending. If the read fails: lender `'unknown'`, no conditions, confidence 0.

**Lender directory:** the offer's lender is looked up in the firm's directory. If found, `record_lender_requirements` is recorded on the matter **before** the offer is judged: `minUnexpiredYears`, `maxSearchAgeMonths`, `acceptsNonFamilyGift`, `acceptsLoanDeposit`, `acceptsDonorAbroad`, `requiresEws1` (`service.ts:774-779`). Name matching strips plc, ltd, limited, bank, building society, bs, uk and the, then tries an exact match, then containment of a name longer than 3 characters (`lender-directory.ts:28,60-66`).

**Rules** (`evaluateMortgageOffer`, `rules.ts:130-163`):

| Code | Trigger | Severity |
|---|---|---|
| `LOW_EXTRACTION_CONFIDENCE` | confidence < 0.85 | medium |
| `NON_STANDARD_CONDITION:<code>` | each condition with `standard = false` | medium |
| `OFFER_EXPIRED` | daysLeft < 0 | high |
| `OFFER_EXPIRY_NEAR` | 0 ≤ daysLeft < `OFFER_EXPIRY_WARNING_DAYS = 28` | medium |

daysLeft = floor((expiry − reference) / 1 day). The reference is the target exchange date if one is set, else today.

- **Auto-clear:** standard conditions only, not expired and not near expiry, confidence ≥ 0.85.

**Findings** (`offerFindings`, `findings.ts:290-311`). Gate is exchange, or completion if already exchanged:

| Code | Trigger | Issue kind | Severity |
|---|---|---|---|
| `OFFER_BORROWERS` | a client missing from the borrowers, or a borrower who is not a client (surname plus first initial) | lender_approval | critical |
| `OFFER_PRICE` | offer price differs from the case price by ≥ 100p | lender_approval | critical |
| `OFFER_ADVANCE_SHORT` | advance < the advance declared in proof of funds − 100p | source_of_funds | warning |
| `OFFER_REISSUED:<codes>` | a re-issued offer has non-standard conditions that were not on the previous offer | lender_approval | warning |
| `OFFER_CONDITION:<code>` | a non-standard condition, not about a retention, matching `/(prior to\|before) (completion\|the advance\|release)\|evidence\|confirm(ation)?\|occupier\|undertak\|satisf/i` | mortgage_condition_outstanding | warning, gate **completion** |

**Gates:**
- With a lender, an unresolved offer holds pre-contract, pre-exchange and exchange (`machine.ts:595,607,1477`).
- Open `lender_approval`, `mortgage_condition_outstanding` or `bankruptcy_insolvency` issues block the certificate of title (`machine.ts:567-568`).

---

## 6. Official copies (title register)

**Facts read** (`extraction.ts:150-171`, `513-536`): titleNumber, tenure, planOnly, unregistered, editionDate, proprietors, titleClass, proprietorAddresses, proprietorSince, pricePaidPennies, notices[], propertyDescription, restrictions[], charges[], covenants[], propertyEntries[] (A register), pendingApplications[], and the lease if one was read.

**Routing** (`ingest.ts:68-71`; `service.ts:999-1016`): skipped while a title decision is pending or after the report on title was sent. A second copy of official copies already on file is ignored. A plan-only document is re-routed to the title plan (§7). If the read fails: tenure `unknown`, confidence 0.

**Rules** (`evaluateTitle`, `rules.ts:202-229`). Expected tenure comes from the transaction profile.

| Code | Trigger | Severity |
|---|---|---|
| `TENURE_UNKNOWN` | tenure unknown | high |
| `TENURE_MISMATCH` | expected freehold but leasehold, or expected leasehold but freehold | high |
| `LEASE_NOT_READ` | leasehold title, expected tenure not freehold, no lease read | medium |
| lease flags | leasehold with a lease read: `leaseFlags(l)` (§8), **without** the lender minimum | as §8 |
| `LOW_EXTRACTION_CONFIDENCE` | confidence < 0.85 | medium |
| `RESTRICTION:<code>` | every restriction | medium |
| `CHARGE:<code>` | every charge | medium |
| `COVENANT:<code>` | every covenant | low |

- **Auto-clear:** only when there are no restrictions, no charges and no covenants, tenure is as expected, and confidence ≥ 0.85; a leasehold title also needs a lease read with no flags. The reasons recorded are "Freehold" and "No restrictions, charges or covenants", even on a leasehold title.

**Handler extras** (`machine.ts:1341-1382`):
- **Tenure read clearly as the other tenure:** `manual_handling_required` (reason `tenure_mismatch`). This pauses automation; ingest then skips every document (`ingest.ts:46`).
- **Unregistered land:** `title_defect` "Unregistered title: the epitome to examine", warning, gated exchange. It is a checklist, not a halt.
- **Seller side or remortgage:** each financial charge becomes a `charge_found` to redeem (`charges.ts:13,22`).
- **A second title with a different number:** `additional_title_read`. Its findings are prefixed with its title number. If its tenure differs from the main title's, a `title_defect` issue is gated exchange.
- **After the report went:** re-reading the title before exchange resets the report to be redone (`projection.ts:375`). After exchange it is rejected.
- **Buyer side with a lease on the title:** `leaseFindings(leaseFlags(lease, lenderMin))` are raised as well (§8).

**Findings** (`titleFindings`, `findings.ts:39-110`). All gated exchange unless shown otherwise; none for a plan-only document:

| Code | Trigger | Kind / severity |
|---|---|---|
| `RESTRICTION_FORM_A:<code>` | "no disposition by a sole proprietor", seller side, fewer than 2 clients | title_restriction / warning |
| `RESTRICTION_CONSENT:<code>` | a restriction matching `certificate\|consent\|signed by\|on behalf of` that is not the chargee's or lender's | title_restriction / warning |
| `HOME_RIGHTS:<code>` | "home rights" or "family law act" in a restriction, charge or notice | title_defect / critical |
| `UNILATERAL_NOTICE:<code>` | "unilateral notice" | title_defect / warning |
| `COURT_ORDER:<code>` | freezing order, restraint order, proceeds of crime, pending (land) action, lis pendens, writ or order, order affecting land | title_restriction / critical |
| `CHARGE_NON_LENDER:<code>` | a charging order, HMRC, inland revenue, secretary of state, legal aid, council, local authority, judgment, inhibition, bankrupt, trustee in bankruptcy | title_defect / critical |
| `TITLE_CLASS:possessory` or `:qualified` | class of title | title_defect / critical |
| `TITLE_CLASS:good_leasehold` | good leasehold title, with a lender | lender_approval / warning |
| `NOTICE:<code>` | agreed notice, or notice of an option, lease, deed, agreement or right | third_party_encumbrance / warning |
| `RESTRICTION_FORM_A:purchase` | buyer side, one proprietor, a Form A restriction | title_restriction / warning |
| `SELLER_IDENTITY_RISK` | buyer side, **2 or more** of: no mortgage on the title; address for service postcode is not the property's; an overseas address; owned for more than 10 years | seller_identity_risk / warning (`findings.ts:117-129`) |
| `OWNED_UNDER_SIX_MONTHS` | buyer side, proprietorSince less than 182 days ago | lender_approval / warning |
| `ENCUMBRANCE_RIGHT:<code>` | pre-emption, right of first refusal, overage, clawback, option to purchase, s.157, Housing Act 1985, right to buy | third_party_encumbrance / warning |
| `RENTCHARGE` | rentcharge | third_party_encumbrance / critical with a lender, else warning |
| `CHANCEL_NOTICE` | "chancel" anywhere on the register | search_adverse_entry / warning |
| `MINES_MANORIAL` | mines and minerals excepted or reserved, or manorial rights | third_party_encumbrance / info, gate none |
| `POSITIVE_COVENANT` | positive covenant, "to maintain/repair/contribute", "contribute to the cost", indemnity covenant, deed of covenant | restrictive_covenant / warning |
| `ESTATE_CHARGE` | estate management, estate rentcharge or estate charge, management company, maintenance charge (not in restrictions) | third_party_encumbrance / warning |
| `LEASEHOLD_HOUSE` | leasehold tenure and the description says house, bungalow, cottage, semi-detached, detached or terraced, and not flat, maisonette or apartment | lease_defect / warning |
| `PENDING_LEASE_CHANGE` | a pending application mentioning variation, extension, new lease or surrender | lease_defect / warning |
| `PENDING:<first 20 chars>` | any pending application | title_defect / warning |
| `STALE_COPIES` | editionDate more than 30 days old | title_defect / info, gate none |
| `MISSING_EASEMENT` | buyer side; the seller's forms say access or services are shared; no right of way or easement wording on the covenants or A register | missing_easement / warning (`findings.ts:135-140`) |
| `COVENANT_BREACH:<code>` | the forms list works (not none/no/n/a/nil) and a covenant mentions alterations, extensions, building or erecting, structure, "without consent" or "plans approved". First matching covenant only | restrictive_covenant / warning |

`COVENANT_BREACH` is re-checked when the seller's forms arrive after the title (`machine.ts:2577-2579`).

**Gates:** an unresolved title holds contract review on a purchase and pre-contract on a sale, remortgage or transfer (`machine.ts:600,670,734`). The report on title cannot be drafted until the title is resolved (`machine.ts:3947`).

---

## 7. Title plan

**Facts read** (`extraction.ts:140-148`, `869-877`): titleNumber, edgedRed, otherMarkings[] (marking, marks), notes, reference, confidence. The confidence is not capped by scan quality.

**Rules:** none, and no decision. `record_title_plan` only records the plan (`machine.ts:1887-1890`). If the read fails, the error propagates (there is no catch).

**Reviewer checklist** (on the title decision, `context.ts:716-724`):
- **Flag:** the plan's title number differs from the register's.
- **Flag:** any other markings on the plan.
- Otherwise the row stays open ("the land edged red is the property being bought").

The plan's number also feeds the `title_number` cross-check (§22).

---

## 8. Lease

**Facts read** (`extraction.ts:232-255`, `541-569`):
- Parties and term: demise, landlord, managementCompany, termYears, termStartDate, leaseDate, unexpiredYears (computed from today).
- Rent and money: groundRentPenniesPa, groundRentReview, serviceChargeProportion.
- Covenants: repairs, alienation, alterations, permittedUse, insurance, landlordNotices, forfeiture.
- clauses[] (topic and code), flags[], confidence.

**Routing** (`ingest.ts:99-102`; `machine.ts:1384-1399`):
- Only on a leasehold purchase or sale.
- Rejected while a title decision is pending, or after the report on title was sent.
- If the read fails: confidence 0, no flags (`service.ts:689-692`).

**`leaseFlags`** (`rules.ts:168-192`). Constants: `SHORT_LEASE_YEARS = {flag: 85, serious: 80}`; `GROUND_RENT_FLAG_PENNIES_PA = 25_000` (£250).

| Code | Trigger | Severity |
|---|---|---|
| `LEASE_BELOW_LENDER_MINIMUM` | lender `minUnexpiredYears` set and unexpired < it | high |
| `SHORT_LEASE` | unexpired < 85 | high if < 80, else medium |
| `GROUND_RENT_HIGH` | ground rent > 25,000p a year | medium |
| `GROUND_RENT_DOUBLING` | review clause matches `/doubl\|x\s?2\|twice\|compound/i` | high |
| `LEASE_ALIENATION_ABSOLUTE` | alienation matches `/absolute\|not (?:to )?assign\|no assignment\|prohibit/i` and does NOT mention "consent" | high |
| extracted flags | every flag from the extraction whose code is not already present. **No severity filter**, so even an `info` flag is added | as read |

**`evaluateLease`** (`rules.ts:195-200`): `leaseFlags`, plus `LOW_EXTRACTION_CONFIDENCE` (medium) if confidence is set and < 0.85.
- **Auto-clear:** no flag at all. The reasons recorded are "N years unexpired", "ground rent £X a year" and "no restrictive alienation clause".
- The lease clears or flags through the **title** decision (`title_cleared` / `title_flagged`, subject label "Lease of …").

**`leaseFindings`** (`findings.ts:143-162`). Buyer side only, all gated exchange:

| Code | Trigger | Kind / severity |
|---|---|---|
| `LEASE_BELOW_LENDER_MINIMUM` | that flag | short_lease / critical |
| `SHORT_LEASE` | that flag | short_lease / critical if < 80, else warning |
| `GROUND_RENT` | GROUND_RENT_DOUBLING or GROUND_RENT_HIGH (one issue) | ground_rent_issue / critical for doubling, else warning |
| `LEASE_ALIENATION_ABSOLUTE` | that flag | lease_defect / critical |
| `FORFEITURE_ON_BANKRUPTCY` | that flag | lease_defect / warning |
| `NO_BUILDINGS_INSURANCE` | that flag | lease_defect / warning |
| `LEASE_NO_STRUCTURE_REPAIR` | repairs text present but no structure, main walls, roof, foundations or exterior | lease_defect / warning |
| `LEASE_NO_INSURANCE_COVENANT` | insurance field is an empty string and NO_BUILDINGS_INSURANCE not already raised | lease_defect / warning |

---

## 9. Leasehold management pack (LPE1 / LPE2 / managing agent's pack)

**Facts read** (`extraction.ts:258-291`, `571-600`):
- Parties and charges: landlord, managingAgent, serviceChargePenniesPa, period, proportion, groundRentPenniesPa, arrearsPennies, reserveFundPennies.
- Works and insurance: majorWorksPlanned, majorWorks, section20Notice, buildingsInsuranceInPlace, insurer, insuredSum, insuranceExpiry.
- Fees: notice of assignment, notice of charge, deed of covenant, certificate of compliance (before VAT), other.
- consentsRequired, disputes.
- Building Safety Act: relevantBuilding, leaseholderDeedOfCertificate, landlordCertificate, remediation.
- accountsProvided, entries[], flags[] (with floors), confidence.

**Routing** (`ingest.ts:106-109`): leasehold purchase only; skipped while a pack decision is pending. If the read fails, facts are null and the decision is still raised, saying "read it in full".

**Rules:** no rule verdict. **ALWAYS** a `management_pack` decision; there is no auto-clear. The extracted flags appear only in the decision text as "Points for your attention" (`machine.ts:2496-2526`).

**Issues raised** (`machine.ts:2527-2540`):

| Trigger | Issue | Gate / severity |
|---|---|---|
| relevant building AND (leaseholder deed of certificate false OR landlord's certificate false), and no open building_safety issue | `building_safety` "Building Safety Act: no … for a relevant building" | exchange / warning |
| buyer side, arrears > 0 | `service_charge_issue` "Arrears on the account: £X" | **completion** / warning |
| buyer side, majorWorks text OR section20Notice | `service_charge_issue` "Major works: …" | exchange / warning |
| buyer side, consentsRequired | `missing_consent` "Landlord's requirements on assignment: …" | exchange / warning |
| buyer side, lender `requiresEws1` and the remediation text does not contain "ews1" | `building_safety` "EWS1: the lender requires one" | exchange / warning |

**At completion** (`machine.ts:1667-1680`): if consentsRequired mentions deed of covenant, share / member / stock transfer, or certificate of compliance / restriction / consent, one `missing_consent` "After completion: …" issue is raised for each (gate none, warning).

**Gates:** leasehold pre-contract is held until the pack is resolved (`machine.ts:593`; sale `:671`).

---

## 10. Property information forms (TA6 / TA7 / TA10; TA13 when filed as forms)

**Facts read** (`extraction.ts:294-334`, `628-648`):
- **Answers:** disputes, notices, alterations, alterationsConsented, alterationsDocumentsEnclosed, listedOrConservation, guaranteesOutstandingClaims, insuranceClaims, insuranceRefused, flooded, floodDetail, japaneseKnotweed, knotweedDetail, radonTestAboveAction, occupiers, sharedAccessOrServices, rightsOfWayOverProperty, septicTank, solarPanelsLeased, boundariesUnclear, leaseholdArrearsOrDispute, epcRating, councilTaxBand, alterationsYear, windowsReplacedSince2002, windowsCertificate, electricalWorkSince2005, electricalCertificate, gasApplianceNoRecord, knotweedCategory, solarPanelsOwned, privateWater.
- Also sectionPages, notKnown[] and disclosures[].
- Disclosures are **not** passed through `normaliseFlags` (no code normalisation, no floor). Confidence is the model's raw value and no rule uses it.

**Routing:** skipped after exchange (`ingest.ts:103-105`). A supporting document whose title or file name matches TA6/7/10/13 is re-routed here (`service.ts:987`). Buyer side goes to `seller_forms_received`; seller side to `property_forms_received` (`service.ts:792-799`).

**Rules** (`propertyFormsIssues`, `property-forms.ts:24-63`). "some" means a non-empty answer that is not none, no, n/a, not applicable, not known or nil.

| Code | Trigger | Severity | Nominal kind |
|---|---|---|---|
| `TA6_DISPUTE` | disputes answered | high | disclosure_concern |
| `TA6_NOTICE` | notices answered | medium | disclosure_concern |
| `TA6_ALTERATIONS_NO_CONSENT` | alterations answered and alterationsConsented ≠ true | high | building_regs_missing |
| `TA6_ALTERATIONS_DOCS` | alterations answered, consented = true, documents enclosed ≠ true | low | document_missing |
| `TA6_GUARANTEE_CLAIM` | outstanding guarantee claim | medium | disclosure_concern |
| `TA6_INSURANCE` | insuranceClaims answered OR insuranceRefused = true | high | disclosure_concern |
| `TA6_FLOODED` | flooded = true | high | environmental_risk |
| `TA6_KNOTWEED` | japaneseKnotweed = true | high | environmental_risk |
| `TA6_RADON` | radonTestAboveAction = true | medium | environmental_risk |
| `TA6_OCCUPIERS` | occupiers answered | medium | occupier_consent |
| `TA6_RIGHTS` | sharedAccess = true OR rights over the property answered | medium | missing_easement |
| `TA6_SEPTIC` | septicTank = true | medium | third_party_encumbrance |
| `TA6_SOLAR_LEASE` | solarPanelsLeased = true | medium | third_party_encumbrance |
| `TA6_BOUNDARIES` | boundariesUnclear answered | low | boundary_discrepancy |
| `TA6_LISTED` | listedOrConservation = true | low | planning_permission_missing |
| `TA7_ARREARS` | leaseholdArrearsOrDispute = true | medium | service_charge_issue |
| `TA6_PLANNING_DATED` | works without consent and alterationsYear is YYYY. Immune if year < 2024 and 4+ years old, or 10+ years old otherwise | medium if immune, else high | planning_permission_missing |
| `TA6_WINDOWS` | windows replaced since 2002 = true and certificate ≠ true | medium | building_regs_missing |
| `TA6_ELECTRICS` | electrical work since 2005 = true and certificate ≠ true | medium | building_regs_missing |
| `TA6_GAS` | gasApplianceNoRecord = true | medium | building_regs_missing |
| `KNOTWEED_AB` | knotweedCategory is A or B | high | environmental_risk |
| `TA6_SOLAR_OWNED` | solarPanelsOwned = true | low | document_missing |
| `TA6_EPC_MISSING` | **seller side**, no EPC rating stated | low | document_missing |
| `TA6_EPC_MEES` | buyer side, EPC F or G, and the matter has the `buy_to_let` shape | high | buy_to_let_conditions |
| disclosures | each disclosure not about the document itself and not already coded | its own | disclosure_concern |

**How the machine raises them** (`formsIssueEvents`, `machine.ts:979-1007`). This differs from the per-point kinds above:
- The machine raises **ONE** issue of kind `disclosure_concern`, titled "Seller's forms: N point(s) to raise with …", gated exchange (completion if exchanged).
- Its severity is **warning if any point is high, else info**. The per-point kinds are ignored.
- On the buyer side, later files are merged into the list, and earlier lists and per-point issues are withdrawn.
- Buyer side: `accessGap` (`MISSING_EASEMENT`) is checked against the title on file.

**Query to the other side** (`service.ts:1936-1965`): on the buyer side, ONE `enquiry_draft` to the seller's solicitor covers every point plus every "not known" answer. It is proposed under the `enquiry_draft` / `ta6` trust level.

**Gate:** on a sale, pre-contract is held until the forms are received (`machine.ts:669`).

---

## 11. Draft contract and signed contract

**Facts read** (`extraction.ts:204-226`, `602-626`): sellers, buyers, propertyAddress, titleNumber, price, deposit, depositHolder, completionDate, chattelsPrice, vat, incorporatedConditions, noticeToCompleteDays, fixturesListPresent, specialConditions[], indemnities[], flags[] (with floors), signedBy (actual signatures only), dated, confidence.

**Signed contract path** (`service.ts:914-934`). Applies when `signedBy` is non-empty and the matter is neither exchanged nor already holding a signed contract:
- If no client has signed, it is treated as the other side's part and read as a contract.
- If **every client has signed** (surname plus first name or initial) **and it is undated**, it is recorded as `signed_contract_held`.
- Otherwise an issue `document_execution_problem` is raised, warning, gated exchange: "Contract signed by … only", or "Signed contract came back dated".

**Draft path** (`service.ts:801-813`, `941-979`):
- `record_contract_filed`.
- On the **buyer side only**, at contract review or pre-exchange (also triggered when the stage advances to contract review, `service.ts:2097`), a `contract` decision is **always** raised. There is no rule verdict and no auto-clear.
- Its summary lists the terms, the extracted flag descriptions, and every open `document_mismatch` issue.
- **Deposit up the chain:** with a linked sale, if this contract's deposit is greater than the sale contract's deposit, a `deposit_issue` "Deposit up the chain: £X more needed" is raised, warning, gated exchange.
- If the contract on file changes after exchange authority was given, the authority lapses ("the contract was amended").
- A conditional long-stop date is recorded (`machine.ts:1820-1833`).
- Resolution: approve → `contract_approved`; request_further → enquiry `CONTRACT-F<n>` "Points on the draft contract" (`machine.ts:3794-3805`).

**`contractFindings`** (`findings.ts:211-251`), gated exchange:

| Code | Trigger | Kind / severity |
|---|---|---|
| `DEPOSIT_BELOW_10` | deposit < round(price / 10) | deposit_issue / warning |
| `DEPOSIT_AS_AGENT` | buyer side; holder matches "agent" and not "stakeholder" | deposit_issue / warning |
| `COMPLETION_AFTER_OFFER` | buyer side; contract completion date > offer expiry | mortgage_offer_expiring / critical |
| `CHATTELS_PRICE` | buyer side; chattels price > 0 | contract_term. Warning and gated exchange if price > a threshold ≥ land price, for thresholds £125,000 / £250,000 / £300,000 / £500,000 / £925,000; else info, gate none |
| `NO_FIXTURES_LIST` | buyer side; fixturesListPresent = false | document_missing / warning |
| `NOTICE_TO_COMPLETE_SHORT` | noticeToCompleteDays < 10 | contract_term / warning |
| `TERM:LATE_COMPLETION_COMPENSATION_EXCLUDED` | special condition excludes SCS 7.2 | contract_term / warning |
| `TERM:NO_REQUISITIONS_ON_TITLE` | "no requisitions", "shall not raise requisitions/enquiries", "accepts the title" | contract_term / warning |
| `TERM:SOLD_AS_SEEN_BUYER_RELIES_ON_ITS_OWN_SURVEY` | "relied on own survey/inspection", "sold as seen", "in its present condition" | contract_term / warning |
| `TERM:CONDITIONAL_CONTRACT` | "conditional (up)on", "subject to planning / the grant of / obtaining" | contract_term / warning |
| `TERM:THE_BUYER_GIVES_AN_INDEMNITY` | "indemnify the seller", "buyer shall/will indemnify" | contract_term / warning |

**Exchange gates** (`machine.ts:1494-1496`; `612-613`): the contract must be approved and our client's signed part must be held.

**Reviewer checklist** (`contractReview`, `context.ts:1030-1076`). Rows are flagged when:
- the price differs from the agreed price;
- the sellers are not the registered proprietors, or the buyers are not the instruction names (exact normalised set equality, same count);
- the deposit is under 10%;
- the title number differs from the official copies;
- there are any special conditions, any indemnities, or any extraction flags.

---

## 12. Proof of funds: declaration form plus evidence (statements, payslips, gift letters, other)

**Declaration facts** (`factsFromSubmission`, `proof-of-funds.ts:199-222`):
- **required** = max(0, price − mortgage + SDLT estimate). **shortfall** = max(0, required − total declared excluding the mortgage).
- `notYetReceived` is also set for an overseas source with `alreadyInUk = false`.
- Confidence is fixed at 1.

**Evidence extraction** (`extraction.ts:174-189`, `909-935`):
- documentKind is one of bank_statement, payslip, gift_letter, id_document, sale_memorandum, other.
- Statements: holder, bank, last 4 digits only, period, opening and closing balances, every transaction, salaryCredits.
- Payslips: employee, employer, pay date, net and gross pay.
- An unreadable scan throws, which produces `STATEMENT_UNREADABLE`. A poor scan caps confidence at 0.6, but no rule reads statement confidence.
- Open-banking accounts are taken as they come, without extraction (`service.ts:606-607`).

### 12a. Declaration rules (`evaluateProofOfFunds`, `proof-of-funds.ts:233-285`)

| Code | Trigger | Severity |
|---|---|---|
| `POF_MISSING_DECLARANT` | a co-buyer (party names after the first) is not the declarant and not a co-declarant (`samePerson`: surname plus first initial) | medium |
| `POF_SALE_PROCEEDS_UNLINKED` | `hasLinkedSale === false` and a sale_proceeds source is declared | medium |
| `POF_DECLARATION_INCOMPLETE` | any of accurate / noThirdPartyInterest / noUndisclosedBorrowing is false | high |
| `POF_NO_SOURCES` | no sources | high |
| `POF_SHORTFALL` | shortfall > 0 | high |
| `POF_CASH_PURCHASE` | no mortgage advance and price > 0 | medium |
| `POF_PRICE_UNKNOWN` | required is null | low |
| `POF_NO_EVIDENCE:<KIND>` | amount > 0 and no evidence attached | medium |
| `POF_GIFT_NO_DONOR` | gift with no donor details | high |
| `POF_GIFT` | every gift with a donor | medium |
| `POF_GIFT_NOT_A_GIFT` | donor expectsShare or willLiveThere | high |
| `POF_GIFT_VIA` | gift passed through someone else | medium |
| `POF_GIFT_ONE_BUYER` | gift for one named buyer, with co-buyers | medium |
| `POF_LENDER_RULE` | donor abroad and the lender does not accept a donor abroad; OR a borrowed source (loan, directors_loan, bridging_loan) and the lender does not accept a loan deposit | high |
| `POF_HIGH_RISK_COUNTRY` | donor country or overseas source country is on `HIGH_RISK_COUNTRIES` (`:110`) | high |
| `POF_GIFT_REPAYABLE` | gift repayable | high |
| `POF_GIFT_DONOR_ABROAD` | donor abroad | medium |
| `POF_GIFT_NON_FAMILY` | relationship does not match `FAMILY_RE` (`:99`) and the lender's acceptsNonFamilyGift is not true | high |
| `POF_GIFT_JOINT_ACCOUNT` | jointDonorName set | medium |
| `POF_GIFT_NO_DONOR_EVIDENCE` | no donor documents | medium |
| `POF_JOINT_HOLDER` | non-gift source with a joint holder who is not buying | medium |
| `POF_HIGH_RISK:<KIND>` | source is crypto, overseas, loan, business_income, dividend, directors_loan, bridging_loan or cash | high |
| `POF_LOAN` | loan or directors_loan | high |
| `POF_BRIDGING` | bridging_loan | high |
| `POF_DIVIDEND` | dividend | medium |
| `POF_CASH` | cash | high |
| `POF_PENSION` | pension | low |
| `POF_SOURCE_UNCLEAR` | kind "other" | medium |
| `POF_NOT_YET_RECEIVED` | notYetReceived | medium |

**Questions drafted from the declaration** (`declarationQueries`, `:288-297`): for `POF_SOURCE_UNCLEAR`, `POF_DIVIDEND`, `POF_GIFT_NOT_A_GIFT` and `POF_GIFT_VIA`.

### 12b. Statement and payslip review (`reviewTransactions`, `proof-of-funds.ts:546-678`)

**`POF_POLICY`** (`:466-476`): largeCredit £5,000; large share of source 0.2; cash deposit £1,000; cash deposit count 3; in-and-out within 10 days at ≥ 0.8 of the credit; coverage 90 days; stale after 45 days; round sum a multiple of £1,000.

Every flag below except `COVERAGE_SHORT` also drafts a **query to the client**.

| Code | Trigger | Severity |
|---|---|---|
| `PAYSLIP_NAME_MISMATCH` | payslip employee ≠ declarant or joint holder (surname plus initial) | medium |
| `STATEMENT_UNREADABLE` | the evidence could not be read as a statement | medium |
| `JOINT_ACCOUNT_UNDECLARED` | holder line names more than one person, one is undeclared, and the line loosely matches an expected holder | high |
| `HOLDER_MISMATCH` | holder does not loosely match the expected holders (the declarant or the donor) | high |
| `STATEMENT_STALE` | period end more than 45 days before submission | medium |
| `COVERAGE_SHORT` | covers fewer than 85 days (90 − 5), not a donor's statement | low (no query) |
| `BALANCE_SHORT` | closing balance < the amount declared for the source or gift. Applies only to savings or gift sources | medium |
| `NO_SALARY_CREDITS` | savings source, ≥ 10 transactions, no salary credits | medium |
| `CASH_DEPOSIT` | a cash credit ≥ £1,000 | high |
| `CRYPTO_CREDIT` | credit from a cryptoasset exchange (`CRYPTO_RE`) | high |
| `GAMBLING_CREDIT` | credit from a gambling operator (`GAMBLING_RE`) | high |
| `OVERSEAS_CREDIT` | credit from overseas or a money-transfer service (`OVERSEAS_RE`) | high if large, else medium |
| `LOAN_CREDIT` | `LOAN_RE` and large | high |
| `THIRD_PARTY_CREDIT` / `LARGE_CREDIT` | large (≥ £5,000 or ≥ 20% of the source), not salary, not a declared one-off within 5% with evidence; third party if the counterparty is unknown | high / medium |
| `IN_AND_OUT` | after a large credit, a debit ≥ 80% of it within 10 days | high |
| `CASH_PATTERN` | 3 or more cash credits on one statement | high |
| `BALANCE_JUMP` | closing − opening ≥ £10,000, every credit < £5,000, no salary | medium |
| `PAYSLIPS_NOT_STATEMENTS:<KIND>` | only payslips attached for the source | medium |
| `NO_STATEMENT:<KIND>` | documents attached but none is a statement | medium |

### 12c. Source-of-funds analysis (`analyseSourceOfFunds`, `source-of-funds.ts:173-320`)

**`SOF_POLICY`** (`:54-68`): large £5,000; predate share 0.5 over at least 12 months; unexplained growth share 0.2; income stream needs 3 or more months within 25% spread; evidenced share 0.8; donor recent share 0.5 within 90 days; gambling £250 a month or 5% of income; new loan within 180 days; transfer match within 3 days.

**Own-account tracing** (`:200-214`): a large credit from the client's own name with a matching debit on another account we hold is explained, and the review's `LARGE_CREDIT` / `THIRD_PARTY_CREDIT` query is withdrawn (`service.ts:627-629`). With no matching debit:

| Code | Trigger | Severity |
|---|---|---|
| `OWN_ACCOUNT_NOT_PROVIDED` | large credit from the client's own name with no matching debit on another account we hold | medium |

**Source checks** (each also drafts a query):

| Code | Trigger | Severity |
|---|---|---|
| `GIFT_NOT_EVIDENCED` | neither the gift's arrival nor the donor's account has been seen | high |
| `GIFT_DONOR_FUNDS_RECENT` | a non-income credit to the donor of ≥ 50% of the gift, 0–90 days before the gift | high |
| `SAVINGS_PREDATE_HISTORY` | opening balance ≥ 50% of declared savings, history of 12 months or more | medium |
| `SAVINGS_GROWTH_UNEXPLAINED` | only on statements that reconcile within 100p and were not already asked about with BALANCE_JUMP: growth ≥ £5,000 and unexplained > 20% of growth | medium |
| `SOURCE_NOT_SEEN:SALE_PROCEEDS` / `:INHERITANCE` | no payment from a solicitor or estate seen | low |
| `GAMBLING_SPEND` | gambling spend ≥ £250 a month, or ≥ 5% of income | high |
| `LOAN_RECENT` | 2 or more repayments to one lender, first one ≥ 31 days after the history starts and ≤ 180 days before the declaration | medium |

### 12d. Decision and gates

- Answers to queries that were **sent** are recorded. Every query still sent and unanswered adds `QUERY_UNANSWERED` (medium) (`machine.ts:2427-2428`).
- **Risk:** `enhanced` if any of `EDD_TRIGGER_CODES` is present (`proof-of-funds.ts:698-703`). Enhanced risk drafts one `SOURCE_OF_WEALTH` query (`machine.ts:2429-2436`).
- **ALWAYS** a `proof_of_funds` decision; there is no auto-clear (`machine.ts:2437-2446`).
- Every gift donor, joint donor and non-buying joint holder is added as a `donor` party who needs their own ID check (`machine.ts:2447-2464`).

**Sign-off rules** (`pofConsequences`, `machine.ts:3834-3875`):
- Approve is refused while any donor's ID check is unresolved.
- Approve with open queries needs a reason; each open query is then withdrawn with that reason.
- `request_further` needs an open query or a note.
- **`POF_HIGH_RISK_COUNTRY` cannot be approved by the handler; it must be escalated.**
- **On approve:**
  - open `source_of_funds` issues are resolved, except "Money still to arrive";
  - each source not yet received becomes a `source_of_funds` "Money still to arrive: …" issue, gated exchange;
  - unequal contributions between joint buyers raise `co_ownership_advice`;
  - a gift with a lender before exchange raises a `lender_approval` "Tell the lender: gifted deposit …".
- **On reject:** `manual_handling_required` (reason `proof_of_funds_rejected`).

**Gate:** exchange is held while a round is requested or submitted, or, when the firm requires proof of funds, until it is approved (`machine.ts:659`, `1486`).

---

## 13. Survey and specialist reports

**Facts read** (`extraction.ts:191-202`, `889-900`):
- surveyType, surveyor, summary.
- recommendations[]: code, text, furtherInvestigation, specialist, severity, RICS rating 1–3, page.
- legalIssues[]: category regulation / guarantee / other.
- risks[], marketValuePennies, reinstatementCostPennies.
- Confidence is 0 if unreadable and capped at 0.6 if poor.
- If the read fails, a placeholder recommendation with code `UNREAD` is used and confidence is 0 (`service.ts:652-655`). For a specialist report the placeholder has `furtherInvestigation: true` (`:662-665`).

**Survey** (`machine.ts:2122-2162`). No rule verdict and no decision.
- A survey is rejected after exchange.
- A good read (confidence > 0) withdraws "could not be read automatically" issues.
- Further-investigation recommendations are grouped by specialist using `SPECIALISTS` regexes (`survey-review.ts:54-76`). Each group becomes one `survey_further_investigation` issue "Further investigation: <specialist>", **gate none, severity info**.
- A Level 3 survey arriving resolves an open "Level 3 building survey" investigation.
- **Valued below price** (buyer side, marketValue < price): `valuation_issue` "Valued at £X, £Y below the price", warning, gated exchange.
- **Gate:** once a survey is on file, exchange is held until the client's `physical_condition` decision is `satisfied` (`machine.ts:775`, `1488`; `projection.ts:1199,1230`). A survey booked but not back also holds exchange unless the client accepted the risk (`:777`).
- **Queries proposed** (`service.ts:1694-1726`):
  - one `enquiry_draft` to the seller's solicitor covering the legal-adviser points. Points about insurance, searches, mining, flood, radon or adoption are kept for us (`sortLegalPoints`, `survey-review.ts:81-95`);
  - a `survey_advice` client letter when `surveyNeedsAdvice` holds: confidence > 0, no UNREAD, and any of rating 3, further investigation, high severity, legal points, risks, or a reinstatement cost (`survey-review.ts:51`).
  - A client decision of `renegotiate` raises a `survey_defect` issue gated exchange (`machine.ts:2218-2220`).

**Specialist report** (`machine.ts:2163-2180`; routing `ingest.ts:93-98`):
- Taken with or without a survey on file.
- The linked issue is resolved (`specialist_report_clear`).
- Each further investigation it recommends becomes a new `survey_further_investigation` issue (gate none, info).

---

## 14. Supporting documents: indemnity policies, planning permissions, building regulations, guarantees, certificates

**Facts read** (`extraction.ts:124-138`): kind, title, covers, issuedBy, reference, date, expires, limitPennies, benefitPasses, property, notes, confidence.

**Rules:** no verdict and no decision (`machine.ts:1877-1886`).
- Open issues of matching kinds get an `issue_updated` note: "A document on the file may answer this". Kinds matched:
  - planning_permission: building_regs_missing, planning_permission_missing, document_missing, disclosure_concern;
  - building_regs: building_regs_missing, document_missing, disclosure_concern;
  - certificate: document_missing, building_regs_missing, disclosure_concern;
  - guarantee: document_missing, disclosure_concern;
  - indemnity_policy: building_regs_missing, planning_breach, restrictive_covenant_breach, document_missing, disclosure_concern.
- If the read fails, the error propagates.

**Reviewer checklist** (on the title decision, `context.ts:726-739`). A row is flagged when:
- an indemnity policy has `benefitPasses !== true` OR `limitPennies == null`; or
- the named property does not include the last two words of the first part of the matter address.

---

## 15. Bank details (letter, email, portal, phone note; keyed in by a person)

There is no extraction role. `record_bank_details` comes from a person or the API (`service.ts:1295-1308`). `notes.ts:213` has a `bankDetailsIn` detector, but it has no caller in the engine.

**Rules** (`machine.ts:1739-1775`):
- Sort code must be 6 digits and account number 8 digits; account name required.
- Re-recording identical verified details is refused.
- **Every set or change, the first time included, is a hard-stop `bank_details` decision.**
- **Verify** needs a method from `VERIFICATION_METHODS` (`types.ts:908`: phone callback to a known number, Lawyer Checker match, in person, video call to a known contact). Methods in `REJECTED_VERIFICATION_METHODS` are refused (`:911`).
- A Lawyer Checker match needs a reference. A solicitor payee needs an SRA or Lawyer Checker reference.
- Confirmation of Payee close match / no match / unavailable needs a note (`machine.ts:3669-3688`).
- Payments, funds requests and completion are refused while a change is pending or the details are unverified (`machine.ts:3913-3922`, `1655-1662`).

---

## 16. HMLR requisition

**Routing:** only while an AP1 is pending (`ingest.ts:90-92`).
- **Facts:** none extracted. The text is the file name plus the stored content, up to 2,000 characters (`service.ts:670-675`).
- **Rules** (`machine.ts:2041-2060`): **always** a `requisition` decision (approve / escalate).
  - Topic lines from `requisitionTopic` (`machine.ts:3413-3420`): SDLT5; identity (ID1 / ID2); DS1 / discharge; certificate of compliance / restriction; plan / extent / boundary.
  - With no deadline on the requisition, the deadline is 20 working days.
- **Gate:** an outstanding requisition holds post-completion (`machine.ts:647`).

---

## 17. Redemption statements (seller, remortgage) and other charges' statements

These are keyed in by a person, with a document; there is no extraction (`completion.ts:75,100`).
- **Rule:** on the seller side, if the charges' redemption figures exceed the price, a `completion_funds_shortfall` issue "Negative equity: …" is raised (critical, gated exchange or completion). It resolves when the figures clear (`machine.ts:3496-3502`, `2731-2739`, `3063-3072`).
- **Gates:** exchange is refused on a sale without the redemption figure, or while any other charge is `to_redeem` (`machine.ts:1473-1475`).

---

## 18. Completion information (TA13 replies), keyed in by a person

**Facts:** `undertakingToRedeem`, `chargesCovered[]` (`machine.ts:3104-3117`).

**Rules:**
- **Uncovered charges:** the title's financial or non-lender charges not named in chargesCovered. If none are named, every charge after the first is treated as uncovered when an undertaking is given. Raises `title_defect` "Not every charge is covered…", gated completion.
- **Unrepresented other side** with charges: `title_defect`, gated completion.
- **Completion** is refused without the TA13, or when the seller's title is charged and there is no undertaking (`machine.ts:1664-1666`, `637-638`).

---

## 19. Lender's consent (transfer of equity), keyed in by a person

- Each condition is split out (up to 10) and becomes a `third_party_consent` "Lender's condition: …", gated completion.
- If no condition mentions "releas", a "Release of the outgoing borrower" issue is added (`machine.ts:3170-3183`).

---

## 20. Money received (receipts recorded against the file)

- **Deposit received before proof of funds is signed off** (firm policy): `aml_kyc_problem` (critical), gated exchange (`machine.ts:1459-1462`). A deposit below the contract figure raises `deposit_issue` "Deposit short", gated exchange (`:3537-3542`).
- **Completion funds** (`machine.ts:1548-1581`):
  - Short or over against the request: shortfall raises `completion_funds_shortfall`; surplus creates a `refund_due`.
  - A Help to Buy ISA bonus before exchange raises `isa_bonus`.
  - A company name as the remitter for an individual buyer raises `aml_kyc_problem`, gated completion.
  - A remitter who is nobody known on the file (not the declarant, a party, or a statement holder) raises `aml_kyc_problem`, **critical**, gated completion.
- **Any client-account receipt from a stranger** (`machine.ts:2669-2682`): `aml_kyc_problem`. Fees: warning, gate none. Deposit: critical, gate exchange. Completion: critical, gate completion. Other: critical, gate none.

---

## 21. (Reserved, intentionally unused)

---

## 22. Cross-checks across documents (`crosscheck.ts`; runner `crosscheck-run.ts`)

**How they run.** The checks run after every read, over the fact register (non-superseded documents) plus the case record (`crosscheck-run.ts:14-30`). Keys come from `flattenFacts` (`review.ts:189-335`).

**Comparison logic** (`crosscheck.ts:71-83`):
- Fewer than 2 values: no result.
- Values are grouped by mutual agreement with each group's first value. More than one group means `mismatch`.
- The `gap` status is declared but never produced.

**Outcome.** On a mismatch, when the matter is enrolled, one issue is raised per check (`crosscheck-run.ts:49-58`):
- kind `document_mismatch`, severity **warning**, gate **exchange**;
- title "`<Label>` differs between documents [crosscheck:`<check>`]";
- detail: every value, with its source and page.

When the check matches again, the issue is auto-resolved (resolution `other`).

| Check | Values compared (register keys) | Agreement rule | Line |
|---|---|---|---|
| `address` | Case record address; `search.address`, `offer.address`, `title.property_description`, `contract.address` | if both have a postcode: same postcode, and the same leading house number when both have one; else one normalised text contains the other | `:39,87-91` |
| `title_number` | `contract.title_number`, `title.number`, `plan.title_number` (no case record) | alphanumeric uppercase equality | `:40,92` |
| `price` | Case record price; `*.price_pennies` (in practice `contract.price_pennies`) | integer equality | `:41,94` |
| `lender` | Case record lender; `offer.lender` (`contract.lender` is in the regex but never produced) | strip plc / ltd / limited / the / bank / building society / bs, then equal | `:44,95` |
| `completion_date` | Case record (state `exchange.completionDate`, i.e. only after exchange); `contract.completion_date` | same ISO day | `:45,96`; `crosscheck-run.ts:37` |
| `ground_rent` | `lease.ground_rent_pennies_pa` (the lease document, or the lease within the title), `pack.ground_rent_pennies_pa` | integer equality | `:46,98` |
| `landlord` | `lease.landlord`, `pack.landlord` | lender-normalised equality OR names match (surname and initial) | `:47,99` |
| `buyer_names` | Case record buyer names (plus evidenced name-change aliases); `contract.buyer.n`, `offer.borrower.n`, `id.subject.n` | per document, every name must match some record name (same surname; first initials equal when both present). A document may name a subset | `:42,101-127` |
| `seller_names` | Case record seller names; `contract.seller.n`, `title.proprietor.n`. On a **sale**, our client's `id.subject` names move from the buyer check to the seller check | as above | `:43,117-127` |

**Not cross-checked here:** the offer price against the case price, and the offer borrowers against the clients. Both are done by `offerFindings` (§5).

---

## 23. What the reviewer is shown (`context.ts`)

**`KIND_CHECKS`** (`context.ts:128-143`):

| Kind | Checks shown |
|---|---|
| id_check | names match instruction / contract / title exactly; address on the proof of address; document in date and not tampered; PEP or sanctions → escalate, never approve alone; does source of funds change the risk |
| enquiry | answers the question actually asked; backed by a document; creates a new issue or lender point; next step |
| mortgage | each special condition against title and searches; expiry against target dates; advance, term and retention against the statement; valuation against price; lender's Part 2 |
| lease | term against lender and client plans; ground rent and review; assignment, subletting, consents, deed of covenant; repairs, service charge, insurance; use, alterations, forfeiture |
| title | proprietor is the contract seller; restrictions; charges to discharge; covenants and easements; class of title, cautions and notices; leasehold terms |
| report_on_title | every search, enquiry and title point appears, with the advice; mortgage conditions the client must meet; dates and money (deposit, completion, retention); reads plainly and agrees with what the client has already been told |
| proof_of_funds | total covers price plus costs less mortgage; every source evidenced in the client's name; large or recent credits explained; gifts (donor identified, not repayable, donor's own funds); high-risk sources escalated |
| management_pack | service charge, ground rent and arrears against budget and lease; major works; insurance; landlord's consents and any title restriction |
| bank_details | phone a known number or Lawyer Checker; never confirm on the same channel; compare with prior details; pay nothing until resolved |
| requisition | exactly what is asked; deadline and priority period; who the answer needs |
| escalation | what the handler decided and why they escalated; the same source they saw; whether the client or the lender needs telling |
| auto_clear | "The document says what the rules found" |
| note_actions | each proposed line says what the note actually says; nothing recorded that the client did not say |
| proposal | no checks (empty list) |

**`SEARCH_CHECKS`** per search type: `context.ts:84-94`.

**`COMMAND_CHECKS`** (`context.ts:145-169`). The entries that bear on inbound documents:
- `signed_contract_held`: every client signed, witnessed where needed; undated, held to order; deposit funds.
- `deposit_received`: amount matches the contract; cleared; source matches the signed-off proof of funds.
- `funds_received`: amount matches the statement; from the expected account; cleared.
- `property_forms_received`: every question answered; consistent with title and searches; consents attached.
- `redemption_statement_received`: figure, daily rate and valid-to date; early repayment charge; this account and property.
- `lender_consent_received`: covers this transfer and these parties; conditions and who meets them.

**`buildChecklist`** (`context.ts:542-847`). It attaches flags to the check they relate to (`attachFlags`, `:859-877`, using the `FLAG_WORD` map); a flag that fits no check becomes a row of its own. Per-kind checklists:
- **Mortgage** (`:655-679`): flags "valid to completion" when the offer is expired or expires less than 14 days after the target date. Also flags special conditions, and a `buyer_names` cross-check mismatch.
- **Title** (`:702-749`): proprietor against the `seller_names` cross-check; then restrictions, charges and covenants; then plans, supporting documents and the lease.
- **ID** (`:750-782`): name and address flags; PEP or sanctions rows.
- **Management pack** (`:783-800`).
- **Proof of funds** (`pofChecklist`, `:885-1011`).
- **Contract** (`contractReview`, `:1030-1076`).
- **Lease** (`:680-701`).

---

## 24. Where the docs and the code disagree

1. **Unregistered land.** `docs/conditions-register.md:95` and `lib/server/engine/spec.ts:397` say it goes to `manual_handling_required(unregistered_land)`. The code raises a `title_defect` issue instead and does not halt (`machine.ts:1371-1375`).
2. **Lender minimum lease term.** `conditions-register.md:96` says the lender minimum (Part 2) is "not compared". The code does compare it (`LEASE_BELOW_LENDER_MINIMUM`), but only in the lease path, the leasehold findings and the checklist. `evaluateTitle` calls `leaseFlags(l)` without the minimum (`rules.ts:214`).
3. **Offer retentions.** `conditions-register.md:74` says a retention "raises a lender_approval issue". I found no such rule. Retention conditions are deliberately excluded from `OFFER_CONDITION` (`findings.ts:307`) and only raise `NON_STANDARD_CONDITION`.
4. **Deposit under 10%.** `conditions-register.md:110` marks it "outside". The code raises `DEPOSIT_BELOW_10` (`findings.ts:215-218`).
5. **Covenant issue kinds.** `conditions-register.md:94` names an issue `covenant_consent`. The code raises `restrictive_covenant`, `title_restriction` and `title_defect`; no `covenant_consent` exists.
6. **TA6 / TA7 issue kinds.** `property-forms.ts` assigns a kind to each point, but the machine raises one combined `disclosure_concern` issue (`machine.ts:979-1002`). So, for example, a flooded property does not create an `environmental_risk` issue. That combined issue's severity is warning only if a point is high, else **info**; info severity still holds exchange.
7. **Info flags in a lease block clearance.** `leaseFlags` adds every extracted lease flag with no severity filter (`rules.ts:190`), so an `info` flag (such as a `*_CLEAR` entry) still makes the lease flag.
8. **Title clear reason.** The reason recorded is always "Freehold", even when a leasehold title clears (`rules.ts:228`).
9. **Dead code.** `LEASEHOLD_UNSUPPORTED` appears in `MEANINGS` (`rules.ts:265`) but nothing raises it.
10. **Unused confidence.** Property forms confidence, supporting document and title plan confidence, and statement confidence are recorded but no rule tests them. Property forms disclosures skip `normaliseFlags`.
11. **Title number cross-check.** It includes `plan.title_number` and every title read, so a second title or a plan for another title (a garage) will probably raise a `title_number` mismatch issue. This is inferred from the regexes; there is no test confirming it.
12. **Contract findings on a sale.** Contract findings and the contract decision are raised only on the buyer side. On a sale, an inbound contract (the buyer's approved draft or signed part) has no rules beyond the signed-part check and the cross-checks.
