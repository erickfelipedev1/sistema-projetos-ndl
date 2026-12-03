-- 040 — Simulação com a Alycia
-- 1. O responsável padrão da etapa Simulação ainda era o da antiga "Apresentação da estimativa" (Fernando):
--    passa a ser a Alycia, como na reunião de 27/11 (vale para processos novos).
-- 2. Processos que já estavam em "Apresentação da estimativa" e viraram Simulação na 038 passam para a Alycia,
--    com o prazo novo de 5 d.u. contado a partir de hoje (o início da etapa fica como estava).
do $$
declare v_aly uuid[];
begin
  select array_agg(id) into v_aly from public.profiles
   where tipo = 'equipe' and public.pc_normaliza(split_part(trim(nome), ' ', 1)) = 'alycia';
  if coalesce(array_length(v_aly, 1), 0) = 0 then
    raise exception 'Não achei a Alycia em profiles (nome começando com Alycia)';
  end if;

  update public.etapas set responsaveis_padrao = v_aly, responsaveis_label = 'Alycia'
   where nome = 'Simulação';

  update public.processo_etapas pe
     set responsaveis = v_aly,
         responsaveis_label = 'Alycia',
         prazo_dias_uteis = 5,
         prazo_em = public.add_dias_uteis(public.hoje_br(), 5)
    from public.processos p
   where p.id = pe.processo_id and p.status in ('ativo', 'pausado')
     and pe.nome = 'Simulação' and pe.status = 'em_andamento'
     and not (pe.responsaveis @> v_aly and v_aly @> pe.responsaveis);
end $$;

-- conferência
select p.codigo, p.cliente, pe.responsaveis_label, pe.prazo_em
  from public.processo_etapas pe join public.processos p on p.id = pe.processo_id
 where pe.nome = 'Simulação' and pe.status = 'em_andamento' and p.status in ('ativo', 'pausado')
 order by p.codigo;
