-- Сервер входа Supabase меняет пароль по одному токену, без старого пароля и с шести знаков.
-- Настройка для этого есть только в панели, поэтому запрещаем в базе. Сервер входа подключается своей ролью
-- supabase_auth_admin, а функция account меняет пароль через account_change_password и account_recover.
-- Условие '$%' отбирает обычные хеши: если Supabase включит шифрование хешей, вход их перезапишет
-- в другом виде, и запрет этому не помешает.
-- Неподтверждённые заготовки не трогаем: войти в них нельзя.
create function private.guard_credentials() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'use the account function' using errcode = '42501';
end $$;
revoke all on function private.guard_credentials() from public, anon, authenticated;
create trigger fincompass_guard_credentials before update of encrypted_password, email on auth.users
for each row when (
  session_user = 'supabase_auth_admin' and old.email_confirmed_at is not null and (
    (old.encrypted_password <> '' and new.encrypted_password is distinct from old.encrypted_password and new.encrypted_password like '$%')
    or new.email is distinct from old.email))
execute function private.guard_credentials();

-- Их заменила account_recover
drop function public.account_swap_code(text, text, text);
drop function public.account_end_sessions(uuid);