# WhatsApp

The firm-facing setup guide is `whatsapp-setup.md`. Each firm connects its own WhatsApp Business number on Meta's Cloud API (Tools → WhatsApp,
`lib/server/comms/whatsapp-firm.ts`, migration 146). Clients hear from the firm, and the firm owns
the conversations. `WHATSAPP_*` in the environment is only a fallback for a deployment serving one firm.

## Connect WhatsApp (Meta's popup: the usual way)

CONVEYi is a Meta Tech Provider; a firm connects in a couple of minutes without a developer account (Embedded Signup,
`connectEmbedded` in `whatsapp-firm.ts`). The number is still the firm's and messages still go under the firm's name.

1. The admin clicks **Connect WhatsApp** on Tools → WhatsApp. Meta's popup opens (the Facebook JS SDK, `FB.login` with
   our configuration): they sign in to Facebook, choose or create the firm's business account and WhatsApp account,
   and add and verify the number.
2. Meta hands back a one-off code (good for five minutes) and the number's IDs. The server exchanges the code for a
   business token scoped to that firm (`GET /oauth/access_token` with our app ID and secret) and keeps it encrypted
   before anything else.
3. Our app is subscribed to the firm's WhatsApp account (`POST /<WABA_ID>/subscribed_apps`) with an override callback:
   the firm's own webhook address (`?firm=<tenant>`) and its verify token, so deliveries arrive exactly as for a firm on
   its own app. They are signed with CONVEYi's app secret (`WHATSAPP_APP_SECRET`), read live.
4. The number is registered (`POST /<PHONE_NUMBER_ID>/register`) with a six-digit two-step PIN we set and keep. A
   number that already has a PIN is refused: the connection waits as **Registering The Number** with Meta's words and
   a PIN field; **Register Number** tries again without redoing the popup. Meta allows 10 registrations per number in
   72 hours.
5. The firm adds a payment method in WhatsApp Manager (Meta bills it for template messages). Templates are submitted
   from the page as before.

On a demo server the button runs against the stand-in (`dev-whatsapp.ts`): no popup, the same server steps.

**What CONVEYi needs set up in Meta (once):** the CONVEYi app accepted as a Tech Provider; business verification, app
review and advanced access for `whatsapp_business_management` and `whatsapp_business_messaging` (until then only the
app's own admins, developers and testers can use the popup, and onboarding is limited to 10 new accounts a week; 200
after verification); the app **Live** (Meta does not send some webhooks to an app in development mode); Facebook Login
for Business → Configurations: a configuration with the **WhatsApp Embedded Signup** login variation (its ID is
`WHATSAPP_SIGNUP_CONFIG_ID`); Facebook Login for Business → Settings: Client OAuth login, Web OAuth login, Enforce
HTTPS, Embedded Browser OAuth Login, Login with the JavaScript SDK on, and the app's domain in Allowed domains and
Valid OAuth redirect URIs; the app subscribed to the `account_update` webhook. Environment: `WHATSAPP_APP_ID`,
`WHATSAPP_SIGNUP_CONFIG_ID` and `WHATSAPP_APP_SECRET`; without all three the page offers only the manual way below.

## Connecting with the firm's own Meta app (Use Your Own Meta App, about 15 minutes)

1. Meta for Developers: an app of type Business, linked to the firm's Meta business account, with WhatsApp added.
2. WhatsApp → API Setup: add the number and verify it. It cannot also be on the ordinary WhatsApp app.
3. Business Settings → System Users: a system user with the app and the WhatsApp account, and a token with
   `whatsapp_business_messaging` and `whatsapp_business_management` that never expires.
4. Paste the Phone Number ID, WhatsApp Business Account ID, token and App Secret on Tools → WhatsApp. Connect asks
   Meta for the number with that token before saving anything. Credentials are stored encrypted.
5. WhatsApp → Configuration: the webhook URL and verify token the page shows (per firm), subscribed to `messages`.
   Every delivery is checked against the firm's app secret (X-Hub-Signature-256) before it is read.
6. Submit the templates from the page: the client update (`conveyi_case_update`), the staff alert (`conveyi_staff_alert`)
   and the summary (`conveyi_summary_ready`), all utility, en_GB. Meta usually approves within a day.

## Sending, within Meta's rules (`client-comms.ts deliver`)

WhatsApp carries a short version of each message (`chat-version.ts`): the subject in bold, the opening point, every
link (a form, the portal), any warning about bank details, and "The full details are in your email". No greeting or
signature. The email always goes too; a client with no email address gets the whole message on WhatsApp.

Meta lets a business write freely only within 24 hours of the person's last message to it.

| Situation | What goes |
| --- | --- |
| The client wrote on WhatsApp in the last 24 hours | The message on WhatsApp, as written, opted in or not: it is a reply where they wrote. |
| Opted in, outside the 24 hours, template approved | The template ("Hello Ann, we have an update on your purchase of 12 High Street. Reply to this message and we will send it to you here."), the message held (`whatsapp_pending`) and sent the moment they reply, and email carries it meanwhile. With no email on file, the template and the held message are the delivery. |
| Opted in, outside the 24 hours, no approved template | Email only. |
| Not opted in, not written to us | Email only. |

Send Again on a WhatsApp message outside the 24 hours is refused with the reason. A message held more than seven days
is not sent on a late reply: the email has carried it. Meta's delivery reports are kept: a failure shows on the
message's record in Meta's words.

## Answered at once (`client-answers.ts`)

A client who writes on WhatsApp with one plain question gets the answer straight back (only when it arrived from the
exact number of a client on that case, the only case it is on; never a message a person filed by hand), from what their portal already
shows them, in fixed words (no model writes it). The message and the answer are kept on the case's timeline
(`WHATSAPP_ANSWERED`) and in its message history. No task: a person had nothing to do.

| They ask | They get |
| --- | --- |
| Where things are ("any update?") | The stage, what is done, who has each part in hand, what is waiting on them |
| How long ("when will we exchange?") | How long each part in hand usually takes, and when we expect it back where that can fairly be said. Typical times, never a promised date (once exchanged, the completion date, which is fixed) |
| What is waiting on them | Their portal's To Do, with the link |
| A file | What we have sent them, on their portal's Documents. Nothing sent yet: a person decides |
| Their portal ("send me the portal link", "how do I log in") | The link, and what it shows |
| Chasing ("have you chased the searches?", "when will you chase them?") | Who we are waiting on for what, when the next chaser goes, and how many have gone |

The number is an automatic line about the case, and says so: every answer ends by saying it is an automatic reply and
what it can do, and never invites questions for the lawyer. Everything else is filed to the case and read as below, and
the client is told what the line is for and to email their fee earner for anything else (`botOnlyReply`; not for a
plain "thanks"); nothing says a person will answer on WhatsApp. That is anything asking for advice or what something means for them,
whether to do something, about a document their lawyer wrote, money, a problem, a complaint, bank details, a long
message, or two questions at once. Where things are and how long also go to a person whenever the case has an issue
holding it, a payment hold, or reads Critical (`clientStatusAnswer`): a cheerful automatic summary would be wrong then.

## Receiving (`receiveInbound`, `fileInbound`)

Each message is kept once (Meta retries), the client's 24 hours are noted, and anything held for them goes.

- From a number on exactly one open case: filed there. Words are read as an email is (lines: bank details, a complaint,
  a problem raise what they would by email). From the client's own number (the automatic line, told to email anything
  else): no reply is drafted and only what needs doing comes to a person (`noReply`). From anyone else on the case, or
  filed by hand: a reply is drafted for a person to approve, which goes back on WhatsApp. A photo or document is filed and read like any file that arrives,
  and the fee earner is told.
- From a number on no case, or on several: it waits under **From Numbers On No Case** on the WhatsApp page, to be
  filed to a case (then read as above) or set aside. Nothing is answered unasked.

- A voice note is filed on the case to listen to, transcribed (Groq Whisper, `ai.ts transcribeAudio`) and read as
  the message. One that cannot be transcribed still comes to a person, who is asked to listen to it.

## The client's agreement

Meta asks a business to have a person's agreement before it writes to them first. A client turns updates on from their
portal (Help → Updates On WhatsApp): their mobile, and a box they tick agreeing to updates about the case from the firm.
That is kept on the case's timeline with the date and the number (`WHATSAPP_CONSENT`), and they can turn it off the
same way. A fee earner can also record it on the case's contacts when the client agrees by phone or email.

Meta is answered at once and the filing runs after, so a slow read never makes Meta send it again. A message whose
filing failed stays on the waiting list rather than being lost.

## The firm's people (`staff-whatsapp.ts`, migration 147)

Each person turns these on for themselves: Firm → My WhatsApp (their mobile, and what they want). Nothing is sent to a
number until its owner proves it by sending `CONFIRM <code>` from that phone to the firm's number. A number on any of
the firm's open cases, or already another person's, is refused, so nothing meant for staff can reach a client. A person
whose access is removed gets nothing; the summary goes only to admins (checked when saved and when sent).

- **Urgent alerts** on their own cases, once each: a case turning Critical (which takes in a payment hold on changed
  bank details), an issue raised as critical (a possible fraud escalated from the Email page), and an issue holding
  exchange or completion raised within five working days of that date. Sent from the engine's follow-on work.
- **Choosing what to hear** (migration 152): urgent alerts are Critical Only (Critical cases, serious issues, dates at
  risk) or Critical, Blocked And Delayed (each reason a case turns Blocked or Delayed, once); for My Cases, My Cases
  And People I Choose (a manager picks the people whose cases they hear about), or Every Case In The Firm (admins).
  Never about a case the person cannot open.
- **The firm summary** (admins): live cases by band, the most at risk, completions and new instructions, at 8am on
  working days or on Mondays (cron `whatsapp-summaries`).

- **Drafts to approve** (`staff-approvals.ts`, migration 151): each standard draft on their cases, as it is proposed, on
  their phone: the case, who it goes to, the subject and the words (cut to Meta's 1024 characters, with the link to
  read it all), and three buttons: **Send**, **Don't Send**, **Later**. A tap acts as that person, with the same checks
  as the Tasks list (they can open the case; an assistant only what an assistant may send; the firm is entitled), and
  is audited as decided on WhatsApp. Don't Send rejects it with the reason "Not sent: decided on WhatsApp", so a case
  that still needs it gets Send It. Later leaves it on their Tasks. Only what the Tasks list approves from the row
  (`quickApprovable`): an enquiry or survey advice a model wrote, a report or anything reading a document opens to
  review instead. Buttons only go inside Meta's 24 hours: outside, the alert template once a day ("a draft is waiting
  for you to approve"), and every draft held since goes with its buttons when they reply.

- **Asking** (`staff-answers.ts`): management (admins) ask about the firm: today's summary, workload by person
  ("workload", "how is Sarah doing": live cases, tasks waiting, how many at risk), what is at risk, what completes in the
  next two weeks and how many completed lately. Anyone else asks about their own cases ("my cases"). Fixed words from
  the caseload queue (what Case View and Analytics show): no model, never a colleague's cases to a non-admin, nothing
  about a case beyond its reference, street, band and headline. Anything else gets what the line can answer; a plain
  "thanks", or a reply that only fetched what was held for them, gets nothing.

Inside Meta's 24 hours the words go as they are. Outside, an alert goes as the alert template (its words fit in it),
and the summary as "your summary is ready", held and sent when they reply. A reply from a person's number releases what
was held and is never filed or listed as client correspondence.

## Costs

Setting up is free. Meta charges per update template delivered (utility pricing); replies within 24 hours of the
client's message are free.
