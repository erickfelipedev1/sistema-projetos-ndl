-- 051 — Na Distribuição o prazo não corre: só começa quando a Ana Clara direciona (pedido dela, 14/12)
--
--   1. A etapa Distribuição deixa de ter prazo (tinha 1 dia útil). Vale para os processos atuais e os novos.
--   2. Processos antigos que estavam no Sourcing sem nunca terem sido direcionados (sem responsável ou com
--      várias pessoas, nenhum item feito) apareciam em "Aguardando distribuição" com o prazo correndo.
--      Eles voltam para a Distribuição, com o responsável padrão dela, e o Sourcing fica parado, sem datas.
--      As demandas abertas dos itens do Sourcing são canceladas (saem de "Minhas tarefas" dos envolvidos).
--      Ao direcionar, o Sourcing começa naquele dia, com o prazo cheio do plano, e as demandas são criadas de novo.
--   Quem já tem item feito no Sourcing NÃO é mexido: aparece na conferência para decidir caso a caso.
--
-- Rodar DEPOIS da 049. Pode rodar mais de uma vez.

begin;

-- 1. Distribuição sem prazo --------------------------------------------------------------------
do $$
declare v_dist int;
begin
  select id into v_dist from public.etapas where nome = 'Distribuição';
  if v_dist is null then raise exception 'Etapa "Distribuição" não encontrada: rode a 034 antes'; end if;

  update public.etapas
     set prazo_dias_uteis = null, prazo_flex = null, prazo_full = null, prazo_premium = null,
         prazo_simulacao = null, prazo_com_certificacao = null
   where id = v_dist;

  update public.processo_etapas set prazo_dias_uteis = null, prazo_em = null
   where etapa_id = v_dist and status <> 'concluida';

  update public.processo_checklist c set prazo_em = null
    from public.processo_etapas pe
   where pe.id = c.processo_etapa_id and pe.etapa_id = v_dist and pe.status <> 'concluida' and not c.feito;
end $$;

-- 2. Antigos nunca direcionados voltam para a Distribuição --------------------------------------
do $$
declare r record; v_et public.etapas; v_dist uuid;
begin
  select * into v_et from public.etapas where nome = 'Distribuição';
  for r in
    select pe.id, pe.processo_id, pe.ordem, pe.iniciado_em
      from public.processo_etapas pe
      join public.processos p on p.id = pe.processo_id
     where pe.nome = 'Sourcing' and pe.status = 'em_andamento' and p.status in ('ativo', 'pausado')
       and cardinality(pe.responsaveis) <> 1
       and not exists (select 1 from public.processo_checklist c where c.processo_etapa_id = pe.id and c.feito)
       and not exists (select 1 from public.processo_eventos ev
                        where ev.processo_id = p.id and ev.texto like 'Projeto direcionado para %')
  loop
    update public.mensagens m set demanda_status = 'cancelada', demanda_concluida_em = now()
      from public.processo_checklist c
     where c.processo_etapa_id = r.id and m.checklist_id = c.id and m.demanda_status = 'aberta';

    update public.processo_etapas
       set status = 'pendente', iniciado_em = null, prazo_em = null, concluido_em = null, concluido_por = null,
           responsaveis = '{}', responsaveis_label = 'Definido na Distribuição'
     where id = r.id;
    update public.processo_checklist set prazo_em = null, avisado_em = null
     where processo_etapa_id = r.id and not feito;

    select id into v_dist from public.processo_etapas
     where processo_id = r.processo_id and nome = 'Distribuição' order by ordem limit 1;
    if v_dist is null then
      update public.processo_etapas set ordem = ordem + 1000 where processo_id = r.processo_id and ordem >= r.ordem;
      update public.processo_etapas set ordem = ordem - 999 where processo_id = r.processo_id and ordem >= 1000;
      insert into public.processo_etapas (processo_id, etapa_id, ordem, area, nome, tipo, status, iniciado_em,
                                          prazo_dias_uteis, prazo_editavel, responsaveis, responsaveis_label)
      values (r.processo_id, v_et.id, r.ordem, v_et.area, v_et.nome, v_et.tipo, 'em_andamento', coalesce(r.iniciado_em, now()),
              null, false, v_et.responsaveis_padrao, v_et.responsaveis_label);
    else
      update public.processo_etapas
         set status = 'em_andamento', iniciado_em = coalesce(r.iniciado_em, now()), prazo_dias_uteis = null, prazo_em = null,
             concluido_em = null, concluido_por = null,
             responsaveis = v_et.responsaveis_padrao, responsaveis_label = v_et.responsaveis_label
       where id = v_dist;
    end if;

    insert into public.processo_eventos (processo_id, tipo, texto)
    values (r.processo_id, 'prazo', 'Voltou para a Distribuição: o prazo do Sourcing só começa quando o projeto for direcionado');
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

-- conferência: o que está em "Aguardando distribuição" (devem ser os 9, com a Ana e sem prazo)
select p.codigo, p.cliente, p.status, pe.nome as etapa,
       coalesce((select string_agg(x.nome, ' / ' order by x.nome) from public.profiles x where x.id = any(pe.responsaveis)),
                pe.responsaveis_label) as responsavel,
       pe.prazo_em as prazo,
       case when pe.nome = 'Distribuição' then 'ok: prazo só começa ao direcionar'
            else 'ficou no Sourcing: já tem item feito ou já foi direcionado' end as situacao
  from public.processo_etapas pe
  join public.processos p on p.id = pe.processo_id
 where pe.status = 'em_andamento' and p.status in ('ativo', 'pausado')
   and (pe.nome = 'Distribuição' or (pe.nome = 'Sourcing' and cardinality(pe.responsaveis) <> 1))
 order by pe.nome, p.codigo;
