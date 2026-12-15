-- 055 — Portal do cliente: documentos em pastas por etapa e só PDF
--   • Cada documento liberado aparece no portal dentro da pasta da etapa a que pertence
--     (anexos.processo_etapa_id). Arquivos da aba Fornecedores (catálogos) caem na pasta Sourcing.
--     Sem etapa = pasta "Outros documentos".
--   • O portal aceita só PDF: liberar (ou anexar já liberado) um arquivo que não é .pdf dá erro.
--     Arquivos que já estavam liberados continuam como estão.
-- Pode rodar mais de uma vez.

create or replace function public.pc_portal_so_pdf()
returns trigger language plpgsql as $$
begin
  if new.visivel_cliente and (tg_op = 'INSERT' or not old.visivel_cliente)
     and lower(coalesce(new.nome, '')) not like '%.pdf' then
    raise exception 'O portal do cliente aceita só arquivos PDF (%).', new.nome using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function public.pc_portal_so_pdf() from public, anon;

drop trigger if exists pc_portal_so_pdf on public.anexos;
create trigger pc_portal_so_pdf before insert or update of visivel_cliente on public.anexos
  for each row execute function public.pc_portal_so_pdf();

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
      where p.cliente_id = v_cliente and p.status <> 'cancelado'), '[]'::jsonb)
  );
end $$;
revoke all on function public.portal_processos(uuid) from public;
grant execute on function public.portal_processos(uuid) to authenticated;

notify pgrst, 'reload schema';

-- conferência: arquivos que já estavam no portal e não são PDF (continuam lá; tire pelo olho se quiser)
select count(*) as liberados_nao_pdf from public.anexos where visivel_cliente and lower(nome) not like '%.pdf';
