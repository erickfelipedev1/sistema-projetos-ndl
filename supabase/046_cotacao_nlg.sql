-- 046 — Cotação de frete pela NLG (NowTrace), com a Simulação "Aguardando NLG"
--   Resposta da Ana Clara (04/12): a verificação da NLG é uma etapa própria — o pedido sai do Rota
--   para o NowTrace NLG; o Agenciamento cota o frete internacional e o Transporte, o rodoviário.
--   • Simulação: depois das solicitações de frete (quem fez o Sourcing) entram 2 itens
--     "NLG · Cotação do frete internacional/rodoviário". Enquanto a NLG cota, a etapa fica
--     "Aguardando NLG" com o prazo parado; quando as cotações voltam, faltam 3 d.u. (montagem 2 + feedback 1).
--   • Enviar o pedido de frete marca a solicitação como feita e NÃO cria mais demanda para o
--     Agenciamento dentro do Rota — o pedido vai para o NowTrace (app: enviarCotacaoNLG).
--   • A resposta da NLG chega pela API (service role): vira comentário na pasta do frete, com os
--     arquivos, marca o item da NLG e avisa quem pediu e a Alycia.
--   • Se um dos fretes não for necessário, a Alycia marca o item da NLG como feito.
--   • Processos já na Simulação com alguma solicitação feita seguem no fluxo antigo (sem os itens novos).
--   Pode rodar mais de uma vez.

-- 1. Espera pela NLG --------------------------------------------------------------------------
alter table public.checklist_modelo add column if not exists aguarda_nlg boolean not null default false;
alter table public.processo_etapas  add column if not exists aguardando_nlg boolean not null default false;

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
                           else public.add_dias_uteis((iniciado_em at time zone 'America/Sao_Paulo')::date, prazo_dias_uteis) end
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
     set prazo_em = public.add_dias_uteis((pe.iniciado_em at time zone 'America/Sao_Paulo')::date, pe.prazo_dias_uteis)
   where pe.processo_id = p_processo_id
     and pe.status = 'em_andamento'
     and not pe.prazo_editavel
     and not pe.aguardando_cliente
     and not pe.aguardando_nlg
     and pe.retomado_em is null;
end $$;

-- item da NLG não vira demanda no Rota (quem responde está no NowTrace) e a montagem só é
-- avisada quando as duas cotações voltaram
create or replace function public.pc_verificar_avisos(p_pe_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select c.id from public.processo_checklist c
     left join public.checklist_modelo m on m.id = c.modelo_id
     where c.processo_etapa_id = p_pe_id and not c.feito and c.avisado_em is null
       and not coalesce(m.aguarda_nlg, false)
       -- só depois que todas as cotações da NLG anteriores voltaram
       and not exists (select 1 from public.processo_checklist n
                         join public.checklist_modelo nm on nm.id = n.modelo_id
                        where n.processo_etapa_id = c.processo_etapa_id and n.ordem < c.ordem
                          and not n.feito and nm.aguarda_nlg)
       and (c.responsavel_id is not null or coalesce(array_length(m.responsaveis, 1), 0) > 0 or m.responsaveis_label is not null)
       and coalesce((select a.feito from public.processo_checklist a
                      where a.processo_etapa_id = c.processo_etapa_id and a.ordem < c.ordem
                      order by a.ordem desc limit 1), true)
  loop
    perform public.pc_avisar_item(r.id);
  end loop;
end $$;

-- a view das etapas atuais ganha a coluna (no fim, para o create or replace)
create or replace view public.v_etapas_atuais with (security_invoker = true) as
select pe.id, pe.processo_id, pe.etapa_id, pe.ordem, pe.area, pe.nome, pe.tipo,
       pe.prazo_dias_uteis, pe.prazo_editavel, pe.responsaveis, pe.responsaveis_label,
       pe.iniciado_em, pe.prazo_em,
       p.codigo, p.cliente, p.plano, p.descricao, p.created_at as processo_criado_em,
       public.dias_uteis_entre(public.hoje_br(), pe.prazo_em) as dias_restantes,
       (pe.prazo_em is not null and pe.prazo_em < public.hoje_br()) as atrasada,
       p.certificacao,
       (select count(*)::int from public.processo_checklist c where c.processo_etapa_id = pe.id) as checklist_total,
       (select count(*)::int from public.processo_checklist c where c.processo_etapa_id = pe.id and c.feito) as checklist_feitos,
       p.gerenciamento,
       pe.situacao,
       (select c.titulo from public.processo_checklist c
         where c.processo_etapa_id = pe.id and not c.feito order by c.ordem limit 1) as proxima_acao,
       greatest(pe.iniciado_em,
                (select max(ev.created_at) from public.processo_eventos ev where ev.processo_id = p.id),
                (select max(c.feito_em) from public.processo_checklist c where c.processo_etapa_id = pe.id)) as ultima_atualizacao,
       p.contato,
       pe.aguardando_cliente,
       pe.aguardando_desde,
       pe.ultima_cobranca,
       case when pe.aguardando_cliente
            then (coalesce(pe.ultima_cobranca, pe.aguardando_desde) at time zone 'America/Sao_Paulo')::date + 7 end as proxima_cobranca,
       (pe.aguardando_cliente
        and (coalesce(pe.ultima_cobranca, pe.aguardando_desde) at time zone 'America/Sao_Paulo')::date + 7 <= public.hoje_br()) as cobrar_hoje,
       p.cliente_id,
       pe.aguardando_nlg
from public.processo_etapas pe
join public.processos p on p.id = pe.processo_id
where pe.status = 'em_andamento' and p.status = 'ativo';
grant select on public.v_etapas_atuais to authenticated;

-- 2. Itens da NLG na Simulação ----------------------------------------------------------------
do $$
declare v_sim int;
begin
  select id into v_sim from public.etapas where nome = 'Simulação';
  if v_sim is null then raise exception 'Etapa Simulação não encontrada'; end if;

  insert into public.checklist_modelo
    (etapa_id, ordem, titulo, descricao, ativo, planos, dias_flex, dias_full, dias_premium, dias_simulacao,
     responsaveis_label, aguarda_nlg, prazo_depois)
  select v_sim, x.ordem, x.titulo, x.descricao, true, null, 1, 1, 1, 1, 'Alycia', true, 3
    from (values
      (215, 'NLG · Cotação do frete internacional',
            'Feita pelo Agenciamento da NLG no NowTrace (2 dias úteis). Volta sozinha para a pasta do frete internacional. Se este frete não for necessário, a Alycia marca como feito.'),
      (216, 'NLG · Cotação do frete rodoviário',
            'Feita pelo Transporte da NLG no NowTrace (2 dias úteis). Volta sozinha para a pasta do frete rodoviário. Se este frete não for necessário, a Alycia marca como feito.')
    ) as x(ordem, titulo, descricao)
   where not exists (select 1 from public.checklist_modelo m
                      where m.etapa_id = v_sim and m.titulo = x.titulo and m.ativo);
end $$;

-- o item da NLG que corresponde a uma pasta de frete
create or replace function public.pc_item_nlg(p_pe uuid, p_tipo text)
returns uuid language sql stable security definer set search_path = public as $$
  select c.id from public.processo_checklist c
    join public.checklist_modelo m on m.id = c.modelo_id
   where c.processo_etapa_id = p_pe and m.aguarda_nlg
     and m.titulo = case p_tipo when 'int' then 'NLG · Cotação do frete internacional' else 'NLG · Cotação do frete rodoviário' end
   limit 1
$$;

-- a solicitação de frete (feita por quem conduziu o Sourcing) de uma pasta
create or replace function public.pc_item_solicitacao(p_pe uuid, p_tipo text)
returns uuid language sql stable security definer set search_path = public as $$
  select c.id from public.processo_checklist c
    join public.checklist_modelo m on m.id = c.modelo_id
   where c.processo_etapa_id = p_pe
     and m.titulo = case p_tipo when 'int' then 'Cotação · Solicitação de frete internacional' else 'Cotação · Solicitação de frete rodoviário' end
   limit 1
$$;

-- processos já criados: entram os itens novos onde a Simulação ainda não começou,
-- ou começou e nenhuma solicitação de frete foi feita (os demais seguem no fluxo antigo)
do $$
declare v_sim int;
begin
  select id into v_sim from public.etapas where nome = 'Simulação';
  insert into public.processo_checklist (processo_etapa_id, modelo_id, ordem, titulo, descricao, aguarda_cliente, prazo_depois)
  select pe.id, m.id, m.ordem, m.titulo, m.descricao, false, m.prazo_depois
    from public.processo_etapas pe
    join public.processos p on p.id = pe.processo_id
    join public.checklist_modelo m on m.etapa_id = v_sim and m.ativo and m.aguarda_nlg
   where pe.etapa_id = v_sim and p.status in ('ativo', 'pausado')
     and (pe.status = 'pendente'
          or (pe.status = 'em_andamento'
              and not exists (select 1 from public.processo_checklist c
                                join public.checklist_modelo cm on cm.id = c.modelo_id
                               where c.processo_etapa_id = pe.id and c.feito
                                 and cm.titulo like 'Cotação · Solicitação de frete%')))
  on conflict do nothing;
end $$;

-- 3. Pedidos enviados à NLG -------------------------------------------------------------------
create table if not exists public.cotacoes_nlg (
  id uuid primary key default gen_random_uuid(),
  processo_id uuid not null references public.processos(id) on delete cascade,
  evento_id bigint not null unique references public.processo_eventos(id) on delete cascade,
  tipo text not null check (tipo in ('int', 'rod')),
  status text not null default 'enviando' check (status in ('enviando', 'enviada', 'erro', 'respondida')),
  prazo date,
  enviado_em timestamptz,
  erro text,
  nlg_id text,
  respondido_em timestamptz,
  resposta jsonb,
  evento_resposta_id bigint references public.processo_eventos(id) on delete set null,
  criado_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists cotacoes_nlg_processo_idx on public.cotacoes_nlg (processo_id);
alter table public.cotacoes_nlg enable row level security;
drop policy if exists pc_cotacoes_nlg_select on public.cotacoes_nlg;
create policy pc_cotacoes_nlg_select on public.cotacoes_nlg for select to authenticated using (public.is_equipe());

create or replace function public.criar_cotacao_nlg(p_evento_id bigint)
returns uuid language plpgsql security definer set search_path = public as $$
declare ev public.processo_eventos; v_id uuid;
begin
  if not public.is_equipe() then raise exception 'Só a equipe pode enviar pedidos à NLG'; end if;
  select * into ev from public.processo_eventos where id = p_evento_id;
  if ev.id is null or ev.tipo <> 'solicitacao_frete' or ev.topico not in ('simulacao:frete_int', 'simulacao:frete_rod') then
    raise exception 'Pedido de frete não encontrado';
  end if;
  if not public.pc_ve_topico(ev.topico) then raise exception 'Você não tem acesso a esta pasta'; end if;
  select id into v_id from public.cotacoes_nlg where evento_id = p_evento_id;
  if v_id is not null then return v_id; end if;
  insert into public.cotacoes_nlg (processo_id, evento_id, tipo, prazo, criado_por)
  values (ev.processo_id, ev.id, case ev.topico when 'simulacao:frete_int' then 'int' else 'rod' end,
          public.add_dias_uteis(public.hoje_br(), 2), auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.criar_cotacao_nlg(bigint) from public, anon;
grant execute on function public.criar_cotacao_nlg(bigint) to authenticated;

create or replace function public.marcar_cotacao_nlg_enviada(p_id uuid, p_ok boolean, p_nlg_id text default null, p_erro text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_equipe() then raise exception 'Só a equipe'; end if;
  update public.cotacoes_nlg
     set status = case when p_ok then 'enviada' else 'erro' end,
         enviado_em = case when p_ok then coalesce(enviado_em, now()) else enviado_em end,
         nlg_id = coalesce(nullif(trim(p_nlg_id), ''), nlg_id),
         erro = case when p_ok then null else left(coalesce(p_erro, 'Erro desconhecido'), 500) end
   where id = p_id and status <> 'respondida';
end $$;
revoke all on function public.marcar_cotacao_nlg_enviada(uuid, boolean, text, text) from public, anon;
grant execute on function public.marcar_cotacao_nlg_enviada(uuid, boolean, text, text) to authenticated;

-- resposta da NLG (só a API, com service role)
create or replace function public.registrar_resposta_cotacao_nlg(p_origem uuid, p_texto text, p_resposta jsonb, p_anexos jsonb default '[]')
returns bigint language plpgsql security definer set search_path = public as $$
declare
  co public.cotacoes_nlg;
  v_proc public.processos;
  v_pe public.processo_etapas;
  v_topico text;
  v_ev bigint;
  v_item uuid;
  v_para uuid[];
  v_link text;
begin
  select * into co from public.cotacoes_nlg where id = p_origem for update;
  if co.id is null then raise exception 'Cotação não encontrada'; end if;
  -- corrida entre duas entregas da mesma resposta: a API limpa os arquivos e responde 200
  if co.status = 'respondida' then raise exception 'COTACAO_JA_RESPONDIDA'; end if;
  if coalesce(trim(p_texto), '') = '' then raise exception 'Resposta vazia'; end if;

  perform set_config('pc.rpc', 'on', true);
  select * into v_proc from public.processos where id = co.processo_id;
  select * into v_pe from public.processo_etapas
   where processo_id = co.processo_id and nome = 'Simulação' order by ordem limit 1;
  v_topico := case co.tipo when 'int' then 'simulacao:frete_int' else 'simulacao:frete_rod' end;

  insert into public.processo_eventos (processo_id, tipo, texto, autor, topico, dados)
  values (co.processo_id, 'comentario', trim(p_texto), null, v_topico,
          coalesce(p_resposta, '{}'::jsonb) || jsonb_build_object('formulario', 'resposta_nlg', 'cotacao_id', co.id))
  returning id into v_ev;

  insert into public.anexos (processo_id, processo_etapa_id, nome, caminho, tamanho, tipo_mime, evento_id, categoria)
  select co.processo_id, v_pe.id, a.nome, a.caminho, a.tamanho, a.tipo_mime, v_ev, 'cotacao_nlg'
    from jsonb_to_recordset(coalesce(p_anexos, '[]'::jsonb)) as a(nome text, caminho text, tamanho bigint, tipo_mime text)
   where coalesce(a.caminho, '') like co.processo_id || '/cotacao_nlg/%';

  if v_pe.id is not null then
    v_item := public.pc_item_nlg(v_pe.id, co.tipo);
    if v_item is not null then
      update public.processo_checklist set feito = true, feito_em = now(), feito_por = null
       where id = v_item and not feito;
    end if;
  end if;

  update public.cotacoes_nlg
     set status = 'respondida', respondido_em = now(), resposta = p_resposta, evento_resposta_id = v_ev, erro = null
   where id = co.id;

  -- avisa quem pediu, quem está na Simulação e quem monta (Alycia)
  select array_agg(distinct x) into v_para from (
    select e.autor x from public.processo_eventos e where e.id = co.evento_id and e.autor is not null
    union select unnest(coalesce(v_pe.responsaveis, '{}'::uuid[]))
    union select unnest(public.pc_item_responsaveis(c.modelo_id))
      from public.processo_checklist c join public.checklist_modelo m on m.id = c.modelo_id
     where c.processo_etapa_id = v_pe.id and m.titulo = 'Montagem · Montagem da simulação'
  ) t where x is not null;
  v_link := '/processos/' || co.processo_id || '?tab=comentarios&pasta=' || v_topico;
  perform public.pc_notificar(v_para, co.processo_id, 'mencao',
    'A NLG respondeu a cotação do frete ' || case co.tipo when 'int' then 'internacional' else 'rodoviário' end
      || ' · ' || v_proc.codigo || ' · ' || v_proc.cliente,
    v_link, v_topico);

  perform set_config('pc.rpc', 'off', true);
  return v_ev;
end $$;
revoke all on function public.registrar_resposta_cotacao_nlg(uuid, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.registrar_resposta_cotacao_nlg(uuid, text, jsonb, jsonb) to service_role;

-- 4. Pedido de frete: marca a solicitação e não manda mais demanda ao Agenciamento do Rota ---------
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
  end if;

  return v_id;
end $$;
revoke all on function public.comentar_processo_topico(uuid, text, uuid[], text, jsonb) from public, anon;
grant execute on function public.comentar_processo_topico(uuid, text, uuid[], text, jsonb) to authenticated;

-- conferência (é este resultado que aparece no SQL Editor)
select 'itens da NLG no modelo' as item, count(*)::text as valor
  from public.checklist_modelo m join public.etapas e on e.id = m.etapa_id
 where e.nome = 'Simulação' and m.ativo and m.aguarda_nlg
union all
select 'processos com os itens da NLG', count(distinct c.processo_etapa_id)::text
  from public.processo_checklist c join public.checklist_modelo m on m.id = c.modelo_id where m.aguarda_nlg
union all
select 'Simulações em andamento no fluxo antigo', count(*)::text
  from public.processo_etapas pe join public.processos p on p.id = pe.processo_id
 where pe.nome = 'Simulação' and pe.status = 'em_andamento' and p.status in ('ativo', 'pausado')
   and public.pc_item_nlg(pe.id, 'int') is null
union all
select 'tabela cotacoes_nlg', case when to_regclass('public.cotacoes_nlg') is not null then 'ok' else 'faltando' end
union all
select 'etapas aguardando NLG', count(*)::text from public.processo_etapas where aguardando_nlg;
