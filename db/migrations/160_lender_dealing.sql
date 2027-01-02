-- How each lender is dealt with (lib/server/engine/lender-route.ts): the channel it takes reports, the certificate of
-- title and redemption requests through, its portal, the firm's panel number, and its notice and return periods.
alter table lender_profile add column if not exists dealing jsonb;
comment on column lender_profile.dealing is 'reportVia, certificateVia, redemptionVia (lender_portal | lms | lender_exchange | email), portalUrl, panelNumber, phone, noticeDays, returnDays';
