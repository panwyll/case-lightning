/**
 * The pill on every task: a fixed list, each name with the kind of work it is. The colour follows the kind of work and never
 * who it is for (the title says that), so a letter to a solicitor and a letter to the client look the same, and a document
 * needing a conveyancer's judgement never looks like an acknowledgement. A new task takes a name from here or adds one here.
 */
export type PillGroup =
  | 'review'    // Reading, judging, drafting: a conveyancer's own work
  | 'problem'   // Something wrong, or late, that someone has to sort out
  | 'step'      // The formal acts: exchange, completion, the return, the application
  | 'money'     // Money out, and the bank details it goes to
  | 'send'      // Asking, or sending, for the first time
  | 'chase'     // Asking again
  | 'email'     // An email that came in, to answer
  | 'record'    // Something that happened, to put on the case
  | 'courtesy'; // Nobody's judgement needed: thanks, updates, waiting

export const PILLS = {
  'Document Sign-Off': 'review', 'Draft Document': 'review', 'Raise Enquiries': 'review', 'Reply To Enquiries': 'review', 'Answer Requisition': 'review', 'Client Advice': 'review',
  'Resolve Issue': 'problem', Escalation: 'problem', Deadline: 'problem', 'Unsuccessful Send': 'problem', 'Unlock File': 'problem',
  'Exchange Contracts': 'step', 'Confirm Completion': 'step', 'File Return': 'step', 'Submit Application': 'step',
  'Authorise Payment': 'money', 'Return Money': 'money', 'Verify Details': 'money',
  'Client Request': 'send', 'Solicitor Request': 'send', 'Lender Request': 'send', 'Broker Request': 'send', 'Agent Request': 'send', 'Third Party Request': 'send', 'Request Funds': 'send',
  'Send Client Documents': 'send', 'Send Solicitor Documents': 'send', 'Send Lender Documents': 'send', 'Send Third Party Documents': 'send',
  'Client Letter': 'send', 'Solicitor Letter': 'send', 'Lender Letter': 'send', 'Broker Letter': 'send', 'Agent Letter': 'send', 'Third Party Letter': 'send',
  'Search Order': 'send', 'Run Search': 'send',
  'Client Chaser': 'chase', 'Solicitor Chaser': 'chase', 'Lender Chaser': 'chase', 'Broker Chaser': 'chase', 'Agent Chaser': 'chase', 'Third Party Chaser': 'chase',
  'Client Email': 'email', 'Solicitor Email': 'email', 'Lender Email': 'email', 'Broker Email': 'email', 'Agent Email': 'email', 'Colleague Email': 'email', 'Sent Email': 'email', 'Unknown Sender Email': 'email',
  'Record Receipt': 'record', 'Record Outcome': 'record', 'Upload Documents': 'record', 'Apply Note': 'record', 'Destroy Records': 'record', 'Close File': 'record', 'Close Case': 'record',
  'Client Acknowledgement': 'courtesy', 'Solicitor Acknowledgement': 'courtesy', 'Lender Acknowledgement': 'courtesy', 'Broker Acknowledgement': 'courtesy', 'Agent Acknowledgement': 'courtesy', 'Third Party Acknowledgement': 'courtesy',
  'Client Update': 'courtesy', 'Solicitor Update': 'courtesy', 'Lender Update': 'courtesy', 'Broker Update': 'courtesy', 'Agent Update': 'courtesy', 'Third Party Update': 'courtesy', 'No Reply Needed': 'courtesy',
  'With The MLRO': 'courtesy', 'With A Partner': 'courtesy', 'With The COLP': 'courtesy', 'On Hold': 'courtesy', 'Linked Sale': 'courtesy', 'Linked Purchase': 'courtesy',
} as const satisfies Record<string, PillGroup>;
export type Pill = keyof typeof PILLS;
/** Who a task is with, as a pill says it. */
export type PillParty = 'Client' | 'Solicitor' | 'Lender' | 'Broker' | 'Agent' | 'Third Party';

export const isPill = (name: string | null | undefined): name is Pill => !!name && Object.prototype.hasOwnProperty.call(PILLS, name);
export const pillGroup = (name: string | null | undefined): PillGroup => (isPill(name) ? PILLS[name] : 'record');

/** One colour a kind of work, used wherever a pill is drawn. */
export const PILL_CSS = `
.pill{display:inline-block;flex:none;white-space:nowrap;font-size:10.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;border-radius:999px;padding:2px 8px;margin-right:8px;vertical-align:1px;color:#475569;background:#f1f5f9}
.pill.review{color:#fff;background:#5A27E0}
.pill.problem{color:#b91c1c;background:#fee2e2}
.pill.step{color:#fff;background:#0f172a}
.pill.money{color:#166534;background:#dcfce7}
.pill.send{color:#1d4ed8;background:#dbeafe}
.pill.chase{color:#92400e;background:#fef3c7}
.pill.email{color:#9d174d;background:#fce7f3}
.pill.record{color:#115e59;background:#ccfbf1}
.pill.courtesy{color:#64748b;background:#f1f5f9}
`;
