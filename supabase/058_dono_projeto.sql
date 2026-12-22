-- 058 — Dono do projeto (quem conduz o processo inteiro), separado do responsável de cada etapa
-- • processos.dono_id: preenchido sozinho quando a coordenação direciona o projeto (o Sourcing/Simulação começa com responsável)
-- • definir_dono_projeto(): troca o dono (admin ou quem é da etapa atual)
-- • processos que já estavam direcionados ganham o dono do Sourcing/Simulação
-- Pode rodar mais de uma vez. Não muda permissões de ninguém.

begin;

alter table public.processos add column if not exists dono_id uuid references public.profiles(id) on delete set null;
create index if not exists processos_dono_idx on public.processos (dono_id);

-- quem já foi direcionado
update public.processos p set dono_id = x.resp
  from (select distinct on (pe.processo_id) pe.processo_id, pe.responsaveis[1] as resp
          from public.processo_etapas pe
         where pe.nome in ('Sourcing', 'Simulação') and pe.status <> 'pendente' and coalesce(array_length(pe.responsaveis, 1), 0) > 0
         order by pe.processo_id, pe.ordem) x
 where p.id = x.processo_id and p.dono_id is null
   and exists (select 1 from public.profiles f where f.id = x.resp and f.tipo = 'equipe')
   and not exists (select 1 from public.processo_etapas d where d.processo_id = p.id and d.nome = 'Distribuição' and d.status = 'em_andamento');  -- ainda não direcionado: sem dono

-- ao direcionar o projeto, a pessoa escolhida vira o dono: quando o Sourcing (ou a Simulação, no plano Simulação) começa
create or replace function public.pc_tg_dono_projeto()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.nome in ('Sourcing', 'Simulação') and new.status = 'em_andamento' and old.status is distinct from 'em_andamento'
     and coalesce(array_length(new.responsaveis, 1), 0) > 0 then
    update public.processos set dono_id = new.responsaveis[1]
     where id = new.processo_id and dono_id is null
       and exists (select 1 from public.profiles f where f.id = new.responsaveis[1] and f.tipo = 'equipe');
  end if;
  return null;
end $$;
drop trigger if exists pc_tg_dono_projeto on public.processo_etapas;
create trigger pc_tg_dono_projeto after update of status on public.processo_etapas
  for each row execute function public.pc_tg_dono_projeto();

create or replace function public.definir_dono_projeto(p_processo_id uuid, p_dono uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_nome text;
begin
  if not public.pode_editar_processo(p_processo_id) then
    raise exception 'Sem permissão: só quem é da etapa atual ou um administrador pode trocar o dono do projeto';
  end if;
  if p_dono is not null then
    select coalesce(nullif(trim(nome), ''), email) into v_nome from public.profiles where id = p_dono and tipo = 'equipe';
    if v_nome is null then raise exception 'Pessoa não encontrada na equipe'; end if;
  end if;
  perform set_config('pc.rpc', 'on', true);
  update public.processos set dono_id = p_dono where id = p_processo_id and status <> 'excluido';
  if not found then raise exception 'Processo não encontrado'; end if;
  insert into public.processo_eventos (processo_id, tipo, texto)
  values (p_processo_id, 'responsavel', case when p_dono is null then 'Dono do projeto removido' else 'Dono do projeto: ' || v_nome end);
  perform set_config('pc.rpc', 'off', true);
end $$;

revoke all on function public.definir_dono_projeto(uuid, uuid) from public, anon;
grant execute on function public.definir_dono_projeto(uuid, uuid) to authenticated;

commit;

notify pgrst, 'reload schema';

-- conferência
select count(*) filter (where dono_id is not null) as com_dono, count(*) as total from public.processos where status in ('ativo', 'pausado');
