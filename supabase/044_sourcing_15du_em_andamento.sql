-- 044 — Sourcing em andamento passa para a regra nova (15 d.u.), contados do início da etapa
--   Vale para processos ativos ou pausados que estão no Sourcing. Recalcula também as etapas
--   seguintes que ainda não começaram (Simulação 5 d.u.; Handover sem prazo).
--   Etapa esperando o cliente (ou já retomada) mantém a data atual, como em qualquer recálculo.
--   Pode rodar mais de uma vez.

-- antes: quantos e com que prazo
select 'antes' as quando, pe.prazo_dias_uteis as prazo_du, count(*) as processos,
       count(*) filter (where pe.prazo_em < public.hoje_br()) as atrasados
  from public.processo_etapas pe join public.processos p on p.id = pe.processo_id
 where pe.nome = 'Sourcing' and pe.status = 'em_andamento' and p.status in ('ativo', 'pausado')
 group by pe.prazo_dias_uteis order by 2;

do $$
declare r record; n int := 0;
begin
  perform set_config('pc.rpc', 'on', true);
  for r in
    select pe.processo_id from public.processo_etapas pe join public.processos p on p.id = pe.processo_id
     where pe.nome = 'Sourcing' and pe.status = 'em_andamento' and p.status in ('ativo', 'pausado')
  loop
    perform public.recalcular_prazos(r.processo_id);
    n := n + 1;
  end loop;
  perform set_config('pc.rpc', 'off', true);
  raise notice '% processos recalculados', n;
end $$;

-- depois (é este resultado que aparece no SQL Editor)
select 'depois' as quando, pe.prazo_dias_uteis as prazo_du, count(*) as processos,
       count(*) filter (where pe.prazo_em < public.hoje_br()) as atrasados,
       count(*) filter (where pe.aguardando_cliente or pe.retomado_em is not null) as data_mantida_espera_cliente,
       min(pe.prazo_em) as menor_prazo, max(pe.prazo_em) as maior_prazo
  from public.processo_etapas pe join public.processos p on p.id = pe.processo_id
 where pe.nome = 'Sourcing' and pe.status = 'em_andamento' and p.status in ('ativo', 'pausado')
 group by pe.prazo_dias_uteis order by 2;
