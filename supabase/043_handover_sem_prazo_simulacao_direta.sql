-- 043 — Revisão do documento "Alteração Sistema - Rota" (versão 2, 03/12)
--
--   1. Handover sem prazo: a etapa e os itens não têm data prevista nem tempo total.
--      Checklist novo (7 atividades); cada item guarda a data em que foi feito (feito_em, editável).
--   2. Handover: responsável padrão = Rodrigo (CX), se ainda não houver.
--   3. Pastas do Handover: também para quem é de Agenciamento ou Desembaraço (cargo).
--      A aba Ordem (valores) continua só com o acesso ao Handover.
--   4. Plano Simulação: o processo já nasce na Simulação, com a Alycia (sem Distribuição nem Sourcing).
--      Os processos do plano Simulação parados na Distribuição seguem para a Simulação agora.
--   5. Planilha da simulação (anexo categoria 'planilha_simulacao'): o CS recebe aviso no sino.
--
-- Rodar DEPOIS da 042. Pode rodar mais de uma vez.

begin;

-- 1. Handover sem prazo + checklist novo ------------------------------------------------------
do $$
declare v_ho int;
begin
  select id into v_ho from public.etapas where nome = 'Handover';
  if v_ho is null then raise exception 'Etapa "Handover" não encontrada: rode a 038 antes'; end if;

  update public.etapas
     set prazo_dias_uteis = null, prazo_flex = null, prazo_full = null, prazo_premium = null,
         prazo_simulacao = null, prazo_com_certificacao = null
   where id = v_ho;

  -- processos que estão (ou vão chegar) no Handover perdem a data prevista
  update public.processo_etapas
     set prazo_dias_uteis = null, prazo_em = null
   where etapa_id = v_ho and status <> 'concluida';

  if not exists (select 1 from public.checklist_modelo where etapa_id = v_ho and ordem = 300 and titulo = 'Verificação de documentação') then
    update public.checklist_modelo set ativo = false where etapa_id = v_ho and ativo;
    insert into public.checklist_modelo
      (etapa_id, ordem, titulo, descricao, ativo, planos, dias_flex, dias_full, dias_premium, dias_simulacao)
    values
      (v_ho, 300, 'Verificação de documentação', 'Documentos na pasta Handover › Documentação.', true, null, null, null, null, null),
      (v_ho, 310, 'Auditoria de fábrica', 'Relatório na pasta Handover › Auditoria de fábrica.', true, null, null, null, null, null),
      (v_ho, 320, 'Solicitação de pagamento · entrada', 'Comprovantes na pasta Handover › Pagamento.', true, null, null, null, null, null),
      (v_ho, 330, 'Controle de qualidade', 'Inspeção na pasta Handover › Controle de qualidade.', true, null, null, null, null, null),
      (v_ho, 340, 'Solicitação de pagamento · saldo', 'Comprovantes na pasta Handover › Pagamento.', true, null, null, null, null, null),
      (v_ho, 350, 'Fechamento de frete', null, true, null, null, null, null, null),
      (v_ho, 360, 'Embarque', null, true, null, null, null, null, null);
  end if;

  -- refaz o checklist de quem ainda não concluiu o Handover (itens já feitos ficam no histórico)
  perform public.sincronizar_checklist(pe.processo_id)
     from public.processo_etapas pe
    where pe.etapa_id = v_ho and pe.status <> 'concluida';
  update public.processo_checklist c
     set prazo_em = null
    from public.processo_etapas pe
   where pe.id = c.processo_etapa_id and pe.etapa_id = v_ho and pe.status <> 'concluida' and not c.feito;
end $$;

-- a data em que o item foi feito pode ser corrigida por quem pode marcar o item
create or replace function public.pc_trava_checklist()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_area text;
begin
  if auth.uid() is null or pg_trigger_depth() > 1 or current_setting('pc.rpc', true) = 'on' then return new; end if;
  if (new.feito is distinct from old.feito
      or (new.feito and old.feito and new.feito_em is distinct from old.feito_em))
     and not public.pode_marcar_item(old.id) then
    if old.modelo_id is not null and coalesce(array_length(public.pc_item_responsaveis(old.modelo_id), 1), 0) > 0 then
      raise exception 'Sem permissão: este item é de %', (select string_agg(p.nome, ' / ') from public.profiles p
                                                            where p.id = any(public.pc_item_responsaveis(old.modelo_id)));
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

-- 2. Handover: Rodrigo (CX) como responsável padrão -------------------------------------------
do $$
declare v_rod uuid[];
begin
  select array_agg(id) into v_rod from public.profiles
   where tipo = 'equipe' and ativo and public.pc_normaliza(split_part(trim(nome), ' ', 1)) = 'rodrigo';
  if coalesce(array_length(v_rod, 1), 0) <> 1 then
    raise notice 'Rodrigo não encontrado (ou mais de um): responsável do Handover não alterado';
    return;
  end if;
  update public.etapas set responsaveis_padrao = v_rod, responsaveis_label = 'Rodrigo'
   where nome = 'Handover' and coalesce(array_length(responsaveis_padrao, 1), 0) = 0;
  update public.processo_etapas pe set responsaveis = v_rod, responsaveis_label = 'Rodrigo'
    from public.processos p
   where p.id = pe.processo_id and pe.nome = 'Handover' and pe.status <> 'concluida'
     and p.status in ('ativo', 'pausado') and coalesce(array_length(pe.responsaveis, 1), 0) = 0;
end $$;

-- 3. Pastas do Handover também para Agenciamento e Desembaraço --------------------------------
create or replace function public.pc_ve_topico_de(p_user uuid, p_topico text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.tipo = 'equipe' and (
             p_topico is null
          or p.admin
          or case
               when p_topico like 'handover:%' then p.acesso_handover
                    or public.pc_normaliza(coalesce(p.cargo, '')) ~ '^(agenciamento|desembaraco)'
               when p_topico like 'pre:%'      then p.acesso_pre_embarque
               else true
             end)
      from public.profiles p where p.id = p_user), false)
$$;
revoke all on function public.pc_ve_topico_de(uuid, text) from public, anon, authenticated;

-- 4. Plano Simulação nasce na Simulação ---------------------------------------------------------
-- pula as etapas anteriores (sem início nem prazo: não contam como feitas por ninguém) e abre a etapa
create or replace function public.pc_pular_para(p_processo uuid, p_etapa text, p_texto text)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_pe public.processo_etapas;
begin
  select * into v_pe from public.processo_etapas
   where processo_id = p_processo and nome = p_etapa and status = 'pendente' order by ordem limit 1;
  if v_pe.id is null then return false; end if;
  update public.processo_etapas
     set status = 'concluida', iniciado_em = null, prazo_em = null, concluido_em = now(), concluido_por = null
   where processo_id = p_processo and ordem < v_pe.ordem and status <> 'concluida';
  perform public.pc_iniciar_etapa(v_pe.id);
  insert into public.processo_eventos (processo_id, tipo, texto) values (p_processo, 'avanco', p_texto);
  return true;
end $$;
revoke all on function public.pc_pular_para(uuid, text, text) from public, anon, authenticated;

create or replace function public.criar_processo_solicitacao(
  p_cliente text, p_plano text, p_descricao text default null, p_certificacao boolean default false,
  p_cliente_id uuid default null, p_contato text default null, p_gerenciamento text default null,
  p_dados jsonb default null)
returns uuid language plpgsql security definer set search_path = public as $$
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

  if p_plano = 'Handover' then
    perform public.pc_pular_para(v_id, 'Handover', 'Plano Handover: o cliente já chega fechando a ordem');
  elsif p_plano = 'Simulação' then
    perform public.pc_pular_para(v_id, 'Simulação', 'Plano Simulação: vai direto para a Simulação');
  end if;

  perform set_config('pc.rpc', 'off', true);
  return v_id;
end $$;
revoke all on function public.criar_processo_solicitacao(text, text, text, boolean, uuid, text, text, jsonb) from public, anon;
grant execute on function public.criar_processo_solicitacao(text, text, text, boolean, uuid, text, text, jsonb) to authenticated;

-- os que já estão parados na Distribuição com plano Simulação
do $$
declare r record;
begin
  for r in
    select p.id from public.processos p
      join public.processo_etapas pe on pe.processo_id = p.id and pe.status = 'em_andamento' and pe.nome = 'Distribuição'
     where p.plano = 'Simulação' and p.status = 'ativo'
  loop
    perform public.pc_pular_para(r.id, 'Simulação', 'Plano Simulação: vai direto para a Simulação');
  end loop;
end $$;

-- 5. Planilha da simulação avisa o CS ------------------------------------------------------------
create or replace function public.pc_tg_planilha_simulacao()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_pr public.processos; v_cs uuid[];
begin
  if new.categoria is distinct from 'planilha_simulacao' or new.processo_id is null then return null; end if;
  select * into v_pr from public.processos where id = new.processo_id;

  -- CS = quem responde pelo feedback do cliente neste processo; se não houver, quem tem cargo CS
  select coalesce(array_agg(distinct x), '{}') into v_cs from (
    select coalesce(c.responsavel_id, r.x) x
      from public.processo_checklist c
      join public.processo_etapas pe on pe.id = c.processo_etapa_id
      left join lateral unnest(case when c.responsavel_id is null and c.modelo_id is not null
                                    then public.pc_item_responsaveis(c.modelo_id) end) r(x) on true
     where pe.processo_id = new.processo_id and pe.nome = 'Simulação' and c.titulo ilike '%feedback%'
  ) t join public.profiles p on p.id = t.x and p.tipo = 'equipe' and p.ativo;
  if coalesce(array_length(v_cs, 1), 0) = 0 then
    select coalesce(array_agg(id), '{}') into v_cs from public.profiles
     where tipo = 'equipe' and ativo and public.pc_normaliza(coalesce(cargo, '')) in ('cs', 'customer success', 'sucesso do cliente');
  end if;

  perform public.pc_notificar(v_cs, new.processo_id, 'planilha',
    public.pc_nome(auth.uid()) || ' anexou a planilha da simulação · ' || v_pr.codigo || ' · ' || v_pr.cliente,
    '/processos/' || new.processo_id || '?tab=comentarios&pasta=simulacao:montagem');
  return null;
end $$;
revoke all on function public.pc_tg_planilha_simulacao() from public, anon, authenticated;
drop trigger if exists pc_planilha_simulacao on public.anexos;
create trigger pc_planilha_simulacao after insert on public.anexos
  for each row when (new.categoria = 'planilha_simulacao')
  execute function public.pc_tg_planilha_simulacao();

commit;

notify pgrst, 'reload schema';

-- conferência
select 'handover sem prazo' as item, (select prazo_dias_uteis is null from public.etapas where nome = 'Handover')::text as ok
union all select 'itens do handover', (select count(*) from public.checklist_modelo m join public.etapas e on e.id = m.etapa_id
                                       where e.nome = 'Handover' and m.ativo)::text
union all select 'responsável do handover', (select coalesce(responsaveis_label, '—') from public.etapas where nome = 'Handover')
union all select 'simulação ainda na distribuição', (select count(*) from public.processos p join public.processo_etapas pe
                    on pe.processo_id = p.id and pe.status = 'em_andamento' and pe.nome = 'Distribuição'
                   where p.plano = 'Simulação' and p.status = 'ativo')::text
union all select 'veem pastas do handover pelo cargo', coalesce((select string_agg(nome || ' (' || cargo || ')', ', ') from public.profiles
                   where tipo = 'equipe' and ativo and public.pc_normaliza(coalesce(cargo, '')) ~ '^(agenciamento|desembaraco)'), 'ninguém')
union all select 'cargo projetos (lista da distribuição)', coalesce((select string_agg(nome, ', ' order by nome) from public.profiles
                   where tipo = 'equipe' and ativo and public.pc_normaliza(coalesce(cargo, '')) = 'projetos'), 'ninguém')
union all select 'trigger planilha', (select count(*) from pg_trigger where tgname = 'pc_planilha_simulacao')::text;
