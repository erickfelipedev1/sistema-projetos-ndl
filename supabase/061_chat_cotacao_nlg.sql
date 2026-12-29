-- 061 — Chat da cotação de frete entre a Route e o NowTrace NLG
--   Pedido da Manoela (28/12): o Agenciamento e o Transporte, além de receber a solicitação, passam a
--   trocar mensagens com quem pediu, para tirar dúvidas e completar dados sem sair do sistema.
--   • Comentário (texto) feito na pasta do frete depois que o pedido foi enviado vai para a NLG.
--   • Mensagem escrita pela NLG chega pela API (service role) e vira comentário na mesma pasta,
--     com o nome de quem escreveu, e avisa no sino quem participa da conversa.
--   • Esta tabela guarda o que foi enviado/recebido (e o erro, para reenviar).
--   Pode rodar mais de uma vez.

create table if not exists public.cotacao_msgs_nlg (
  evento_id bigint primary key references public.processo_eventos(id) on delete cascade,
  cotacao_id uuid not null references public.cotacoes_nlg(id) on delete cascade,
  sentido text not null check (sentido in ('saida', 'entrada')),
  nlg_msg_id uuid unique,
  status text not null default 'pendente' check (status in ('pendente', 'enviada', 'erro', 'recebida')),
  erro text,
  created_at timestamptz not null default now()
);
create index if not exists cotacao_msgs_nlg_cotacao_idx on public.cotacao_msgs_nlg (cotacao_id);
alter table public.cotacao_msgs_nlg enable row level security;
drop policy if exists pc_cotacao_msgs_nlg_select on public.cotacao_msgs_nlg;
create policy pc_cotacao_msgs_nlg_select on public.cotacao_msgs_nlg for select to authenticated using (public.is_equipe());
-- sem policy de escrita: só as funções abaixo

-- o app registra o resultado do envio de um comentário à NLG
create or replace function public.registrar_envio_msg_nlg(p_evento bigint, p_cotacao uuid, p_ok boolean, p_erro text default null)
returns void language plpgsql security definer set search_path = public as $$
declare ev public.processo_eventos; co public.cotacoes_nlg;
begin
  if not public.is_equipe() then raise exception 'Só a equipe'; end if;
  select * into ev from public.processo_eventos where id = p_evento;
  select * into co from public.cotacoes_nlg where id = p_cotacao;
  if ev.id is null or co.id is null or ev.processo_id <> co.processo_id then raise exception 'Mensagem não encontrada'; end if;
  if ev.tipo <> 'comentario' or ev.dados is not null or ev.autor is distinct from auth.uid()
     or ev.topico is distinct from (case co.tipo when 'int' then 'simulacao:frete_int' else 'simulacao:frete_rod' end) then
    raise exception 'Este comentário não pode ser marcado como enviado à NLG';
  end if;
  if co.status not in ('enviada', 'respondida') then raise exception 'A cotação ainda não foi entregue à NLG'; end if;
  if not public.pc_ve_topico(ev.topico) then raise exception 'Você não tem acesso a esta pasta'; end if;
  insert into public.cotacao_msgs_nlg (evento_id, cotacao_id, sentido, status, erro)
  values (p_evento, p_cotacao, 'saida', case when p_ok then 'enviada' else 'erro' end,
          case when p_ok then null else left(coalesce(p_erro, 'Falha no envio'), 500) end)
  on conflict (evento_id) do update
     set status = excluded.status, erro = excluded.erro
   where public.cotacao_msgs_nlg.sentido = 'saida';
end $$;
revoke all on function public.registrar_envio_msg_nlg(bigint, uuid, boolean, text) from public, anon;
grant execute on function public.registrar_envio_msg_nlg(bigint, uuid, boolean, text) to authenticated;

-- mensagem escrita pela NLG (só a API, com service role); idempotente por p_msg
create or replace function public.registrar_msg_entrada_nlg(p_origem uuid, p_msg uuid, p_autor text, p_texto text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  co public.cotacoes_nlg;
  v_proc public.processos;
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
  v_topico := case co.tipo when 'int' then 'simulacao:frete_int' else 'simulacao:frete_rod' end;

  perform set_config('pc.rpc', 'on', true);
  insert into public.processo_eventos (processo_id, tipo, texto, autor, topico, dados)
  values (co.processo_id, 'comentario', left(trim(p_texto), 4000), null, v_topico,
          jsonb_build_object('formulario', 'mensagem_nlg', 'cotacao_id', co.id, 'autor_nome', v_nome))
  returning id into v_ev;
  perform set_config('pc.rpc', 'off', true);

  insert into public.cotacao_msgs_nlg (evento_id, cotacao_id, sentido, nlg_msg_id, status)
  values (v_ev, co.id, 'entrada', p_msg, 'recebida');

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
revoke all on function public.registrar_msg_entrada_nlg(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.registrar_msg_entrada_nlg(uuid, uuid, text, text) to service_role;

-- conferência
select 'tabela cotacao_msgs_nlg' as item, case when to_regclass('public.cotacao_msgs_nlg') is not null then 'ok' else 'faltando' end as valor
union all
select 'funções do chat', count(*)::text from pg_proc
 where proname in ('registrar_envio_msg_nlg', 'registrar_msg_entrada_nlg') and pronamespace = 'public'::regnamespace;
