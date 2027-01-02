# Wording

Everything a person reads: task titles, labels, issue titles and details, emails, letters, AI drafts. Checked by `tests/unit/engine/wording.test.ts`.

## Task titles

A title is a fixed form: verb, object, then the subject after a colon. No articles ("the", "a", "our"), no clause, no reason.

| Work | Form | Example |
| --- | --- | --- |
| Review what arrived | `Review <document>: <subject>` | Review ID/AML result: Susan Bennett (donor) |
| Review a reply | `Review reply to enquiry: <topic>` | Review reply to enquiry: boiler service history |
| Send something | `Send <thing> to <party>` | Send property forms to client |
| Ask for something | `Request <thing> from <party>` | Request deposit from client |
| Say it arrived | `Acknowledge receipt of <thing>` | Acknowledge receipt of proof-of-funds form |
| Chase | `Chase <party>: <thing> (asked <date>, chased <n>)` | Chase client: ID/AML check (asked 1 Sept) |
| Tell someone news | `Update <party>: <news>` | Update client: contracts exchanged |
| Answer an email | `Reply to <party>: <topic>` | Reply to client: status update |
| Money out | `Authorise <payment>` | Authorise completion payment to seller's solicitor |
| Something done elsewhere | `Record <event>` | Record signed transfer (TR1) |
| An issue | `<Problem>: <specifics>` | Down-valuation: £10,000 below price |

Whether a document passed the checks does not change its title: a clear result is still "Review ID/AML result".

An issue title is a noun phrase, never a sentence: "Gift withdrawn: Susan Bennett", not "Susan Bennett's gift is withdrawn". An instruction inside an issue (a step's button) is verb and object: "Notify Lender", "Upload Agreement".

## Sentences

- State the fact, then what is needed, then by when. Half the length of the first draft.
- Say who decided or asked, and the rule that requires it, once: "Olivia has identified you as a donor towards the purchase of 9 Arthur Road. As required by the Money Laundering Regulations 2017, we need to confirm your identity."
- Never justify a request by how ordinary it is ("we ask everyone", "for every client"), and never say why an email is short, long or sent.
- No pleasantries or asides: "good news", "just", "quick", "a few", "to hand", "talk it through", "nothing is needed from you right now", "we would rather", "so you do not have to".
- Legal advice is "independent legal advice", not "your own advice".
- Plain, complete sentences. Not three clipped phrases in a row ("Explained by the client, with evidence."), and not a fragment for effect: "Client provided supporting evidence."
- Explain a legal term once where a client reads it. Do not explain a professional's own job to them.
- Fraud warnings stay, in full.
- No em dashes.

- **No sentence has a hole in it.** A message with a date or a name missing ("is set for  and we…") is held (`messageProblem`) and becomes a task.
- **A letter never says "today"** about something that may be approved tomorrow: "have been exchanged", "has completed".
- **What comes next is read from the case** (`nextStepFor`): it never waits for something already done, never says the searches are ordered and received in one email, and never gives a target date that has passed.

## Labels and buttons

- **A step says what is to be recorded**, never that it was done: Record Notice Of Claim Served, not Served Notice Of Claim.

Title Case, one to four words, verb first for a button. No first person ("I have read it"), no explanation under a heading. A field is filled from the case or the document wherever either holds the answer.
- **An error names what is missing** ("Still Needed: Price, Witness"), never "complete what is marked".
- **A tick says one thing** ("Signed Original Received"), never "this, or that"; where the case already shows it does not apply, it is not asked.
