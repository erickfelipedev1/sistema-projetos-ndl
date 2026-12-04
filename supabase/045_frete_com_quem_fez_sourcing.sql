-- 045 — Solicitações de frete da Simulação ficam com quem conduziu o Sourcing
--   Pedido da Ana Clara (Canva, pág. 7): "Cotação · Solicitação de frete internacional" e
--   "Cotação · Solicitação de frete rodoviário" continuam na aba/etapa Simulação, mas são feitas
--   por quem conduziu o Sourcing do processo (Victor, Gabriella ou Giovanna). A Alycia junta as
--   informações e monta a simulação; o feedback do cliente segue com o CS.
--   • Ao abrir a Simulação, os 2 itens recebem como responsável a pessoa do Sourcing — a demanda
--     vai para ela. Sem Sourcing (plano Simulação direto), continuam com a Alycia.
--   • Quem é o responsável do item pode marcá-lo (antes só quem estava no padrão do modelo).
--   • Processos que já estão na Simulação: itens ainda não feitos passam para a pessoa do
--     Sourcing; demanda já enviada à Alycia é cancelada e reenviada para essa pessoa.
--   Pode rodar mais de uma vez.

-- quem conduziu o Sourcing do processo (só se a etapa de fato aconteceu)
create or replace function public.pc_resp_sourcing(p_processo uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select pe.responsaveis[1] from public.processo_etapas pe
   where pe.processo_id = p_processo and pe.nome = 'Sourcing'
     and pe.iniciado_em is not null and pe.responsaveis[1] is not null
   order by pe.ordem limit 1
$$;

-- itens de frete de uma etapa de Simulação
create or replace function public.pc_itens_frete(p_pe uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select c.id from public.processo_checklist c
    join public.checklist_modelo m on m.id = c.modelo_id
    join public.etapas e on e.id = m.etapa_id and e.nome = 'Simulação'
   where c.processo_etapa_id = p_pe
     and m.titulo in ('Cotação · Solicitação de frete internacional', 'Cotação · Solicitação de frete rodoviário')
$$;

-- ao abrir a Simulação (BEFORE: roda antes dos gatilhos que mandam as demandas)
create or replace function public.pc_tg_frete_sourcing()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_resp uuid;
begin
  if new.nome = 'Simulação' and new.status = 'em_andamento' and old.status is distinct from 'em_andamento' then
    v_resp := public.pc_resp_sourcing(new.processo_id);
    if v_resp is not null then
      update public.processo_checklist set responsavel_id = v_resp
       where id in (select public.pc_itens_frete(new.id))
         and not feito and avisado_em is null and responsavel_id is null;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists pc_frete_sourcing on public.processo_etapas;
create trigger pc_frete_sourcing before update of status on public.processo_etapas
  for each row execute function public.pc_tg_frete_sourcing();

-- quem está como responsável do item também pode marcá-lo
create or replace function public.pode_marcar_item(p_item uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare it public.processo_checklist; v_resp uuid[];
begin
  select * into it from public.processo_checklist where id = p_item;
  if it.id is null then return false; end if;
  if public.is_admin() then return true; end if;
  if it.responsavel_id is not null and auth.uid() = it.responsavel_id then return true; end if;
  if it.modelo_id is not null then
    v_resp := public.pc_item_responsaveis(it.modelo_id);
    if coalesce(array_length(v_resp, 1), 0) > 0 then return auth.uid() = any(v_resp); end if;
  end if;
  return public.pode_editar_etapa(it.processo_etapa_id);
end $$;
grant execute on function public.pode_marcar_item(uuid) to authenticated;

-- a mensagem de "sem permissão" cita também o responsável do item
create or replace function public.pc_trava_checklist()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_area text; v_donos uuid[];
begin
  if auth.uid() is null or pg_trigger_depth() > 1 or current_setting('pc.rpc', true) = 'on' then return new; end if;
  if (new.feito is distinct from old.feito
      or (new.feito and old.feito and new.feito_em is distinct from old.feito_em))
     and not public.pode_marcar_item(old.id) then
    v_donos := case when old.responsavel_id is not null then array[old.responsavel_id] else '{}'::uuid[] end
               || case when old.modelo_id is not null then coalesce(public.pc_item_responsaveis(old.modelo_id), '{}'::uuid[]) else '{}'::uuid[] end;
    if coalesce(array_length(v_donos, 1), 0) > 0 then
      raise exception 'Sem permissão: este item é de %', (select string_agg(p.nome, ' / ') from public.profiles p
                                                            where p.id = any(v_donos));
    end if;
    select area into v_area from public.processo_etapas where id = old.processo_etapa_id;
    raise exception 'Sem permissão: só quem é de % (ou responsável/administrador) pode marcar este item', coalesce(v_area, '—');
  end if;
  if new.feito and new.feito_em is not null and (new.feito_em at time zone 'America/Sao_Paulo')::date > public.hoje_br() then
    raise exception 'A data em que foi feito não pode ser no futuro';
  end if;
  if new.prazo_em is distinct from old.prazo_em and not public.is_admin() then
    raise exception 'Sem permissão: só um administrador pode alterar o prazo de um item';
  end if;
  return new;
end $$;

-- demanda cancelada (trocou de responsável) não volta a abrir/concluir quando o item muda
create or replace function public.pc_checklist_demandas()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.feito is distinct from old.feito then
    update public.mensagens
       set demanda_status = case when new.feito then 'concluida' else 'aberta' end,
           demanda_concluida_em = case when new.feito then now() end
     where checklist_id = new.id and demanda_status <> 'cancelada'
       and demanda_status is distinct from (case when new.feito then 'concluida' else 'aberta' end);
  end if;
  perform public.pc_verificar_avisos(new.processo_etapa_id);
  return null;
end $$;

-- texto do modelo
update public.checklist_modelo m
   set descricao = 'Feito por quem conduziu o Sourcing (sem Sourcing: Alycia). '
       || regexp_replace(coalesce(m.descricao, ''), '^Feito por quem conduziu o Sourcing \(sem Sourcing: Alycia\)\. ', '')
  from public.etapas e
 where e.id = m.etapa_id and e.nome = 'Simulação' and m.ativo
   and m.titulo in ('Cotação · Solicitação de frete internacional', 'Cotação · Solicitação de frete rodoviário');

update public.processo_checklist c
   set descricao = m.descricao
  from public.checklist_modelo m, public.processo_etapas pe
 where m.id = c.modelo_id and pe.id = c.processo_etapa_id and not c.feito
   and pe.nome = 'Simulação' and pe.status <> 'concluida'
   and c.id in (select public.pc_itens_frete(pe.id));

-- processos que já estão na Simulação
do $$
declare r record; n int := 0; v_reenvio boolean;
begin
  perform set_config('pc.rpc', 'on', true);
  for r in
    select c.id, c.avisado_em, public.pc_resp_sourcing(pe.processo_id) resp
      from public.processo_etapas pe
      join public.processos p on p.id = pe.processo_id
      join public.processo_checklist c on c.id in (select public.pc_itens_frete(pe.id))
     where pe.nome = 'Simulação' and pe.status = 'em_andamento' and p.status in ('ativo', 'pausado')
       and not c.feito
  loop
    continue when r.resp is null;
    continue when exists (select 1 from public.processo_checklist x where x.id = r.id and x.responsavel_id = r.resp);
    v_reenvio := r.avisado_em is not null;
    if v_reenvio then
      update public.mensagens set demanda_status = 'cancelada', demanda_concluida_em = now()
       where checklist_id = r.id and demanda_status = 'aberta' and demanda_para <> r.resp;
    end if;
    update public.processo_checklist set responsavel_id = r.resp,
           avisado_em = case when v_reenvio then null else avisado_em end
     where id = r.id;
    if v_reenvio then perform public.pc_avisar_item(r.id); end if;
    n := n + 1;
  end loop;
  perform set_config('pc.rpc', 'off', true);
  raise notice '% itens de frete passados para quem fez o Sourcing', n;
end $$;

-- conferência (é este resultado que aparece no SQL Editor)
select p.codigo, p.cliente, c.titulo, coalesce(pr.nome, '(padrão: Alycia)') as responsavel,
       case when c.avisado_em is not null then 'demanda enviada' else 'aguardando item anterior' end as situacao
  from public.processo_etapas pe
  join public.processos p on p.id = pe.processo_id
  join public.processo_checklist c on c.id in (select public.pc_itens_frete(pe.id))
  left join public.profiles pr on pr.id = c.responsavel_id
 where pe.nome = 'Simulação' and pe.status = 'em_andamento' and p.status in ('ativo', 'pausado')
 and not c.feito
 order by p.codigo, c.ordem;
