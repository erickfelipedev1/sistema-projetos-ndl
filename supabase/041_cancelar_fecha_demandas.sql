-- 041 — Processo cancelado ou encerrado fecha as demandas abertas dele
-- As demandas ficam com status novo 'cancelada' (não 'concluida', que marcaria o item do checklist como feito).
-- Se o processo for reativado, as demandas canceladas por isso voltam a ficar abertas.

alter table public.mensagens drop constraint if exists mensagens_demanda_status_check;
alter table public.mensagens add constraint mensagens_demanda_status_check
  check (demanda_status in ('aberta', 'concluida', 'cancelada'));

create or replace function public.pc_tg_processo_demandas()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is not distinct from old.status then return null; end if;
  -- roda dentro de trigger: a trava de demanda (pc_trava_demanda) deixa passar (pg_trigger_depth > 1)
  if new.status in ('cancelado', 'concluido') then
    update public.mensagens set demanda_status = 'cancelada', demanda_concluida_em = now()
     where processo_id = new.id and demanda_status = 'aberta';
  elsif new.status = 'ativo' and old.status in ('cancelado', 'concluido') then
    update public.mensagens set demanda_status = 'aberta', demanda_concluida_em = null
     where processo_id = new.id and demanda_status = 'cancelada';
  end if;
  return null;
end $$;
revoke all on function public.pc_tg_processo_demandas() from public, anon, authenticated;

drop trigger if exists pc_processo_demandas on public.processos;
create trigger pc_processo_demandas after update of status on public.processos
  for each row execute function public.pc_tg_processo_demandas();

-- processos que já estão cancelados/encerrados: fecha o que ficou aberto
update public.mensagens m set demanda_status = 'cancelada', demanda_concluida_em = now()
  from public.processos p
 where p.id = m.processo_id and p.status in ('cancelado', 'concluido') and m.demanda_status = 'aberta';
