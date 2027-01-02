# Tasks

A task is something **we** must do, on the person's Tasks list, doable in place.

## Sources (and only these)

| Source | Code | Row button |
|---|---|---|
| Decision (a review, a proposal to send, an escalation) | `surfacedDecisions` → `work.ts decisionTask` | Approve (standard sends) / Review (reads first) |
| Due step (ours, by the case's state) | `due.ts dueSteps` | The step's own action: `STEP_ACTION_LABEL` / `STEP_UPLOADS` |
| Issue of ours (or anyone's, once overdue) | `work.ts` issues loop | Resolve (opens the outcome form) / Try Again / Enter Password |
| Something held back that the case still needs | `due.ts resend:<proposal>` | Send It |
| Deadline we owe | `work.ts` escalate bucket | Review (the case's own to-do in place) |

Waits are not tasks: they are listed under **Waiting** and chase themselves ([waits.md](waits.md)).

## Rules

- **Title is the action**: "Send the client the ID check", "Upload Official Copies", "Approve the contract for signature". No "Proposal:", no "Decide:".
- **The pill is the kind of work; the title is the exact action.** Every pill name is on the fixed list in `lib/pills.ts` (nothing is built from a kind's key or a case's words; no-stall fails on a name that is not there), and its colour is the kind of work's, never the recipient's:
  - **Review** (purple, solid): reading, judging or drafting. Document Sign-Off (every document, including one that came back clear), Raise Enquiries, Reply To Enquiries, Answer Requisition, Draft Document, Client Advice.
  - **Problem** (red): Resolve Issue, Escalation, Deadline, Unsuccessful Send, Unlock File. A dot gives an issue's severity.
  - **Step** (black, solid): Exchange Contracts, Confirm Completion, File Return, Submit Application.
  - **Money** (green): Authorise Payment, Return Money, Verify Details.
  - **Send** (blue): <Client | Solicitor | Lender | Agent | Third Party> Request or Letter, Send <who> Documents, Request Funds, Search Order, Run Search.
  - **Chase** (amber): <who> Chaser. **Email** (pink): <who> Email. **Record** (teal): Record Receipt, Record Outcome, Upload Documents, Close File.
  - **Courtesy** (grey): <who> Acknowledgement, <who> Update, No Reply Needed, On Hold, With The MLRO, Linked Sale.
- **The title is the summary**: written once per kind, it says what to do, to whom and where it stands, because the row opens onto the message itself. Chases carry their history ("Chase the client for their ID (asked 1 Sept, chased once)", `proposal-words.ts chaseTitle`). Reviews start with the verb and count the points ("Review the CON29 search result: 1 point"; a lease is "Review the lease", not official copies). Enquiries are named as the other side knows them ("enquiry E1", "our enquiry on the CON29 search"), never by key (`ISS-10-E1`, `CON29-F1`). Dates read as dates, never ISO; amounts drop `.00` (`poundsShort`). The stall test fails on keys, raw dates, ids, broken capitals ("iD") and titles nested in titles.
- **An opened proposal's brief** (`proposal-words.ts proposalBrief`, the decision view's header): what the message does in one or two sentences, with the facts that matter (who by name, the amount, when we first asked and how often we have chased, what prompted it). It never repeats the message, which sits beneath it.
- **Waiting and Deleted never show finished or abandoned cases** (they would grow for ever).
- **Offered only when doable**: a due step's condition includes the stage and blockers the machine checks for its command.
- **Every due key has an action** in `WorkPanel dueAction` and a label in `STEP_ACTION_LABEL` (or an upload in `STEP_UPLOADS`). A key without one falls back to "Open Case", which is a bug.
- **Due date**: set where one exists (a deadline we owe, an issue's resolve-by). Overdue shows red on the row and colours the case.
- **Belongs to one person**: the case handler, or whoever it was escalated to. The badge counts the person's own.
- **One click when there is nothing to fill in**: a step with no form (Send Form, Send, Draft Again, Record Lodged — `directStep`) acts on the row; only steps with a form expand, and they open straight onto it. Never a button that reveals the same button. A send that carries a form or a document (the proof-of-funds form, the report on title, a held-back signing pack or ID check) is the exception: its row says Preview and opens what goes, with Send under it ([ui.md](ui.md)).
- **Deletable, restorable**: a red **Delete** (text, never an X that reads as collapse) takes it off the list and counts; **Deleted** restores it. If that leaves a live case with no task, issue or wait on anyone, the deleted steps it still needs come back marked **Deleted, Still Needed**, without a Delete button (`lib/deleted-tasks.ts`, used by the list, the case, the badge and the caseload).
- **Unsuccessful sends say why and fix in place**: "Chase to the seller's solicitor unsuccessful"; no address → the row takes the email and **Save And Send** (saved to the case's contacts under the role).
- **Recorded**: every task's appearance, departure and who cleared it goes to `task_record` ([analytics](../analytics.md)); a new source of tasks is recorded by the same path because it goes through `matterWork`.
- **Done means one line, not gone**: the row says what was done and stays ([ui.md](ui.md), Nothing moves).
- **A send is offered only when what it carries exists.** A signing pack waits for its deeds (the lender's mortgage deed is `lender_instructions`, our declaration is `trust_deed`), and one proposed earlier is taken back if a deed is missing. Every send is also refused if its own preview says it cannot go (`assertSendReady`), so the row and the preview cannot disagree.
- **A step that says Send sends** (`letters.ts`, `LetterForm.tsx`, `service.ts sendLetter`): the signed contract after exchange, approval of the draft TR1, the undertaking and completion information, the dated TR1 on completion, replies to the buyer's enquiries, the certificate of title where the lender takes email, and the notice of transfer. The letter is drafted from the case, finished by a person, and recorded only when it goes. One sent some other way is recorded beside it (Already Sent). Bank details are never in the letter.
- **Searches and official copies are ordered from the step** (docs/land-registry.md): through InfoTrack first, HM Land Registry direct where the firm has no InfoTrack, recorded by hand with neither.
- **Papers are drawn up from the case** (`case-papers.ts`, `case-papers-facts.ts`, `PaperForm.tsx`): the sale contract (`draft_contract`, before the pack goes), the SDLT return (`sdlt`), the application to register (`ap1`) and the final bill (`final_bill`). The form opens filled in from the case; a person checks it, completes what the case cannot know and prepares the paper, which is filed on the case. A correction stands when the paper is prepared again, unless the case's own answer has moved since. CONVEYi prepares the return and the application; it does not file them with HMRC or HM Land Registry, so filing stays a step of its own (**Record Filed**, **Record Lodged**), with the reference. The client's National Insurance number and date of birth come from their portal, encrypted, and are never in an email or on the log.
- **The firm is on the lender's panel** (`lender_panel`): checked at the start of every purchase or remortgage with a lender, because nothing else on the case matters if it is not. The panel number is kept in the lender directory for the next case. Not on the panel raises an issue.
- **A search is two tasks**: order it (the details to enter, where it was ordered, the reference), then record its result (the result read, the form filled in). `bankruptcy_search` then `bankruptcy_search_result`; `priority_search` then `priority_search_result`.
- **A contract with points open is not offered for approval.** It comes back when the seller's solicitor has sent an amended contract or answered them; if its title number, price or a party still differs from the case, the task says so and approving needs a note of how it was settled (`contract-terms.ts`).
- **Figures are worked out, not asked for**: the completion statement is finished line by line with a running balance (`send_completion_statement`), the registry fee suggested from the scale (`land-registry-fee.ts`).
- **A search is two steps**: order it (where it was made), then record its result. The bankruptcy search (K16) comes up 15 working days before the agreed completion date and the priority search (OS1) 20, so neither lapses first; one that would run out before completion is asked for again. A remortgage has no agreed date, so both come up with the other checks.
- **Tenants in common always have a declaration of trust** (`trust-deed.ts`): drafted from their contributions, checked against the price and mortgage, filed, signed, and reported to the lender. A changed price asks for it again until it is signed.

- **Money tasks carry their subject in the key** (`refund:RF-1`, `funds_cleared:REC-12`, `shortfall_request:<pennies>`): the label is the kind's (`stepActionLabel`). Refunds stay on the list after a file stops or completes, and the file cannot close until each is recorded sent.

- **Charges have their own tasks** (charges.ts): `charge_statement:<id>` (the figure, before exchange), `charge_redeemed:<id>` (after completion), the discharge as a wait under the charge's id; on a sale `undertaking` (after exchange: the reply to the buyer's TA13 where anything is charged), `completion_information_reply` (after exchange, a sale with nothing charged: our TA13 replies, how the completion money reaches us, keys and vacant possession) and `undertaking_discharge` (once every charge is off); on a purchase `completion_information` (the seller's TA13).

## After the case ends

- **A case stays on the list until nothing is left to do on it** (`ending.ts finishedAt`, the `finished_at` column), not until registration or the day it was abandoned. After registration: the register checked, the final bill, money returned, the file closed.
- **An abandoned case asks for its bill first** (`abortive_bill`: Record Bill, or No Bill), then the refunds. The bill comes out of the client's own refund, never a lender's or an ISA manager's. Cases abandoned before January 2027 are not asked.
- **Records come back when their date passes** (`destroy_records:cdd`, `destroy_records:file`): Record Destroyed, or Keep Longer with a reason and a date. CONVEYi records it; it never deletes the file.
- **Client money that sits** (`held_money`): six months in, on a case not yet exchanged, the list asks why it is still held and when to look again (SRA Accounts Rules 2.5).
- **Our terms** (`client_terms`): every new case asks for the client care letter to go out, waits for the client to agree it in their portal, and chases. It never holds the case. Cases placed mid-flight are not asked.

## Adding one

A new due step needs: the condition in `due.ts` (gated like the machine), `dueAction` + label, the simulator's command in `no-stall.test.ts`. The stall detector fails until all three exist.
