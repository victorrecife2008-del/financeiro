-- Configurações privadas do servidor (ex.: token da Saipos). Só as funções do servidor leem; ninguém pelo app.
create table if not exists public.config (chave text primary key, valor text not null, atualizado timestamptz not null default now());
alter table public.config enable row level security;
revoke all on public.config from anon, authenticated;
grant select, insert, update, delete on public.config to service_role;
