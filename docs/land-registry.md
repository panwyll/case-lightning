# Land Registry orders

Priority searches (OS1), bankruptcy searches (K16) and official copies are ordered from the case, filled in from it. The result is filed on the case and its step comes up to check and record. A search is never recorded as clear without a person.

## Who takes the order

1. **InfoTrack**, where the firm has connected it. This is the default: most firms order everything there.
2. **HM Land Registry direct**, where the firm has no InfoTrack but has connected its own Business Gateway sign-in (Tools, HM Land Registry).
3. **Neither connected:** the step records an order placed elsewhere (InfoTrack is first on the list), and its result.

A firm whose practice system (LEAP, InTouch) orders through InfoTrack records the order as placed in the case management system.

## The order

- `hmlr-orders.ts` stores the order before it is sent, with its own message ID. One of a kind is open on a case at a time (migration 159), so two clicks never pay twice.
- Refused outright: nothing is recorded as ordered, and the reason is shown.
- No answer from Land Registry: asked again under the same message ID, which Land Registry treats as the same order. No answer from InfoTrack: the person is told to look in InfoTrack before ordering again, as InfoTrack gives the order its number.
- Not finished at once: collected every ten minutes (`/api/v1/cron/registry-results`), and as soon as InfoTrack's webhook says it is done. Land Registry's hours are 6.30am to 11pm.
- Nothing back after three working days: the step returns to record the result by hand.
- `search from` is the date the official copy shows the register on (`TitleFacts.copyDate`), not the edition date.

## Going direct: what CONVEYi needs

- A certificate HM Land Registry issues to the software, after CONVEYi is accepted for Business Gateway: `HMLR_CLIENT_CERT`, `HMLR_CLIENT_KEY`, `HMLR_CA_CERT`, `HMLR_CLIENT_KEY_PASSPHRASE`, and `HMLR_ENVIRONMENT` (`test`, or `live`).
- Each firm's own Business Gateway user ID and password, and its direct debit with Land Registry.
- Built from Land Registry's published schemas and samples. No call has been made to Land Registry yet, test or live: that needs the certificate.

## InfoTrack: what is still assumed

InfoTrack does not publish its API. The addresses and field names in `infotrack.ts` are ours until InfoTrack gives us its specification (docs/infotrack-integration.md).

## Not built

AP1 and its documents lodged electronically (eDRS, or InfoTrack), and SDLT filed from the case. Both are recorded once done elsewhere.
