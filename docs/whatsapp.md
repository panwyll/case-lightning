# WhatsApp

Each firm connects its own WhatsApp Business number on Meta's Cloud API (Tools → WhatsApp,
`lib/server/comms/whatsapp-firm.ts`, migration 146). Clients hear from the firm, and the firm owns
the conversations. `WHATSAPP_*` in the environment is only a fallback for a deployment serving one firm.

## Connecting (the firm's admin, about 15 minutes)

1. Meta for Developers: an app of type Business, linked to the firm's Meta business account, with WhatsApp added.
2. WhatsApp → API Setup: add the number and verify it. It cannot also be on the ordinary WhatsApp app.
3. Business Settings → System Users: a system user with the app and the WhatsApp account, and a token with
   `whatsapp_business_messaging` and `whatsapp_business_management` that never expires.
4. Paste the Phone Number ID, WhatsApp Business Account ID, token and App Secret on Tools → WhatsApp. Connect asks
   Meta for the number with that token before saving anything. Credentials are stored encrypted.
5. WhatsApp → Configuration: the webhook URL and verify token the page shows (per firm), subscribed to `messages`.
   Every delivery is checked against the firm's app secret (X-Hub-Signature-256) before it is read.
6. Submit the update template from the page (`conveyi_case_update`, utility, en_GB). Meta usually approves within a day.

## Sending, within Meta's rules (`client-comms.ts deliver`)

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

## Receiving (`receiveInbound`, `fileInbound`)

Each message is kept once (Meta retries), the client's 24 hours are noted, and anything held for them goes.

- From a number on exactly one open case: filed there. Words are read as an email is (lines, and a reply drafted for
  a person to approve, which goes back on WhatsApp). A photo or document is filed and read like any file that arrives,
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

## Costs

Setting up is free. Meta charges per update template delivered (utility pricing); replies within 24 hours of the
client's message are free.
