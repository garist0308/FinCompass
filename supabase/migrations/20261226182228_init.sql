-- FinCompass: аккаунты и данные. Объяснение решений: docs/database.md
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Токен доступа живёт до часа и после выхода. Поэтому каждый запрос проверяет, что сама сессия ещё есть.
create function private.session_alive() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.sessions s
    where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid and s.user_id = auth.uid());
$$;
revoke all on function private.session_alive() from public, anon;
grant execute on function private.session_alive() to authenticated;

-- ── Таблицы ───────────────────────────────────────────────
create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  cur text not null default 'BYN' check (cur in ('BYN','USD','EUR','RUB')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.categories (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  icon text not null default 'tag-duotone' check (char_length(icon) between 1 and 60),
  primary key (user_id, name)
);
create table public.goals (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id uuid not null,
  name text not null check (char_length(name) <= 60),
  amt numeric(16,2) not null check (amt > 0),
  cur text not null check (cur in ('BYN','USD','EUR','RUB')),
  base numeric(16,2) not null default 0 check (base >= 0),
  due date,
  primary key (user_id, id)
);
create table public.operations (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id uuid not null,
  type text not null check (type in ('inc','exp','goal')),
  amt numeric(16,2) not null,
  cur text not null check (cur in ('BYN','USD','EUR','RUB')),
  cat text not null check (char_length(cat) between 1 and 60),
  date date not null check (date between '1900-01-01' and '2200-12-31'),
  note text not null default '' check (char_length(note) <= 500),
  goal_id uuid,
  primary key (user_id, id),
  foreign key (user_id, goal_id) references public.goals (user_id, id) on delete cascade,
  constraint amt_sign check (case when type = 'goal' then amt <> 0 else amt > 0 end),
  constraint goal_only_for_transfers check (type = 'goal' or goal_id is null)
);
create index operations_goal on public.operations (user_id, goal_id);
create table public.budgets (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  cat text not null check (char_length(cat) between 1 and 60),
  amt numeric(16,2) not null check (amt > 0),
  cur text not null check (cur in ('BYN','USD','EUR','RUB')),
  primary key (user_id, cat)
);

-- ── Доступ: только свои строки и только с живой сессией ───
do $$
declare t text;
begin
  foreach t in array array['profiles','categories','goals','operations','budgets'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy own_rows on public.%I for all to authenticated
      using ((select auth.uid()) = user_id and (select private.session_alive()))
      with check ((select auth.uid()) = user_id and (select private.session_alive()))', t);
  end loop;
end $$;
revoke delete on public.profiles from authenticated;

-- ── Потолок строк на человека ─────────────────────────────
create function private.check_quota() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n bigint;
begin
  if auth.uid() is null then return null; end if;
  execute format('select count(*) from public.%I where user_id = $1', tg_table_name) into n using auth.uid();
  if n > tg_argv[0]::bigint then
    raise exception 'row_limit' using errcode = 'PT413', detail = tg_table_name;
  end if;
  return null;
end $$;
revoke all on function private.check_quota() from public, anon, authenticated;
create trigger quota after insert on public.operations for each statement execute function private.check_quota(50000);
create trigger quota after insert on public.goals for each statement execute function private.check_quota(500);
create trigger quota after insert on public.categories for each statement execute function private.check_quota(500);
create trigger quota after insert on public.budgets for each statement execute function private.check_quota(500);

-- ── Профиль появляется вместе с пользователем ─────────────
create function private.new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
revoke all on function private.new_user() from public, anon, authenticated;
create trigger fincompass_new_user after insert on auth.users for each row execute function private.new_user();

-- ── Синхронизация ─────────────────────────────────────────
create function public.sync_pull() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  -- Без этой проверки закрытая сессия получила бы пустой ответ, и приложение решило бы, что всё удалено.
  if uid is null or not private.session_alive() then
    raise exception 'expired' using errcode = 'PT401';
  end if;
  return jsonb_build_object(
    'cur', (select p.cur from public.profiles p where p.user_id = uid),
    'categories', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id') from public.categories x where x.user_id = uid), '[]'),
    'goals', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id') from public.goals x where x.user_id = uid), '[]'),
    'operations', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.date, x.id) from public.operations x where x.user_id = uid), '[]'),
    'budgets', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id') from public.budgets x where x.user_id = uid), '[]'));
end $$;

create function public.sync_push(changes jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  up jsonb := coalesce(changes -> 'upsert', '{}');
  del jsonb := coalesce(changes -> 'remove', '{}');
begin
  if uid is null or not private.session_alive() then
    raise exception 'expired' using errcode = 'PT401';
  end if;

  if changes ->> 'cur' is not null then
    insert into public.profiles (user_id, cur) values (uid, changes ->> 'cur')
    on conflict (user_id) do update set cur = excluded.cur, updated_at = now();
  end if;

  insert into public.categories (user_id, name, icon)
  select distinct on (x.name) uid, x.name, coalesce(x.icon, 'tag-duotone')
  from jsonb_to_recordset(coalesce(up -> 'categories', '[]')) as x(name text, icon text)
  on conflict (user_id, name) do update set icon = excluded.icon;

  insert into public.goals (user_id, id, name, amt, cur, base, due)
  select distinct on (x.id) uid, x.id, x.name, x.amt, x.cur, coalesce(x.base, 0), nullif(x.due, '')::date
  from jsonb_to_recordset(coalesce(up -> 'goals', '[]')) as x(id uuid, name text, amt numeric, cur text, base numeric, due text)
  on conflict (user_id, id) do update set name = excluded.name, amt = excluded.amt, cur = excluded.cur, base = excluded.base, due = excluded.due;

  -- Цели уже нет (удалили на другом устройстве) или она чужая: запись сохраняем, но без привязки.
  insert into public.operations (user_id, id, type, amt, cur, cat, date, note, goal_id)
  select distinct on (x.id) uid, x.id, x.type, x.amt, x.cur, x.cat, x.date, coalesce(x.note, ''), g.id
  from jsonb_to_recordset(coalesce(up -> 'operations', '[]')) as x(id uuid, type text, amt numeric, cur text, cat text, date date, note text, goal_id uuid)
  left join public.goals g on g.user_id = uid and g.id = x.goal_id and x.type = 'goal'
  on conflict (user_id, id) do update set type = excluded.type, amt = excluded.amt, cur = excluded.cur, cat = excluded.cat,
    date = excluded.date, note = excluded.note, goal_id = excluded.goal_id;

  insert into public.budgets (user_id, cat, amt, cur)
  select distinct on (x.cat) uid, x.cat, x.amt, x.cur
  from jsonb_to_recordset(coalesce(up -> 'budgets', '[]')) as x(cat text, amt numeric, cur text)
  on conflict (user_id, cat) do update set amt = excluded.amt, cur = excluded.cur;

  delete from public.categories where user_id = uid and name in (select jsonb_array_elements_text(coalesce(del -> 'categories', '[]')));
  delete from public.operations where user_id = uid and id in (select jsonb_array_elements_text(coalesce(del -> 'operations', '[]'))::uuid);
  delete from public.goals where user_id = uid and id in (select jsonb_array_elements_text(coalesce(del -> 'goals', '[]'))::uuid);
  delete from public.budgets where user_id = uid and cat in (select jsonb_array_elements_text(coalesce(del -> 'budgets', '[]')));
end $$;
revoke all on function public.sync_pull(), public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_pull(), public.sync_push(jsonb) to authenticated;

-- ── Коды восстановления и частота запросов: только для функции account ──
create table private.recovery (
  user_id uuid primary key references auth.users on delete cascade,
  code_hash text not null,
  updated_at timestamptz not null default now()
);
create table private.hits (key text not null, at timestamptz not null default now());
create index hits_key_at on private.hits (key, at);
create index hits_at on private.hits (at);
alter table private.recovery enable row level security;
alter table private.hits enable row level security;
revoke all on private.recovery, private.hits from public, anon, authenticated;

create function public.account_hit(p_key text, p_max int, p_minutes int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_key, 0));
  delete from private.hits where at < now() - interval '1 day';
  select count(*) into n from private.hits where key = p_key and at > now() - make_interval(mins => p_minutes);
  if n >= p_max then return false; end if;
  insert into private.hits (key) values (p_key);
  return true;
end $$;

create function public.account_set_code(p_user uuid, p_hash text) returns void
language sql security definer set search_path = '' as $$
  insert into private.recovery (user_id, code_hash) values (p_user, p_hash)
  on conflict (user_id) do update set code_hash = excluded.code_hash, updated_at = now();
$$;

-- Проверка и замена кода одним действием: один код нельзя использовать дважды.
create function public.account_swap_code(p_email text, p_old text, p_new text) returns uuid
language sql security definer set search_path = '' as $$
  update private.recovery r set code_hash = p_new, updated_at = now()
  from auth.users u
  where u.id = r.user_id and u.email = p_email and r.code_hash = p_old
  returning r.user_id;
$$;

create function public.account_end_sessions(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from auth.sessions where user_id = p_user;
$$;

-- Почту могли занять прямым вызовом /auth/v1/signup, не подтвердив её. Такая заготовка не должна мешать.
create function public.account_drop_unconfirmed(p_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.users where email = p_email and email_confirmed_at is null and last_sign_in_at is null
    and created_at < now() - interval '5 seconds';
  return found;
end $$;
revoke all on function public.account_hit(text,int,int), public.account_set_code(uuid,text), public.account_swap_code(text,text,text),
  public.account_end_sessions(uuid), public.account_drop_unconfirmed(text) from public, anon, authenticated;
grant execute on function public.account_hit(text,int,int), public.account_set_code(uuid,text), public.account_swap_code(text,text,text),
  public.account_end_sessions(uuid), public.account_drop_unconfirmed(text) to service_role;