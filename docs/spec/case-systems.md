# Case Systems (InTouch, Clio, Actionstep, LEAP)

A firm works in its case system and in CONVEYi on the same matter. Work done in either shows in both. Code: `lib/server/engine/case-system-steps.ts` (the steps), `lib/server/integrations/task-map.ts` (the firm's mapping), `lib/server/integrations/task-ticks.ts` (both directions), `lib/server/engine/papers.ts` (the later papers).

## Steps

One list of steps, each with the events that mean it is done, the Tasks rows and reviews it is, and the waits it ends. Every row `due.ts` can add belongs to a step or to `NOT_IN_CASE_SYSTEMS`, by test: a new Tasks row cannot be added without deciding where it maps.

## Task Mapping

The firm's own tasks, read once its cases are all across, from 25 recent cases with every kind of transaction among them, each given one step or No Step. Several tasks can mean one step. Nothing is used in either direction until an admin approves it. A task new since then shows as New Task.

## Ticked There

Read once each, every 15 minutes and on a webhook:

| What was ticked | What happens here |
|---|---|
| Something ordered there (searches, K16, OS1) | Recorded as ordered there. It is not ordered again, and its result is the next step |
| A step on the Tasks list | Its row says Ticked In InTouch with the task and date, and opens the form that records it |
| A request (Send Client Care Letter, Request Redemption Statement) | The drafted request here says Ticked In InTouch, so it is not sent twice. Never read as the thing being back |
| Something the case waits for | The chase stops. A task asks for the paper to be filed or the step recorded |
| An act of the firm's own with no row yet | A line a person approves |
| Anything else, mapped or not | On the case's activity |
| While the case is being placed | The checklist step is preselected for the person confirming |

A tick never records a check, a signature, money or a date as done. Unticked there, it is taken off here.

## Done Here

The firm's task or tasks for the step are ticked there (when Task Completions is on). One task for all the searches or enquiries waits for the last of them; a task for one search waits for that one. A task CONVEYi ticked is never read back as the firm's.

## Papers

What InfoTrack puts in the matter's folder, and what comes by email or upload, is handled the same way. A K16, an OS1, an SDLT5, a signed contract or deed, a redemption statement, completion information, a discharge, an insurance schedule, signed terms, a lender's consent or the new register is named from its file name, or by the reader. It is filed under its type, the order behind a search result is recorded if nobody had, and its step is on the Tasks list with the form filled in from it. A person records the step.

## By System

- InTouch, Clio, Actionstep: both directions, as above.
- LEAP: papers are read from its folders. Its own task list is not read or ticked: LEAP's task endpoints are not public and have not been confirmed.
