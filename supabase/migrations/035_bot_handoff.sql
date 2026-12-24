-- The booking bot hands a conversation to the team: one row per hand-off, so a request for a person is
-- never lost even if the WhatsApp alert fails. Written by the server only; management can read and close them.
create table if not exists bot_handoffs (
  id          bigserial primary key,
  session_id  text not null,
  channel     text not null check (channel in ('web', 'whatsapp')),
  phone       text,
  kind        text not null check (kind in ('human', 'emergency', 'complaint')),
  reason      text,
  alerted     boolean not null default false,       -- the WhatsApp alert reached n8n
  created_at  timestamptz not null default now(),
  closed_at   timestamptz
);
create index if not exists bot_handoffs_session on bot_handoffs (session_id, created_at desc);
create index if not exists bot_handoffs_open on bot_handoffs (created_at desc) where closed_at is null;
alter table bot_handoffs enable row level security;
drop policy if exists bot_handoffs_staff_read on bot_handoffs;
create policy bot_handoffs_staff_read on bot_handoffs for select using (is_staff());
drop policy if exists bot_handoffs_staff_close on bot_handoffs;
create policy bot_handoffs_staff_close on bot_handoffs for update using (is_staff()) with check (is_staff());
revoke all on bot_handoffs from anon, authenticated;
grant select on bot_handoffs to authenticated;
grant update (closed_at) on bot_handoffs to authenticated;
grant all on bot_handoffs to service_role;
grant usage, select on sequence bot_handoffs_id_seq to service_role;
