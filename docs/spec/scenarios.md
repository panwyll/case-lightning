# Scenarios: what else can happen on a case

The ordinary course of a case is the machine (`machine.ts`). Everything that can happen beside it is listed once, in one of these:

| Where | What |
|---|---|
| `case-scenarios.ts` | The register: each scenario with who it applies to, when, what it means and the steps that deal with it |
| `deed-jobs.ts` | Work with no sale: lease extensions, staircasing, assents, first registration, declarations of trust, and work with nothing to register at all: independent advice, a tax refund, acting for a landlord on a lease claim, right to manage (case type `deed_registration`) |
| `shapes.ts` | What a case is from the start: new build, auction, shared ownership, a company buyer |
| `people.ts`, `findings.ts`, `playbook.ts` and the deal, property and completion events in `machine.ts` | Older events with effects of their own (a death, a price change, a failed completion) |

## Rules

1. **A scenario is its steps.** An entry with nothing to do in it is not built. Every entry has a way to close it, and letters only to people the case has.
2. **Offered only where it can happen.** `scenarioProblem` decides; the form and the command ask the same function. Nothing that holds exchange is offered on a case that has none, or after it has exchanged.
3. **Raised without being asked where the case shows it.** `scenarioShown` in `machine.ts`: who else lives there on a remortgage, joint owners raising money, the clocks that start at completion (Companies House 21 days, Capital Gains Tax 60 days, the landlord's notice), a new build's certificates and registration, a developer's plot being finished, and a new charge to register after staircasing. Once each, never on a case being placed.
4. **Found by any word.** The Raise Issue form has a search box over every section.
5. **A new buyer is a new other side.** `replace_buyer` clears what was the old buyer's (enquiries, approval, deposit, dates, the pack as sent), keeps what is the client's, and stops the old solicitor being the other side on the case before anything else is sent.
6. **A closed file can be opened again** (`reopen_case`), with a reason; nothing it did is undone.
7. **The legal text is not advice we can stand behind unread.** Each `detail` is written from general knowledge or a source named in it. A conveyancer at the firm signs it off before it is relied on.

## Adding one

Add the entry to `case-scenarios.ts` (or the job to `deed-jobs.ts`) and nowhere else. `tests/unit/engine/case-scenarios.test.ts` then records it on every case it claims, checks its outcomes, commands and letters, and the stall detector drives every deed job to a closed file.

## Deed and registration cases

Identity → title and the document agreed → signed and completed → lodged. A job with no `form` changes nothing on the register, so it ends at completion and its final bill (`profileFor`); one with `noTitle` has no title to read. The job decides: whether there is a deed to sign, whether the client pays (then: statement, money in, verified bank details, paid, recorded), whether a lender must consent, whether £40,000 or more makes a tax return due, and which form is lodged. Nothing goes to be signed until the job's own task says the document is agreed.
