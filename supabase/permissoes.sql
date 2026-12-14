-- Papéis e permissões por área.
-- Papéis: admin_geral (fixo: victorrecife2008@gmail.com), admin, responsavel.
-- Permissões (só para responsável), por área: "nenhum", "ver" ou "editar".
--   entradas  -> vendas, repasses do iFood, transferências  (coleção entradas)
--   despesas  -> despesas, contas a pagar, notas fiscais      (coleção comprovantes)
--   bancos    -> extratos e conferência                       (coleções extratos e saidas)
--   caixa     -> caixa e resultados (só visualização)

alter table public.acesso add column if not exists nome text not null default '';
alter table public.acesso add column if not exists permissoes jsonb not null default '{}'::jsonb;
alter table public.acesso add column if not exists criado timestamptz not null default now();

alter table public.acesso drop constraint if exists acesso_papel_check;
update public.acesso set papel = 'responsavel',
  permissoes = '{"entradas":"editar","despesas":"editar","bancos":"editar","caixa":"ver"}'::jsonb
  where papel = 'usuario';
alter table public.acesso alter column papel set default 'responsavel';
alter table public.acesso add constraint acesso_papel_check check (papel in ('admin_geral', 'admin', 'responsavel'));

-- Administradores (geral e comuns) gerenciam pessoas.
create or replace function public.eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.acesso
    where lower(email) = lower(auth.jwt() ->> 'email') and papel in ('admin_geral', 'admin'));
$$;

-- Pode ver/editar uma coleção?
create or replace function public.pode(col text, acao text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.acesso a
    where lower(a.email) = lower(auth.jwt() ->> 'email')
      and (
        a.papel in ('admin_geral', 'admin')
        or (case col
              when 'entradas' then a.permissoes ->> 'entradas'
              when 'comprovantes' then a.permissoes ->> 'despesas'
              when 'extratos' then a.permissoes ->> 'bancos'
              when 'saidas' then a.permissoes ->> 'bancos'
            end) = any (case when acao = 'ver' then array['ver', 'editar'] else array['editar'] end)
      )
  );
$$;
grant execute on function public.pode(text, text) to authenticated;

drop policy if exists "docs so para liberados" on public.docs;
drop policy if exists "docs ler" on public.docs;
drop policy if exists "docs incluir" on public.docs;
drop policy if exists "docs alterar" on public.docs;
drop policy if exists "docs apagar" on public.docs;
create policy "docs ler" on public.docs for select to authenticated using (public.pode(colecao, 'ver'));
create policy "docs incluir" on public.docs for insert to authenticated with check (public.pode(colecao, 'editar'));
create policy "docs alterar" on public.docs for update to authenticated
  using (public.pode(colecao, 'editar')) with check (public.pode(colecao, 'editar'));
create policy "docs apagar" on public.docs for delete to authenticated using (public.pode(colecao, 'editar'));

-- Gerenciar pessoas: administradores; ninguém mexe no administrador geral (o gatilho proteger_admin também bloqueia).
drop policy if exists "admin libera" on public.acesso;
drop policy if exists "admin remove" on public.acesso;
drop policy if exists "admin altera" on public.acesso;
create policy "admin libera" on public.acesso for insert to authenticated
  with check (public.eh_admin() and papel in ('admin', 'responsavel'));
create policy "admin altera" on public.acesso for update to authenticated
  using (public.eh_admin() and papel <> 'admin_geral')
  with check (public.eh_admin() and papel in ('admin', 'responsavel'));
create policy "admin remove" on public.acesso for delete to authenticated
  using (public.eh_admin() and papel <> 'admin_geral');
grant insert, update, delete on public.acesso to authenticated;


-- Funções do servidor (usuarios) leem e gravam com a chave de serviço
grant usage on schema public to service_role;
grant select, insert, update, delete on public.acesso to service_role;
grant select, insert, update, delete on public.docs to service_role;
grant execute on all functions in schema public to service_role;
