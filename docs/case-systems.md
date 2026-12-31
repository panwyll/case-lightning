# Clio and Actionstep

Clio and Actionstep are practice management systems used across every area of law. For a firm that keeps its
conveyancing in one of them, CONVEYi connects the same way it connects InTouch. The firm's matters come across with
their contacts and documents, CONVEYi reasons about them, and what it records can be written back to the matter so the
firm's file stays complete.

Both connect through the firm's own sign-in. An admin clicks **Connect Clio** (or **Connect Actionstep**) under Tools,
signs in there and allows CONVEYi in. Nothing is typed or pasted.

## What comes across

| From the case system | Becomes |
| --- | --- |
| An open or pending matter in a conveyancing practice area | A case, enrolled at once. One the firm has had for more than two days is placed from its files before anything is sent. |
| The matter's client and related contacts | The case's contacts, each in the role the firm gave it ("Seller's Solicitor" is the other side's solicitor, "Lender" the lender). |
| Each document on the matter | A file on the case, with its bytes kept here, read the way an email attachment is read. |
| A matter closed there | A task on the case: record the completion, or abandon the case if it fell through. A closed matter does not say which, so nothing is recorded on its word. |

**Only conveyancing comes across.** Clio calls the kind of work a matter is its *practice area*; Actionstep calls it the
*action type*. On first connecting, CONVEYi ticks the ones whose names read as conveyancing (residential conveyancing,
property, real estate, remortgage). The admin checks the list and saves it. From then on only matters in the ticked
areas come across. With none ticked, each area is read by its name, and a matter with no area by its description.
Probate, family and other work is never read.

**The same case is never made twice.** A matter that is already here (found in the mailbox, or opened before the system
was connected) is linked to it, by the same rules as InTouch (`case-match.ts`): the firm's reference on both, or the same
property and client.

**The property address** is read from the matter's description when it has a postcode in it ("Purchase of 14 Oak Street,
Leeds LS6 2AB"). Without one, the case takes the description as its address until a person corrects it.

## What goes back

Each is off until an admin turns it on, under Tools then Clio (or Actionstep):

| Switch | What it does |
| --- | --- |
| Case Notes | A note on the matter for each step CONVEYi records: searches ordered, chases, client updates, enquiries, issues, exchange, completion. |
| Emails | Each email CONVEYi sent on the case, filed on the matter. Clio files it as an email communication; Actionstep has no email record the API writes, so it is a file note with the whole text. |
| Decision Tasks | A decision waiting for a person here becomes a task on the matter for the fee earner, with the link to decide it. Once decided here, the task is completed there. Ticking the task there decides nothing. |
| Documents | Letters and files CONVEYi produces or receives go onto the matter. Never drafts, internal working papers or raw bank data. |
| New Cases | A case a person opens in CONVEYi is opened there too, in the first practice area ticked, with the client as its contact and the fee earner as responsible. |

Nothing is written for a case in shadow mode, and nothing is written twice: every record sent is keyed in `pms_applied`.
A document CONVEYi puts on the matter is stamped with its id there, so the next sync never brings it back.

## How it runs

```
admin: Connect ──► the system's sign-in ──► /api/v1/integrations/pms/<system>/callback ──► tokens kept, encrypted
                                                                                      └──► first read of the matters
cron every 15 minutes: /api/v1/cron/pms-sync ──► matters changed since the last run ──► cases, contacts
                                             └──► new documents on every open case ──► read
                                             └──► write-back (what the firm has turned on)
the engine records something on a mirrored case ──► write-back at once (the cron catches up anything missed)
```

Neither system's webhooks are used. Both filter matters by when they changed, so a 15-minute poll is enough, and it
cannot miss an event. **Sync Now** on the settings page runs one at once.

**Many firms.** One app registration serves every firm, and each firm's sign-in is its own row in `pms_connection`. The
limit is the system's: Clio allows about 50 requests a minute for each connection at peak. So a case's files are listed
in full once, and after that Clio is asked for the documents changed anywhere in the firm: a quiet sync is a few
requests however many cases there are. (Actionstep has no such list yet, so each case is asked.) A sync of one firm has
two minutes. Out of time or over the limit, it keeps its place and the next run carries on, so a large firm's first read
is spread over several runs. The cron takes five firms at a time, the longest-waiting first, and a firm is never synced
twice at once.

The code is shared. Only each vendor's client and mapping differ:

| | |
| --- | --- |
| `lib/server/integrations/pms/` | Types, the OAuth layer (`http.ts`: refresh, Retry-After, retries), the sync, write-back, the Postgres stores, creating cases, the system registry |
| `lib/server/integrations/clio/` | Clio's paths and fields (`endpoints.ts`), its JSON read (`mapping.ts`), the client, the stand-in |
| `lib/server/integrations/actionstep/` | The same for Actionstep |
| `app/api/v1/integrations/pms/[system]/` | connect, callback, status, settings, sync, disconnect |
| `app/conveyi/(app)/integrations/PmsSettings.tsx` | The settings page for both |
| `db/migrations/154_case_systems.sql` | `pms_connection`, `pms_applied`, `pms_system`/`pms_matter_id` on matter, `pms_document_id` on document, `pms_contact_id` on matter_contact; Clio and Actionstep added as systems of record to migration 079's contact guard |

## Setup

1. Run migrations 154 and 155.
2. Register CONVEYi as an app with each system and set its keys on the deployment (`APP_ENCRYPTION_KEY` must be set too):
   - **Clio** (developers.clio.com, the EU region for UK firms): `CLIO_CLIENT_ID`, `CLIO_CLIENT_SECRET`, optionally
     `CLIO_REGION` (default `eu`). Redirect URI `<APP_URL>/api/v1/integrations/pms/clio/callback`. In the app's settings,
     allow read and write on matters, contacts, documents, notes, communications, tasks, practice areas and users.
   - **Actionstep** (apply as an integrator, then a sandbox): `ACTIONSTEP_CLIENT_ID`, `ACTIONSTEP_CLIENT_SECRET`,
     optionally `ACTIONSTEP_SCOPES` (space-separated, once the reference confirms the names). Redirect URI
     `<APP_URL>/api/v1/integrations/pms/actionstep/callback`.
3. The cron is in `vercel.json` (`/api/v1/cron/pms-sync`, every 15 minutes, `CRON_SECRET`).

A system with no app registered is not offered in production. On the local demo and the hosted dev server it is served
by its stand-in (`clio/mock.ts`, `actionstep/mock.ts`): Connect allows it at once and brings across a few sample
matters (two conveyancing, one probate that stays behind), so the flow can be shown without a vendor account.

## What is assumed, and where to fix it

Clio's paths, fields and request bodies were checked against its published OpenAPI spec on 30 December 2026, but not yet
against a live account. Actionstep was built from its documented conventions without access to its reference. Each
vendor-specific assumption is in its `endpoints.ts` or `mapping.ts`, and its stand-in serves exactly that. Confirm with
sandbox access:

| | Clio | Actionstep |
| --- | --- | --- |
| Sign-in | `/oauth/authorize`, `/oauth/token` on the region host; 30-day tokens | go.actionstep.com; the token's `api_endpoint` is the firm's own address; scope names |
| Lists | `fields`, `order=id(asc)`, `limit` (200), `updated_since`, `meta.paging.next` | `page`/`pageSize`, `include`, `linked`, `meta.paging.<resource>.nextPage`; the filter `modifiedTimestamp_gt` |
| Parties | the matter's `client`, then `relationships` | `actionparticipants` with `participant` and `participantType` |
| Documents | list by `matter_id`; `/documents/{id}/download.json`; upload in three steps (create, PUT to `put_url`, PATCH `fully_uploaded`) | `actiondocuments` by `action`; download by the document's `file`; upload as a file (`rest/files`) then an `actiondocument` |
| Notes, emails | `notes`; `communications` (EmailCommunication), falling back to a note | `filenotes` for both |
| Tasks | `tasks` with an `assignee` (required); `status: complete` | `tasks` with `links.assignee`; `status: Complete` |
| New case | a Person contact, then a matter with `practice_area` and `responsible_attorney` | a participant, an action with `actionType` and `assignedTo`, the client joined as Client |

When a real answer differs, change the path or the field in that one file, run `tests/unit/integrations/clio.test.ts`
(or `actionstep.test.ts`) and `pms-sync.test.ts`, then try it against the sandbox.
