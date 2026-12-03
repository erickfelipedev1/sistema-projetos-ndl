-- 042 — Desativar contas duplicadas: fernando2 → fernando, larissa2 → larissa
-- 1. profiles.ativo (só administrador muda). Conta inativa some das listas de pessoas do app,
--    mas o nome continua aparecendo no histórico.
-- 2. O que estava com a conta duplicada passa para a principal: responsável padrão das etapas,
--    responsáveis de etapas não concluídas, itens de checklist não feitos e demandas abertas.
-- 3. Login bloqueado (auth.users.banned_until) e sessões encerradas.

alter table public.profiles add column if not exists ativo boolean not null default true;

create or replace function public.pc_profiles_protege_ativo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.ativo is distinct from old.ativo and not public.is_admin() then
    raise exception 'Só um administrador pode ativar ou desativar contas';
  end if;
  return new;
end $$;
drop trigger if exists pc_profiles_protege_ativo on public.profiles;
create trigger pc_profiles_protege_ativo before update of ativo on public.profiles
  for each row execute function public.pc_profiles_protege_ativo();

do $$
declare par record;
begin
  for par in
    select d.id as dup, p.id as principal, d.usuario
      from (values ('fernando2', 'fernando'), ('larissa2', 'larissa')) v(dup, principal)
      join public.profiles d on d.usuario = v.dup and d.tipo = 'equipe'
      join public.profiles p on p.usuario = v.principal and p.tipo = 'equipe'
  loop
    -- responsável padrão das etapas
    update public.etapas
       set responsaveis_padrao = array(select distinct unnest(array_replace(responsaveis_padrao, par.dup, par.principal)))
     where par.dup = any(responsaveis_padrao);
    -- etapas em aberto dos processos
    update public.processo_etapas
       set responsaveis = array(select distinct unnest(array_replace(responsaveis, par.dup, par.principal)))
     where par.dup = any(responsaveis) and status <> 'concluida';
    -- itens de checklist ainda não feitos
    update public.processo_checklist set responsavel_id = par.principal
     where responsavel_id = par.dup and not feito;
    -- demandas abertas
    update public.mensagens set demanda_para = par.principal
     where demanda_para = par.dup and demanda_status = 'aberta';
    -- conta inativa, sem acessos especiais
    update public.profiles
       set ativo = false, admin = false, acesso_handover = false, acesso_pre_embarque = false, lider = false
     where id = par.dup;
    -- sem login
    update auth.users set banned_until = 'infinity' where id = par.dup;
    delete from auth.sessions where user_id = par.dup;
    raise notice 'Desativado: % (passou para a conta principal)', par.usuario;
  end loop;
end $$;

-- conferência
select usuario, nome, ativo, (select banned_until from auth.users u where u.id = p.id) as login_bloqueado_ate
  from public.profiles p
 where usuario in ('fernando', 'fernando2', 'larissa', 'larissa2')
 order by usuario;
