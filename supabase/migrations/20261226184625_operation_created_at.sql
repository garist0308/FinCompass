-- Время создания записи на устройстве, в миллисекундах. Нужно, чтобы порядок внутри дня везде был одинаковым.
-- У старых записей и старых клиентов его нет.
alter table public.operations add column at bigint
  constraint at_range check (at between 0 and 7258118400000); -- до 2200 года

create or replace function public.sync_pull() returns jsonb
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
    'operations', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.date, x.at nulls first, x.id) from public.operations x where x.user_id = uid), '[]'),
    'budgets', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id') from public.budgets x where x.user_id = uid), '[]'));
end $$;

create or replace function public.sync_push(changes jsonb) returns void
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
  insert into public.operations as o (user_id, id, type, amt, cur, cat, date, note, goal_id, at)
  select distinct on (x.id) uid, x.id, x.type, x.amt, x.cur, x.cat, x.date, coalesce(x.note, ''), g.id, x.at
  from jsonb_to_recordset(coalesce(up -> 'operations', '[]')) as x(id uuid, type text, amt numeric, cur text, cat text, date date, note text, goal_id uuid, at bigint)
  left join public.goals g on g.user_id = uid and g.id = x.goal_id and x.type = 'goal'
  on conflict (user_id, id) do update set type = excluded.type, amt = excluded.amt, cur = excluded.cur, cat = excluded.cat,
    date = excluded.date, note = excluded.note, goal_id = excluded.goal_id,
    at = coalesce(excluded.at, o.at); -- старый клиент поля не знает и не должен его стирать

  insert into public.budgets (user_id, cat, amt, cur)
  select distinct on (x.cat) uid, x.cat, x.amt, x.cur
  from jsonb_to_recordset(coalesce(up -> 'budgets', '[]')) as x(cat text, amt numeric, cur text)
  on conflict (user_id, cat) do update set amt = excluded.amt, cur = excluded.cur;

  delete from public.categories where user_id = uid and name in (select jsonb_array_elements_text(coalesce(del -> 'categories', '[]')));
  delete from public.operations where user_id = uid and id in (select jsonb_array_elements_text(coalesce(del -> 'operations', '[]'))::uuid);
  delete from public.goals where user_id = uid and id in (select jsonb_array_elements_text(coalesce(del -> 'goals', '[]'))::uuid);
  delete from public.budgets where user_id = uid and cat in (select jsonb_array_elements_text(coalesce(del -> 'budgets', '[]')));
end $$;