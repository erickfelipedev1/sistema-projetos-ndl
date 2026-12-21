-- 056 — Lixeira de processos (testes e duplicados)
-- O processo vai para o status 'excluido': some de todas as telas e do portal, e pode ser restaurado.
-- Nada é apagado do banco. Pode rodar mais de uma vez.

begin;

alter table public.processos
  add column if not exists excluido_em timestamptz,
  add column if not exists excluido_por text,
  add column if not exists status_antes text;

alter table public.processos drop constraint if exists processos_status_check;
alter table public.processos add constraint processos_status_check
  check (status in ('ativo', 'pausado', 'concluido', 'cancelado', 'excluido'));

-- some para todo mundo que consulta a tabela (inclusive as views com security_invoker)
drop policy if exists pc_sem_lixeira on public.processos;
create policy pc_sem_lixeira on public.processos as restrictive for select to authenticated
  using (status <> 'excluido');

create or replace function public.mover_para_lixeira(p_processo_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_status text; v_nome text;
begin
  -- mesma regra de cancelar: etapa atual ou administrador (concluído, só administrador)
  if not public.pode_editar_processo(p_processo_id) then
    raise exception 'Sem permissão: só quem é da etapa atual ou um administrador pode usar a lixeira';
  end if;
  select status into v_status from public.processos where id = p_processo_id for update;
  if v_status is null then raise exception 'Processo não encontrado'; end if;
  if v_status = 'excluido' then return; end if;
  select coalesce(nome, email) into v_nome from public.profiles where id = auth.uid();
  perform set_config('pc.rpc', 'on', true);
  update public.processos
     set status = 'excluido', status_antes = v_status, excluido_em = now(), excluido_por = v_nome
   where id = p_processo_id;
  insert into public.processo_eventos (processo_id, tipo, texto)
  values (p_processo_id, 'lixeira', 'Enviado para a lixeira');
  update public.notificacoes set lida_em = now() where processo_id = p_processo_id and lida_em is null;
end $$;

create or replace function public.restaurar_da_lixeira(p_processo_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.pode_editar_processo(p_processo_id) then
    raise exception 'Sem permissão: só quem é da etapa atual ou um administrador pode usar a lixeira';
  end if;
  perform set_config('pc.rpc', 'on', true);
  update public.processos
     set status = coalesce(status_antes, 'ativo'), status_antes = null, excluido_em = null, excluido_por = null
   where id = p_processo_id and status = 'excluido';
  if not found then raise exception 'Este processo não está na lixeira'; end if;
  insert into public.processo_eventos (processo_id, tipo, texto)
  values (p_processo_id, 'lixeira', 'Restaurado da lixeira');
end $$;

create or replace function public.lixeira_processos()
returns table (id uuid, codigo text, cliente text, contato text, plano text, cliente_id uuid,
               status_antes text, excluido_em timestamptz, excluido_por text)
language sql stable security definer set search_path = public as $$
  select p.id, p.codigo, p.cliente, p.contato, p.plano, p.cliente_id, p.status_antes, p.excluido_em, p.excluido_por
    from public.processos p
   where p.status = 'excluido' and public.is_equipe()
   order by p.excluido_em desc
$$;

revoke all on function public.mover_para_lixeira(uuid) from public, anon;
revoke all on function public.restaurar_da_lixeira(uuid) from public, anon;
revoke all on function public.lixeira_processos() from public, anon;
grant execute on function public.mover_para_lixeira(uuid) to authenticated;
grant execute on function public.restaurar_da_lixeira(uuid) to authenticated;
grant execute on function public.lixeira_processos() to authenticated;

-- demandas fecham ao ir para a lixeira e reabrem ao restaurar; a pausa não se perde
create or replace function public.pc_tg_processo_demandas()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is not distinct from old.status then return null; end if;
  -- roda dentro de trigger: a trava de demanda (pc_trava_demanda) deixa passar (pg_trigger_depth > 1)
  if new.status in ('cancelado', 'concluido', 'excluido') and old.status <> 'excluido' then
    update public.mensagens set demanda_status = 'cancelada', demanda_concluida_em = now()
     where processo_id = new.id and demanda_status = 'aberta';
  elsif (new.status = 'ativo' and old.status in ('cancelado', 'concluido'))
     or (new.status in ('ativo', 'pausado') and old.status = 'excluido') then
    update public.mensagens set demanda_status = 'aberta', demanda_concluida_em = null
     where processo_id = new.id and demanda_status = 'cancelada';
  end if;
  return null;
end $$;

create or replace function public.pc_tg_marca_pausa()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    new.pausado_em := case
      when new.status = 'pausado'   then coalesce(old.pausado_em, now())
      when new.status in ('cancelado', 'excluido') then old.pausado_em   -- pausado e cancelado: se reativar, desconta tudo
      else null end;
  elsif auth.uid() is not null then
    new.pausado_em := old.pausado_em;
  end if;
  return new;
end $$;

-- aba aberta antes: não dá para avançar, voltar nem pausar um processo que está na lixeira
create or replace function public.pc_exigir_processo(p_processo_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_area text;
begin
  if exists (select 1 from public.processos where id = p_processo_id and status = 'excluido') then
    raise exception 'Este processo está na lixeira';
  end if;
  if not public.pode_editar_processo(p_processo_id) then
    select area into v_area from public.processo_etapas where processo_id = p_processo_id and status = 'em_andamento' order by ordem limit 1;
    perform public.pc_sem_permissao(v_area);
  end if;
  perform set_config('pc.rpc', 'on', true);
end $$;
revoke execute on function public.pc_exigir_processo(uuid) from public, anon, authenticated;

create or replace function public.pausar_processo(p_processo_id uuid, p_pausar boolean, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.pode_editar_processo(p_processo_id) then
    raise exception 'Sem permissão: só quem é da etapa atual ou um administrador pode pausar/retomar';
  end if;
  perform set_config('pc.rpc', 'on', true);
  update public.processos set status = case when p_pausar then 'pausado' else 'ativo' end
   where id = p_processo_id and status in ('ativo', 'pausado');
  if not found then raise exception 'Este processo não está ativo nem pausado'; end if;
  insert into public.processo_eventos (processo_id, tipo, texto)
  values (p_processo_id, 'status', case when p_pausar then 'Processo pausado' else 'Processo retomado' end || coalesce(': ' || nullif(trim(p_motivo), ''), ''));
  perform set_config('pc.rpc', 'off', true);
end $$;
grant execute on function public.pausar_processo(uuid, boolean, text) to authenticated;

-- o portal do cliente não mostra o que está na lixeira
create or replace function public.portal_processos(p_cliente_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_cliente uuid;
begin
  if public.is_equipe() and p_cliente_id is not null then
    v_cliente := p_cliente_id;                         -- equipe visualizando "como o cliente vê"
  else
    select cliente_id into v_cliente from public.profiles where id = auth.uid() and tipo = 'cliente';
  end if;
  if v_cliente is null then return null; end if;

  return jsonb_build_object(
    'cliente', (select jsonb_build_object('id', c.id, 'nome', c.nome) from public.clientes c where c.id = v_cliente),
    'processos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'codigo', p.codigo, 'plano', p.plano, 'status', p.status, 'descricao', p.descricao,
               'aberto_em', p.created_at, 'concluido_em', p.concluido_em,
               'previsao', case when p.status = 'ativo' then public.previsao_processo(p.id) end,
               'etapas', (select jsonb_agg(jsonb_build_object(
                                  'ordem', pe.ordem, 'nome', pe.nome, 'area', pe.area, 'tipo', pe.tipo, 'status', pe.status,
                                  'iniciado_em', pe.iniciado_em, 'concluido_em', pe.concluido_em,
                                  'aguardando_cliente', pe.aguardando_cliente,
                                  'aguardando_o_que', case when pe.aguardando_cliente then (select replace(split_part(regexp_replace(c.titulo, '^Aguardando ', ''), ' — ', 1), ' do cliente', '') from public.processo_checklist c where c.processo_etapa_id = pe.id and not c.feito order by c.ordem limit 1) end) order by pe.ordem)
                            from public.processo_etapas pe where pe.processo_id = p.id),
               'documentos', coalesce((select jsonb_agg(jsonb_build_object(
                                  'id', a.id, 'nome', a.nome, 'tamanho', a.tamanho, 'tipo_mime', a.tipo_mime,
                                  'em', coalesce(a.compartilhado_em, a.created_at),
                                  'etapa', pasta.nome, 'etapa_ordem', pasta.ordem)
                                  order by coalesce(a.compartilhado_em, a.created_at) desc)
                            from public.anexos a
                            left join lateral (
                              select pe.nome, pe.ordem from public.processo_etapas pe
                               where pe.processo_id = p.id
                                 and (pe.id = a.processo_etapa_id
                                      or (a.processo_etapa_id is null and a.processo_fornecedor_id is not null and pe.nome = 'Sourcing'))
                               limit 1) pasta on true
                           where a.processo_id = p.id and a.visivel_cliente), '[]'::jsonb)
             ) order by (p.status = 'ativo') desc, p.created_at desc)
      from public.processos p
      where p.cliente_id = v_cliente and p.status not in ('cancelado', 'excluido')), '[]'::jsonb)
  );
end $$;

create or replace function public.portal_documento(p_anexo uuid)
returns table (caminho text, nome text) language sql stable security definer set search_path = public as $$
  select a.caminho, a.nome
    from public.anexos a
    join public.processos p on p.id = a.processo_id
   where a.id = p_anexo and a.visivel_cliente and p.status not in ('cancelado', 'excluido')
     and (public.is_equipe()
          or p.cliente_id = (select pr.cliente_id from public.profiles pr where pr.id = auth.uid() and pr.tipo = 'cliente'))
$$;

commit;

notify pgrst, 'reload schema';

-- conferência: deve voltar 3
select count(*) as funcoes from pg_proc
 where proname in ('mover_para_lixeira', 'restaurar_da_lixeira', 'lixeira_processos');
