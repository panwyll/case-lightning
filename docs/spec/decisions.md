# Decisions: reviews, proposals, escalations

A decision is a person's call on something the engine read or wants to do. It is a task.

## Rules

- **Read first**: a decision on someone else's document needs the source opened (and engaged with) before it can be resolved. Proposals and held clears are the engine's own text.
- **Every option leads somewhere** (`rules.ts OPTIONS_FOR`):
  - approve → the step proceeds;
  - request further → an enquiry/query goes and a wait opens; the answer comes back as a new decision;
    on an ID check it is **Ask Client For More Information**: the email to the client is written in place (drafted,
    then edited) and sent, and the check waits on the client again (`askClientOnDecision`);
  - refer to client / indemnity → recorded, the step proceeds on that basis;
  - reject (a proposal) → not sent; if the case still needs it, **Send It** ([triggers.md](triggers.md)); reject (a report) → **Draft Again**;
  - escalate → see below.
- **Anything but approve needs a reason**, stored on the event.
- **Approving a review with warnings needs an answer to each one**: every flagged line on the checklist gets a few words on why it is fine, and Approve stays locked until each has one. The server refuses an approval with a warning unanswered (`warnings.ts`, `decisions/[eventId]/resolve`), and the answers are stored in the decision's note. Asking for more, escalating or rejecting needs no per-warning answer. Proposals and notes have no warnings. A warning is never just ticked.
- **A report on title never waits on an out-of-date file**: if an enquiry is raised or answered, a search comes back or the title is read again while a report is waiting for approval, the engine withdraws that draft (`report_on_title_rejected` by the system, saying what changed). The report goes back to not started, not to a Draft Again task, and is written again from the whole file once title, searches and enquiries are resolved. A report a person rejected is still theirs to redraft.
- **The client gets the client copy**: on a report on title, or a proposal that sends the completion statement, the reviewer reads the marked-up draft and edits the **Client Copy** (markers stripped, gaps kept, `client-copy.ts`); what is approved is what is sent and filed. A gap left in holds the send with a task naming it.
- **A timer's escalation opens the work that answers it** (`escalation.ts`), never Approve, Refer and Escalate. A late wait opens its form with Chase Now; an issue nobody has moved is that issue's own row, marked late; a date opens the step that meets it, the letter to send, or new target dates beside what is outstanding. Its title says who is late with what. It is settled by itself the moment the work is done. Only a person's own escalation asks a senior for an answer.
- **Escalating names a person** who can open the case (`/matters/:id/escalate-to`); the machine refuses without one or to oneself. It leaves the handler's list and lands on theirs. Their answer settles the original in its own terms (a report approved/returned, a proposal sent/not, a held clear applied). Timer escalations go to the case handler.
- **A possible PEP is a point on the ID review, not an issue of its own.** The reviewer weighs it: approving (with the
  warning answered, e.g. a namesake with another date of birth) says it is not them; escalating raises the PEP issue
  (enhanced due diligence, source of wealth and funds, the senior approval MLR 2017 reg 35 asks for, closer monitoring).
  A sanctions match is still raised at once: a hard stop.
- **A point a reading raises is a warning on that document's review, not a task of its own** (`issueInHand`): the
  register's entries on the title review, the contract's terms on the contract review, a search's entries on the search
  review. Approving the review, each warning answered, closes the points with those answers; a TA6 point is in hand while
  its enquiry is drafted or with the seller's solicitor, and the approved reply closes it. The generic issue form is for a
  point that outlives all of that.
- **Every decision cites its source** (a document, a page).
- **Quick approve** only for standard sends; anything that reads a document or an AI draft opens to review. The same
  set can be approved from WhatsApp (Send / Don't Send / Later, `staff-approvals.ts`), as the person, with the Tasks
  list's checks; Don't Send is a reject with the reason "Not sent: decided on WhatsApp".
- **A wrong fact is not accepted.** A contract with another title number, price or buyer offers Ask Seller's Solicitor or Corrected with how (`settled` in `review-sheet.ts`), never Accept, and the engine refuses to approve it without that (`refuseMismatch`). While an enquiry on it is open it is not offered for approval. The same label rule covers a seller who is not the owner, an illegible lease and a sanctions match.

## Adding a kind

Its options in `OPTIONS_FOR`, its events in `resolveEvents` for each option, its origin handling when escalated, and a run of the stall detector (it takes every alternative).
