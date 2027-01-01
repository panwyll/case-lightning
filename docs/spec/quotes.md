# Quotes

Work asked about before there is a case (`lib/quotes.ts`, `lib/server/quotes.ts`, migration 155).

- **Priced from the firm's own fee scale** (Firm, Fees). Costs start from the last quote of that kind. With no scale the fee is typed: nothing is made up.
- **Always itemised**: our fees, costs we pay, VAT on the lines that carry it, the total, and the Stamp Duty or LTT estimate apart from it.
- **Checked against the firm's cases** as it is typed: the same person on the other side, or the same property, is shown in red before anything is sent. A returning client is shown in amber.
- **Sent from the person's own mailbox**, previewed as it will read. Only a send that went marks it sent. Open for 30 days.
- **Followed up from the Tasks page**: after three working days, again after five more, then when it runs out. These are counted in the Tasks badge. Nothing is sent by itself.
- **Every quote ends**: Accepted: New Case opens the new case form filled in and keeps the link; Not Going Ahead records why.
- Tests: `tests/unit/engine/quotes.test.ts`.
