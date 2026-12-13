-- Estrutura do banco do app Financeiro (rodar uma vez no SQL Editor do Supabase).

-- Quem pode usar o app: um e-mail por linha.
create table if not exists public.acesso (email text primary key);

-- Todos os lançamentos ficam aqui: coleção + id + dados (JSON).
create table if not exists public.docs (
  colecao text not null check (colecao in ('comprovantes','entradas','extratos','saidas')),
  id text not null,
  dados jsonb not null default '{}'::jsonb,
  atualizado timestamptz not null default now(),
  primary key (colecao, id)
);

alter table public.acesso enable row level security;
alter table public.docs enable row level security;

-- Verdadeiro quando o e-mail de quem está logado está na lista de acesso.
create or replace function public.liberado() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.acesso where lower(email) = lower(auth.jwt() ->> 'email'));
$$;
grant execute on function public.liberado() to authenticated;

create policy "ver a propria liberacao" on public.acesso for select to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email'));
create policy "docs so para liberados" on public.docs for all to authenticated
  using (public.liberado()) with check (public.liberado());

grant select on public.acesso to authenticated;
grant select, insert, update, delete on public.docs to authenticated;

-- Atualização em tempo real entre aparelhos.
alter publication supabase_realtime add table public.docs;

-- Arquivos (PDFs, fotos, XMLs): bucket privado de até 32 MB por arquivo.
insert into storage.buckets (id, name, public, file_size_limit)
values ('arquivos', 'arquivos', false, 33554432) on conflict (id) do nothing;
create policy "arquivos ler" on storage.objects for select to authenticated
  using (bucket_id = 'arquivos' and public.liberado());
create policy "arquivos enviar" on storage.objects for insert to authenticated
  with check (bucket_id = 'arquivos' and public.liberado());

-- Primeiro e-mail liberado. Para liberar outra pessoa:
--   insert into public.acesso (email) values ('pessoa@exemplo.com');
insert into public.acesso (email) values ('victorrecife2008@gmail.com') on conflict do nothing;
