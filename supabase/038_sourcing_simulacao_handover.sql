-- 038 — Reunião de 27/11 (documento "Alteração Sistema - Rota")
--
--   Fluxo novo:  Distribuição → Sourcing → Simulação → Handover
--   1. Onboarding sai do fluxo (o CS usa o CRM). Quem está no Onboarding passa para a Distribuição.
--   2. "Projeto (Flex / Premium / Full)" vira "Sourcing": 4 tarefas, 15 d.u. em todos os planos
--        Busca de fornecedores 10 · Montagem da apresentação 1 · Reunião de sourcing 1 · Alinhamento de documentação 3
--   3. "Apresentação da simulação" vira "Simulação" (Projetos, Alycia): 4 tarefas = 5 d.u. (Montagem com 2)
--        Cotação: frete internacional, frete rodoviário · Montagem: montagem da simulação, feedback do cliente (Fernando)
--   4. "Processo / Ordem / Pagamento" vira "Handover" (checklist igual, por enquanto).
--   5. Plano Simulação (sem sourcing): a Distribuição pula o Sourcing e já abre a Simulação.
--   6. Flex = 2 fornecedores (era 1). Recotar desmarca também o checklist da Simulação.
--   7. Dados da solicitação no processo: produtos, CNPJ, endereço, e-mail, data de início e de entrega.
--
-- Pode rodar mais de uma vez: as partes que mexem em dados só rodam na primeira.

-- 1. Dados da solicitação ------------------------------------------------------------
alter table public.processos add column if not exists produtos text;
alter table public.processos add column if not exists cnpj text;
alter table public.processos add column if not exists endereco text;
alter table public.processos add column if not exists email text;
alter table public.processos add column if not exists data_inicio date;
alter table public.processos add column if not exists data_entrega date;

-- 2. Nomes das etapas (na tabela, nos processos e dentro das funções) -------------------
do $$
declare r record; v_def text;
begin
  if not exists (select 1 from public.etapas where nome = 'Projeto (Flex / Premium / Full)') then
    return;   -- já rodou
  end if;

  update public.etapas set nome = 'Sourcing' where nome = 'Projeto (Flex / Premium / Full)';
  update public.etapas set nome = 'Simulação', area = 'Projetos', responsaveis_label = 'Alycia'
   where nome = 'Apresentação da simulação';
  update public.etapas set nome = 'Handover' where nome = 'Processo / Ordem / Pagamento';

  update public.processo_etapas set nome = 'Sourcing' where nome = 'Projeto (Flex / Premium / Full)';
  update public.processo_etapas set nome = 'Simulação' where nome in ('Apresentação da simulação', 'Apresentação da estimativa');
  update public.processo_etapas set nome = 'Handover' where nome = 'Processo / Ordem / Pagamento';

  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and (p.prosrc like '%Projeto (Flex / Premium / Full)%'
         or p.prosrc like '%Apresentação da simulação%'
         or p.prosrc like '%Processo / Ordem / Pagamento%')
  loop
    v_def := pg_get_functiondef(r.oid);
    v_def := replace(v_def, 'Projeto (Flex / Premium / Full)', 'Sourcing');
    v_def := replace(v_def, 'Apresentação da simulação', 'Simulação');
    v_def := replace(v_def, 'Processo / Ordem / Pagamento', 'Handover');
    execute v_def;
  end loop;
end $$;

-- Simulação: responsável padrão = Alycia (se ela tiver conta)
update public.etapas
   set responsaveis_padrao = coalesce((select array_agg(id) from public.profiles
                                        where tipo = 'equipe' and public.pc_normaliza(split_part(trim(nome), ' ', 1)) = 'alycia'), '{}')
 where nome = 'Simulação' and coalesce(array_length(responsaveis_padrao, 1), 0) = 0;

-- 3/4. Prazos e checklists novos (só na primeira vez) ------------------------------------
--   Sourcing 15 d.u. em todos os planos (0 no plano Simulação, que não tem sourcing); Simulação 5
do $$
declare v_src int; v_sim int;
begin
  select id into v_src from public.etapas where nome = 'Sourcing';
  select id into v_sim from public.etapas where nome = 'Simulação';
  if exists (select 1 from public.checklist_modelo where etapa_id = v_src and titulo = 'Busca de fornecedores') then
    return;
  end if;

  update public.etapas
     set prazo_dias_uteis = 15, prazo_flex = 15, prazo_full = 15, prazo_premium = 15, prazo_simulacao = 0,
         prazo_com_certificacao = null
   where id = v_src;
  update public.etapas
     set prazo_dias_uteis = 5, prazo_flex = null, prazo_full = null, prazo_premium = null, prazo_simulacao = null,
         prazo_com_certificacao = null
   where id = v_sim;

  update public.checklist_modelo set ativo = false where etapa_id in (v_src, v_sim) and ativo;

  insert into public.checklist_modelo
    (etapa_id, ordem, titulo, descricao, ativo, planos, dias_flex, dias_full, dias_premium, dias_simulacao, responsaveis_label)
  values
    (v_src, 200, 'Busca de fornecedores',
       'Flex: 2 fornecedores · Full: 3 fornecedores · Premium: 2 fornecedores por segmento. Cadastre cada um na aba Fornecedores, com os documentos.',
       true, array['Flex','Full','Premium'], 10, 10, 10, null, null),
    (v_src, 210, 'Montagem da apresentação', null, true, array['Flex','Full','Premium'], 1, 1, 1, null, null),
    (v_src, 220, 'Reunião de sourcing', null, true, array['Flex','Full','Premium'], 1, 1, 1, null, null),
    (v_src, 230, 'Alinhamento de documentação', null, true, array['Flex','Full','Premium'], 3, 3, 3, null, null),

    (v_sim, 200, 'Cotação · Solicitação de frete internacional',
       'Pedido de cotação ao Agenciamento de Carga (aéreo/marítimo). Produto químico ou com bateria: anexe MSDS / Test report.',
       true, null, 1, 1, 1, 1, 'Alycia'),
    (v_sim, 210, 'Cotação · Solicitação de frete rodoviário',
       'Pedido de cotação do frete rodoviário. Carga IMO: anexe a MSDS.',
       true, null, 1, 1, 1, 1, 'Alycia'),
    (v_sim, 220, 'Montagem · Montagem da simulação',
       'Anexe a planilha da simulação de custos num comentário, com as observações para o CS (NCM, certificação, radar). Ao marcar, o CS recebe o aviso.',
       true, null, 2, 2, 2, 2, 'Alycia'),
    (v_sim, 230, 'Montagem · Feedback do cliente',
       'Registre num comentário o retorno do cliente sobre a simulação.',
       true, null, 1, 1, 1, 1, 'Fernando');
end $$;

-- 5. Segmentos: Flex passa a ter 2 fornecedores -------------------------------------------
create or replace function public.pc_garantir_segmentos(p_processo_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_plano text; v_seg int; v_forn int;
begin
  select plano into v_plano from public.processos where id = p_processo_id;
  if v_plano is null or v_plano = 'Simulação' then return; end if;
  v_seg  := case v_plano when 'Premium' then 6 else 1 end;
  v_forn := case v_plano when 'Premium' then 12 when 'Full' then 3 else 2 end;
  insert into public.processo_segmentos (processo_id, ordem, nome, meta_fornecedores)
  select p_processo_id, g, 'Segmento ' || g, v_forn / v_seg
    from generate_series(1, v_seg) g
  on conflict (processo_id, ordem) do nothing;
end $$;

-- 6. Distribuição: no plano Simulação pula o Sourcing ---------------------------------------
create or replace function public.direcionar_projeto(p_processo_id uuid, p_responsavel uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_atual public.processo_etapas;
  v_pe public.processo_etapas;
  v_sim public.processo_etapas;
  v_proc public.processos;
  v_nome text;
  v_autor uuid := auth.uid();
  v_sem_sourcing boolean;
begin
  perform public.pc_exigir_processo(p_processo_id);   -- confere permissão e liga pc.rpc

  select * into v_proc from public.processos where id = p_processo_id;
  if v_proc.status <> 'ativo' then raise exception 'O processo não está ativo'; end if;
  v_sem_sourcing := v_proc.plano = 'Simulação';

  select * into v_atual from public.processo_etapas
   where processo_id = p_processo_id and status = 'em_andamento' order by ordem limit 1;
  if v_atual.nome is distinct from 'Distribuição' and v_atual.nome is distinct from 'Sourcing' then
    raise exception 'O processo não está na Distribuição nem no Sourcing';
  end if;

  select * into v_pe from public.processo_etapas
   where processo_id = p_processo_id and nome = 'Sourcing' and status <> 'concluida'
   order by ordem limit 1;
  if v_pe.id is null then raise exception 'O processo não tem a etapa de Sourcing'; end if;

  select coalesce(nullif(trim(nome), ''), email) into v_nome
    from public.profiles where id = p_responsavel and tipo = 'equipe';
  if v_nome is null then raise exception 'Pessoa não encontrada na equipe'; end if;

  update public.processo_etapas
     set responsaveis = array[p_responsavel], responsaveis_label = v_nome
   where id = v_pe.id;

  -- itens sem responsável fixo no modelo passam para quem vai conduzir
  update public.processo_checklist c
     set responsavel_id = p_responsavel
    from public.checklist_modelo m
   where c.processo_etapa_id = v_pe.id and c.modelo_id = m.id and not c.feito
     and coalesce(array_length(m.responsaveis, 1), 0) = 0
     and m.responsaveis_label is null;

  insert into public.processo_eventos (processo_id, tipo, texto)
  values (p_processo_id, 'responsavel', 'Projeto direcionado para ' || v_nome);

  -- na Distribuição, direcionar conclui a etapa e já abre o Sourcing
  if v_atual.nome = 'Distribuição' then
    perform public.avancar_processo(p_processo_id, null);
    -- plano Simulação: não há sourcing, segue direto para a Simulação com a pessoa escolhida
    if v_sem_sourcing then
      select * into v_sim from public.processo_etapas
       where processo_id = p_processo_id and nome = 'Simulação' and status = 'pendente' order by ordem limit 1;
      if v_sim.id is not null then
        update public.processo_etapas set responsaveis = array[p_responsavel], responsaveis_label = v_nome where id = v_sim.id;
      end if;
      perform public.avancar_processo(p_processo_id, 'Plano Simulação: sem sourcing');
      v_pe := v_sim;
    end if;
    select * into v_pe from public.processo_etapas where id = v_pe.id;
  end if;

  -- demanda no chat (não manda para si mesmo)
  if v_autor is not null and v_autor <> p_responsavel then
    insert into public.mensagens (conversa_id, autor, texto, processo_id, demanda_para, demanda_prazo, demanda_status)
    values (public.pc_conversa_entre(v_autor, p_responsavel), v_autor,
            v_proc.codigo || ' · ' || v_proc.cliente
              || E'\nProjeto direcionado para você' || coalesce(' (plano ' || v_proc.plano || ')', ''),
            p_processo_id, p_responsavel, v_pe.prazo_em, 'aberta');
  end if;

  perform set_config('pc.rpc', 'off', true);
end $$;

-- 7. Recotar: volta para o Sourcing e desmarca também o checklist da Simulação --------------
create or replace function public.recotar_processo(p_processo_id uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_atual public.processo_etapas;
  v_proj public.processo_etapas;
  v_n int;
begin
  perform public.pc_exigir_processo(p_processo_id);   -- confere permissão e liga pc.rpc

  if not exists (select 1 from public.processos where id = p_processo_id and status = 'ativo') then
    raise exception 'Só dá para recotar um processo ativo';
  end if;
  if exists (select 1 from public.processos where id = p_processo_id and plano = 'Simulação') then
    raise exception 'O plano Simulação não tem sourcing para recotar';
  end if;

  select * into v_atual from public.processo_etapas
   where processo_id = p_processo_id and status = 'em_andamento' order by ordem limit 1;
  if v_atual.id is null or v_atual.nome <> 'Simulação' then
    raise exception 'A recotação é feita na etapa Simulação';
  end if;

  select pe.* into v_proj from public.processo_etapas pe
    join public.etapas e on e.id = pe.etapa_id
   where pe.processo_id = p_processo_id and e.nome = 'Sourcing'
   limit 1;
  if v_proj.id is null then raise exception 'Processo sem etapa de Sourcing'; end if;

  -- da Simulação em diante: volta a ficar pendente (com o prazo atual da configuração) e o checklist desmarcado
  update public.processo_etapas pe
     set status = 'pendente', iniciado_em = null, prazo_em = null, concluido_em = null, concluido_por = null,
         aguardando_cliente = false, aguardando_desde = null, ultima_cobranca = null, retomado_em = null,
         prazo_dias_uteis = coalesce((select public.prazo_etapa(e, p.plano, p.certificacao)
                                        from public.etapas e, public.processos p
                                       where e.id = pe.etapa_id and p.id = pe.processo_id), pe.prazo_dias_uteis)
   where pe.processo_id = p_processo_id and pe.ordem >= v_atual.ordem;

  update public.processo_checklist c
     set feito = false, feito_em = null, feito_por = null, prazo_em = null, avisado_em = null
    from public.processo_etapas pe
   where pe.id = c.processo_etapa_id and pe.processo_id = p_processo_id
     and (pe.id = v_proj.id or pe.ordem >= v_atual.ordem);

  -- Sourcing reabre agora, com o prazo atual do plano
  update public.processo_etapas pe
     set prazo_dias_uteis = coalesce((select public.prazo_etapa(e, p.plano, p.certificacao)
                                        from public.etapas e, public.processos p
                                       where e.id = pe.etapa_id and p.id = pe.processo_id), pe.prazo_dias_uteis)
   where pe.id = v_proj.id;
  update public.processo_etapas
     set status = 'em_andamento', iniciado_em = now(),
         prazo_em = public.add_dias_uteis(public.hoje_br(), prazo_dias_uteis),
         concluido_em = null, concluido_por = null
   where id = v_proj.id;
  perform public.pc_prazos_itens(v_proj.id);

  update public.processos
     set recotacoes = recotacoes + 1, ultima_recotacao_em = now()
   where id = p_processo_id
   returning recotacoes into v_n;

  insert into public.processo_eventos (processo_id, tipo, texto)
  values (p_processo_id, 'recotacao',
          'Recotação ' || v_n || ' em ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY')
          || ' — voltou para "' || v_proj.nome || '" com novo prazo'
          || coalesce(E'\n' || nullif(trim(p_motivo), ''), ''));

  perform set_config('pc.rpc', 'off', true);
end $$;

-- 8. Criar processo já com os dados da solicitação ------------------------------------------
--    Nome novo (a criar_processo_completo antiga continua, então a ordem SQL/deploy não quebra nada)
create or replace function public.criar_processo_solicitacao(
  p_cliente text, p_plano text, p_descricao text default null, p_certificacao boolean default false,
  p_cliente_id uuid default null, p_contato text default null, p_gerenciamento text default null,
  p_dados jsonb default null)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  if not public.is_equipe() then raise exception 'Sem permissão'; end if;
  perform set_config('pc.rpc', 'on', true);
  v_id := public.criar_processo(p_cliente, p_plano, p_descricao, p_certificacao, p_cliente_id);
  update public.processos
     set contato      = nullif(trim(p_contato), ''),
         gerenciamento = nullif(p_gerenciamento, ''),
         produtos     = nullif(trim(p_dados->>'produtos'), ''),
         cnpj         = nullif(trim(p_dados->>'cnpj'), ''),
         endereco     = nullif(trim(p_dados->>'endereco'), ''),
         email        = nullif(trim(p_dados->>'email'), ''),
         data_inicio  = coalesce(nullif(p_dados->>'data_inicio', '')::date, public.hoje_br()),
         data_entrega = nullif(p_dados->>'data_entrega', '')::date
   where id = v_id;
  if nullif(p_gerenciamento, '') is not null then perform public.sincronizar_checklist(v_id); end if;
  perform set_config('pc.rpc', 'off', true);
  return v_id;
end $$;
revoke all on function public.criar_processo_solicitacao(text, text, text, boolean, uuid, text, text, jsonb) from public, anon;
grant execute on function public.criar_processo_solicitacao(text, text, text, boolean, uuid, text, text, jsonb) to authenticated;

-- 9. Processos em andamento (só na primeira vez: enquanto o Onboarding ainda está ativo) ----
do $$
declare r record;
begin
  if not exists (select 1 from public.etapas where nome = 'Onboarding' and ativo) then
    return;
  end if;

  update public.etapas set ativo = false where nome = 'Onboarding';

  update public.processo_segmentos s set meta_fornecedores = 2
    from public.processos p
   where p.id = s.processo_id and p.plano = 'Flex' and p.status in ('ativo', 'pausado') and s.meta_fornecedores = 1;

  perform set_config('pc.rpc', 'on', true);

  -- etapas que ainda não começaram: prazo, área e responsável novos
  update public.processo_etapas pe
     set prazo_dias_uteis = public.prazo_etapa(e, p.plano, p.certificacao)
    from public.etapas e, public.processos p
   where e.id = pe.etapa_id and p.id = pe.processo_id
     and pe.status = 'pendente' and e.nome in ('Sourcing', 'Simulação')
     and p.status in ('ativo', 'pausado');

  update public.processo_etapas pe
     set area = 'Projetos', responsaveis = e.responsaveis_padrao, responsaveis_label = e.responsaveis_label
    from public.etapas e, public.processos p
   where e.id = pe.etapa_id and p.id = pe.processo_id
     and pe.status = 'pendente' and e.nome = 'Simulação' and p.status in ('ativo', 'pausado');

  update public.processo_etapas pe set area = 'Projetos'
    from public.processos p
   where p.id = pe.processo_id and pe.nome = 'Simulação' and pe.status = 'em_andamento'
     and p.status in ('ativo', 'pausado');

  -- checklist novo nas etapas não concluídas (o que já foi feito fica registrado)
  for r in select id from public.processos where status in ('ativo', 'pausado') loop
    perform public.sincronizar_checklist(r.id);
  end loop;
  -- quem já estava na Apresentação já teve a simulação montada: Cotação e Montagem entram feitas
  update public.processo_checklist c
     set feito = true, feito_em = now()
    from public.processo_etapas pe, public.processos p, public.checklist_modelo m
   where pe.id = c.processo_etapa_id and p.id = pe.processo_id and m.id = c.modelo_id
     and pe.nome = 'Simulação' and pe.status = 'em_andamento' and p.status in ('ativo', 'pausado')
     and not c.feito and m.titulo in ('Cotação · Solicitação de frete internacional',
                                      'Cotação · Solicitação de frete rodoviário', 'Montagem · Montagem da simulação');

  for r in
    select pe.id from public.processo_etapas pe join public.processos p on p.id = pe.processo_id
     where pe.status = 'em_andamento' and p.status in ('ativo', 'pausado') and pe.nome in ('Sourcing', 'Simulação')
  loop
    perform public.pc_prazos_itens(r.id);
  end loop;

  -- plano Simulação parado no Sourcing (modelo da 037): segue para a Simulação com a mesma pessoa
  for r in
    select pe.processo_id, pe.responsaveis, pe.responsaveis_label from public.processo_etapas pe
      join public.processos p on p.id = pe.processo_id
     where pe.nome = 'Sourcing' and pe.status = 'em_andamento' and p.status = 'ativo' and p.plano = 'Simulação'
  loop
    update public.processo_etapas set responsaveis = r.responsaveis, responsaveis_label = r.responsaveis_label
     where processo_id = r.processo_id and nome = 'Simulação' and status = 'pendente'
       and coalesce(array_length(r.responsaveis, 1), 0) > 0;
    perform public.avancar_processo(r.processo_id, 'Plano Simulação: sem sourcing');
  end loop;

  -- quem ainda está no Onboarding segue para a Distribuição
  for r in
    select pe.processo_id from public.processo_etapas pe join public.processos p on p.id = pe.processo_id
     where pe.nome = 'Onboarding' and pe.status = 'em_andamento' and p.status = 'ativo'
  loop
    perform public.avancar_processo(r.processo_id, 'O Onboarding saiu do fluxo do Rota 4S (o CS usa o CRM)');
  end loop;

  -- data de início dos processos que já existem = data de abertura
  update public.processos set data_inicio = (created_at at time zone 'America/Sao_Paulo')::date where data_inicio is null;

  perform set_config('pc.rpc', 'off', true);
end $$;
