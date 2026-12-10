# Data protection impact assessment: CONVEYi

| | |
|---|---|
| Organisation | AIFTRC LTD (Case Lightning), company no. 17313284, ICO registration ZC321194 |
| Service | CONVEYi: case automation for UK residential conveyancing firms |
| Assessed | 10 December 2026 |
| Next review | December 2027, or before any new sub-processor, new data source or new automatic action |
| Owner | Peter Anwyll, director |

Follows the ICO's DPIA template: need, description, consultation, necessity and proportionality, risks, measures,
sign-off. Firms that use CONVEYi are the controllers of their case data and carry out their own DPIA; this document is
what we give them to support it (UK GDPR Art. 28(3)(f)).

## 1. Why a DPIA

The processing meets several of the ICO's screening criteria:

- **Innovative technology.** AI models read email and documents, extract facts and draft messages.
- **Large scale, data about people who are not our customers.** Buyers, sellers, donors, attorneys and other parties
  to the transaction, none of whom chose CONVEYi.
- **Financial and identity data.** Bank statements, proof of funds, mortgage offers, ID documents, AML and sanctions results.
- **Data that may reveal special category or criminal offence information.** PEP and sanctions matches, adverse media,
  the reasons behind a gift or a sale (death, divorce, illness).
- **Monitoring of staff.** Workload, efficiency and attention timelines per fee earner (Analytics → Efficiency).
- **Matching across sources.** Email, case management system, Land Registry, searches and bank data combined on one case.

## 2. Description of the processing

### Roles

| Data | Our role | Controller |
|---|---|---|
| Case data: clients, other parties, documents, email filed to a case | Processor | The firm |
| Firm user accounts, sign-in, billing, support, our own website and demo bookings | Controller | AIFTRC LTD |
| Usage metering (token counts and cost, no content) | Controller | AIFTRC LTD |

### Whose data

Firm staff; the firm's clients (buyers, sellers, remortgagors); co-owners, gift donors, joint account holders,
attorneys, executors and company directors; the other side's solicitors, estate agents, lenders, brokers,
surveyors and search providers (business contact details).

### What data

| Category | Examples | Source |
|---|---|---|
| Identity and contact | Names, addresses, email, phone, date of birth | Email, case system, client forms |
| Identity documents | Passport and driving licence images, ID check results | Client upload, InfoTrack |
| AML | PEP, sanctions and adverse media results, source of funds and wealth | InfoTrack, client forms, open banking |
| Financial | Bank statements, proof of deposit, mortgage offers, completion statements, bank details for payment | Client, lender, open banking |
| Property | Title, searches, leases, property forms (TA6, TA10), surveys | Land Registry, other side, client |
| Communications | Email filed to a case, WhatsApp messages and voice notes, recorded calls | Mailbox, WhatsApp, upload |
| Staff | Names, work email, actions taken, time to complete work | Microsoft 365 sign-in, audit trail |

Special category data is not sought, but can appear in documents and messages (health in a reason for sale or a
power of attorney; religion or ethnicity inferred from names is never derived). Criminal offence data can appear in a
sanctions or adverse media result.

### How it flows

1. Email is read from each person's own mailbox through Microsoft Graph, using delegated permissions only (no
   application permissions, no other people's mailboxes). Only email matched to a case is copied.
2. Documents filed to a case are stored, read by an AI model (Anthropic), and their facts recorded with the page
   each came from. Passages are embedded (Voyage AI or OpenAI) for search within that case.
3. The case engine works out the next step and drafts messages. A person approves each one unless the firm's admin
   has switched a particular routine message to send automatically.
4. Clients follow their case on a portal reached by a link plus a code emailed to them, and optionally on the firm's
   own WhatsApp Business number.
5. Recorded calls and voice notes are transcribed (Groq).
6. Optional connectors: InTouch or LEAP (case system), InfoTrack (searches, ID), TrueLayer or GoCardless (open banking).

### Sub-processors

As listed on the security page and in the privacy notice: Anthropic, Groq, Voyage AI or OpenAI, Microsoft, Supabase
(London), Vercel, Stripe, Resend; and, only when a firm turns them on, Meta (WhatsApp), TrueLayer or GoCardless,
InfoTrack. The AI, embedding, transcription, email and billing providers process in the USA.

### Retention

Case data is kept while the firm's account is active. The engine's event log is append-only by design (it is the
audit trail of what was done and why). See risk R9 for what happens when a firm leaves.

## 3. Consultation

- Firms: through onboarding calls and the security page; firms' compliance officers and IT reviewers are invited to
  send questionnaires.
- Data subjects: not consulted directly. Clients are told about the processing through the firm's own client care
  letter and privacy notice, which the firm controls.
- Security: assessed against OWASP ASVS Level 1, the NCSC Cloud Security Principles, and Cyber Essentials
  (certified December 2026). No DPO is required (not a public authority; core activity is not large-scale
  monitoring or special category processing), so the director owns this assessment.

## 4. Necessity and proportionality

- **Lawful basis (the firm's).** Contract with the client and legal obligation (Money Laundering Regulations 2017 for
  ID, AML and source of funds). For staff analytics, the firm's legitimate interest in supervising its work, which the
  firm must tell its staff about.
- **Lawful basis (ours, as controller).** Contract for firm accounts and billing; legitimate interest for usage
  metering and security logging.
- **Minimisation.** Only email matched to a case is copied; the rest of the mailbox is never stored. Metering stores
  token counts, not content. Audit payloads carry ids and categories, not message bodies.
- **Purpose limitation.** Each AI request is built from one case of one firm. Customer data is not used to train
  models (Anthropic commercial terms).
- **Accuracy.** Every extracted fact carries the page it came from; drafts are checked against the recorded facts
  before they can be approved (draft check); ID photos are read but never clear an ID check on their own.
- **Human in the loop.** Exchange, completion, payments and anything AML-related always need a person. Automatic
  sending is off unless a firm's admin turns on a specific routine message.
- **Rights.** Requests from clients go to the firm as controller; we assist as processor. Deleting a case removes its
  records, identifiers, documents register and search index.
- **Transfers.** US sub-processors under the UK International Data Transfer Addendum or the UK–US data bridge, with
  a DPA in each provider's terms.

## 5. Risks

Likelihood and severity: Remote / Possible / Probable; Minimal / Significant / Severe.

| # | Risk to individuals | Likelihood | Severity | Overall |
|---|---|---|---|---|
| R1 | One firm sees another firm's case data | Remote | Severe | Medium |
| R2 | A message goes to the wrong person, or with the wrong case's details | Possible | Significant | Medium |
| R3 | AI misreads a document (wrong figure, date, bank detail) and a person relies on it | Possible | Significant | Medium |
| R4 | Payment fraud: spoofed email changes bank details | Possible | Severe | High |
| R5 | Unauthorised access through a stolen session, token or portal link | Remote | Severe | Medium |
| R6 | Personal data processed in the USA without adequate safeguards | Possible | Significant | Medium |
| R7 | Prompt injection: a document or email instructs the AI to leak data | Possible | Significant | Medium |
| R8 | Staff analytics used unfairly against a fee earner | Possible | Significant | Medium |
| R9 | Data kept after a firm leaves, or files left behind on deletion | Probable | Significant | High |
| R10 | Client confused or burdened by automated messages and the WhatsApp bot | Possible | Minimal | Low |
| R11 | Special category or criminal offence data surfaced in AI output to people who don't need it | Possible | Significant | Medium |

## 6. Measures

| # | Measures in place | Residual |
|---|---|---|
| R1 | Every record labelled with its firm; every query scoped to the signed-in person's firm; row-level security in the database; one case per AI request; same person can't act for both sides | Low |
| R2 | Every outbound message passes a guard (wrong recipient, missing facts, broken content becomes a task, never an email); matter writes need a definitive match, not a fuzzy one; the firm's own address is never used to match; approval by a person by default | Low |
| R3 | Facts cite their page; drafts checked against facts; revisions tracked by file hash; a person reviews each document decision | Low |
| R4 | A person signs off every payment; bank details verified by phone; spoofed senders flagged; bank warnings kept in every message; every step recorded | Medium (inherent to conveyancing) |
| R5 | Microsoft sign-in with the firm's own MFA; sessions at most seven days and revoked on sign-out; tokens and keys encrypted with AES-256-GCM; portal and file links need a code emailed to the client | Low |
| R6 | DPAs in providers' terms; IDTA / Addendum or data bridge; database and files in London; sub-processors published | Low |
| R7 | Email and document content passed to models as data, never instructions (system guard); no tool access to other cases; output passes the message guard | Low |
| R8 | Analytics show work patterns, not keystrokes or screen time; firms told to cover it in their staff privacy notice; no automated decision about a person's employment | Low |
| R9 | **Gap.** Case deletion cascades in the database, but there is no automated account closure: removing a firm is an operator task, and files in blob storage are not removed by the database cascade. Action A1 | Medium until A1 is done |
| R10 | The WhatsApp bot says it is automatic, answers status questions only and does not invite questions to the lawyer; clients can turn WhatsApp off from the portal | Low |
| R11 | Access limited to the firm's users; PEP and sanctions points shown only on the ID review for the person handling it; no special category data is sought or derived | Low |

## 7. Actions

| # | Action | Owner | By |
|---|---|---|---|
| A1 | Build account closure: delete the firm's rows and its blob storage files, confirm in writing, within 30 days of closure (or return the data first if asked) | Director | March 2027 |
| A2 | Confirm each sub-processor's DPA and transfer mechanism is accepted on our account, and file copies | Director | January 2027 |
| A3 | Write the record of processing activities (Art. 30) for both roles | Director | January 2027 |
| A4 | Set a retention period for closed cases (e.g. 15 years in line with SRA-regulated file retention, firm configurable) and purge after it | Director | June 2027 |
| A5 | Penetration test by an outside firm | Director | 2027 |
| A6 | Confirm Groq failover only runs with Anthropic unavailable, and keep Groq listed as a sub-processor | Director | January 2027 |

## 8. Sign-off

| | Name | Date |
|---|---|---|
| Measures approved by | | |
| Residual risks approved by | | |
| DPO advice | Not required (see §3) | |

No residual risk is high once A1 is done, so prior consultation with the ICO (Art. 36) is not required.
