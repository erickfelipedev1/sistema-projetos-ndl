-- 050 — Pasta "Solicitação de simulação" (pedido da Ana Clara, sugestão da Gabriella e da Giovanna)
--
-- Comentário novo na pasta simulacao:solicitacao avisa no sino quem monta a simulação do processo:
-- o responsável do item "Montagem da simulação" (se foi trocado no processo, vale o trocado; senão, o padrão: Alycia).
-- Não cria demanda, não mexe no checklist nem no prazo, e não precisa de resposta.
-- A pasta aparece na tela depois do deploy do app.
--
-- Pode rodar mais de uma vez.

begin;

create or replace function public.pc_quem_monta_simulacao(p_processo uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  with item as (
    select c.responsavel_id, c.modelo_id
      from public.processo_checklist c
      join public.processo_etapas pe on pe.id = c.processo_etapa_id
      join public.checklist_modelo m on m.id = c.modelo_id
     where pe.processo_id = p_processo and pe.nome = 'Simulação' and m.titulo = 'Montagem · Montagem da simulação'
     limit 1
  ), dono as (
    select unnest(case when responsavel_id is not null then array[responsavel_id] else public.pc_item_responsaveis(modelo_id) end) x from item
    union
    -- processo sem o item: padrão de Configurações
    select unnest(public.pc_item_responsaveis(m.id)) from public.checklist_modelo m
     where m.titulo = 'Montagem · Montagem da simulação' and m.ativo and not exists (select 1 from item)
  )
  select coalesce(array_agg(distinct p.id), '{}') from dono join public.profiles p on p.id = dono.x and p.tipo = 'equipe' and p.ativo
$$;
revoke all on function public.pc_quem_monta_simulacao(uuid) from public, anon, authenticated;

create or replace function public.comentar_processo_topico(
  p_processo_id uuid, p_texto text, p_mencionados uuid[] default '{}', p_topico text default null, p_dados jsonb default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_id bigint;
  v_autor uuid := auth.uid();
  v_proc public.processos;
  v_link text;
  v_frete boolean := p_topico in ('simulacao:frete_int', 'simulacao:frete_rod');
  v_pe uuid;
  v_item uuid;
begin
  if not public.is_equipe() then raise exception 'Só a equipe pode comentar'; end if;
  if coalesce(trim(p_texto), '') = '' then raise exception 'Escreva o comentário'; end if;
  if p_topico is not null and p_topico !~ '^(simulacao|handover|pre):[a-z_]+$' then raise exception 'Pasta inválida'; end if;
  if not public.pc_ve_topico(p_topico) then raise exception 'Você não tem acesso a esta pasta'; end if;

  select * into v_proc from public.processos where id = p_processo_id;
  if v_proc.id is null then raise exception 'Processo não encontrado'; end if;

  insert into public.processo_eventos (processo_id, tipo, texto, autor, topico, dados)
  values (p_processo_id, case when v_frete and p_dados is not null then 'solicitacao_frete' else 'comentario' end,
          trim(p_texto), v_autor, p_topico, p_dados)
  returning id into v_id;

  v_link := '/processos/' || p_processo_id || '?tab=comentarios' || coalesce('&pasta=' || p_topico, '');

  perform public.pc_notificar(
    (select array_agg(distinct m) from unnest(coalesce(p_mencionados, '{}')) m), p_processo_id, 'mencao',
    public.pc_nome(v_autor) || ' mencionou você em ' || v_proc.codigo || ' · ' || v_proc.cliente || E'\n' || left(trim(p_texto), 300),
    v_link, p_topico);

  if v_frete and p_dados is not null then
    -- pedido de cotação: vai para a NLG (o app envia ao NowTrace); a solicitação fica feita
    select id into v_pe from public.processo_etapas
     where processo_id = p_processo_id and nome = 'Simulação' and status <> 'concluida' order by ordem limit 1;
    if v_pe is not null then
      v_item := public.pc_item_solicitacao(v_pe, case p_topico when 'simulacao:frete_int' then 'int' else 'rod' end);
      if v_item is not null then
        perform set_config('pc.rpc', 'on', true);
        update public.processo_checklist set feito = true, feito_em = now(), feito_por = v_autor
         where id = v_item and not feito;
        perform set_config('pc.rpc', 'off', true);
      end if;
    end if;
  elsif v_frete then
    -- resposta na pasta do frete fecha a demanda de quem respondeu (demandas antigas do Agenciamento)
    update public.mensagens set demanda_status = 'concluida', demanda_concluida_em = now()
     where processo_id = p_processo_id and topico = p_topico and demanda_para = v_autor and demanda_status = 'aberta';
    -- e avisa quem pediu
    perform public.pc_notificar(
      (select array_agg(distinct e.autor) from public.processo_eventos e
        where e.processo_id = p_processo_id and e.topico = p_topico and e.tipo = 'solicitacao_frete'
          and e.autor is distinct from v_autor),
      p_processo_id, 'mencao',
      public.pc_nome(v_autor) || ' comentou na pasta do frete · ' || v_proc.codigo || ' · ' || v_proc.cliente,
      v_link, p_topico);
  elsif p_topico = 'simulacao:solicitacao' then
    -- pedido para quem monta a simulação: só aviso no sino (quem já foi mencionado não recebe dois)
    perform public.pc_notificar(
      (select array_agg(x) from unnest(public.pc_quem_monta_simulacao(p_processo_id)) x
        where x <> all(coalesce(p_mencionados, '{}'))),
      p_processo_id, 'mencao',
      public.pc_nome(v_autor) || ' enviou uma solicitação de simulação · ' || v_proc.codigo || ' · ' || v_proc.cliente || E'\n' || left(trim(p_texto), 300),
      v_link, p_topico);
  end if;

  return v_id;
end $$;
revoke all on function public.comentar_processo_topico(uuid, text, uuid[], text, jsonb) from public, anon;
grant execute on function public.comentar_processo_topico(uuid, text, uuid[], text, jsonb) to authenticated;

commit;

notify pgrst, 'reload schema';

-- conferência: quem vai receber os avisos por padrão (deve aparecer a Alycia)
select m.titulo as item, p.nome as recebe_o_aviso
  from public.checklist_modelo m
  left join public.profiles p on p.id = any(public.pc_item_responsaveis(m.id)) and p.ativo
 where m.titulo = 'Montagem · Montagem da simulação' and m.ativo;
