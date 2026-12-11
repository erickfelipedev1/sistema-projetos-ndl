-- 048 — Sino só com o que é da pessoa (pedido da Ana Clara: Fernando e Alycia recebiam tudo)
--
-- Antes (039): item marcado e mudança de etapa avisavam TODOS os envolvidos no processo
-- (responsáveis de todas as etapas e itens + quem criou).
-- Agora:
--   • item do checklist marcado → só quem responde pela ETAPA desse item e o responsável do item
--     (ex.: um item do Sourcing não avisa mais a Alycia da Simulação);
--   • processo entrou numa etapa → só os responsáveis dessa etapa e dos itens dela
--     (quem vai ter trabalho a partir de agora).
-- Menção, demanda, pedido/resposta de frete e planilha da simulação continuam como estão
-- (já iam só para a pessoa certa). Quem fez a ação nunca é avisado.
--
-- Pode rodar mais de uma vez.

begin;

-- responsáveis de uma etapa do processo: os da etapa + os dos itens (do item ou, se vazio, do modelo)
create or replace function public.pc_responsaveis_etapa(p_processo_etapa uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct t.x), '{}') from (
    select unnest(pe.responsaveis) x from public.processo_etapas pe where pe.id = p_processo_etapa
    union
    select coalesce(c.responsavel_id, r.x)
      from public.processo_checklist c
      left join lateral unnest(case when c.responsavel_id is null and c.modelo_id is not null
                                    then public.pc_item_responsaveis(c.modelo_id) end) r(x) on true
     where c.processo_etapa_id = p_processo_etapa
  ) t join public.profiles p on p.id = t.x and p.tipo = 'equipe'
$$;
revoke all on function public.pc_responsaveis_etapa(uuid) from public, anon, authenticated;

-- item do checklist marcado: só quem responde pela etapa do item + o responsável do item
create or replace function public.pc_tg_notif_checklist()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_pe public.processo_etapas; v_pr public.processos; v_para uuid[];
begin
  if not (new.feito and not coalesce(old.feito, false)) then return null; end if;
  if auth.uid() is null then return null; end if;   -- migrações / rotinas
  select * into v_pe from public.processo_etapas where id = new.processo_etapa_id;
  select * into v_pr from public.processos where id = v_pe.processo_id;
  v_para := coalesce(v_pe.responsaveis, '{}')
         || case when new.responsavel_id is not null then array[new.responsavel_id]
                 when new.modelo_id is not null then public.pc_item_responsaveis(new.modelo_id)
                 else '{}'::uuid[] end;
  perform public.pc_notificar(v_para, v_pr.id, 'checklist',
    public.pc_nome(auth.uid()) || ' concluiu "' || regexp_replace(new.titulo, '^\d+º\s*', '') || '" · '
      || v_pr.codigo || ' · ' || v_pr.cliente);
  return null;
end $$;

-- mudança de etapa: só os responsáveis da etapa que começou (e dos itens dela)
create or replace function public.pc_tg_notif_etapa()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_pr public.processos;
begin
  if new.status <> 'em_andamento' or old.status = 'em_andamento' then return null; end if;
  if auth.uid() is null then return null; end if;
  select * into v_pr from public.processos where id = new.processo_id;
  perform public.pc_notificar(coalesce(new.responsaveis, '{}') || public.pc_responsaveis_etapa(new.id), v_pr.id, 'etapa',
    v_pr.codigo || ' · ' || v_pr.cliente || ' entrou em ' || new.nome);
  return null;
end $$;

-- Opcional: zerar o sino de quem ficou com avisos antigos de item/etapa não lidos.
-- Tire o "--" da linha abaixo se quiser começar limpo.
-- update public.notificacoes set lida_em = now() where lida_em is null and tipo in ('checklist', 'etapa');

commit;

-- conferência: deve listar as 3 funções
select proname from pg_proc
 where proname in ('pc_responsaveis_etapa', 'pc_tg_notif_checklist', 'pc_tg_notif_etapa')
 order by proname;
