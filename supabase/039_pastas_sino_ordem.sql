-- 039 — Leva 2 da reunião de 27/11
--
--   1. Acessos na equipe: acesso_handover (Ana Clara, Rodrigo, Fernando), acesso_pre_embarque
--      (Agenciamento + Rodrigo) e lider (Ana Clara: painel de liderança). Só administrador muda.
--   2. Pastas de comentários (processo_eventos.topico):
--        simulacao:frete_int / simulacao:frete_rod / simulacao:montagem
--        handover:documentacao / auditoria / qualidade / pagamento / radar   (só acesso_handover)
--        pre:documentos / pre:update                                          (só acesso_pre_embarque)
--      Pedido de cotação de frete = comentário com formulário (dados jsonb) na pasta do frete:
--      vira demanda para o Agenciamento, que responde comentando na mesma pasta (a demanda fecha).
--   3. Sino de notificações (tabela notificacoes): menção, demanda, item do checklist marcado,
--      mudança de etapa. Menção deixa de ir para o chat.
--   4. Dados da ordem (processo_ordem, só acesso_handover): data de fechamento, valor da CI,
--      valor total, valor do gerenciamento. Criada quando o processo entra no Handover.
--   5. Etapa Pré-Embarque (Agenciamento) depois do Handover.
--   6. Plano "Handover": processo que já chega fechando a ordem (pula Distribuição, Sourcing e Simulação).
--
-- Pode rodar mais de uma vez.

-- 1. Acessos ---------------------------------------------------------------------------------
alter table public.profiles add column if not exists acesso_handover boolean not null default false;
alter table public.profiles add column if not exists acesso_pre_embarque boolean not null default false;
alter table public.profiles add column if not exists lider boolean not null default false;

create or replace function public.pc_profiles_protege_acessos()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.is_admin()
     and (new.acesso_handover is distinct from old.acesso_handover
       or new.acesso_pre_embarque is distinct from old.acesso_pre_embarque
       or new.lider is distinct from old.lider) then
    raise exception 'Só um administrador pode mudar os acessos';
  end if;
  return new;
end $$;
drop trigger if exists pc_profiles_protege_acessos on public.profiles;
create trigger pc_profiles_protege_acessos before update on public.profiles
  for each row execute function public.pc_profiles_protege_acessos();

-- valores iniciais (só na primeira vez: ninguém marcado ainda)
do $$
begin
  if exists (select 1 from public.profiles where acesso_handover or acesso_pre_embarque or lider) then return; end if;
  update public.profiles set lider = true, acesso_handover = true
   where tipo = 'equipe' and public.pc_normaliza(nome) like 'ana clara%';
  update public.profiles set acesso_handover = true, acesso_pre_embarque = true
   where tipo = 'equipe' and public.pc_normaliza(split_part(trim(nome), ' ', 1)) = 'rodrigo';
  update public.profiles set acesso_handover = true
   where tipo = 'equipe' and public.pc_normaliza(split_part(trim(nome), ' ', 1)) = 'fernando';
  update public.profiles set acesso_pre_embarque = true
   where tipo = 'equipe' and public.pc_normaliza(coalesce(cargo, '')) = 'agenciamento';
end $$;

-- quem vê cada pasta
create or replace function public.pc_ve_topico_de(p_user uuid, p_topico text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.tipo = 'equipe' and (
             p_topico is null
          or p.admin
          or case
               when p_topico like 'handover:%' then p.acesso_handover
               when p_topico like 'pre:%'      then p.acesso_pre_embarque
               else true
             end)
      from public.profiles p where p.id = p_user), false)
$$;

create or replace function public.pc_ve_topico(p_topico text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.pc_ve_topico_de(auth.uid(), p_topico)
$$;

-- 2. Pastas de comentários ---------------------------------------------------------------------
alter table public.processo_eventos add column if not exists topico text;
alter table public.processo_eventos add column if not exists dados jsonb;
create index if not exists processo_eventos_topico_idx on public.processo_eventos (processo_id, topico);

drop policy if exists pc_processo_eventos_all on public.processo_eventos;
drop policy if exists pc_processo_eventos_select on public.processo_eventos;
drop policy if exists pc_processo_eventos_escrita on public.processo_eventos;
create policy pc_processo_eventos_select on public.processo_eventos for select
  using (public.is_equipe() and public.pc_ve_topico(topico));
create policy pc_processo_eventos_escrita on public.processo_eventos for all
  using (public.is_equipe() and public.pc_ve_topico(topico))
  with check (public.is_equipe() and public.pc_ve_topico(topico));

-- anexos de comentários de pasta restrita seguem a pasta
create or replace function public.pc_ve_evento(p_evento bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.pc_ve_topico(e.topico) from public.processo_eventos e where e.id = p_evento), true)
$$;
drop policy if exists pc_anexos_all on public.anexos;
drop policy if exists pc_anexos_equipe on public.anexos;
create policy pc_anexos_equipe on public.anexos for all
  using (public.is_equipe() and (evento_id is null or public.pc_ve_evento(evento_id)))
  with check (public.is_equipe() and (evento_id is null or public.pc_ve_evento(evento_id)));

-- demandas podem ser de uma pasta (pedido de cotação de frete)
alter table public.mensagens add column if not exists topico text;

-- 3. Sino de notificações ----------------------------------------------------------------------
create table if not exists public.notificacoes (
  id bigint generated always as identity primary key,
  para uuid not null references public.profiles(id) on delete cascade,
  processo_id uuid references public.processos(id) on delete cascade,
  tipo text not null,                 -- mencao | demanda | checklist | etapa
  texto text not null,
  link text,
  autor uuid references public.profiles(id) on delete set null,
  lida_em timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notificacoes_para_idx on public.notificacoes (para, created_at desc);
alter table public.notificacoes enable row level security;
drop policy if exists pc_notificacoes_select on public.notificacoes;
drop policy if exists pc_notificacoes_update on public.notificacoes;
drop policy if exists pc_notificacoes_delete on public.notificacoes;
create policy pc_notificacoes_select on public.notificacoes for select using (para = auth.uid());
create policy pc_notificacoes_update on public.notificacoes for update using (para = auth.uid()) with check (para = auth.uid());
create policy pc_notificacoes_delete on public.notificacoes for delete using (para = auth.uid());
-- sem policy de insert: só as funções abaixo (security definer) criam notificações
grant select, update, delete on public.notificacoes to authenticated;

create or replace function public.pc_notificar(p_para uuid[], p_processo uuid, p_tipo text, p_texto text,
                                               p_link text default null, p_topico text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notificacoes (para, processo_id, tipo, texto, link, autor)
  select distinct x, p_processo, p_tipo, left(p_texto, 500),
         coalesce(p_link, case when p_processo is not null then '/processos/' || p_processo end), auth.uid()
    from unnest(coalesce(p_para, '{}')) x
   where x is not null and x is distinct from auth.uid()
     and public.pc_ve_topico_de(x, p_topico);
end $$;
revoke all on function public.pc_notificar(uuid[], uuid, text, text, text, text) from public, anon, authenticated;

-- quem está envolvido no processo: responsáveis das etapas e dos itens + quem criou
create or replace function public.pc_envolvidos(p_processo uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct x), '{}') from (
    select unnest(pe.responsaveis) x from public.processo_etapas pe where pe.processo_id = p_processo
    union select c.responsavel_id from public.processo_checklist c
            join public.processo_etapas pe on pe.id = c.processo_etapa_id
           where pe.processo_id = p_processo and c.responsavel_id is not null
    union select criado_por from public.processos where id = p_processo
  ) t join public.profiles p on p.id = t.x and p.tipo = 'equipe'
$$;

create or replace function public.pc_nome(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select coalesce(nullif(split_part(trim(nome), ' ', 1), ''), email) from public.profiles where id = p_id), 'Alguém')
$$;

-- item do checklist marcado
create or replace function public.pc_tg_notif_checklist()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_pe public.processo_etapas; v_pr public.processos;
begin
  if not (new.feito and not coalesce(old.feito, false)) then return null; end if;
  if auth.uid() is null then return null; end if;   -- migrações / rotinas
  select * into v_pe from public.processo_etapas where id = new.processo_etapa_id;
  select * into v_pr from public.processos where id = v_pe.processo_id;
  perform public.pc_notificar(public.pc_envolvidos(v_pr.id), v_pr.id, 'checklist',
    public.pc_nome(auth.uid()) || ' concluiu "' || regexp_replace(new.titulo, '^\d+º\s*', '') || '" · '
      || v_pr.codigo || ' · ' || v_pr.cliente);
  return null;
end $$;
drop trigger if exists pc_notif_checklist on public.processo_checklist;
create trigger pc_notif_checklist after update of feito on public.processo_checklist
  for each row execute function public.pc_tg_notif_checklist();

-- mudança de etapa
create or replace function public.pc_tg_notif_etapa()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_pr public.processos;
begin
  if new.status <> 'em_andamento' or old.status = 'em_andamento' then return null; end if;
  if auth.uid() is null then return null; end if;
  select * into v_pr from public.processos where id = new.processo_id;
  perform public.pc_notificar(public.pc_envolvidos(v_pr.id) || new.responsaveis, v_pr.id, 'etapa',
    v_pr.codigo || ' · ' || v_pr.cliente || ' entrou em ' || new.nome);
  return null;
end $$;
drop trigger if exists pc_notif_etapa on public.processo_etapas;
create trigger pc_notif_etapa after update of status on public.processo_etapas
  for each row execute function public.pc_tg_notif_etapa();

-- toda demanda (chat) também aparece no sino
create or replace function public.pc_tg_notif_demanda()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.demanda_para is null then return null; end if;
  insert into public.notificacoes (para, processo_id, tipo, texto, link, autor)
  select new.demanda_para, new.processo_id, 'demanda', left(new.texto, 500),
         case when new.processo_id is not null
              then '/processos/' || new.processo_id || case when new.topico is not null then '?tab=comentarios&pasta=' || new.topico else '' end
              else '/chat' end,
         new.autor
   where new.demanda_para is distinct from new.autor
     and public.pc_ve_topico_de(new.demanda_para, new.topico);
  return null;
end $$;
drop trigger if exists pc_notif_demanda on public.mensagens;
create trigger pc_notif_demanda after insert on public.mensagens
  for each row execute function public.pc_tg_notif_demanda();

-- comentar numa pasta (menção vai para o sino; pedido de frete vira demanda do Agenciamento)
create or replace function public.comentar_processo_topico(
  p_processo_id uuid, p_texto text, p_mencionados uuid[] default '{}', p_topico text default null, p_dados jsonb default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_id bigint;
  v_autor uuid := auth.uid();
  v_proc public.processos;
  v_link text;
  v_frete boolean := p_topico in ('simulacao:frete_int', 'simulacao:frete_rod');
  r uuid;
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
    -- pedido de cotação: demanda para cada pessoa do Agenciamento
    if not exists (select 1 from public.profiles
                    where tipo = 'equipe' and public.pc_normaliza(coalesce(cargo, '')) = 'agenciamento' and id is distinct from v_autor) then
      raise exception 'Ninguém com cargo Agenciamento no Rota 4S: cadastre em Configurações › Usuários';
    end if;
    for r in select id from public.profiles
              where tipo = 'equipe' and public.pc_normaliza(coalesce(cargo, '')) = 'agenciamento' and id is distinct from v_autor
    loop
      insert into public.mensagens (conversa_id, autor, texto, processo_id, demanda_para, demanda_prazo, demanda_status, topico)
      values (public.pc_conversa_entre(v_autor, r), v_autor,
              v_proc.codigo || ' · ' || v_proc.cliente || E'\nPedido de cotação de frete '
                || case p_topico when 'simulacao:frete_int' then 'internacional' else 'rodoviário' end
                || E' — responda no processo, pasta do frete',
              p_processo_id, r, public.add_dias_uteis(public.hoje_br(), 1), 'aberta', p_topico);
    end loop;
  elsif v_frete then
    -- resposta na pasta do frete fecha a demanda de quem respondeu
    update public.mensagens set demanda_status = 'concluida', demanda_concluida_em = now()
     where processo_id = p_processo_id and topico = p_topico and demanda_para = v_autor and demanda_status = 'aberta';
    -- e avisa quem pediu
    perform public.pc_notificar(
      (select array_agg(distinct e.autor) from public.processo_eventos e
        where e.processo_id = p_processo_id and e.topico = p_topico and e.tipo = 'solicitacao_frete'),
      p_processo_id, 'mencao',
      public.pc_nome(v_autor) || ' respondeu a cotação de frete · ' || v_proc.codigo || ' · ' || v_proc.cliente,
      v_link, p_topico);
  end if;

  return v_id;
end $$;
revoke all on function public.comentar_processo_topico(uuid, text, uuid[], text, jsonb) from public, anon;
grant execute on function public.comentar_processo_topico(uuid, text, uuid[], text, jsonb) to authenticated;

-- a função antiga passa a usar a nova (menção no sino, não no chat)
create or replace function public.comentar_processo(p_processo_id uuid, p_texto text, p_mencionados uuid[] default '{}')
returns bigint language plpgsql security definer set search_path = public as $$
begin
  return public.comentar_processo_topico(p_processo_id, p_texto, p_mencionados, null, null);
end $$;

-- 4. Dados da ordem ------------------------------------------------------------------------------
create table if not exists public.processo_ordem (
  processo_id uuid primary key references public.processos(id) on delete cascade,
  fechada_em date not null default public.hoje_br(),
  valor_ci numeric(14, 2),                 -- Commercial Invoice (USD)
  valor_total numeric(14, 2),              -- total do processo (estimativa fechada, R$)
  valor_gerenciamento numeric(14, 2),      -- gerenciamento (R$)
  observacoes text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
alter table public.processo_ordem enable row level security;

create or replace function public.pc_acesso_handover()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.tipo = 'equipe' and (p.admin or p.acesso_handover) from public.profiles p where p.id = auth.uid()), false)
$$;
drop policy if exists pc_processo_ordem_all on public.processo_ordem;
create policy pc_processo_ordem_all on public.processo_ordem for all
  using (public.pc_acesso_handover()) with check (public.pc_acesso_handover());
grant select, insert, update, delete on public.processo_ordem to authenticated;

create or replace function public.pc_tg_ordem_handover()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.nome = 'Handover' and new.status = 'em_andamento' and old.status is distinct from 'em_andamento' then
    insert into public.processo_ordem (processo_id) values (new.processo_id) on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists pc_ordem_handover on public.processo_etapas;
create trigger pc_ordem_handover after update of status on public.processo_etapas
  for each row execute function public.pc_tg_ordem_handover();

-- processos que já estão no Handover (ou passaram dele) ganham a linha
insert into public.processo_ordem (processo_id, fechada_em)
select pe.processo_id, coalesce((pe.iniciado_em at time zone 'America/Sao_Paulo')::date, public.hoje_br())
  from public.processo_etapas pe
 where pe.nome = 'Handover' and pe.status in ('em_andamento', 'concluida')
on conflict do nothing;

-- 5. Etapa Pré-Embarque ---------------------------------------------------------------------------
do $$
declare v_ord int; v_et public.etapas; r record;
begin
  if exists (select 1 from public.etapas where nome = 'Pré-Embarque') then return; end if;
  select ordem into v_ord from public.etapas where nome = 'Handover';
  if v_ord is null then
    raise exception 'Etapa "Handover" não encontrada em etapas: rode a 038 antes da 039';
  end if;
  update public.etapas set ordem = ordem + 1000 where ordem > v_ord;
  update public.etapas set ordem = ordem - 999 where ordem > 1000;
  insert into public.etapas (ordem, area, nome, tipo, prazo_dias_uteis, prazo_editavel, responsaveis_label, responsaveis_padrao, ativo)
  values (v_ord + 1, 'Agenciamento', 'Pré-Embarque', 'tarefa', 15, true, 'Agenciamento',
          coalesce((select array_agg(id) from public.profiles
                     where tipo = 'equipe' and public.pc_normaliza(coalesce(cargo, '')) = 'agenciamento'), '{}'),
          true)
  returning * into v_et;

  -- processos ativos/pausados que ainda não concluíram o Handover ganham a etapa logo depois dele
  for r in
    select pe.processo_id, pe.ordem from public.processo_etapas pe join public.processos p on p.id = pe.processo_id
     where pe.nome = 'Handover' and pe.status <> 'concluida' and p.status in ('ativo', 'pausado')
       and not exists (select 1 from public.processo_etapas x where x.processo_id = pe.processo_id and x.nome = 'Pré-Embarque')
  loop
    -- abre espaço em dois passos (ordem é única por processo)
    update public.processo_etapas set ordem = ordem + 1000 where processo_id = r.processo_id and ordem > r.ordem;
    update public.processo_etapas set ordem = ordem - 999 where processo_id = r.processo_id and ordem > 1000;
    insert into public.processo_etapas
      (processo_id, etapa_id, ordem, area, nome, tipo, prazo_dias_uteis, prazo_editavel, responsaveis, responsaveis_label)
    values (r.processo_id, v_et.id, r.ordem + 1, v_et.area, v_et.nome, v_et.tipo, v_et.prazo_dias_uteis,
            v_et.prazo_editavel, v_et.responsaveis_padrao, v_et.responsaveis_label);
  end loop;
end $$;

-- 6. Plano Handover ---------------------------------------------------------------------------------
alter table public.processos drop constraint if exists processos_plano_check;
alter table public.processos add constraint processos_plano_check
  check (plano in ('Flex', 'Premium', 'Full', 'Simulação', 'Handover'));

-- checklist da Simulação não vale para quem já chega fechando
update public.checklist_modelo m set planos = array['Flex','Full','Premium','Simulação']
  from public.etapas e
 where e.id = m.etapa_id and e.nome = 'Simulação' and m.ativo and m.planos is null;

create or replace function public.pc_garantir_segmentos(p_processo_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_plano text; v_seg int; v_forn int;
begin
  select plano into v_plano from public.processos where id = p_processo_id;
  if v_plano is null or v_plano in ('Simulação', 'Handover') then return; end if;
  v_seg  := case v_plano when 'Premium' then 6 else 1 end;
  v_forn := case v_plano when 'Premium' then 12 when 'Full' then 3 else 2 end;
  insert into public.processo_segmentos (processo_id, ordem, nome, meta_fornecedores)
  select p_processo_id, g, 'Segmento ' || g, v_forn / v_seg
    from generate_series(1, v_seg) g
  on conflict (processo_id, ordem) do nothing;
end $$;

create or replace function public.criar_processo_solicitacao(
  p_cliente text, p_plano text, p_descricao text default null, p_certificacao boolean default false,
  p_cliente_id uuid default null, p_contato text default null, p_gerenciamento text default null,
  p_dados jsonb default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_ho public.processo_etapas;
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

  -- plano Handover: já começa no Handover
  if p_plano = 'Handover' then
    select * into v_ho from public.processo_etapas where processo_id = v_id and nome = 'Handover';
    if v_ho.id is not null then
      -- etapas anteriores ficam puladas (sem início nem prazo: não contam como feitas por ninguém)
      update public.processo_etapas
         set status = 'concluida', iniciado_em = null, prazo_em = null, concluido_em = now(), concluido_por = null
       where processo_id = v_id and ordem < v_ho.ordem;
      perform public.pc_iniciar_etapa(v_ho.id);
      insert into public.processo_eventos (processo_id, tipo, texto)
      values (v_id, 'avanco', 'Plano Handover: o cliente já chega fechando a ordem');
    end if;
  end if;

  perform set_config('pc.rpc', 'off', true);
  return v_id;
end $$;
revoke all on function public.criar_processo_solicitacao(text, text, text, boolean, uuid, text, text, jsonb) from public, anon;
grant execute on function public.criar_processo_solicitacao(text, text, text, boolean, uuid, text, text, jsonb) to authenticated;

-- funções auxiliares: só para quem está logado
-- (as usadas em policies ficam liberadas para authenticated; as internas, não)
revoke all on function public.pc_ve_topico_de(uuid, text) from public, anon, authenticated;
revoke all on function public.pc_envolvidos(uuid) from public, anon, authenticated;
revoke all on function public.pc_nome(uuid) from public, anon, authenticated;
revoke all on function public.pc_ve_topico(text) from public, anon;
revoke all on function public.pc_ve_evento(bigint) from public, anon;
revoke all on function public.pc_acesso_handover() from public, anon;
grant execute on function public.pc_ve_topico(text), public.pc_ve_evento(bigint), public.pc_acesso_handover() to authenticated;

-- 7. Acessos: só administrador muda (a policy de profiles só deixa editar o próprio perfil)
create or replace function public.definir_acessos(p_id uuid, p_handover boolean, p_pre boolean, p_lider boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Só administrador'; end if;
  update public.profiles
     set acesso_handover = coalesce(p_handover, false),
         acesso_pre_embarque = coalesce(p_pre, false),
         lider = coalesce(p_lider, false)
   where id = p_id;
  if not found then raise exception 'Pessoa não encontrada'; end if;
end $$;
revoke all on function public.definir_acessos(uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.definir_acessos(uuid, boolean, boolean, boolean) to authenticated;

-- 8. Storage: arquivo de comentário em pasta restrita só aparece para quem vê a pasta
create or replace function public.pc_storage_ok(p_nome text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.anexos a
                      where a.caminho = p_nome and a.evento_id is not null and not public.pc_ve_evento(a.evento_id))
$$;
revoke all on function public.pc_storage_ok(text) from public, anon;
grant execute on function public.pc_storage_ok(text) to authenticated;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    execute 'drop policy if exists pc_anexos_storage on storage.objects';
    execute $p$create policy pc_anexos_storage on storage.objects for all to authenticated
             using (bucket_id = 'anexos' and public.is_equipe() and public.pc_storage_ok(name))
             with check (bucket_id = 'anexos' and public.is_equipe())$p$;
  end if;
end $$;
