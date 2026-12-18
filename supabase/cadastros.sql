-- Cadastros do app (ex.: lista de centros de custo). Todos que têm acesso leem; só administradores alteram.
alter table public.docs drop constraint if exists docs_colecao_check;
alter table public.docs add constraint docs_colecao_check
  check (colecao in ('comprovantes','entradas','extratos','saidas','fechamentos','cadastros'));

create or replace function public.pode(col text, acao text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.acesso a
    where lower(a.email) = lower(auth.jwt() ->> 'email')
      and (
        a.papel in ('admin_geral', 'admin')
        or (col = 'cadastros' and acao = 'ver')
        or (case col
              when 'entradas' then a.permissoes ->> 'entradas'
              when 'comprovantes' then a.permissoes ->> 'despesas'
              when 'extratos' then a.permissoes ->> 'bancos'
              when 'saidas' then a.permissoes ->> 'bancos'
              when 'fechamentos' then a.permissoes ->> 'caixa'
            end) = any (case when acao = 'ver' then array['ver', 'editar'] else array['editar'] end)
      )
  );
$$;
