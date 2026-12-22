-- Avisos no celular (Web Push) para administradores. Rodar uma vez no SQL Editor.
create table if not exists public.push_inscricoes (
  endpoint text primary key, email text not null, p256dh text not null, auth text not null,
  ua text not null default '', criado timestamptz not null default now());
create table if not exists public.avisos_enviados (chave text primary key, quando timestamptz not null default now());
alter table public.push_inscricoes enable row level security;
alter table public.avisos_enviados enable row level security;
revoke all on public.push_inscricoes, public.avisos_enviados from anon, authenticated;
grant select, insert, update, delete on public.push_inscricoes, public.avisos_enviados to service_role;

-- resumo diário às 8h de Recife (11h UTC)
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'avisos-diarios';
select cron.schedule('avisos-diarios', '0 11 * * *', $$
  select net.http_post(
    url := 'https://ipkhuccpwrbstofnnljx.supabase.co/functions/v1/avisos',
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'sb_publishable_wj37aPZn3IdajbSqdfp0sg_P22S80YX', 'Authorization', 'Bearer sb_publishable_wj37aPZn3IdajbSqdfp0sg_P22S80YX'),
    body := '{"acao":"diario"}'::jsonb);
$$);
