# CONVEYi: rules applied to outbound documents and messages

Line numbers are from the tree at the time of writing (7 December 2026); the rules page in the app (Tools → Document Rules) shows these with the same references.

**Key gaps found:**
1. The report on title is sent without the message guard. **Fixed:** the reviewer sees the marked-up draft; the client gets the **client copy** (`lib/server/engine/client-copy.ts clientCopy`), which the reviewer can edit before approving (§1). `no_markers` (§18) still holds a copy with a [CONVEYANCER TO CONFIRM] / [TO CONFIRM] gap left in it, and the task names each gap.
2. Many automatic sends skip `messageProblem`: the WhatsApp auto-answers and the "passed on" reply, the `ClientQaService` replies, workflow EMAIL nodes, automation auto-replies and the access-code emails.
3. Raw dates, wrong-side wording and internal keys are only checked by unit tests, never at runtime.
4. The "client has died" stop covers only `sendStatusUpdate` and `sendReportOnTitle`.
5. Shadow-mode suppression is described in comments, but `service.ts` never calls `record_suppressed`.

Details are in §17.

---

## 0. Rules shared by every engine-sent message

### 0.1 The message guard: `messageProblem`
`lib/server/comms/templates.ts:193-215`. If it returns a reason, the message is not sent: `MessageHeldError` (`lib/server/comms/client-comms.ts:637-642`) or the equivalent `Error` in `signing.ts:117-118`. `explainSendError` (`lib/server/comms/errors.ts:11-13`) turns that into "The message was held back because …" and `recordSendFailure` raises a `send_failed` issue (see 0.6). The checks run on subject + body, in this order:

| Check | Exact rule | Reason given |
|---|---|---|
| Missing variables | `r.missing?.length` (required vars that rendered empty) | `it is missing ${missing}` |
| Template leftovers | `/\{\{\|\}\}/` | "a placeholder was not filled in" |
| undefined, NaN or `[object Object]` | `/\bundefined\b\|\bNaN\b\|\[object Object\]/` | 'a value is missing (it reads "undefined")' |
| The word null | `/(^\|[\s:(])null([\s.,)]\|$)/m` | 'a value is missing (it reads "null")' |
| Quotes an unread document | `/could not be read automatically\|a person must read it\|\bUNREAD\b/i` | "it quotes a document the system could not read" |
| Zero amount | `/£0(\.00)?\b/` (as written this also matches £0.50) | "it states an amount of £0" |
| Internal reference | `/\b(Tenant\|MATTER)-[0-9a-f-]{8,}/i` | "it contains an internal reference" |
| Empty bullet | `/(^\|\n)\s*•\s*(\n\|$)/` | "it has an empty bullet" |
| Empty section | a line matching `/^[A-Z][^.!?]{2,60}:$/` followed by nothing, or by another such heading | `the section "X" is empty` |
| Almost empty | `body.trim().length < 40` | "it is almost empty" |

The guard does **not** check raw ISO dates, wrong-side words, `ISS-`/`-F1` enquiry keys, signatures, or whether a link was re-sent. Those are checked only in tests (§16).

**Then the outbound rules (§18).** After the guard passes, every send runs its kind's rules (`lib/server/engine/outbound-rules.ts`, `runOutboundRules` / `outboundHoldReason`) on the message as it would go, with the case loaded once per send (`CommsDeps.outboundContext` → `comms/adapters.ts outboundContext`: the engine state, `loadCaseRecord`, the fact register, the firm's own name, people and address). A `hold` problem throws `MessageHeldError` with the reason, so the send becomes the same `send_failed` task. One of them, on every kind, is **details match the file** (`lib/server/comms/details-check.ts`, `detailsMismatches` / `detailsProblem`): any HM Land Registry title number or UK postcode the file does not hold ("it names title number WYK812054, the file has WYK812045"; "it names postcode LS6 2QF, the property is LS6 2QE"); a name after Mr/Mrs/Ms/Dr… or in a "Dear …" line that is not a name on the file (parties, the firm and its people, the contacts, the lender; first names and nicknames allowed); and an amount labelled as the price, deposit, advance or balance that differs from that figure on the file (a share of it, "10% of the price: £30,000", is not judged). Title numbers are judged only when the case's are loaded; names only when the file names a party; money only when the file holds that figure.

**Where it runs:** `sendStatusUpdate` (client-comms.ts:275), `sendChase` (383), `sendRequest` (454), `sendMessage` (470), `sendEnquiries` (486), `sendPartyNotice` (512), `sendAcknowledgement` (525 client, 534 counterparty) and the signing pack (`signing.ts:117`).

The outbound rules run at each of these and also on `sendReportOnTitle` (its hold rules only: no draft markers; the content is checked, never changed) and, for an engine completion statement sent with its covering message, on the statement (`sendStatusUpdate`'s `document`, passed by `service.ts perform`). A held report raises "Report on title unsuccessful" (`service.ts sendReportOnTitle` → `recordSendFailure`); Try Again sends it again as its approver.

**Where it does not run:** the guard does not run on `sendReportOnTitle`; neither the guard nor the outbound rules run on `ClientQaService` replies (562-632), WhatsApp auto-answers and `botOnlyReply` (`whatsapp-firm.ts:427-472`), held WhatsApp releases (whatsapp-firm.ts:245-262), access-code emails, workflow EMAIL nodes and automation replies.

### 0.2 Rendering: `render`
`templates.ts:160-175`.
- `{{var}}` placeholders that are empty or null render as `''`. They count as `missing` **only** if listed in the template's `requires`.
- A value that is exactly `YYYY-MM-DD` is rewritten as, for example, "Monday 30 November 2026" (`readable`, 154-158). A date inside a longer string is left as it is.
- `dealOf` defaults to "transfer of equity in" or "`<tx>` of". `recipientName` defaults to "Sir or Madam".
- The subject has repeated spaces collapsed. The body has trailing spaces removed and 3+ newlines cut to 2.
- `forTransaction` picks `key__sale`, `key__remortgage` or `key__transfer` when one exists, else the base template (178-180).

### 0.3 Firm template overrides
- **Loading:** `comms/adapters.ts:194-197`. An override is used only when `category = 'Engine' and is_active = true and updated_at > created_at`, matched by `name = key`.
- **Merging:** `resolveTemplate` (client-comms.ts:119-128). The firm's subject and body replace the built-in ones. Any placeholder the firm added that the built-in does not use becomes **required**, so the message is held rather than sent with a blank.
- **Saving rules:** `app/api/v1/admin/templates/[templateId]/route.ts`. Only an ADMIN can save. An Engine template cannot be renamed, recategorised or archived. Every `requires` placeholder must stay in subject + body (now the locked `keeps_placeholders` rule of the scan below).
- **Checked against the rules on save (template_rule_off, migration 149):** every Engine email template and every Doc Packs document the flow sends is filled for a sample case (`engine/template-scan.ts`) and run through the outbound rules for its kind (`ruleKindForTemplate` in `outbound-rules.ts`: client letters, updates, chasers, requests and acks → client_message; agent, lender, other side → counterparty_message; enquiries → enquiries; signing pack → signing_pack; completion statement covering message → client_message + completion_statement; the Report on title document → report_on_title, judged with a sample report in {{report_body}}). A save (PATCH `/admin/templates/[id]`, PUT `/admin/doc-templates/[id]`) that breaks a rule is refused (409) with each rule, why, and the line that broke it, unless the request lists exactly those rules in `rulesOff: [{ ruleId, reason }]` (reason ≥ 10 characters). Who, when and why are stored per template; a rule switched off that passes again is switched back on at the next save; Turn Back On does it by hand. **Never switchable:** `message_guard`, `death_stop`, `no_tipping_off`, `details_match`, `no_markers`, and `keeps_placeholders` (every field the engine fills stays; nothing unfillable is added). Check Against The Rules: POST `/admin/templates/[id]/rules`, `/admin/doc-templates/[id]/rules`.
- **Sends honour it:** `holdUnlessRulesPass` (client-comms.ts) skips the rules switched off for the template the message was written from (`templateOverride` returns `rulesOff`), never a locked one, and not when a person rewrote the words. Not yet honoured: the decision checklist (`outboundChecklistFor` via context.ts) and signing.ts (which renders the built-in signing_pack, not the firm's).
- **A person's edit on a task:** `applyOverride` (client-comms.ts:53-56). The edit replaces the words and clears `missing`. `messageProblem` still checks the edited text. An edited body does not get the "where things stand" tail (277).

### 0.4 Trust levels: propose, assist, auto
- Definitions: `lib/server/engine/types.ts:1428-1528`.
- `DEFAULT_LEVELS` sets **propose** for every action: acknowledgement, chase, client_update, search_order, auto_clear, enquiry_draft, email_no_reply, counterparty_update.
- `levelFor` uses the `action:subject` level, else the action level, else propose.
- `ASSIST_ACTS`: at assist the engine acts without asking only for acknowledgement, chase, search_order and auto_clear. client_update, enquiry_draft, email_no_reply and counterparty_update are proposed at assist.
- `actsUnasked = level === 'auto' || (level === 'assist' && ASSIST_ACTS[action])`.

**The gate itself: `proposeUnless`** (`lib/server/engine/service.ts:320-351`):
- While the case is `placement.status === 'placing'`, nothing is sent or proposed.
- `manualHandling.required` always proposes (`manualMode`).
- **Loop guard** (`lib/server/engine/loop-guard.ts`): if the recipient's email is still waiting on a person, the message is proposed (`heldForReply`), whatever the trust level.
- `always=true` (letters after a death) always proposes.
- There is one pending proposal per dedup key.
- A rejected proposal keeps its key quiet for `REJECTED_QUIET_MS = 5 days` (line 52).
- A proposal is filed as a `PROPOSAL` document. The decision options are `['approve','reject']` (`lib/server/engine/rules.ts:73`). The person may edit subject and body (`machine.ts:3650-3653`). The edits are what is sent.

**Resolving a decision** (`machine.ts:1407-1423`):
- People only (403). The option must be offered.
- The source must be opened first (412), except for proposals, auto_clear and acknowledgement-only notes.
- Any option other than approve or verify needs a note. Escalate needs `escalateTo`, and not the person themselves.
- Warnings (`lib/server/engine/warnings.ts`; enforced in `app/api/v1/decisions/[eventId]/resolve/route.ts`): approving any kind except `proposal` or `note_actions` needs an answer of at least `MIN_ANSWER = 5` characters for each flagged checklist line.

### 0.5 Delivery to the client: `deliver`
`client-comms.ts:196-253`.
- **Portal link:** added at the foot of every client message when the `clientPortal` feature is on (`adapters.ts:105-110`; `withPortal` 152-157). It goes before a closing paragraph only if that paragraph is ≤60 characters and has no URL.
- **Rating ask:** templates matching `/^(exchanged|completed)(__\w+)?$/` swap the portal lead line for the rating question when `satisfactionSurveys` is on (150-151).
- **WhatsApp:** used if the firm has it and the 24-hour window is open (the client wrote within `WINDOW_MS = 24h − 10 min`, `whatsapp-firm.ts:33`). If the client opted in but the window is shut, the approved template `conveyi_case_update` is sent only if `templateStatus === 'APPROVED'` (239-242). The message is held in `whatsapp_pending` and released when they reply, unless older than `HOLD_MS = 7 days` (35, 245-262).
- **Email:** the fee earner's Graph mailbox first; if that fails, Resend, and the fallback is logged. All client email addresses on the case receive it (`clientRecipients`, 134).
- If there is no channel, it throws "No client channel available…".
- **Signature:** `signedHtml` / `signedText` (`lib/server/signature.ts:96-110`) remove the template's trailing name lines and add the person's pasted signature, or the firm's standard one (name, firm, address, phones, SRA line if `sraNumber` is set, `signatureNotice`). With no signature, the firm footer is added once (`withFooter`, 59-63).
- URLs are linkified (`linkify`).

### 0.6 Failures
`recordSendFailure` (`service.ts:2349-2380`) raises a `send_failed` issue (gate `none`) titled "<what> unsuccessful", with the plain reason and fix steps, the full message preview, the raw error text, and `[proposal:id]` or `[retry:<base64>]` (only if under 30,000 characters). Retry is at 2397-2412. Delivery bounces go through the same path (2390-2393).

### 0.7 Client has died
A Proxy wraps `clientComms.sendStatusUpdate` and `sendReportOnTitle` (`service.ts:200-215`). It throws 409 when every party name has a `died` event (`clientMessagesStopped`, `lib/server/engine/people.ts:82-86`). Not applied to: `chaser.sendChase` to the client, client acknowledgements, the signing pack, WhatsApp auto-answers, or `ClientQaService`.

### 0.8 Sandbox and shadow mode
- **Sandbox:** a sandbox matter routes every sender to mocks or the outbox (`lib/server/engine/sandbox.ts`). If the sandbox lookup fails, it throws "nothing was sent".
- **Shadow mode:** the header comment (`service.ts:16-27`) says outbound actions become `action_suppressed`. The machine command exists (`machine.ts:3314-3316`), but no caller in `service.ts` issues `record_suppressed`; `requireSurfaced` is a no-op. It appears unimplemented.

---

## 1. Report on title

**Trigger:** `draftReportWhenReady` (`service.ts:1314-1325`) once `reportReady` (`machine.ts:793-798`): enrolled, not closed; side `buyer`; stage `contract_review`, or `pre_exchange` with `interimSentAt`; status `not_started`; title resolved, no unresolved or unordered required search, every enquiry resolved. Or by hand: Doc Packs "Report on title" (`lib/server/doc-generate.ts:39-45`, 154-159) or the `draft_report_on_title` command.

**Built from:** the state (title facts, searches, enquiries, mortgage if `hasLender`, else "cash purchase"; target dates), the source documents, and the fact register (`pg-documents.ts:69-77`): `document_fact` rows on non-superseded documents with `disputed_note is null`. It does **not** filter on `verified`.

**Drafter:** `ClaudeReportDrafter` (`lib/server/engine/ai.ts:269-336`): `config.engineCriticalModel`, effort high, maxTokens 12,000, register capped at 400 facts. Gaps are written "[CONVEYANCER TO CONFIRM]"; every figure, date, title number, postcode and name must be in the register; the draft never claims to be sent or final. Interim report in `pre_contract`; supplementary after an interim was sent. `assembleReport` (338-351) drops any section after the first that cites no known document; with no citations at all it falls back to `TemplateReportDrafter` (`mocks.ts:136-176`).

**Checks before drafting:** `reportDraftProblem` (`machine.ts:3945-3952`; `service.ts:1335`, 409): stage pre_contract or contract_review, or pre_exchange with `interimSentAt`; title resolved; not already drafted, approved or sent. `requireSide(['buyer'])` (machine.ts:1429).

**Draft check** (`lib/server/engine/draft-check.ts`; `service.ts:1348-1353`):
- Claim kinds (30-37): money, dates, title numbers, postcodes, percentages, names after a title (Mr/Mrs/Dr).
- Matching on canonical forms (40-62); facts mapped by `canonsOf` (65-80).
- Allowed without citation: the property address, the price, buyer and seller names, the lender (pg-documents.ts:75), target exchange and completion dates, the exchange completion date.
- A claim that matches nothing is wrapped `[NOT ON FILE: …]`; sentences get `[n]` citations; "NOT FROM THE FILE" and "SOURCES" lists are appended (`renderChecked` 155-178). Stored on `document.draft_check`. **Nothing blocks on a struck claim; it flags.**

**Coverage check:** `pointsNotInReport` (draft-check.ts:205-214) on every issue with a `finding` not withdrawn: a point is missing if fewer than `min(2, words)` of its distinctive words (longer than 4 characters) appear. Missing points are appended as "Not yet in the report (add or say why not): …" (`service.ts:1355-1357`).

**Approval:** decision `report_on_title`, options approve / reject / escalate (`rules.ts:57`). The approver must open the source and answer each warning. Checklist (`context.ts:801-814`): every figure backed by the file; what is still to come said to be still to come (pending enquiries, searches, the offer, proof of funds, gating issues, enquiry drafts, an open contract-pack wait); mortgage conditions; reads plainly. Reject needs a reason and creates "Draft the report on title again" (`due.ts:104-105`).

**Send:** automatic once a person approves (`service.ts:864`, as the approver). `assertCanSendReport` (`machine.ts:3954-3962`): enrolled; the current draft; not sent; approved with `approvedEventId` (412); an interim cannot go outside `pre_contract`; `approvedBy` a person. Database gate (migrations 071, 134): `report_on_title_sent` needs `payload.approvedBy` to be a firm person who wrote the matching `report_on_title_approved`; the automation role cannot insert it. Death stop applies. Delivered by secure link (attachment if `fileDelivery==='attachments'`), **email only**; subject `Report on title — ${property} (${matterRef})`; hard-coded covering wording; **no `messageProblem`**. The Word document (`lib/server/doc-templates.ts:821-837`) uses the firm's template where it has `{{report_body}}`.

**Client copy (fixed 7 December 2026):** the draft filed for review keeps its markers. The client gets `clientCopy(draft)` (`lib/server/engine/client-copy.ts`): no DRAFT heading line, no `[n]`, no SOURCES / NOT FROM THE FILE / "Sources:" / POINTS FOR THE CONVEYANCER TO CONFIRM blocks, `[NOT ON FILE: x]` unwrapped to x. Gaps (`[CONVEYANCER TO CONFIRM]`, `[TO CONFIRM]`) are never removed. The review panel shows it under **Client Copy**, editable; Approve sends `edited.body`, stored on `report_on_title_approved.payload.clientCopy` (no edit: the draft's own clean copy). `sendReportOnTitle` sends that text, filed as a `REPORT_ON_TITLE` document (the Word copy is rendered from it, `file-finder.ts fileBytes`), and records its id on `report_on_title_sent.payload.clientCopyDocumentId`; the database gate (071, 134) is unchanged. A gap left in holds the send ("The report still has N gaps a person must fill in…: “line”"); the task says to fill them in, send it by hand and Mark Complete. Each `[NOT ON FILE]` claim is a flagged checklist line (`notOnFileClaims`).

**Without a model** (no AI key, or the AI drafter failed) the report is written from the case by `report-template.ts templateReport`: clients, property and postcode, title numbers, tenure and class, every register entry, price, deposit, lender and advance, readable target dates, every search and enquiry, the lease terms, non-standard mortgage conditions, the SDLT estimate, what is still to come and the fee earner's sign-off. A gap is written only where the matter row lacks the address, the price or the clients.

**Afterwards:** client update `report_on_title_sent` (trust `client_update:report_on_title_sent`). **Recorded instead of sent:** `record_done_outside` step `report_on_title` (people only, with a note; machine.ts:2615-2631).

---

## 2. Completion statement

**Drafted** automatically on `contracts_exchanged` (service.ts:868), or by hand (Doc Packs, `draft_completion_statement`, service.ts:1405-1418; enrolled, else 409).

**Built by** `buildCompletionStatement` (`lib/server/engine/completion-statement.ts:47-168`; owner side 170-202), headed "COMPLETION STATEMENT (DRAFT — requires conveyancer approval before sending)".
- **Purchase:** price (contract, else offer, else record); less reservation fee; less deposit (or a to-confirm line); less the advance; SDLT/LTT as an **estimate** (`computeSdlt`) with a to-confirm line; apportionments only if completion falls within the pack's service-charge period, else `[TO CONFIRM]`; retentions; indemnity premiums; fixed `[TO CONFIRM]` lines for fees, LR fee, searches, transfer fee.
- **Sale:** less redemption (or "not yet received"); other charges; agent's commission to confirm; stakeholder deposit; CGT retention and arrears.
- **Balance:** the sum of the known lines, before the to-confirm items.

**Draft check** against the register, with the computed figures, the completion date and the names allowed (service.ts:1412-1414). Struck claims are marked, not blocked.

**Recorded** (`completion_statement_generated`, `machine.ts:1521-1531`): stage `exchanged` (or `pre_completion` on owner or a re-issue). A changed balance on a buyer case after issue raises an issue to send the new statement. `assertCompletion` (`completion.ts:126-141`): a document and `balancePennies`.

**Sent:** `FIRST_REQUESTS.completion_statement_generated → client 'completion_statement'` (service.ts:122, 896), trust `client_update:completion_statement`, file by secure link or attachment. The client gets the statement's **client copy**: the proposal's review panel shows it under Client Copy, editable (`edited.document`, stored as `detail.clientCopy` on `action_approved`); with no edit, `clientCopy(statement)`. `perform` files it as a new `COMPLETION_STATEMENT` document and attaches or links that one, and the statement's outbound rules read it (`cs_no_to_confirm` still holds any [TO CONFIRM] line). `fileBytes` also strips the markers from any engine statement it converts to .docx. The template carries the bank-fraud warning. `messageProblem` applies.

**Downstream:** on a linked sale, a balance below the proof-of-funds sale proceeds minus £1 raises `completion_funds_shortfall` on the purchase (service.ts:1926-1934).

---

## 3. Enquiries to the other side's solicitor

**Drafted** as `enquiry_draft` proposals: from the seller's forms (service.ts:1938-1967: one numbered enquiry covering every forms point plus every "not known" answer; `ClaudeEnquiryWriter`, ai.ts:595-631, falls back to the raw lines); from the survey (1696-1726, 1787-1800); on the client's instruction (2204-2212; `request_from_seller` 20–4,000 characters, `notes.ts:575-579`, client or colleague only); chain at risk (2022); from a decision's request_further (machine.ts:3815+; the contract's becomes "Points on the draft contract").

**Trust:** `enquiry_draft` is never sent unasked at assist; only at auto.

**Send:** `enquiry_raised` (not internal) → `sendEnquiries` (service.ts:2102-2110; client-comms.ts:479-493), template `enquiries_to_seller_solicitor`, firm override allowed; needs a seller-solicitor email, else send_failed; `messageProblem` applies; **no draft check**. The template says "We act for the buyer of {{address}}" even on a sale.

**Telling the client:** `enquiries_raised` with a line by purpose and side (service.ts:169-183, 2316-2321), once per purpose per day.

---

## 4. Client status and progress updates

| Template | Trigger | Where |
|---|---|---|
| `searches_ordered` | the last required search ordered (one message for the set) | service.ts:2323-2330 |
| `searches_all_back` | every required search resolved, once | 2125-2130 |
| `enquiries_raised*` | enquiry_raised | 2316-2321 |
| `mortgage_offer_checked` | mortgage_offer_cleared | 159 |
| `report_on_title_sent` | report sent | 161 |
| `exchanged*` | contracts_exchanged | 162 |
| `completed*` | completion_confirmed | 163 |
| `registration_complete*` | `register_checked` ok; the register goes with it | 165, 2332-2334 |
| `progress_update` | reaching contract_review, proof of funds approved, or title approved; carries what is next and the target date | 128-152, 2135-2150 |
| `chase_update` (+ `chase_update_agent`) | a chase to a third party; once a day; not while a gate is held or health is critical | 2290-2308 |
| `survey_advice` | survey read; AI letter must exceed 120 characters, else the template | 1718-1726 |

All go through `proposeUnless(client_update, …)`, never unasked at assist. `perform` (service.ts:411-444) adds the "Where things stand" tail (`client-overview.ts`): what the client owes only if not asked within `reminderHours` (default 24); others' waits left out if the client was told within 3 days or the wait is under 24 hours old; nothing asked of a client who is away; links and forms included via `clientToHand` (chase-content.ts:118-145). Cash-safe wording: `lenderLine` only when the mortgage deed is unsigned; `valuationLine` only with a lender. Possible issue: `buildings_insurance_request` fires for any buyer where `(hasLender || !isLeasehold)` but says "your lender requires…".

---

## 5. Chasers

**SLA** (`lib/server/engine/sla.ts:39-72`), working days: chaseAfter / chaseEvery / escalateAfter / reEscalateAfter.

| Wait | Numbers | Recipient |
|---|---|---|
| search | 10/3/18/5 | search_provider |
| enquiry | 5/3/15/5 | seller_solicitor |
| id_check | 3/2/7/3 | client |
| funds | 2/1/4/2 | lender (client: `chase_client_funds`) |
| registration | 30/10/60/20 | hmlr |
| proof_of_funds | 3/3/10/5 | client |
| management_pack | 10/5/20/5 | seller_solicitor |
| property_forms | 5/3/12/5 | client |
| redemption | 3/3/8/3 | lender |
| signed_documents | 4/3/12/5 | client |
| mortgage_offer | 10/10/25/10 | client |
| survey | 5/7/20/10 | client |
| transfer_deed | 3/2/8/3 | seller_solicitor |
| contract_pack | 5/3/15/5 | seller_solicitor |
| lender_consent | 5/5/15/5 | lender |
| deposit | 3/3/8/3 | client |
| client_decision | 3/3/8/3 | client |
| insurance | 3/2/6/2 | client |
| retention_release | 20/20/60/20 | lender |
| seller_discharge | 10/10/30/10 | seller_solicitor |
| discharge | 10/10/30/10 | lender |

`dueActions` (86-124) skips waits not yet asked for, a booked survey before its date + 7 days, a wait the client reported as on its way, and InTouch-ordered waits. `tickInner` (service.ts:1523-1606): nothing while placing; nobody chased while away; due enquiry chases grouped into one letter; trust `chase:<waitKey>` (assist sends unasked); what is re-sent is recomputed at send time.

**What a chase puts back** (`chase-content.ts:44-111`): the ID link or document list; the proof-of-funds form URL; the forms list; the unsigned deeds; the enquiry list "(raised YYYY-MM-DD)" (a raw ISO date nothing reformats); pack lists; search name; redemption wording.

**How** (`sendChase`, client-comms.ts:376-413): the client through `deliver`; search provider and HMLR **never emailed** (a task to chase by portal or phone); others from the fee earner's mailbox. `ENGINE_CHASE_MODE` defaults to `send` (`config.ts:116`). ", despite N previous reminder(s)". A signed-documents chase re-sends through `signing.sendPack` with `reminder`.

**Chase Now** (service.ts:1628-1645): a person, skipping the trust gate. **Escalation:** an `ESCALATION_DOSSIER` and a decision (1584-1598).

---

## 6. First requests and party notices

`FIRST_REQUESTS` (service.ts:113-124): contract_pack, signed_transfer (buyer), management_pack (buyer) → seller's solicitor; redemption, lender_consent → lender; property_forms, completion_statement → client; contract_approved → `deposit_request` (buyer); exchanged / completed → estate agent (optional); `request_discharge` on `mortgage_redeemed`. `sendFirstRequest` (879-905): client requests use client_update (proposed at assist), third parties use chase (sent at assist); an optional request with no email is logged, anything else becomes send_failed. `sendRequest` needs the recipient's email, then `messageProblem`. `sendPartyNotice` (495-516) silently returns null with no agent or lender email.

**Client asks** (`askClient`, service.ts:840-875): ownership basis (more than one party), exchange authority (on pre_exchange when required), both re-asked on lapse; buildings insurance; balance request (completion money is only requested by a person, with verified bank details).

---

## 7. Acknowledgements

Events (service.ts:55-63): enquiry replies and buyer enquiries (to the seller's solicitor); survey, specialist report, property forms, proof of funds and mortgage offer (to the client). A re-read is skipped; one per event; none if another went to the same recipient within `ACK_WINDOW_MS = 4h`. Trust `acknowledgement:<recipient>`; assist sends unasked. `ENGINE_ACK_MODE=off` disables them. Templates `ack_client`, `ack_counterparty`, checked by `messageProblem`.

---

## 8. Requests to the client

**ID check** (`requestIdCheck`, service.ts:517-546): once; a person's click is approval; `id_check_request` with the link or the provider's email note; a co-client gets their own link.

**Proof-of-funds form** (`requestProofOfFunds`, 552-581): needs `pofForms`; a further round fires after sign-off if source-of-funds issues are open; `proof_of_funds_request` (requires `formUrl`) or `_again` (requires `formUrl` and `noteToClient`); a further round always says what more is needed; a send failure keeps the request with `sendError`.

**Proof-of-funds form-response PDF** (`lib/server/engine/declaration-pdf.ts`): internal, what the conveyancer opens; built on submission (service.ts:632), the text alone if it fails. Shortfall in red; declarations Confirmed / Not confirmed; "None attached" in amber.

**Signing pack** (TR1, mortgage deed, declaration of trust, contract): `proposeSigningPack` when each deed is ready (service.ts:817-825), trust `client_update:signing_pack` (always proposed at assist). Method: the person's choice, else electronic where the firm has a provider (and the lender accepts digital deeds), else wet ink. `signing.ts:55-131`: a client email; electronic falls back to wet ink; wet ink needs the firm's postal address and every deed's file on the case; witness wording ("an independent adult, not a relative"; "Please do not date anything"); override, `messageProblem`, signature. TR1, mortgage deed and declaration of trust are **not generated** by the engine; it sends files already on the case.

---

## 9. Certificate of title, SDLT and AP1

Recorded acts with gates, not documents CONVEYi generates.
- **Certificate of title** (`machine.ts:3150-3161`): a lender; a person only; offer resolved; not already sent. `certificateOfTitleUnmet` (561-574): mortgage deed held; K16 not stale (more than 15 working days, or not naming every borrower); no open lender_approval, mortgage_condition_outstanding or bankruptcy_insolvency issue; a live OS1; insurance confirmed; the client's balance received. Deadline 5 working days before completion (raised 3 days ahead).
- **SDLT** (`machine.ts:1684-1716`): completed; buyer or owner; an amount differing from the estimate by ≥ £1 raises an issue; 14 days (30 in Wales).
- **AP1** (1717-1729): completed; SDLT filed or not required ("HM Land Registry needs the SDLT5"); lodged after the OS1 expired raises a critical issue; `ap1_confirmed` refused while a requisition is unanswered.

---

## 10. Doc Packs: firm .docx templates

`generateForCase` (`lib/server/doc-generate.ts:145-186`): 409 if already produced unless again; a `READY` rule per standard name (26-46). `fillTemplate` (`doc-templates.ts:190-238`): `{{var}}` from the matter, missing blank; `[[AI prompt]]` blocks only on a premium tenant within the heavy-LLM cap, checked with `checkDraft` and marked "[NOT ON FILE: …]". Generated documents are filed, not sent; no `messageProblem`. Template generation (430-472): 200 paragraphs of 4,000 characters, unknown vars blanked, delimiters neutralised.

**Workflow DOC and EMAIL nodes** (`lib/server/workflow.ts:331-413`): missing vars blank, **no guard**; send only with a known recipient; attachments capped at 25 MB; `protectOutgoingFiles` zips with AES-256 and sends the password separately; automatic sends wait 20 minutes, cancellable.

---

## 11. Secure file links and portal codes

Links (`lib/server/file-shares.ts`): random 24-byte token stored hashed; 60 days. Codes (`access-code.ts:17-19`): 15 minutes, 5 tries, 5 an hour, sent to the client's email(s). A verified browser gets 24 hours (files) or 168 hours (portal). Attachments instead only if the client asked (`fileDelivery === 'attachments'`) or no link could be made. The portal shows only files sent by link and the client's uploads, only messages to the client, and never issues, decisions, flags or codes.

---

## 12. WhatsApp

**Inbound auto-answers** (`client-answers.ts`; `whatsapp-firm.ts:375-468`): only from an exact client number, text, no media. `clientIntent` is null over 400 characters or on any `FOR_A_PERSON` match (advice, risk, legal terms, money, gifts, bank details), one intent only. `answerClient`: none on a closed case; files only lists documents already sent; status and timing refused on a gating or critical issue, a pending bank-details decision, critical health or a completed case; timing says "typical times, not promises". Otherwise `botOnlyReply`. **No `messageProblem` and no death stop.**

**`ClientQaService`** (client-comms.ts:554-633; `comms/guard.ts`): `BLOCK_PATTERNS` route to a person; FAQ match ≥ 0.5; the AI may only rephrase and `validateFaqReply` refuses new figures, "you should / in your case", under 40 characters, or over 2×answer+200.

**Staff alerts:** `conveyi_staff_alert`, `conveyi_summary_ready` to confirmed staff with access.

---

## 13. Email replies, messages to parties, counterparty updates

**Replies** (service.ts:1159-1230; `reply.ts`; `recipients.ts`): who from `RECIPIENT_RULES`; drafted from `replyFacts` ("never promise a date these do not support"; never contradict what the client reported). `REPLY_INSTRUCTIONS` (ai.ts:461-474): no internal labels or ids; updates at most five sentences; no invented dates or figures; no sign-off. `PARTY_RULES`: the seller's solicitor gets "Dear Colleagues", nothing about finances, no concessions. **False-attachment check:** a draft that says attached when the file is missing is replaced by the template (1227-1228). Sent only after a person approves, through `messageProblem`.

**Counterparty updates** (`counterparty-status.ts`): shared: progress, offer in or awaited (never its terms), ready to exchange, target dates. Never: finances, gifts, source of funds, ID/AML, problems, reasons. The client's chain only with `shareChain`. Once per recipient per milestone. Withdrawal notices **never** when the reason is AML, suspected fraud or the client's death (no tipping off). After a death, letters always need a person.

**Hearsay** (`notes.ts:75-157`): a third party's claim about the client becomes `confirm_with_client`; a quote must appear verbatim in the note.

---

## 14. Outlook automations

`lib/server/automations.ts:303-329, 413-480`. An AUTO `DRAFT_REPLY` with `send: true` sends only when the risk is accepted, auto-send is enabled, external domains are allowed (an **empty allowlist allows everything**), the tenant is premium and automation is enabled; it waits 20 minutes. Otherwise a draft, audited as BLOCKED. No `messageProblem`.

---

## 15. Other generated documents

Engine text documents, none sent automatically: notice to complete (refused unless exchanged, not completed and the completion date passed; service.ts:1368-1391), exchange memorandum, escalation and deadline dossiers, `PROPOSAL` documents, bank details notes.

---

## 16. Wording rules enforced only in tests

- `tests/unit/comms/templates-read.test.ts:20-30`, for every template and every kind of case: leftovers, raw dates, empty salutation, "Dear Sirs", broken subjects, stray punctuation, "Your purchase" on a non-purchase, sale or purchase words on a remortgage or transfer.
- `tests/unit/engine/no-stall.test.ts:367-380`, on every message the stall detector's cases send: raw dates, leftovers or null, `ISS-\d` or `-F\d` keys, broken subjects, purchase words on a sale, sale or exchange words on owner cases. Task titles: 63-110.

---

## 17. Ambiguities and possible defects

1. **Report on title body:** draft markers, the DRAFT heading and source lists went to the client unstripped (§1). Fixed: the client copy (§1, §2); the completion statement likewise. Still no `messageProblem` on the report send.
2. **Unverified facts count:** the register does not filter `verified=false` (pg-documents.ts:71).
3. **Raw dates in enquiry chases:** "(raised YYYY-MM-DD)" (chase-content.ts:18, 79). Fixed: the date is written out ("3 December 2026"), and `no_raw_dates` holds any raw date in a client or counterparty send.
4. **Enquiry wording:** hard-coded "We act for the buyer". Fixed: `enquiries_to_seller_solicitor` says "We act for the {{ourSide}}" (seller on a sale); a firm's own wording that still says buyer on a sale is held by `right_side_wording`. Each enquiry now goes numbered (an unnumbered one goes as 1.).
5. **Insurance wording:** lender wording for cash freehold buyers.
6. **£0 check:** also blocks £0.50.
7. **Death stop coverage:** not chases to the client, client acks, the signing pack or WhatsApp answers. Now held by `death_stop` on every client send through comms and on the signing pack; WhatsApp auto-answers and `ClientQaService` still do not run it.
8. **Shadow mode:** suppression appears unwired.
9. **Chase mode default:** `send` in config; the comment says `draft`.
10. **Silent party notices:** no failure task when the agent or lender has no email.

---

## 18. Rules per outbound kind

`lib/server/engine/outbound-rules.ts`: `OUTBOUND_RULES` (kind → rules), `runOutboundRules(kind, ctx)` → `{ passed, problems }`, `outboundHoldReason(kind, ctx)` (the hold problems, one line), `outboundChecklistFor(decision, state, opts)` (problems as FLAG lines and passes for a decision's checklist: the report on title and proposals), `outboundRuleCatalogue()` (this table as data, for Tools → Document Rules). Tests: `tests/unit/engine/outbound-rules.test.ts`; the stall detector runs the client and counterparty rules on every message the 26 case types send (`tests/unit/engine/no-stall.test.ts`, leaving out the rules that read the case as it was at the moment of sending).

- **hold**: the send stops, as the guard does (§0.1, §0.6).
- **warn**: a flag on the approver's checklist; Approve needs a reason per flag (warnings.ts). Not enforced on proposals, which carry no warnings gate (`warningsApply`).
- **manual**: the engine does not hold the data to check it; listed, never pretended.

### Report on title (`report_on_title`)

| Rule | What it checks | Enforce | Where |
|---|---|---|---|
| `no_markers` No draft or internal markers | A [NOT ON FILE] marker, a citation number or an internal key tells the reader the document is a draft or exposes our system; it must never leave the firm. | hold | the send path (hold) |
| `details_match` Every detail matches the file | A title number, postcode, party name or headline figure that is not the one on the file is the error a client or the other side acts on: HM Land Registry rejects it, money goes to the wrong figure, a letter reaches the wrong person. | warn | the decision checklist (outboundChecklistFor) |
| `rot_buyers` Names every buyer | The report is to every client and about each of them. | warn | the report on title decision checklist |
| `rot_property` Names the property and its postcode | The client must see it is their property. | warn | the report on title decision checklist |
| `rot_title_numbers` Gives every title number | Each title the client buys is reported on by number. | warn | the report on title decision checklist |
| `rot_price` States the price | The figure the client is committing to. | warn | the report on title decision checklist |
| `rot_deposit` States the deposit | What the client pays on exchange. | warn | the report on title decision checklist |
| `rot_lender` Names the lender and the advance | A mortgaged purchase reports the offer the client relies on. | warn | the report on title decision checklist |
| `rot_dates` Gives the target dates | The client plans around exchange and completion. | warn | the report on title decision checklist |
| `rot_searches` Covers every search returned, by type | Each search result is the client's to know (property.md 9.4). | warn | the report on title decision checklist |
| `rot_enquiries` Covers every enquiry and its reply | What was asked and what the seller said is part of the advice. | warn | the report on title decision checklist |
| `rot_title_entries` Covers every title entry, the tenure and the class of title | Each restriction, charge, covenant and notice binds the client. | warn | the report on title decision checklist |
| `rot_lease` Leasehold: the term left, ground rent and review, service charge | A short lease, an escalating ground rent or a heavy service charge changes what the client is buying. | warn | the report on title decision checklist |
| `rot_mortgage_conditions` Every non-standard mortgage condition | A special condition the client must meet before the money is released. | warn | the report on title decision checklist |
| `rot_survey` The survey points the client was told about | A legal point the surveyor raised is answered in the report. | warn | the report on title decision checklist |
| `rot_sdlt` The SDLT estimate | The client must have the tax figure before committing. | warn | the report on title decision checklist |
| `rot_outstanding` Nothing outstanding described as done | An interim report names what is still to come; a report never says an outstanding item is back. | warn | the report on title decision checklist |
| `rot_addressed` Addressed to every client | Joint buyers each receive the advice. | warn | the report on title decision checklist |
| `rot_signed` Signed by a named person at the firm | Advice is given by a person the client can hold to it. | warn | the report on title decision checklist |

### Completion statement (`completion_statement`)

| Rule | What it checks | Enforce | Where |
|---|---|---|---|
| `cs_reconciles` The figures reconcile | The lines must add up to the balance the client is asked for. | warn | the completion statement checklist |
| `cs_price` The price is the contract price | The figure the contract binds. | warn | the completion statement checklist |
| `cs_deposit` The deposit is the contract deposit, and what was received | Credit for the deposit must be what was actually paid under the contract. | warn | the completion statement checklist |
| `cs_advance` The advance is the mortgage offer's | The lender sends what the offer says, nothing else. | warn | the completion statement checklist |
| `cs_sdlt` The SDLT line is the engine's figure for this case (and the return, once filed) | Tax on the wrong basis is the client's money short or over. | warn | the completion statement checklist |
| `cs_completion_date` The completion date is the contract's | Interest and apportionments run to this day. | warn | the completion statement checklist |
| `cs_no_to_confirm` No [TO CONFIRM] lines when it goes to the client | The client pays the balance we tell them; a blank line is money they do not know they owe (outbound.md §2: the draft markers reached the client). | hold | the send path (the statement attached to the client message) |
| `details_match` Every detail matches the file | A title number, postcode, party name or headline figure that is not the one on the file is the error a client or the other side acts on: HM Land Registry rejects it, money goes to the wrong figure, a letter reaches the wrong person. | warn | the decision checklist (outboundChecklistFor) |
| `cs_fraud_warning` The bank-fraud warning is in the covering message | Payment-diversion fraud targets exactly this email (Law Society guidance). | hold | the send path |
| `cs_balance_requested` The balance asked for is the statement's balance | The covering message and the statement must ask for the same money. | hold | the send path |

### Enquiries to the other side's solicitor (`enquiries`)

| Rule | What it checks | Enforce | Where |
|---|---|---|---|
| `message_guard` The message guard (nothing missing, no leftovers, no £0, no unread document quoted) | The last line of defence between a bad reading or a missing value and someone's inbox (templates.ts messageProblem). | hold | comms/templates.ts messageProblem, run before every send |
| `enq_numbered` Each enquiry numbered | Replies are matched to enquiries by number. | hold | client-comms.ts sendEnquiries (numbers an unnumbered enquiry) |
| `enq_not_answered` Not already answered, and not a duplicate of an open enquiry | Asking again what the seller has answered, or asking twice, wastes the other side's time and ours. | hold | comms send path |
| `enq_addressed` Addressed to the other side's solicitor on the file | Enquiries go only to the solicitor acting on the other side, at the address on the case. | hold | client-comms.ts sendEnquiries (no email: it throws) |
| `right_side_wording` Right-side wording | A seller told about "your purchase", or a remortgage told about exchange, reads as a letter meant for someone else (outbound.md §16; before this, only tests checked it). | hold | comms send path |
| `enq_references` Our reference (and theirs, when we have it) | Their reply must find our file. | hold | comms send path |
| `enq_their_reference` The other side's reference | Their reply must find their file too. | manual | not held: the case does not record the other side's reference yet |
| `details_match` Every detail matches the file | A title number, postcode, party name or headline figure that is not the one on the file is the error a client or the other side acts on: HM Land Registry rejects it, money goes to the wrong figure, a letter reaches the wrong person. | hold | comms/client-comms.ts (every send), signing.ts |
| `no_confidential` No confidential client information | Our client's finances, gifts, source of funds, ID and AML checks, health and reasons are theirs (SRA Code 6.3); the other side, the agent and the lender hear progress only (counterparty-status.ts). A report to the lender may say where the money comes from, gifts included: the Handbook requires it. | hold | comms send path (other side, agent, lender) |
| `no_markers` No draft or internal markers | A [NOT ON FILE] marker, a citation number or an internal key tells the reader the document is a draft or exposes our system; it must never leave the firm. | hold | the send path (hold) |

### Client letters, updates, chasers, requests and acknowledgements (`client_message`)

| Rule | What it checks | Enforce | Where |
|---|---|---|---|
| `message_guard` The message guard (nothing missing, no leftovers, no £0, no unread document quoted) | The last line of defence between a bad reading or a missing value and someone's inbox (templates.ts messageProblem). | hold | comms/templates.ts messageProblem, run before every send |
| `client_address` Sent to a client address on the file | A client message goes only to the client email addresses (or opted-in WhatsApp number) recorded on the case. | hold | client-comms.ts deliver (no channel: it throws) |
| `right_side_wording` Right-side wording | A seller told about "your purchase", or a remortgage told about exchange, reads as a letter meant for someone else (outbound.md §16; before this, only tests checked it). | hold | comms send path |
| `no_raw_dates` No raw ISO dates | A recipient reads "Monday 30 November 2026", never 2026-11-30 (outbound.md §17.3). | hold | comms send path |
| `date_promise` No date the file does not support | A date in words a person or the AI wrote must be one the case holds (a target, the completion date, a chase date, a date on a document): a promised date nobody agreed is the complaint later. | hold | comms send path (edited or AI-written messages; the templates' own dates come from the case) |
| `link_owed` Any link or form the client still owes is in it | A chase that does not put the form back in front of them makes them search for an old email (chase-content.ts). | hold | comms send path (client chases) |
| `death_stop` Nothing to a client who has died | After a death, letters go to the personal representatives by a person, never automatically (outbound.md §0.7 found chases, acknowledgements and the signing pack escaped the stop). | hold | comms send path (every client send); the engine also stops status updates and the report |
| `away_stop` Nothing asked of a client who is away | A chase or a request to a client who told us they are away only annoys them; it waits until they are back. | hold | comms send path (client chases and requests) |
| `details_match` Every detail matches the file | A title number, postcode, party name or headline figure that is not the one on the file is the error a client or the other side acts on: HM Land Registry rejects it, money goes to the wrong figure, a letter reaches the wrong person. | hold | comms/client-comms.ts (every send), signing.ts |
| `no_markers` No draft or internal markers | A [NOT ON FILE] marker, a citation number or an internal key tells the reader the document is a draft or exposes our system; it must never leave the firm. | hold | the send path (hold) |

### Updates and notices to the agent, the lender and the other side (`counterparty_message`)

| Rule | What it checks | Enforce | Where |
|---|---|---|---|
| `message_guard` The message guard (nothing missing, no leftovers, no £0, no unread document quoted) | The last line of defence between a bad reading or a missing value and someone's inbox (templates.ts messageProblem). | hold | comms/templates.ts messageProblem, run before every send |
| `no_confidential` No confidential client information | Our client's finances, gifts, source of funds, ID and AML checks, health and reasons are theirs (SRA Code 6.3); the other side, the agent and the lender hear progress only (counterparty-status.ts). A report to the lender may say where the money comes from, gifts included: the Handbook requires it. | hold | comms send path (other side, agent, lender) |
| `no_tipping_off` No tipping off on an AML or fraud stop | Telling anyone a file stopped for money laundering or suspected fraud is an offence (POCA 2002 s.333A); after such a stop nothing says why. | hold | comms send path; withdrawal notices are never drafted for these reasons (counterparty-status.ts) |
| `chain_only_with_consent` The client's chain only with their consent | Our client's own sale or purchase is theirs to share (shareChain); without it the other side hears nothing about it. | hold | comms send path (other side, agent) |
| `right_side_wording` Right-side wording | A seller told about "your purchase", or a remortgage told about exchange, reads as a letter meant for someone else (outbound.md §16; before this, only tests checked it). | hold | comms send path |
| `no_raw_dates` No raw ISO dates | A recipient reads "Monday 30 November 2026", never 2026-11-30 (outbound.md §17.3). | hold | comms send path |
| `details_match` Every detail matches the file | A title number, postcode, party name or headline figure that is not the one on the file is the error a client or the other side acts on: HM Land Registry rejects it, money goes to the wrong figure, a letter reaches the wrong person. | hold | comms/client-comms.ts (every send), signing.ts |
| `no_markers` No draft or internal markers | A [NOT ON FILE] marker, a citation number or an internal key tells the reader the document is a draft or exposes our system; it must never leave the firm. | hold | the send path (hold) |

### Signing pack (`signing_pack`)

| Rule | What it checks | Enforce | Where |
|---|---|---|---|
| `message_guard` The message guard (nothing missing, no leftovers, no £0, no unread document quoted) | The last line of defence between a bad reading or a missing value and someone's inbox (templates.ts messageProblem). | hold | comms/templates.ts messageProblem, run before every send |
| `sp_files` Each deed's file is on the case | A letter asking the client to sign a deed that is not attached cannot be acted on. | hold | signing.ts (a missing file throws) |
| `sp_borrowers` The mortgage deed's borrowers are the clients | The offer and the deed must be in the names of everyone buying; a missing borrower is a deed the lender rejects. | hold | signing.ts |
| `sp_contract_title_agree` The contract's title number and price agree with the official copies and the case | The TR1 is drawn from these: if they disagree the deed will be wrong. | hold | signing.ts |
| `sp_tr1_content` The TR1 names the clients, the title number and the price | The transfer itself must match the official copies and the contract. | manual | not read: the engine does not read the TR1 before it goes |
| `sp_dot_shares` The declaration of trust shares are the basis the clients chose | The deed must record what each owner told us. | manual | not read: the engine does not read the declaration of trust (the basis chosen is on the case, co-owners.ts) |
| `sp_witness` Witness and dating instructions present | A deed witnessed by a relative or dated by the client is invalid or has to be re-signed. | hold | signing.ts |
| `death_stop` Nothing to a client who has died | After a death, letters go to the personal representatives by a person, never automatically (outbound.md §0.7 found chases, acknowledgements and the signing pack escaped the stop). | hold | comms send path (every client send); the engine also stops status updates and the report |
| `details_match` Every detail matches the file | A title number, postcode, party name or headline figure that is not the one on the file is the error a client or the other side acts on: HM Land Registry rejects it, money goes to the wrong figure, a letter reaches the wrong person. | hold | comms/client-comms.ts (every send), signing.ts |

### Certificate of title (`certificate_of_title`)

| Rule | What it checks | Enforce | Where |
|---|---|---|---|
| `cot_lender` Only on a case with a lender, sent by a person, after a resolved offer, once | The certificate is a solicitor's certificate (Lenders' Handbook Part 1 s.10). | hold | machine.ts certificate_of_title_sent |
| `cot_unqualified` Unqualified: deed held, fresh K16, live OS1, insurance, the balance in, nothing open with the lender | The advance is released against it. | hold | machine.ts certificateOfTitleUnmet |
| `cot_deadline` Sent five working days before completion | Lenders need it in time to release the advance. | warn | due.ts (raised 3 days ahead) |
| `cot_completion_date` The certificate's completion date is the contract's | The lender sends the money for that day. | hold | machine.ts (the recorded date defaults to the exchange completion date) |

### SDLT return (`sdlt_return`)

| Rule | What it checks | Enforce | Where |
|---|---|---|---|
| `sdlt_after_completion` Only after completion, on a buyer or owner case, once, and not when recorded as not required | The return is the buyer's. | hold | machine.ts sdlt_submitted |
| `sdlt_amount` The amount filed is the computed estimate | A different figure is the client's money short or over (tax.md H3). | warn | machine.ts sdlt_submitted (a difference of £1 or more raises an issue) |
| `sdlt_deadline` Filed within 14 days (30 in Wales) | Late filing is a penalty. | warn | due.ts / timers |

### AP1 (registration) (`ap1`)

| Rule | What it checks | Enforce | Where |
|---|---|---|---|
| `ap1_sdlt_first` Only after the SDLT return is filed or recorded as not required | HM Land Registry needs the SDLT5 with a transfer. | hold | machine.ts ap1_submitted |
| `ap1_priority` Lodged within the priority period | Anything registered after the OS1 expired ranks ahead of the buyer. | warn | machine.ts ap1_submitted (raises a critical issue when late) |
| `ap1_requisitions` Not confirmed while a requisition is unanswered | Registration is not complete until every requisition is answered. | hold | machine.ts ap1_confirmed |
| `ap1_applicants` The applicants are the buyers and the title number is the official copies' | A wrong applicant or title number is a requisition or a rejection. | manual | not checked: the engine does not draft or read the AP1 |

### Notice to complete (`notice_to_complete`)

| Rule | What it checks | Enforce | Where |
|---|---|---|---|
| `ntc_after_missed` Only after exchange and a missed completion date | A notice to complete follows a failure to complete. | hold | service.ts draftNoticeToComplete |
| `ntc_details` Property, contract date and completion date as on the file | A notice with the wrong details may be invalid. | warn | drafted from the case |
| `ntc_service` Signed, dated and served as the contract allows | The notice runs from valid service. | manual | a person signs and serves it |

### Memorandum of exchange (`memorandum_of_exchange`)

| Rule | What it checks | Enforce | Where |
|---|---|---|---|
| `memo_on_exchange` Filed on exchange with the formula, the time and who exchanged | The memorandum is the record of the contract being made (exchange.md 5.1). | hold | service.ts on contracts_exchanged |
| `memo_details` Price, deposit and completion date as agreed | The memorandum must record the terms exchanged on. | warn | drafted from the case |


**Not covered by the rules yet:** WhatsApp auto-answers and `botOnlyReply`, held WhatsApp releases, `ClientQaService` replies (FAQ-only, with their own validator), access-code emails, workflow EMAIL nodes and Outlook automation replies (§0.1). Doc Packs `fillTemplate` AI blocks keep the draft check (§10), which already strikes any title number or postcode not on the file.

