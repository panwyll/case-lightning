-- The Clio and Actionstep sync at scale (lib/server/integrations/pms/sync.ts): where a firm's sync has got to, so a run
-- that is out of time carries on at the next one instead of starting again, and one run at a time for each firm.
alter table pms_connection add column if not exists matters_cursor text;             -- the next page of matters to read; null: none under way
alter table pms_connection add column if not exists matters_cursor_from timestamptz; -- when that read of the matters began
alter table pms_connection add column if not exists documents_since timestamptz;     -- watermark for the firm-wide read of changed documents
alter table pms_connection add column if not exists syncing_until timestamptz;       -- a sync is running, and no other starts, until then
