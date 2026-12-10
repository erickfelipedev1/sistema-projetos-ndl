-- =====================================================================
-- 047 — Acesso do Olacyr ao Rota 4S (login "olacyr")
-- Antes de rodar, troque SENHA_INICIAL pela senha inicial (mín. 6 caracteres).
-- O sistema pede para ele trocar a senha no primeiro acesso.
-- Cargo: "Gestão" (vê tudo como gestão). Para outro setor, troque pelo nome da área
-- exatamente como aparece em Configurações › Equipe › Cargos (ex.: Agenciamento, Desembaraço).
-- Rode no SQL Editor do projeto do Rota 4S (azlmnvdcvpwrfwpkivnu).
-- =====================================================================
do $$
declare
  v_id    uuid := gen_random_uuid();
  v_email text := 'olacyr@controle-processos.app';
begin
  if exists (select 1 from auth.users where email = v_email) then
    raise exception 'Já existe um acesso com o login olacyr';
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt('SENHA_INICIAL', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}',
    jsonb_build_object('nome', 'Olacyr Santos', 'cargo', 'Gestão', 'usuario', 'olacyr', 'trocar_senha', true),
    now(), now(), '', '', '', ''
  );

  -- identidade de e-mail (sem ela o login por senha falha)
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
          'email', now(), now(), now());
end $$;

-- conferência: deve aparecer o Olacyr, login olacyr, trocar_senha = true
select p.nome, p.usuario, p.cargo, p.trocar_senha, p.tipo
  from public.profiles p join auth.users u on u.id = p.id
 where u.email = 'olacyr@controle-processos.app';
