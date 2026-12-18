-- When InTouch last called this firm's webhook (app/api/v1/integrations/intouch/webhook): the InTouch page ticks off
-- "Add the webhook in InTouch" once a delivery has arrived, so an admin knows the step worked.
alter table intouch_connection add column if not exists last_webhook_at timestamptz null;

-- Who each InTouch fee earner is here, where the names differ (the InTouch page, "Fee Earners Not Matched"):
-- { "<InTouch name, lower-cased, single-spaced>": "<app_user id>" }. Checked before the by-name match in the sync.
alter table intouch_connection add column if not exists fee_earner_map jsonb not null default '{}'::jsonb;
