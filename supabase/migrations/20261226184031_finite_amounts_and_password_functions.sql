-- numeric(16,2) пропускает NaN, а date пропускает infinity. Такие значения ломают все суммы в приложении.
-- NaN в Postgres больше любого числа, поэтому сравнение с потолком отсекает и его.
alter table public.operations add constraint amt_finite check (abs(amt) < 1e14);
alter table public.goals add constraint amt_finite check (amt < 1e14 and base < 1e14),
  add constraint due_finite check (due between '1900-01-01' and '2200-12-31');
alter table public.budgets add constraint amt_finite check (amt < 1e14);

-- Восстановление одним действием: код, пароль и сессии меняются вместе или не меняются совсем.
-- Из двух одновременных запросов с одним кодом второй дождётся первого и увидит, что код уже другой.
create function public.account_recover(p_email text, p_old text, p_new text, p_password text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  update private.recovery r set code_hash = p_new, updated_at = now()
  from auth.users u
  where u.id = r.user_id and u.email = p_email and r.code_hash = p_old
  returning r.user_id into uid;
  if uid is null then return null; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now() where id = uid;
  delete from auth.sessions where user_id = uid;
  return uid;
end $$;

-- Смена пароля: остаётся только та сессия, из которой его сменили.
create function public.account_change_password(p_user uuid, p_password text, p_keep uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now() where id = p_user;
  delete from auth.sessions where user_id = p_user and id is distinct from p_keep;
end $$;
revoke all on function public.account_recover(text,text,text,text), public.account_change_password(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.account_recover(text,text,text,text), public.account_change_password(uuid,text,uuid) to service_role;