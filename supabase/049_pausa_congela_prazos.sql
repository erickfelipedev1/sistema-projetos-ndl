-- 049 — Pausar o processo congela os prazos; retomar continua de onde parou (pedido da Ana Clara)
--
-- Antes: pausar só mudava o status. As datas não mudavam e o processo voltava atrasado.
-- Agora, ao retomar, os dias úteis parados são somados a:
--   • prazo da etapa em andamento (menos etapa com "data de chegada", que é data real, ex.: ETA);
--   • prazo dos itens ainda não feitos dessa etapa;
--   • demandas abertas do processo;
--   • data de entrega do projeto.
-- Ex.: Sourcing de 15 d.u. pausado com 9 usados em 14/12/2026 e retomado em 04/01/2027 → vence 12/01/2027.
--
-- Os dias ficam guardados na etapa (dias_pausados), para o recálculo de prazos não desfazer o ajuste.
-- Processos que já estão pausados: conta desde a pausa registrada no histórico; sem registro, desde hoje.
-- Processos que já tinham sido retomados antes desta SQL não são alterados.
--
-- Pode rodar mais de uma vez.

begin;

alter table public.processos add column if not exists pausado_em timestamptz;
alter table public.processo_etapas add column if not exists dias_pausados int not null default 0;

-- 1. Processos já pausados ---------------------------------------------------------------------
update public.processos p
   set pausado_em = coalesce((select max(ev.created_at) from public.processo_eventos ev
                               where ev.processo_id = p.id and ev.tipo = 'status' and ev.texto like 'Processo pausado%'), now())
 where p.status = 'pausado' and p.pausado_em is null;

-- 2. Recálculos passam a considerar os dias pausados -------------------------------------------
create or replace function public.pc_avaliar_espera(p_pe_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  pe public.processo_etapas;
  v_prox public.processo_checklist;
  v_resp public.processo_checklist;
  v_prox_nlg boolean := false;
  v_resp_nlg boolean := false;
  v_nlg_pend boolean := false;
  v_dias int;
begin
  select * into pe from public.processo_etapas where id = p_pe_id;
  if pe.id is null then return; end if;

  if pe.status <> 'em_andamento' then
    if pe.aguardando_cliente or pe.aguardando_nlg or pe.retomado_em is not null then
      update public.processo_etapas set aguardando_cliente = false, aguardando_nlg = false, aguardando_desde = null, retomado_em = null
       where id = pe.id;
    end if;
    return;
  end if;

  select * into v_prox from public.processo_checklist
   where processo_etapa_id = pe.id and not feito order by ordem limit 1;
  if v_prox.id is not null and v_prox.modelo_id is not null then
    select coalesce(m.aguarda_nlg, false) into v_prox_nlg from public.checklist_modelo m where m.id = v_prox.modelo_id;
  end if;

  select c.* into v_resp from public.processo_checklist c
    left join public.checklist_modelo m on m.id = c.modelo_id
   where c.processo_etapa_id = pe.id and c.feito and (c.aguarda_cliente or coalesce(m.aguarda_nlg, false))
   order by c.feito_em desc nulls last limit 1;
  if v_resp.id is not null and v_resp.modelo_id is not null then
    select coalesce(m.aguarda_nlg, false) and not v_resp.aguarda_cliente into v_resp_nlg
      from public.checklist_modelo m where m.id = v_resp.modelo_id;
  end if;

  -- resposta da NLG que chegou antes de a outra solicitação sair: ainda não é retomada
  select exists (select 1 from public.processo_checklist c join public.checklist_modelo m on m.id = c.modelo_id
                  where c.processo_etapa_id = pe.id and not c.feito and m.aguarda_nlg) into v_nlg_pend;

  if v_prox.id is not null and (v_prox.aguarda_cliente or v_prox_nlg) then
    -- esperando o cliente ou a NLG: prazo pausado (cobrança semanal só para o cliente)
    if not (pe.aguardando_cliente or pe.aguardando_nlg) then
      update public.processo_etapas
         set aguardando_cliente = v_prox.aguarda_cliente, aguardando_nlg = not v_prox.aguarda_cliente,
             aguardando_desde = now(), ultima_cobranca = null, retomado_em = null,
             prazo_em = case when prazo_editavel then prazo_em else null end
       where id = pe.id;
      insert into public.processo_eventos (processo_id, tipo, texto)
      values (pe.processo_id, 'espera',
              case when v_prox.aguarda_cliente then split_part(regexp_replace(v_prox.titulo, '^\d+º\s*', ''), ' — ', 1)
                   else 'Aguardando a NLG: cotação de frete (prazo da etapa parado)' end);
    elsif pe.aguardando_cliente <> v_prox.aguarda_cliente then
      update public.processo_etapas
         set aguardando_cliente = v_prox.aguarda_cliente, aguardando_nlg = not v_prox.aguarda_cliente
       where id = pe.id;
    end if;

  elsif v_resp.id is not null and not (v_resp_nlg and v_nlg_pend) then
    -- respondeu: novo prazo a partir da resposta
    if pe.aguardando_cliente or pe.aguardando_nlg or pe.retomado_em is distinct from v_resp.feito_em then
      v_dias := coalesce(v_resp.prazo_depois, 1);
      update public.processo_etapas
         set aguardando_cliente = false, aguardando_nlg = false, aguardando_desde = null, retomado_em = v_resp.feito_em,
             prazo_em = case when prazo_editavel then prazo_em
                             else public.add_dias_uteis((coalesce(v_resp.feito_em, now()) at time zone 'America/Sao_Paulo')::date, v_dias) end
       where id = pe.id;
      if pe.aguardando_cliente or pe.aguardando_nlg then
        insert into public.processo_eventos (processo_id, tipo, texto)
        values (pe.processo_id, 'espera',
                case when v_resp_nlg then 'NLG respondeu' else 'Cliente respondeu' end || ' — '
                || case when v_dias = 1 then '1 dia útil' else v_dias || ' dias úteis' end || ' para concluir a etapa');
      end if;
    end if;

  elsif pe.aguardando_cliente or pe.aguardando_nlg or pe.retomado_em is not null then
    -- voltou para antes da espera: prazo original da etapa
    update public.processo_etapas
       set aguardando_cliente = false, aguardando_nlg = false, aguardando_desde = null, retomado_em = null,
           prazo_em = case when prazo_editavel then prazo_em
                           else public.add_dias_uteis((iniciado_em at time zone 'America/Sao_Paulo')::date, prazo_dias_uteis + dias_pausados) end
     where id = pe.id;
  end if;
end $$;

create or replace function public.recalcular_prazos(p_processo_id uuid)
returns void language plpgsql as $$
declare
  v_plano text;
  v_cert boolean;
begin
  select plano, certificacao into v_plano, v_cert from public.processos where id = p_processo_id;

  update public.processo_etapas pe
     set prazo_dias_uteis = public.prazo_etapa(e, v_plano, v_cert)
    from public.etapas e
   where pe.etapa_id = e.id
     and pe.processo_id = p_processo_id
     and pe.status <> 'concluida';

  update public.processo_etapas pe
     set prazo_em = public.add_dias_uteis((pe.iniciado_em at time zone 'America/Sao_Paulo')::date, pe.prazo_dias_uteis + pe.dias_pausados)
   where pe.processo_id = p_processo_id
     and pe.status = 'em_andamento'
     and not pe.prazo_editavel
     and not pe.aguardando_cliente
     and not pe.aguardando_nlg
     and pe.retomado_em is null;
end $$;

create or replace function public.pc_prazos_itens(p_pe_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_plano text; v_ini date; v_pausa int;
begin
  select p.plano, (coalesce(pe.iniciado_em, now()) at time zone 'America/Sao_Paulo')::date, pe.dias_pausados
    into v_plano, v_ini, v_pausa
    from public.processo_etapas pe join public.processos p on p.id = pe.processo_id
   where pe.id = p_pe_id;
  if v_plano is null or v_ini is null then return; end if;

  update public.processo_checklist c
     set prazo_em = public.add_dias_uteis(v_ini, x.acum + v_pausa)
    from (
      select c2.id,
             (sum(case v_plano when 'Flex' then m.dias_flex when 'Full' then m.dias_full
                               when 'Simulação' then m.dias_simulacao else m.dias_premium end)
                over (order by c2.ordem, c2.id))::int as acum
        from public.processo_checklist c2
        join public.checklist_modelo m on m.id = c2.modelo_id and (m.ativo or c2.feito)
       where c2.processo_etapa_id = p_pe_id
         and case v_plano when 'Flex' then m.dias_flex when 'Full' then m.dias_full
                          when 'Simulação' then m.dias_simulacao else m.dias_premium end is not null
    ) x
   where c.id = x.id and not c.feito;
end $$;
revoke all on function public.pc_prazos_itens(uuid) from public, anon, authenticated;

-- etapa que começa (ou recomeça) zera os dias pausados; ninguém muda esse número direto pelo app
create or replace function public.pc_tg_dias_pausados()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.iniciado_em is distinct from old.iniciado_em then
    new.dias_pausados := 0;
  elsif auth.uid() is not null and pg_trigger_depth() = 1 and coalesce(current_setting('pc.rpc', true), '') <> 'on' then
    new.dias_pausados := old.dias_pausados;
  end if;
  return new;
end $$;
revoke all on function public.pc_tg_dias_pausados() from public, anon, authenticated;
drop trigger if exists pc_dias_pausados on public.processo_etapas;
create trigger pc_dias_pausados before update on public.processo_etapas
  for each row execute function public.pc_tg_dias_pausados();

-- 3. Pausar guarda a data; retomar soma os dias parados ----------------------------------------
create or replace function public.pc_tg_marca_pausa()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    new.pausado_em := case
      when new.status = 'pausado'   then coalesce(old.pausado_em, now())
      when new.status = 'cancelado' then old.pausado_em   -- pausado e cancelado: se reativar, desconta tudo
      else null end;
  elsif auth.uid() is not null then
    new.pausado_em := old.pausado_em;
  end if;
  return new;
end $$;
revoke all on function public.pc_tg_marca_pausa() from public, anon, authenticated;
drop trigger if exists pc_marca_pausa on public.processos;
create trigger pc_marca_pausa before update on public.processos
  for each row execute function public.pc_tg_marca_pausa();

create or replace function public.pc_tg_retomada()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_hoje date := public.hoje_br();
  v_desde date := (old.pausado_em at time zone 'America/Sao_Paulo')::date;
  v_dias int := public.dias_uteis_entre(v_desde, v_hoje);
begin
  if v_dias <= 0 then return null; end if;

  -- o que começou durante a pausa só desconta a partir do próprio início
  update public.processo_checklist c
     set prazo_em = public.add_dias_uteis(c.prazo_em, public.dias_uteis_entre(
           greatest(v_desde, (pe.iniciado_em at time zone 'America/Sao_Paulo')::date), v_hoje))
    from public.processo_etapas pe
   where pe.id = c.processo_etapa_id and pe.processo_id = new.id and pe.status = 'em_andamento'
     and not c.feito and c.prazo_em is not null;

  update public.processo_etapas pe
     set dias_pausados = pe.dias_pausados + public.dias_uteis_entre(
           greatest(v_desde, (pe.iniciado_em at time zone 'America/Sao_Paulo')::date), v_hoje),
         prazo_em = case when pe.prazo_editavel then pe.prazo_em
                         else public.add_dias_uteis(pe.prazo_em, public.dias_uteis_entre(
                                greatest(v_desde, (pe.iniciado_em at time zone 'America/Sao_Paulo')::date,
                                         (pe.retomado_em at time zone 'America/Sao_Paulo')::date), v_hoje)) end
   where pe.processo_id = new.id and pe.status = 'em_andamento';

  update public.mensagens m
     set demanda_prazo = public.add_dias_uteis(m.demanda_prazo, public.dias_uteis_entre(
           greatest(v_desde, (m.created_at at time zone 'America/Sao_Paulo')::date), v_hoje))
   where m.processo_id = new.id and m.demanda_status = 'aberta' and m.demanda_prazo is not null;

  update public.processos set data_entrega = public.add_dias_uteis(data_entrega, v_dias)
   where id = new.id and data_entrega is not null;

  insert into public.processo_eventos (processo_id, tipo, texto)
  values (new.id, 'prazo', 'Prazos ajustados pela pausa: +' || v_dias || case when v_dias = 1 then ' dia útil' else ' dias úteis' end
          || ' (parado desde ' || to_char(v_desde, 'DD/MM/YYYY') || ')');
  return null;
end $$;
revoke all on function public.pc_tg_retomada() from public, anon, authenticated;
-- o nome vem depois de pc_processo_demandas (041) de propósito: ao reativar, as demandas reabrem antes do ajuste
drop trigger if exists pc_retomada on public.processos;
create trigger pc_retomada after update of status on public.processos
  for each row when (new.status = 'ativo' and old.status in ('pausado', 'cancelado') and old.pausado_em is not null)
  execute function public.pc_tg_retomada();

commit;

notify pgrst, 'reload schema';

-- conferência: processos pausados agora e desde quando a pausa conta
select p.codigo, p.cliente, (p.pausado_em at time zone 'America/Sao_Paulo')::date as pausado_desde,
       pe.nome as etapa, pe.prazo_em as prazo_atual,
       public.add_dias_uteis(pe.prazo_em, public.dias_uteis_entre(
         greatest((p.pausado_em at time zone 'America/Sao_Paulo')::date, (pe.iniciado_em at time zone 'America/Sao_Paulo')::date,
                  (pe.retomado_em at time zone 'America/Sao_Paulo')::date), public.hoje_br())) as prazo_se_retomar_hoje
  from public.processos p
  left join public.processo_etapas pe on pe.processo_id = p.id and pe.status = 'em_andamento'
 where p.status = 'pausado'
 order by p.codigo;
