# UI rules

## Where

- **Tasks list is the workplace.** Everything to do is there, grouped by case, with its action on the row. Opening the case is never required to finish a task. It refreshes itself every 30 seconds while on screen and on returning to the tab, never while a task is open. **The row clicked stays where it is**: opening Preview or Review pushes down what is under it, closing pulls it back, other open tasks stay open, the order holds while one is open, and nothing inside a panel scrolls the page (`scroll-within.ts`, `focusQuietly`). A button keeps its place and its size when its panel opens. **Buttons act at once**: no countdown, no read gate, no "are you sure" on anything that can be undone ([undo.md](undo.md)). Highlights in documents are Excel yellow (#FFFF00).
- **Case view is for troubleshooting and overview**: flowchart, documents, timeline. No commands in flowchart lanes; the case's Tasks tab mirrors the Tasks list (same components: `WorkPanel dueAction`, `IssuesPanel`, `DecisionPanel`) plus adding work (Add Note, Raise Enquiry, Raise Issue) — never a step that exists only there.
- **The flowchart documents the flow**: every automatic step shows its marker (email, document, sign-off, gate); each section's status chip sits top right.

## How

- **Buttons show their work** (`BusyButton`, `UploadButton`, `Spin`): spinner + "Saving…" while running, green tick + "Saved/Sent/Uploaded" when it worked, back to normal with the reason shown when it did not. A tick only when the step is actually done (an upload read as the wrong thing does not tick).
- **Outcome in words** next to the thing: "Read as the register", "Filed on the case, but it reads as a contract, not official copies".
- **Record forms** (`completion.ts`, `form-prep.ts`, `CompletionSheet.tsx`). A step recorded by hand opens filled in: every value the case or its document already gives, the document beside the form, and the facts it is checked against as rows, what does not match first. The person corrects by exception and presses one button that names the step.
  - A paper that comes back signed or issued (a contract, a deed, an SDLT5, an insurance schedule, a new register) is read once, handwriting included, and the reading stays with the document (`paper-reading.ts`). A reading fills the form; it never records the step. No key, or a scan that cannot be read: the form is blank there and says Not Read.
  - Signatories are one tick per person by name, never a typed list. A deed has a witness's name and address. A tick asks only what the case and the scan cannot show.
  - Labels are short nouns in Title Case. A term of art is explained by what it does ("Each Side Holds Its Own Signed Contract (Formula B)").
  - The new register has two answers: Register Correct, or Register Incorrect, which raises the issue with the mismatches written in.
  - Authorising a payment shows an instruction: payee, verified account, amount, reference and deadline. CONVEYi moves no money; the payment is sent from the bank and recorded as the next step.
- **A record form fits the kind of case** (`contractFor` in `completion.ts`). One list, written for a purchase, is tailored by side and by deed job, and the screen, the filled-in values and the machine's check all read the tailored one: a sale records money received and no deposit route, a remortgage has no keys, a deed names the form being lodged (FR1, RX1, DJP). Nobody is asked to tick what does not happen on their case.
- **Every document a step asks for can be uploaded in the form that records it**, and is filed as the kind that step accepts (`WorkPanel.tsx`, `CompletionSheet.tsx`). A reference with a fixed shape (a UTRN) says what is wrong with it.
- **Delete is red text**, never an X (an X reads as close/collapse).
- **Proper terminology**: "unsuccessful", not "did not go"; the reason in plain words under it.
- **Loading says Loading…**, never "No templates"/"No emails".
- **Title Case** on buttons, headers, labels, chips, dropdown options ("Ready To Exchange", "On Track").
- **Show Me Around** sits in the header bar on every page: a coach-mark tour of the sidebar that opens each page as it shows it, one line each, and returns where it started. Items a person does not have are skipped. After Tasks it works one task: a row, its button, the task opened in place, then its case and the case header's Raise Issue, Something Happened and Take Over, and the case's own Tasks tab (`data-tour` marks; a step whose target never appears is skipped).
- **Edge cases live in the case page's header, not the Tasks list.** Beside the health chip (and on each case's header on the Tasks list): a warning triangle (Raise Issue) and a hand (Take Over Manually; amber in manual mode, where it resumes automation). Raise Issue is the one place to record anything: a concertina of sections (Client, Death Or Capacity, Money Laundering, The Property, The Deal, Completion, ISA, This Case Is Also) that fold open one at a time, each listing only what can happen on this case now; picking one opens its small form under it, and Record says what it added to Tasks. Another Problem On The File, last, opens the full issue form (every kind, a price change, a moved completion date). A search box over all of it finds an entry by any word in its label, title or meaning, and by the words people use for it (`lib/raise-words.ts`). There is no separate Something Happened button.
- **Undo vs Mark Incomplete** on a done step in the case view.
  - **Undo** is for a step marked done by hand in error: the case is rebuilt as if it had never been marked (only in the stage it was done in).
  - **Mark Incomplete** is for a step that was done but no longer holds (the offer expired, a price change voided the signed papers, a search went stale): outstanding again from now, with the reason, history kept. The mortgage reopens as a withdrawn offer.
  - Both ask why.
- **Dropdowns** (globals.css): one chevron 12px in from the right edge, sized to their content unless a width is set.
- **No fluff text**: no subtitles, no explanatory sub-lines; the title and the control carry it.
- **Icons ≥16px, no glyphs** (use `app/shared/icons`).
- **An email is a conversation**: its source pane shows the thread as chat bubbles (ours right, theirs left, attachments as chips, quoted history recovered); clicking one opens the usual From / To / Cc / Date / Subject view (`EmailThread.tsx`, `email-thread.ts`).
- **A send that carries a form or a document is previewed before it goes** (`SendPreview.tsx`, `engine/send-preview.ts`, `GET /matters/:id/send-preview`). Its row button is Preview (in place of Approve or the step's own send button): it opens on the row the covering message (to, channel, subject, body, as the send writes it) beside each form or document that goes: the proof-of-funds form as the client sees it (the real page, read-only, `/conveyi/form-preview/pof`), a file on the case in the document viewer, the client's copy of a report or completion statement as words. Send (the step's own label) does the task; Close Preview folds it. The preview is the review: a row with Preview never also has Review, on the Tasks list or the case's Tasks tab. A proposal's Decline, and Edit where its words can be changed, sit beside Send in the preview, with anything worth knowing first (the ID check costs the firm a fee). On the case's Tasks tab the same preview opens over the page. A thing on someone else's site (the ID provider's check) is named, not shown.
- **A row is a case and a step** (`TaskList.tsx rowOf`): step names repeat across cases, so anything kept per row (done, error, open, deleted) is keyed by both.
- **Send is refused at once when it cannot go** (`comms/can-send.ts`): no address, or no mailbox connected. The row gives its buttons back with the reason; it never says Sent and fails afterwards. One that fails later reads Not Sent on Activity and comes back as a task.
- **Nothing moves under the pointer** (`steady.ts`, `useSteadyList.tsx`). A task just done or sent stays in its row, says so (Sent, Done, with Undo while it can be undone) and keeps its place; a long preview closes to that one line. It is never removed while they are looking at the list: it goes when they change the sort, search or page, or press Refresh. Work that arrives meanwhile waits behind Show New Tasks, which lets it in without removing anything. Waiting, a case's own steps and its issues do the same. One still asked for two minutes after it was marked done was not done, and is a task again in its place. Nothing above or below a click is reordered.
- **No dead preview:** where a letter the firm has not set up is missing, the preview offers **Use Standard Letter** (admins) and Send stays off until it exists.
- **Checked at realistic widths** (1280–1400 desktop, narrow panel) on `/dev/harness` before shipping.

- **Filed email shows as Pending until it is read** (`TaskList.tsx usePending`, `/api/v1/mail/pending`, migration 131). An email someone files is read in the background; until that is done it is a Processing row under its case (or in a Pending box below Waiting, above Deleted, when the case has no tasks listed). When it makes a task the list reloads and the task is there; when it needs nothing the row says No Action Required for three seconds and goes. The list asks only while something is processing.

## Client portal

`/portal/<token>` (migration 121, `lib/server/client-portal.ts`, `engine/client-portal.ts`).

**Access:**
- One link per case.
- It opens with the same emailed six-digit code as a secure file link, and the browser then stays in for 7 days.
- The link goes at the foot of every message to the client (`withPortal`, above a short sign-off).
- On the case page, **Client Portal** has Copy Link and Reset Link. Reset revokes the old link at once.
- The page shows how often the client has opened the portal and how many files they have uploaded.

**The firm's, not ours:** the page carries the firm's logo (or its name) and colour (Firm > Client Portal Colour, migration 136), the tab reads "<property> · <firm>" with the logo as its icon, and the code email comes in the firm's name. Text in the firm's colour is darkened until it reads on white; text on it is black or white, whichever reads. A firm can have its own address (Firm > Client Portal Address, migration 137, `lib/server/portal-domain.ts`): it types `portal.theirfirm.co.uk`, we add it to the hosting project through Vercel's API, and the page shows the exact DNS record to add. Once Vercel reports it verified and pointed, every new portal, file and proof-of-funds link goes out on it; links already sent keep working on ours. That address serves only the client's pages and their calls (`lib/client-host.ts`, enforced in `middleware.ts`), and a link opens only on its own firm's address. No analytics or tag manager loads on a client's link (`/portal`, `/f`, `/pof`: `SiteAnalytics.tsx`), so its secret never reaches a third party.

**What the client sees** (phone first, plain words):
- **One section at a time:** tabs on a wide screen, a menu button on a phone, For You first. The section is in the address (`#progress`). A section with nothing in it is not offered (History before anything is sent; For You on a closed case).
- **For You:** each thing waiting on them, when it was asked for, and the way to do it:
  - the ID check link;
  - the proof-of-funds form;
  - an upload for property forms, mortgage offer, survey, signed papers or insurance;
  - **Call Us** for any money. Bank details are never shown, with the "we never change bank details by email" warning.
- **Progress:** the parts of the work side by side, because they run at the same time and take very different lengths of time; never a step-by-step bar.
  - A bar with one segment per part, coloured Done, With You, In Progress or Not Started, with the count of each. Each segment names its part and who has it, and opens its row.
  - A row per part (`PortalProgress`), opening to: what it is, how long it usually takes (`ABOUT` in `engine/client-portal.ts`), who has it now ("With your lender", "With you", "With us"), since when, and when we expect it back.
  - "Expected" is the request date plus the long end of usual. It is never given for what is waiting on the client, nor for a part with no fair duration of its own (the contract, completion).
  - Past its usual time, a part says "Taking longer than usual" and how many times we have chased, and gives no date.
  - The key dates (exchange, completion) below.
- **Documents:** what we have sent them by secure link, and what they have given us. Only listed files can be downloaded.
- **History:** every message we sent the client (email or WhatsApp), newest first, each opening to the message as they got it, less the portal line (`portalHistory`). Never what went to anyone else.
- **Help:** organised by the workflow's macro stages (`engine/client-faq.ts`). These are the flowchart's sections: Instruction, Investigation, Enquiries, Contract & Exchange, Completion, Registration. A remortgage or transfer has Instruction, Investigation, Completion and Registration.
  - Owners' work is explained as what it is: a remortgage, a transfer and a deed each have their own words, and nobody is told about a mortgage or lender the case does not have (`work`, `owesMortgage`, `newLoan` on the view).
  - **Each stage answers, for the client's side:** "What happens at {stage}?", "How long does {stage} take?", and the one or two questions clients ask then (the deposit at Contract & Exchange, the keys or moving out at Completion).
  - **Current stage first, marked Now:** it adds "What do I need to do?", answered from the case. Its How Long uses the case's own dates.
  - **The rest:** the other stages, in order, behind Other Stages, then General (paying safely, cost, documents, security, contact details, concerns). Search covers everything.
  - Never a question that invites worry, never advice, never an issue.
- **Still Need Help?:** Contact Us opens a message box and the conveyancer's phone and email. A message is read like an email from the client and becomes a reply task on the Tasks list. Ten a day.
- **How Are We Doing?** (Ask Clients How We Did): CSAT after exchange, NPS after completion, once each, at the top of the page. A promoter is offered the firm's review page. The client's exchange and completion messages (every kind of case) ask for it, with the link, in place of the plain portal line.

**Never shown:** an issue, a decision, a flag or an internal code. A step held by an issue reads In Progress; the conveyancer tells the client about a problem, the page does not.

**Uploads:**
- Uploads are 4 MB at most; photos are shrunk in the browser to fit. PDF, photo or Word only.
- Each upload is filed on the case and goes through ingest like any arriving file. Uploaded against a task, the file carries that task's role.
- The conveyancer is notified.

A dev preview is at `/portal/dev-preview-portal-000000` (code 123456), showing the dev harness's case.

- **Tax questions on the portal**: until the answers are on the case, a buyer's For You list starts with Tax Questions (the SDLT questions, yes or no each: including a main home sold in the last three years, a UK-resident husband, wife or civil partner, and whether the property is in Wales) and a seller's with the two CGT questions; answering records them as the client's (`record_sdlt_facts` / `record_cgt_facts`). The firm's task is to send them (Send Questions, with a preview of the message and the questions): the message links straight to them (`#tax` opens For You with the questions showing), then it is a `tax_answers` wait chased like any other, with Record Answers in place for answers given another way.
- **An email on a task can carry files and go through Outlook**: Attach adds files from the case to it; Open In Outlook approves the task and puts the email, files and all, in the fee earner's Outlook Drafts to finish and send there, and opens it. Either way the case records the email as gone, as a plain Approve does (`MailTools` in `DecisionPanel.tsx`, `comms/send-how.ts`).
