-- Замечание советника Supabase: у таблицы должен быть первичный ключ
alter table private.hits add column id bigint generated always as identity primary key;