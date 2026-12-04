-- Sign-out ends the session on the server (lib/server/session.ts). A session carries an id; signing out records it
-- here and a revoked id is refused from then on, so a copied cookie stops working when its owner signs out. A row is
-- only needed until the session would have expired anyway.
create table if not exists revoked_session (
  jti         text primary key,
  user_id     uuid references app_user(id) on delete cascade,
  expires_at  timestamptz not null,
  revoked_at  timestamptz not null default now()
);
create index if not exists revoked_session_expires on revoked_session (expires_at);

alter table revoked_session enable row level security;
drop policy if exists revoked_session_all on revoked_session;
create policy revoked_session_all on revoked_session for all to public using (true) with check (true);

comment on table revoked_session is 'Sessions ended by signing out; refused until they would have expired.';
