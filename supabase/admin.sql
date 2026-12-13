-- Administrador geral fixo: victorrecife2008@gmail.com
-- Ele não pode ser alterado nem removido, e não existe outro administrador geral.

alter table public.acesso add column if not exists papel text not null default 'usuario'
  check (papel in ('admin_geral', 'usuario'));

insert into public.acesso (email, papel) values ('victorrecife2008@gmail.com', 'admin_geral')
  on conflict (email) do update set papel = 'admin_geral';

create or replace function public.eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.acesso
    where lower(email) = lower(auth.jwt() ->> 'email') and papel = 'admin_geral');
$$;
grant execute on function public.eh_admin() to authenticated;

create or replace function public.proteger_admin() returns trigger
language plpgsql as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.papel = 'admin_geral' then
    raise exception 'O administrador geral não pode ser alterado nem removido.';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.papel = 'admin_geral'
     and lower(new.email) <> 'victorrecife2008@gmail.com' then
    raise exception 'Só existe um administrador geral.';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then new.email := lower(trim(new.email)); end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists proteger_admin on public.acesso;
create trigger proteger_admin before insert or update or delete on public.acesso
  for each row execute function public.proteger_admin();

create or replace function public.bloquear_truncate() returns trigger
language plpgsql as $$
begin
  raise exception 'Não é permitido apagar a lista de acesso inteira.';
end $$;
drop trigger if exists sem_truncate on public.acesso;
create trigger sem_truncate before truncate on public.acesso
  for each statement execute function public.bloquear_truncate();

-- O administrador geral vê a lista toda, libera e tira acesso pelo app.
drop policy if exists "admin ve todos" on public.acesso;
drop policy if exists "admin libera" on public.acesso;
drop policy if exists "admin remove" on public.acesso;
create policy "admin ve todos" on public.acesso for select to authenticated using (public.eh_admin());
create policy "admin libera" on public.acesso for insert to authenticated
  with check (public.eh_admin() and papel = 'usuario');
create policy "admin remove" on public.acesso for delete to authenticated
  using (public.eh_admin() and papel = 'usuario');
grant insert, delete on public.acesso to authenticated;
