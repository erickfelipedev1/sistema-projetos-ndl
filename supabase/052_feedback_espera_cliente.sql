-- 052 — "Feedback do cliente" (Simulação) passa a ser item de espera do cliente
--
-- Quando ele for o próximo item pendente, o processo entra em "Aguardando cliente": o prazo da etapa pausa e o
-- sistema pede cobrança semanal. Ao marcar o item (o cliente respondeu), sobra 1 dia útil para concluir a etapa.
-- O item deixa de ter data própria (depende do cliente); os 5 dias úteis da Simulação não mudam.
-- Vale para os processos novos e para os que já estão abertos. Quem já está esperando o feedback entra na
-- espera agora, contando desde o último item feito.
--
-- O prazo depois da resposta (1 d.u.) pode ser trocado em Configurações (vale para os processos novos).
-- Pode rodar mais de uma vez.

begin;

do $$
declare v_mod int[]; r record; v_desde timestamptz;
begin
  select array_agg(m.id) into v_mod
    from public.checklist_modelo m join public.etapas e on e.id = m.etapa_id
   where e.nome = 'Simulação' and m.ativo and m.titulo ilike '%feedback%cliente%';
  if v_mod is null then raise exception 'Item "Feedback do cliente" não encontrado na Simulação'; end if;

  update public.checklist_modelo
     set aguarda_cliente = true, prazo_depois = coalesce(prazo_depois, 1),
         dias_flex = null, dias_full = null, dias_premium = null, dias_simulacao = null
   where id = any(v_mod);

  update public.processo_checklist c
     set aguarda_cliente = true, prazo_depois = m.prazo_depois, prazo_em = null
    from public.checklist_modelo m, public.processo_etapas pe, public.processos p
   where m.id = c.modelo_id and m.id = any(v_mod) and not c.feito
     and pe.id = c.processo_etapa_id and pe.status <> 'concluida'
     and p.id = pe.processo_id and p.status in ('ativo', 'pausado');

  -- quem está na Simulação agora: entra na espera se o feedback for o próximo item
  for r in
    select pe.id from public.processo_etapas pe join public.processos p on p.id = pe.processo_id
     where pe.nome = 'Simulação' and pe.status = 'em_andamento' and p.status in ('ativo', 'pausado')
       and not pe.aguardando_cliente
       and (select c.modelo_id from public.processo_checklist c
             where c.processo_etapa_id = pe.id and not c.feito order by c.ordem limit 1) = any(v_mod)
  loop
    select max(feito_em) into v_desde from public.processo_checklist where processo_etapa_id = r.id and feito;
    perform public.pc_avaliar_espera(r.id);
    update public.processo_etapas set aguardando_desde = coalesce(v_desde, aguardando_desde)
     where id = r.id and aguardando_cliente;
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

-- conferência: processos na Simulação e o que cada um está esperando
select p.codigo, p.cliente, p.status,
       (select c.titulo from public.processo_checklist c where c.processo_etapa_id = pe.id and not c.feito order by c.ordem limit 1) as proximo_item,
       case when pe.aguardando_cliente then 'aguardando cliente' when pe.aguardando_nlg then 'aguardando NLG' else 'com prazo' end as situacao,
       (pe.aguardando_desde at time zone 'America/Sao_Paulo')::date as desde, pe.prazo_em as prazo,
       (select string_agg(m.titulo || ': espera do cliente = ' || case when m.aguarda_cliente then 'sim' else 'não' end, ' / ')
          from public.checklist_modelo m where m.etapa_id = pe.etapa_id and m.ativo and m.titulo ilike '%feedback%cliente%') as configuracao
  from public.processo_etapas pe join public.processos p on p.id = pe.processo_id
 where pe.nome = 'Simulação' and pe.status = 'em_andamento' and p.status in ('ativo', 'pausado')
 order by pe.aguardando_cliente desc, p.codigo;
