# Waits: things someone else owes us

A wait is opened by the request that asks for the thing, chased on its SLA, escalated when overdue, and closed when the thing arrives — however it arrives.

## Rules

- **Every request opens a wait; every wait has a chase.** Key in `WAIT_KEYS`, rule in `sla.ts` (chase after/every, escalate after, recipient, template), chase text in `comms/templates.ts`.
- **A wait closes on the real thing**, not on a proxy: the contract pack closes only when the contract **and** the title are on file; signing closes when every sent deed is signed.
- **Answerable in place** from the Tasks list **Waiting** row (`WAIT_ACTIONS`):
  - a document → **Upload …** (read with the right role; the row says what it was read as, and why the wait stays if it is not what was asked for);
  - a fact → **Record …** (its completion form opens in place, with the scan where the form asks).
- **Nothing is waited for until it has been asked for.** A request not yet sent is a to-do, not a wait: it shows under To Do with its Send button, and becomes a wait when it goes.
- **The timer and Chase Now ask the same person** (`ruleForWait` in `sla.ts`): money from the client is chased from the client, an ISA bonus through the client with its own letter, the advance from the lender, and an enquiry from whoever it was put to.
- **Chase Now** from the row, with a spinner and "Sent".
- **Overdue colours the case**: theirs late → Delayed - Others; escalations surface as tasks. Critical is the transaction in jeopardy, or ours late *and* theirs past escalation (overdue, escalated): a wait merely past its chase point beside our own lateness is Delayed - Us, not Critical (`health.ts colourOf`).
- **A case taken on part-way through** was already waiting on things nobody here asked for: the row says "Outstanding when taken on", not "Asked", until we chase it (`waitFromBefore`).
- **Our terms** (`client_terms`): opened when the terms go to the client, chased like any other, closed when they agree in the portal or a person records it (**Already Agreed**).
- **Completion questions** (`completion_information`): opened on exchange, closed by replies that undertake to pay off every charge and confirm the signed TR1 is held. **Dated TR1** (`transfer_deed`): opened by completion.
- Client expectations (mortgage, survey) are timer-opened waits: we check in rather than let them drift.

- **A report made in a lender's own portal is chased there** (`lender_chase:<issue>`): no email can go, so every five working days while the report's issue is open a task says what was reported, when, and where to ask again. Recording the chase restarts the five days; recording the lender's answer ends it.

## Adding one

Add the key, SLA rule, chase template, `WAIT_LABEL`/`WAIT_SIGNAL` labels, the opening event, the closing event(s), `WAIT_ACTIONS` entry, and the simulator's answer in `no-stall.test.ts` (it fails on an unanswered wait key).
