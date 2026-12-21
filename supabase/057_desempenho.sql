-- 057 — Desempenho: a checagem "é da equipe?" roda uma vez por consulta, e não uma vez por linha
-- Não muda quem vê o quê: só troca is_equipe() por (select is_equipe()) nas políticas. Pode rodar mais de uma vez.

begin;

do $$
declare p record; v_sql text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check from pg_policies
     where schemaname = 'public'
       and (qual in ('is_equipe()', 'public.is_equipe()') or with_check in ('is_equipe()', 'public.is_equipe()'))
  loop
    v_sql := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    if p.qual in ('is_equipe()', 'public.is_equipe()') then v_sql := v_sql || ' using ((select public.is_equipe()))'; end if;
    if p.with_check in ('is_equipe()', 'public.is_equipe()') then v_sql := v_sql || ' with check ((select public.is_equipe()))'; end if;
    execute v_sql;
  end loop;
end $$;

create index if not exists processo_etapas_processo_idx on public.processo_etapas (processo_id, ordem);

commit;

analyze public.processo_checklist;
analyze public.processo_etapas;

-- conferência: politicas_ajustadas deve ser maior que zero
select count(*) as politicas_ajustadas from pg_policies
 where schemaname = 'public' and (qual ilike '%select is_equipe()%' or with_check ilike '%select is_equipe()%');
