-- 054 — Corrige os acessos de cliente que ficaram gravados como equipe
--
-- O acesso criado na página do cliente leva o tipo "cliente" e o cliente no cadastro, mas o banco gravava
-- "equipe" e a pessoa via tudo. Esta SQL:
--  1. regrava a função de cadastro (a mesma da 053), para as próximas contas saírem certas;
--  2. passa para cliente, já ligado ao cliente certo, toda conta criada pela página do cliente que está como equipe,
--     e tira essas contas das responsabilidades de etapas e itens.
-- Não mexe em conta de administrador nem em conta criada como equipe. Pode rodar mais de uma vez.

-- guarda como estava antes, só para a conferência
select set_config('pc.diag',
  case when (select prosrc from pg_proc where oid = to_regproc('public.pc_handle_new_user')) like '%cliente_id%'
       then 'função já tratava cliente' else 'função ANTIGA (não tratava cliente)' end
  || ' | gatilhos: ' || coalesce((select string_agg(tgname, ', ' order by tgname) from pg_trigger
                                   where tgrelid = 'auth.users'::regclass and not tgisinternal), 'nenhum'), false);

-- 1. contas novas -------------------------------------------------------------------------------
create or replace function public.pc_handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_interno boolean := lower(coalesce(new.email, '')) like '%@controle-processos.app';
  v_tipo    text    := coalesce(nullif(new.raw_user_meta_data->>'tipo', ''), 'equipe');
  v_cliente uuid;
begin
  if not v_interno then v_tipo := 'cliente'; end if;
  if v_tipo not in ('equipe', 'cliente') then v_tipo := 'cliente'; end if;
  if v_interno and v_tipo = 'cliente' then v_cliente := nullif(new.raw_user_meta_data->>'cliente_id', '')::uuid; end if;

  insert into public.profiles (id, nome, email, cargo, usuario, trocar_senha, tipo, cliente_id)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nome', new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.email,
    case when v_tipo = 'equipe' then nullif(new.raw_user_meta_data->>'cargo', '') end,
    case when v_interno then nullif(new.raw_user_meta_data->>'usuario', '') end,
    coalesce((new.raw_user_meta_data->>'trocar_senha')::boolean, false),
    v_tipo, v_cliente
  )
  on conflict (id) do update
    set email      = excluded.email,
        nome       = coalesce(public.profiles.nome, excluded.nome),
        cargo      = coalesce(public.profiles.cargo, excluded.cargo),
        usuario    = coalesce(public.profiles.usuario, excluded.usuario),
        tipo       = case when excluded.tipo = 'cliente' then 'cliente' else public.profiles.tipo end,
        cliente_id = case when excluded.tipo = 'cliente' then excluded.cliente_id else public.profiles.cliente_id end;

  if v_tipo = 'equipe' then
    perform public.vincular_usuario_etapas(new.id);
  end if;
  return new;
end $$;

-- 2. contas já existentes ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select p.id, c.id as cliente_id
      from public.profiles p
      join auth.users u on u.id = p.id
      left join public.clientes c on c.id::text = u.raw_user_meta_data->>'cliente_id'
     where p.tipo = 'equipe' and u.raw_user_meta_data->>'tipo' = 'cliente' and not coalesce(p.admin, false)
  loop
    update public.etapas             set responsaveis_padrao = array_remove(responsaveis_padrao, r.id) where r.id = any(responsaveis_padrao);
    update public.checklist_modelo   set responsaveis = array_remove(responsaveis, r.id) where r.id = any(responsaveis);
    update public.processo_etapas    set responsaveis = array_remove(responsaveis, r.id) where r.id = any(responsaveis) and status <> 'concluida';
    update public.processo_checklist set responsavel_id = null where responsavel_id = r.id and not feito;
    update public.profiles set tipo = 'cliente', cliente_id = r.cliente_id, cargo = null where id = r.id;
  end loop;
end $$;

-- conferência: todas as contas (clientes primeiro)
select p.tipo, p.nome, coalesce(p.usuario, p.email) as login, c.nome as cliente_vinculado, p.cargo, p.admin,
       case when p.tipo = 'equipe' and u.raw_user_meta_data->>'tipo' = 'cliente' then 'CONFERIR: é cliente e está como equipe'
            when p.tipo = 'cliente' and p.cliente_id is null then 'sem cliente vinculado (não vê nada)' else 'ok' end as situacao,
       (u.created_at at time zone 'America/Sao_Paulo')::timestamp(0) as criada_em,
       (u.last_sign_in_at at time zone 'America/Sao_Paulo')::timestamp(0) as ultimo_login,
       current_setting('pc.diag', true) as como_estava_antes
  from public.profiles p join auth.users u on u.id = p.id left join public.clientes c on c.id = p.cliente_id
 order by p.tipo, u.created_at desc;
