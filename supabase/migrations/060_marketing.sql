-- =========================================================
-- 060: marketing, run from the management panel
--
-- 1. Content: every post, ad, reel and recruitment post is a row that goes idea -> ready -> published. Nothing is
--    published by the system: management copies the text, posts it, and marks it.
-- 2. Tracked links (/go/<code>): each click is counted, and the request that follows remembers where it came from.
-- 3. Where each customer came from: the link, the partner, what the customer said, the page they came from, or management.
-- 4. What was spent, so the cost of one customer is known for every channel and link.
-- 5. Steps taken from what the competitor radar found.
-- =========================================================

create or replace function marketing_channel_ok(c text) returns boolean language sql immutable as $$
  select c in ('facebook', 'fb_ads', 'instagram', 'tiktok', 'google', 'maps', 'group', 'whatsapp', 'partner', 'friend', 'ai', 'other')
$$;

create table if not exists marketing_links (
  code       text primary key check (code ~ '^[a-z0-9][a-z0-9-]{1,23}$'),
  label      text not null check (length(trim(label)) between 2 and 120),
  channel    text not null check (marketing_channel_ok(channel)),
  target     text not null default '/' check (target = 'whatsapp' or target ~ '^/([a-z0-9][a-z0-9/_-]*)?$'),   -- a page of ours, never another site
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists marketing_clicks (
  code text not null references marketing_links(code) on delete cascade,
  day  date not null,
  n    integer not null default 0,
  primary key (code, day)
);
create table if not exists marketing_posts (
  id           bigserial primary key,
  source_key   text unique,                             -- the weekly tool's key, so a second run adds nothing twice
  kind         text not null check (kind in ('post', 'ad', 'reel', 'reply', 'partner')),
  audience     text not null default 'family' check (audience in ('family', 'nurse', 'partner')),
  channel      text not null default 'facebook' check (marketing_channel_ok(channel)),
  title        text not null check (length(trim(title)) between 2 and 200),
  body         text not null check (length(trim(body)) >= 2),
  visual       text,
  why          text,
  week_no      smallint check (week_no between 1 and 52),   -- place in the calendar before a start date is chosen
  day_no       smallint check (day_no between 0 and 6),     -- 0 = Saturday
  planned_on   date,
  status       text not null default 'idea' check (status in ('idea', 'ready', 'published', 'skipped')),
  medical      boolean not null default false,          -- needs a nurse or a doctor to read it first
  checked_by   uuid references profiles(id) on delete set null,
  checked_at   timestamptz,
  link_code    text references marketing_links(code) on delete set null on update cascade,
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists marketing_posts_order on marketing_posts (status, week_no, day_no);
create table if not exists marketing_spend (
  id         bigserial primary key,
  day        date not null default (now() at time zone 'Africa/Cairo')::date,
  channel    text not null check (marketing_channel_ok(channel)),
  link_code  text references marketing_links(code) on delete set null on update cascade,
  amount     numeric(10,2) not null check (amount > 0),
  note       text,
  created_at timestamptz not null default now()
);
create table if not exists marketing_actions (
  id         bigserial primary key,
  source_key text unique,
  title      text not null,
  action     text not null,
  evidence   text,                                      -- what the radar saw, copied by code and not by the model
  source_url text check (source_url is null or source_url ~ '^https?://'),
  status     text not null default 'open' check (status in ('open', 'done', 'dismissed')),
  created_at timestamptz not null default now(),
  closed_at  timestamptz
);
-- a WhatsApp chat that opened from a tracked link: kept until that number books
create table if not exists marketing_chats (
  phone text primary key,
  code  text not null references marketing_links(code) on delete cascade on update cascade,
  at    timestamptz not null default now()
);

alter table requests
  add column if not exists came_channel text check (came_channel is null or marketing_channel_ok(came_channel)),
  add column if not exists came_code    text,
  add column if not exists came_said    text check (came_said is null or marketing_channel_ok(came_said)),
  add column if not exists came_by      text check (came_by in ('link', 'said', 'auto', 'staff'));

-- ---------- who may touch what ----------
do $$
declare t text;
begin
  foreach t in array array['marketing_links', 'marketing_clicks', 'marketing_posts', 'marketing_spend', 'marketing_actions', 'marketing_chats'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
    if t <> 'marketing_chats' then
      execute format('drop policy if exists %I on %I', t || '_staff', t);
      execute format('create policy %I on %I for all using (is_staff()) with check (is_staff())', t || '_staff', t);
    end if;
  end loop;
end $$;
grant select, insert, update, delete on marketing_links, marketing_posts, marketing_spend to authenticated;
grant select on marketing_clicks to authenticated;
grant select, update (status, closed_at) on marketing_actions to authenticated;
grant usage, select on sequence marketing_posts_id_seq, marketing_spend_id_seq to authenticated, service_role;
grant usage, select on sequence marketing_actions_id_seq to service_role;

-- ---------- a post is ready only when it can really go out ----------
create or replace function marketing_post_guard() returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  -- new words need a new medical check
  if tg_op = 'UPDATE' and new.medical and (new.body is distinct from old.body or new.title is distinct from old.title)
     and new.checked_at is not distinct from old.checked_at then
    new.checked_at := null;
  end if;
  if new.checked_at is null then new.checked_by := null;
  elsif tg_op = 'INSERT' or new.checked_at is distinct from old.checked_at then new.checked_by := auth.uid(); end if;
  if new.status in ('ready', 'published') then
    if new.title || new.body ~ '\[[^\]]*\]' then raise exception 'فيه جزء بين قوسين [ ] لسه محتاج يتكتب أو يتأكد'; end if;
    if new.medical and new.checked_at is null then raise exception 'فيه معلومة طبية، لازم ممرض أو دكتور يراجعها الأول'; end if;
  end if;
  if new.status = 'published' then new.published_at := coalesce(new.published_at, now()); else new.published_at := null; end if;
  return new;
end $$;
drop trigger if exists marketing_posts_guard on marketing_posts;
create trigger marketing_posts_guard before insert or update on marketing_posts for each row execute function marketing_post_guard();

-- Puts dates on the calendar from a chosen Saturday; null takes them off again. Published posts keep their date.
create or replace function marketing_start(p_start date) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if p_start is not null and extract(dow from p_start) <> 6 then raise exception 'الأسبوع بيبدأ يوم سبت، اختار سبت'; end if;
  update marketing_posts set planned_on = p_start + (week_no - 1) * 7 + day_no
    where week_no is not null and day_no is not null and status in ('idea', 'ready');
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function marketing_start(date) from public, anon;
grant execute on function marketing_start(date) to authenticated, service_role;

-- ---------- tracked links ----------
-- one click: counted, and answered with where to go. Null for an unknown or stopped link.
create or replace function marketing_click(p_code text, p_count boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l marketing_links;
begin
  select * into l from marketing_links where code = lower(p_code) and active;
  if l.code is null then return null; end if;
  if p_count then
    insert into marketing_clicks as c (code, day, n) values (l.code, (now() at time zone 'Africa/Cairo')::date, 1)
      on conflict (code, day) do update set n = c.n + 1;
  end if;
  return jsonb_build_object('code', l.code, 'channel', l.channel, 'target', l.target);
end $$;
revoke all on function marketing_click(text, boolean) from public, anon, authenticated;
grant execute on function marketing_click(text, boolean) to service_role;

-- 201012345678 -> 01012345678, the way customers.phone is written
create or replace function marketing_phone(p text) returns text language sql immutable as $$
  select case when d ~ '^0?1[0125][0-9]{8}$' then '0' || ltrim(d, '0') when d ~ '^201[0125][0-9]{8}$' then '0' || right(d, 10) when d = '' then null else '+' || d end
  from (select regexp_replace(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '^00', '') as d) x
$$;
create or replace function marketing_chat(p_phone text, p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if marketing_phone(p_phone) is null or not exists (select 1 from marketing_links where code = lower(p_code) and active) then return false; end if;
  insert into marketing_chats (phone, code) values (marketing_phone(p_phone), lower(p_code))
    on conflict (phone) do update set code = excluded.code, at = now();
  return true;
end $$;
revoke all on function marketing_chat(text, text) from public, anon, authenticated;
grant execute on function marketing_chat(text, text) to service_role;

-- a request from a number whose chat opened from a tracked link in the last 30 days
create or replace function marketing_from_chat() returns trigger
language plpgsql security definer set search_path = public as $$
declare l record;
begin
  if new.came_channel is null then
    select k.code, k.channel into l from customers c join marketing_chats m on m.phone = c.phone join marketing_links k on k.code = m.code
      where c.id = new.customer_id and m.at > now() - interval '30 days';
    if found then new.came_channel := l.channel; new.came_code := l.code; new.came_by := 'link'; end if;
  end if;
  return new;
exception when others then
  raise warning 'marketing_from_chat failed: %', sqlerrm;    -- a booking never fails because of marketing
  return new;
end $$;
revoke all on function marketing_from_chat() from public, anon, authenticated;
drop trigger if exists requests_marketing_chat on requests;
create trigger requests_marketing_chat before insert on requests for each row execute function marketing_from_chat();

-- Called by the booking page and the site chat right after a booking, with the request's private link token.
-- A tracked link beats what the customer said, and that beats the page they came from. Written once.
create or replace function set_request_origin(p_token uuid, p_code text default null, p_said text default null, p_auto text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r requests; l marketing_links; v_said text; v_auto text;
begin
  select * into r from requests where track_token = p_token and created_at > now() - interval '2 hours';
  if r.id is null or r.came_by in ('link', 'staff') or r.came_said is not null then return; end if;
  select * into l from marketing_links where code = lower(p_code);
  v_said := case when marketing_channel_ok(p_said) then p_said end;
  v_auto := case when marketing_channel_ok(p_auto) then p_auto end;
  if coalesce(l.channel, v_said, v_auto) is null then return; end if;
  update requests set came_channel = coalesce(l.channel, v_said, v_auto), came_code = l.code, came_said = v_said,
    came_by = case when l.code is not null then 'link' when v_said is not null then 'said' else 'auto' end where id = r.id;
end $$;
revoke all on function set_request_origin(uuid, text, text, text) from public;
grant execute on function set_request_origin(uuid, text, text, text) to anon, authenticated, service_role;

create or replace function set_request_channel(p_request uuid, p_channel text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if not coalesce(marketing_channel_ok(p_channel), false) then raise exception 'المصدر ده مش معروف'; end if;
  update requests set came_channel = p_channel, came_code = null, came_by = 'staff' where id = p_request;
end $$;
revoke all on function set_request_channel(uuid, text) from public, anon;
grant execute on function set_request_channel(uuid, text) to authenticated, service_role;

-- ---------- the weekly tool in n8n ----------
create or replace function save_marketing_week(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a integer; b integer;
begin
  insert into marketing_posts (source_key, kind, channel, title, body, visual, why, medical)
    select x ->> 'key', x ->> 'kind', case when x ->> 'kind' = 'ad' then 'fb_ads' else 'facebook' end, left(x ->> 'title', 200), left(x ->> 'body', 4000),
           left(x ->> 'visual', 1000), left(x ->> 'why', 1000), coalesce((x ->> 'medical')::boolean, true)
    from jsonb_array_elements(coalesce(p -> 'posts', '[]')) x
    where x ->> 'kind' in ('post', 'ad', 'reel') and length(trim(coalesce(x ->> 'title', ''))) >= 2 and length(trim(coalesce(x ->> 'body', ''))) >= 2 and x ->> 'key' is not null
    on conflict (source_key) do nothing;
  get diagnostics a = row_count;
  insert into marketing_actions (source_key, title, action, evidence, source_url)
    select x ->> 'key', left(x ->> 'title', 200), left(x ->> 'action', 1000), left(x ->> 'evidence', 600), case when x ->> 'url' ~ '^https?://' then left(x ->> 'url', 500) end
    from jsonb_array_elements(coalesce(p -> 'actions', '[]')) x
    where x ->> 'key' is not null and length(trim(coalesce(x ->> 'title', ''))) >= 2 and length(trim(coalesce(x ->> 'action', ''))) >= 2
    on conflict (source_key) do nothing;
  get diagnostics b = row_count;
  return jsonb_build_object('posts', a, 'actions', b);
end $$;
revoke all on function save_marketing_week(jsonb) from public, anon, authenticated;
grant execute on function save_marketing_week(jsonb) to service_role;

-- ---------- where customers come from, and what each one cost ----------
create or replace function admin_marketing(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb; m date := date_trunc('month', now() at time zone 'Africa/Cairo')::date;
begin
  if not is_staff() then raise exception 'Only management'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'الفترة مش مظبوطة'; end if;
  with made as (
    select r.*, coalesce(r.came_channel, case when r.partner_id is not null then 'partner' end, 'unknown') as ch,
           -- a new customer counts once, on the first request they completed
           r.status = 'completed' and not exists (select 1 from requests o where o.customer_id = r.customer_id and o.status = 'completed'
             and (o.created_at, o.id) < (r.created_at, r.id)) as is_new
    from requests r where (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
  ), by_ch as (
    select ch, count(*) n, count(*) filter (where status = 'completed') done, count(*) filter (where is_new) fresh,
           coalesce(sum(company_amount) filter (where status = 'completed'), 0) company from made group by 1
  ), spent as (select channel, sum(amount) amount from marketing_spend where day between p_from and p_to group by 1)
  select jsonb_build_object(
    'channels', coalesce((select jsonb_agg(jsonb_build_object('key', coalesce(b.ch, s.channel), 'requests', coalesce(b.n, 0), 'done', coalesce(b.done, 0),
        'customers', coalesce(b.fresh, 0), 'company', coalesce(b.company, 0), 'spend', coalesce(s.amount, 0)) order by coalesce(b.n, 0) desc, coalesce(b.ch, s.channel))
      from by_ch b full join spent s on s.channel = b.ch), '[]'),
    'links', coalesce((select jsonb_agg(to_jsonb(x) order by x.requests desc, x.clicks desc, x.created_at desc) from (
        select l.code, l.label, l.channel, l.target, l.active, l.created_at,
          (select coalesce(sum(n), 0) from marketing_clicks c where c.code = l.code and c.day between p_from and p_to) as clicks,
          (select count(*) from made d where d.came_code = l.code) as requests,
          (select count(*) from made d where d.came_code = l.code and d.is_new) as customers,
          (select coalesce(sum(amount), 0) from marketing_spend s where s.link_code = l.code and s.day between p_from and p_to) as spend
        from marketing_links l) x), '[]'),
    'unknown', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select d.id, d.code, d.created_at, d.source::text as source, c.full_name as customer, s.name_ar as service
        from made d join customers c on c.id = d.customer_id join services s on s.id = d.service_id where d.ch = 'unknown' order by d.created_at desc limit 50) x), '[]'),
    'budget', jsonb_build_object(
      'last_month_company', (select coalesce(sum(company_amount), 0) from requests where status = 'completed'
          and (scheduled_at at time zone 'Africa/Cairo')::date >= (m - interval '1 month')::date and (scheduled_at at time zone 'Africa/Cairo')::date < m),
      'this_month_spend', (select coalesce(sum(amount), 0) from marketing_spend where day >= m))
  ) into res;
  return res;
end $$;
revoke all on function admin_marketing(date, date) from public, anon;
grant execute on function admin_marketing(date, date) to authenticated, service_role;
