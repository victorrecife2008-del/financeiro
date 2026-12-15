-- Conferência de caixa (fechamento diário). Rode uma vez no SQL Editor do Supabase.
-- Coleção "fechamentos": quem tem a área Caixa como "editar" preenche; só administradores aprovam.

alter table public.docs drop constraint if exists docs_colecao_check;
alter table public.docs add constraint docs_colecao_check
  check (colecao in ('comprovantes','entradas','extratos','saidas','fechamentos'));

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
              when 'fechamentos' then a.permissoes ->> 'caixa'
            end) = any (case when acao = 'ver' then array['ver', 'editar'] else array['editar'] end)
      )
  );
$$;

-- Só administrador aprova; fechamento aprovado só administrador altera ou apaga.
create or replace function public.proteger_fechamento() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.colecao, old.colecao) <> 'fechamentos' or public.eh_admin() or auth.jwt() is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Só um administrador pode apagar um fechamento de caixa.';
  end if;
  if tg_op = 'UPDATE' and old.dados ->> 'status' in ('aprovado', 'fechado') then
    raise exception 'Este fechamento já foi aprovado. Peça a um administrador para reabrir.';
  end if;
  if new.dados ->> 'status' in ('aprovado', 'fechado') then
    raise exception 'Só um administrador pode conferir e fechar o caixa.';
  end if;
  return new;
end;
$$;
drop trigger if exists proteger_fechamento on public.docs;
create trigger proteger_fechamento before insert or update or delete on public.docs
  for each row execute function public.proteger_fechamento();
