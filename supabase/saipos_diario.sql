-- Atualização diária das vendas da Saipos no servidor (sem depender de alguém abrir o app).
-- Rodar uma vez no SQL Editor. A chave do agendamento é criada aqui mesmo, pelo banco; ninguém precisa copiar.
create extension if not exists pg_cron;
create extension if not exists pg_net;
insert into public.config (chave, valor)
  values ('agendamento', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  on conflict (chave) do nothing;
select cron.unschedule(jobid) from cron.job where jobname = 'saipos-diario';
-- 5h de Recife (8h UTC): traz anteontem, ontem e hoje (pega o fechamento do turno da noite)
select cron.schedule('saipos-diario', '0 8 * * *', $$
  select net.http_post(
    url := 'https://ipkhuccpwrbstofnnljx.supabase.co/functions/v1/saipos',
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'sb_publishable_wj37aPZn3IdajbSqdfp0sg_P22S80YX', 'Authorization', 'Bearer sb_publishable_wj37aPZn3IdajbSqdfp0sg_P22S80YX',
                                  'x-agendamento', (select valor from public.config where chave = 'agendamento')),
    body := jsonb_build_object('acao', 'sincronizar',
                               'de', to_char((now() at time zone 'America/Recife')::date - 2, 'YYYY-MM-DD'),
                               'ate', to_char((now() at time zone 'America/Recife')::date, 'YYYY-MM-DD')),
    timeout_milliseconds := 300000);
$$);
