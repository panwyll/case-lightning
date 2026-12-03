-- Where a firm keeps its cases (InTouch, LEAP, another system, or only email), asked when it signs up. A firm with a
-- case system connects it first; its mailbox is then matched to those cases instead of creating them.
alter table tenant add column if not exists case_system text;

-- A case found in the mailbox that is already in the firm's case system: its emails are filed to that case.
alter table onboarding_case add column if not exists matched_matter_id uuid references matter(id) on delete set null;

comment on column tenant.case_system is 'intouch | leap | other | none: where the firm keeps its cases.';
comment on column onboarding_case.matched_matter_id is 'The existing case (usually from the case system) this mailbox case is, when sure.';

-- Where "file the last two weeks by hand" has got to in each mailbox (mail/queue.ts sweepHistory).
alter table email_queue_sweep add column if not exists history_until timestamptz;
