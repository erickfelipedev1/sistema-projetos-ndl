-- 062 — Anexos na conversa da cotação de frete (NLG → Route)
--   A mensagem que chega da NLG passa a trazer arquivos: a API baixa, grava no bucket "anexos" em
--   <processo>/cotacao_nlg/ e esta função os registra no comentário (anexos.evento_id), como já é feito na resposta.

drop function if exists public.registrar_msg_entrada_nlg(uuid, uuid, text, text);
create or replace function public.registrar_msg_entrada_nlg(p_origem uuid, p_msg uuid, p_autor text, p_texto text, p_anexos jsonb default '[]')
returns bigint language plpgsql security definer set search_path = public as $$
declare
  co public.cotacoes_nlg;
  v_proc public.processos;
  v_pe uuid;
  v_topico text;
  v_ev bigint;
  v_para uuid[];
  v_nome text := left(coalesce(nullif(trim(p_autor), ''), 'NLG'), 120);
begin
  select * into co from public.cotacoes_nlg where id = p_origem for update;
  if co.id is null then raise exception 'Cotação não encontrada'; end if;
  select evento_id into v_ev from public.cotacao_msgs_nlg where nlg_msg_id = p_msg;
  if v_ev is not null then return v_ev; end if;
  if coalesce(trim(p_texto), '') = '' then raise exception 'Mensagem vazia'; end if;

  select * into v_proc from public.processos where id = co.processo_id;
  select id into v_pe from public.processo_etapas
   where processo_id = co.processo_id and nome = 'Simulação' order by ordem limit 1;
  v_topico := case co.tipo when 'int' then 'simulacao:frete_int' else 'simulacao:frete_rod' end;

  perform set_config('pc.rpc', 'on', true);
  insert into public.processo_eventos (processo_id, tipo, texto, autor, topico, dados)
  values (co.processo_id, 'comentario', left(trim(p_texto), 4000), null, v_topico,
          jsonb_build_object('formulario', 'mensagem_nlg', 'cotacao_id', co.id, 'autor_nome', v_nome))
  returning id into v_ev;
  perform set_config('pc.rpc', 'off', true);

  insert into public.cotacao_msgs_nlg (evento_id, cotacao_id, sentido, nlg_msg_id, status)
  values (v_ev, co.id, 'entrada', p_msg, 'recebida');

  insert into public.anexos (processo_id, processo_etapa_id, nome, caminho, tamanho, tipo_mime, evento_id, categoria)
  select co.processo_id, v_pe, a.nome, a.caminho, a.tamanho, a.tipo_mime, v_ev, 'cotacao_nlg'
    from jsonb_to_recordset(coalesce(p_anexos, '[]'::jsonb)) as a(nome text, caminho text, tamanho bigint, tipo_mime text)
   where coalesce(a.caminho, '') like co.processo_id || '/cotacao_nlg/%';

  -- avisa quem pediu e quem já comentou nesta pasta
  select array_agg(distinct e.autor) into v_para
    from public.processo_eventos e
   where e.processo_id = co.processo_id and e.topico = v_topico and e.autor is not null;
  perform public.pc_notificar(v_para, co.processo_id, 'mencao',
    v_nome || ' (NLG) escreveu na cotação do frete ' || case co.tipo when 'int' then 'internacional' else 'rodoviário' end
      || ' · ' || v_proc.codigo || ' · ' || v_proc.cliente || E'\n' || left(trim(p_texto), 300),
    '/processos/' || co.processo_id || '?tab=comentarios&pasta=' || v_topico, v_topico);
  return v_ev;
end $$;
revoke all on function public.registrar_msg_entrada_nlg(uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.registrar_msg_entrada_nlg(uuid, uuid, text, text, jsonb) to service_role;

-- conferência
select 'função com anexos' as item, count(*)::text as valor from pg_proc
 where proname = 'registrar_msg_entrada_nlg' and pronamespace = 'public'::regnamespace and pronargs = 5
union all
select 'versões antigas (deve ser 0)', count(*)::text from pg_proc
 where proname = 'registrar_msg_entrada_nlg' and pronamespace = 'public'::regnamespace and pronargs = 4;
