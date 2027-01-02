# Undo and the two-minute hold

**Nothing asks "are you sure" and nothing counts down on a button.** A decision or a command acts on the click. What makes that safe is what happens next: messages wait two minutes, and the action can be taken back.

## The hold (`comms/outbound-hold.ts`, migration 158)

- Every email and WhatsApp message the engine sends goes through `comms/adapters.ts`, which queues it for 2 minutes (`OUTBOUND_HOLD_SECONDS`, 0 sends at once). The case moves on at once; only the message waits. Its record reads `HELD`, then `SENT` with the provider's own reference, `FAILED: …`, or `UNDONE`.
- **Never held**: a one-time code, a file's password, an answer to a client in a live WhatsApp conversation, sign-in and team emails, and drafts left in Outlook. They are sent inside `sendNow`, or do not use the adapters.
- Released by the minute cron (`/api/v1/cron/held-sends`) and by anyone reading the Activity list or the sidebar counts. Each row is claimed before it is sent (`for update skip locked`), so it goes once. One still `sending` after 10 minutes is a failure, never a second send.
- A held message that cannot go makes the same Resend task as any failed send.
- A new outward port must go through `holdOutgoing`, or say in this file why not.

## Undo (`engine/person-action.ts`, `engine/undo.ts`, `lib/server/activity.ts`)

- A route where a person acts wraps its engine call in `personAction`. Every event appended and message held during it, deferred work included, belongs to that action.
- Undo cancels the held messages and appends `action_undone {eventIds}`. The log stays append-only. The case is rebuilt without those events, so it is exactly as it was before the action (`undo.test.ts`). The timeline keeps them, marked Undone.
- **Allowed** while its messages are all still held, or for an hour when it sent nothing, and only for the latest action on the case.
- **Never**: a bank details check, a payment authorisation, a search, ID check or signing pack already with an outside provider, opening a case, anything already written to the firm's case system, or an action that changed a linked case.
- The server decides all of this. The button shows only when it would work.

## Activity (`app/conveyi/(app)/activity/page.tsx`)

A page in the left navigation, with a count of what has not gone yet: what was done, on which case (reference, property, client), by whom and when, newest first, with Sends In 1:32 and Undo. It filters by kind, by person, by case and by words, and the filters are in the address. A row opens to what was sent and links to its case. It never appears as a tab on the right.
