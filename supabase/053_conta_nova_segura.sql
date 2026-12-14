-- 053 — Conta nova só vira "equipe" se tiver sido criada pelo sistema
--
-- Antes, qualquer conta nova sem o tipo informado virava "equipe" e enxergava tudo. Agora:
--  - login interno (@controle-processos.app, criado por um administrador): equipe ou cliente, como foi pedido;
--  - qualquer outro e-mail (cadastro feito por fora): entra como cliente sem vínculo, ou seja, não vê nada.
-- Se o perfil já existir quando o cadastro chega como cliente, ele também passa a cliente (antes ficava equipe).
-- As contas que já existem NÃO são alteradas: confira a lista no fim. Pode rodar mais de uma vez.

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

-- conferência: TODAS as contas, da mais nova para a mais antiga.
-- Se algum cliente aparecer com tipo = equipe, é ele que está vendo tudo.
select p.tipo, p.nome, coalesce(p.usuario, u.email) as login, p.cargo, p.admin, c.nome as cliente_vinculado,
       (u.created_at at time zone 'America/Sao_Paulo')::timestamp(0) as criada_em,
       (u.last_sign_in_at at time zone 'America/Sao_Paulo')::timestamp(0) as ultimo_login
  from auth.users u
  left join public.profiles p on p.id = u.id
  left join public.clientes c on c.id = p.cliente_id
 order by u.created_at desc;
