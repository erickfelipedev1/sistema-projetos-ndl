import Link from "next/link";
import { base, media, fmt1 } from "@/lib/dados";
import { dataBR, nomeExibicao } from "@/lib/format";
import { diasUteisEntre, paraDataBR } from "@/lib/diasUteis";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";

export const dynamic = "force-dynamic";

type Linha = {
  id: string; processo_id: string; nome: string; status: string; responsaveis: string[] | null;
  iniciado_em: string; prazo_em: string | null; concluido_em: string | null;
  dias_pausados: number; // dias úteis em que o processo ficou pausado durante a etapa (SQL 049)
  processos: { codigo: string; cliente: string; plano: string; status: string } | { codigo: string; cliente: string; plano: string; status: string }[] | null;
};

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export default async function Lideranca({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const sp = await searchParams;
  const { supabase, user, mapaPerfis, feriados, hoje } = await base();
  const { data: eu } = await supabase.from("profiles").select("lider").eq("id", user.id).maybeSingle();
  if (!eu?.lider) {
    return <div className="space-y-5"><PageHeader titulo="Liderança" /><EmptyState titulo="Sem acesso" texto="Este painel é só da liderança de Projetos." /></div>;
  }

  const todos = sp.mes === "todos";
  const mes = /^\d{4}-\d{2}$/.test(sp.mes ?? "") ? sp.mes! : hoje.slice(0, 7);

  const { data } = await supabase.from("processo_etapas")
    .select("id,processo_id,nome,status,responsaveis,iniciado_em,prazo_em,concluido_em,dias_pausados,processos!inner(codigo,cliente,plano,status)")
    .in("nome", ["Sourcing", "Simulação"]).not("iniciado_em", "is", null).neq("processos.status", "cancelado").neq("processos.plano", "Handover");
  const todas = ((data ?? []) as unknown as Linha[]).flatMap((e) => { const proc = Array.isArray(e.processos) ? e.processos[0] : e.processos; return proc ? [{ ...e, proc }] : []; });

  const meses = [...new Set([hoje.slice(0, 7), ...todas.map((e) => paraDataBR(e.iniciado_em).slice(0, 7))])].sort().reverse();
  const mesTxt = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;
  const noPeriodo = todas.filter((e) => todos || paraDataBR(e.iniciado_em).slice(0, 7) === mes);

  const idsProc = [...new Set(noPeriodo.map((e) => e.processo_id))];
  const { data: segs } = idsProc.length ? await supabase.from("processo_segmentos").select("processo_id,ordem,nome").in("processo_id", idsProc).order("ordem") : { data: [] };
  const segmentos = new Map<string, string[]>();
  for (const s of (segs ?? []) as { processo_id: string; nome: string }[]) segmentos.set(s.processo_id, [...(segmentos.get(s.processo_id) ?? []), s.nome]);

  const dBR = (ts: string) => paraDataBR(ts);
  const pausado = (e: (typeof todas)[number]) => e.status === "em_andamento" && e.proc.status === "pausado";
  const situacao = (e: (typeof todas)[number]) => {
    if (e.status === "concluida" && e.concluido_em) return e.prazo_em && dBR(e.concluido_em) > e.prazo_em ? "Concluído com atraso" : "Concluído no prazo";
    if (pausado(e)) return "Pausado";
    return e.prazo_em && e.prazo_em < hoje ? "Atrasado" : "No prazo";
  };
  const corSit: Record<string, string> = { "No prazo": "text-ink", "Atrasado": "text-bad-ink", "Pausado": "text-muted", "Concluído no prazo": "text-ok-ink", "Concluído com atraso": "text-warn-ink" };
  const pessoa = (e: { responsaveis: string[] | null }) => e.responsaveis?.[0] ?? "";
  const nomePessoa = (id: string) => (id ? nomeExibicao(mapaPerfis.get(id)?.nome ?? mapaPerfis.get(id)?.email) : "Sem responsável");

  const resumo = (lista: typeof noPeriodo) => {
    const m = new Map<string, typeof noPeriodo>();
    for (const e of lista) m.set(pessoa(e), [...(m.get(pessoa(e)) ?? []), e]);
    return [...m.entries()].map(([id, it]) => {
      const conc = it.filter((e) => e.status === "concluida" && e.concluido_em);
      const noPrazo = conc.filter((e) => !e.prazo_em || dBR(e.concluido_em!) <= e.prazo_em).length;
      const dias = conc.map((e) => Math.max(0, diasUteisEntre(dBR(e.iniciado_em), dBR(e.concluido_em!), feriados) - e.dias_pausados));
      const plano = (p: string) => it.filter((e) => e.proc.plano === p).length;
      return {
        id, nome: nomePessoa(id), recebidos: it.length, flex: plano("Flex"), full: plano("Full"), premium: plano("Premium"),
        andamento: it.filter((e) => e.status === "em_andamento").length, concluidos: conc.length,
        pct: conc.length ? Math.round((noPrazo / conc.length) * 100) : null, tempo: media(dias),
        atrasados: it.filter((e) => e.status === "em_andamento" && !pausado(e) && e.prazo_em && e.prazo_em < hoje).length,
      };
    }).sort((a, b) => b.recebidos - a.recebidos);
  };

  const bloco = (titulo: string, etapa: string) => {
    const lista = noPeriodo.filter((e) => e.nome === etapa);
    const linhas = resumo(lista);
    const detalhe = [...lista].sort((a, b) => nomePessoa(pessoa(a)).localeCompare(nomePessoa(pessoa(b))) || b.iniciado_em.localeCompare(a.iniciado_em));
    return (
      <section className="space-y-4">
        <div className="card overflow-hidden">
          <div className="card-header"><div><h2 className="card-title">{titulo} por pessoa</h2><p className="card-sub">{todos ? "Todo o período" : mesTxt(mes)} · pela data de início da etapa</p></div></div>
          {linhas.length ? (
            <div className="scroll-x">
              <table className="table-base min-w-[900px]">
                <thead><tr><th>Pessoa</th><th className="text-right">Recebidos</th><th className="text-right">Flex</th><th className="text-right">Full</th><th className="text-right">Premium</th><th className="text-right">Em andamento</th><th className="text-right">Concluídos</th><th className="text-right">No prazo</th><th className="text-right">Tempo médio</th><th className="text-right">Atrasados agora</th></tr></thead>
                <tbody>{linhas.map((r) => (
                  <tr key={r.id || "sem"}>
                    <td className="font-medium text-ink">{r.nome}</td>
                    <td className="num text-right">{r.recebidos}</td><td className="num text-right">{r.flex}</td><td className="num text-right">{r.full}</td><td className="num text-right">{r.premium}</td>
                    <td className="num text-right">{r.andamento}</td><td className="num text-right">{r.concluidos}</td>
                    <td className="num text-right">{r.pct === null ? "—" : `${r.pct}%`}</td>
                    <td className="num text-right whitespace-nowrap">{r.tempo === null ? "—" : `${fmt1(r.tempo)} d.u.`}</td>
                    <td className={`num text-right ${r.atrasados ? "font-semibold text-bad-ink" : ""}`}>{r.atrasados}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <EmptyState compacto titulo="Nenhum projeto no período" />}
        </div>
        {detalhe.length > 0 && (
          <div className="card overflow-hidden">
            <div className="card-header"><div><h2 className="card-title">{titulo}: detalhe</h2></div></div>
            <div className="scroll-x">
              <table className="table-base min-w-[900px]">
                <thead><tr><th>Pessoa</th><th>Código</th><th>Cliente</th><th>Plano</th><th>Segmentos</th><th>Início</th><th>Prazo</th><th>Fim</th><th>Situação</th></tr></thead>
                <tbody>{detalhe.map((e) => { const s = situacao(e); return (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap">{nomePessoa(pessoa(e))}</td>
                    <td className="whitespace-nowrap"><Link prefetch={false} href={`/processos/${e.processo_id}`} className="font-medium text-ink hover:text-primary-2">{e.proc.codigo}</Link></td>
                    <td>{e.proc.cliente}</td><td>{e.proc.plano}</td>
                    <td className="text-muted">{segmentos.get(e.processo_id)?.join(", ") || "—"}</td>
                    <td className="whitespace-nowrap">{dataBR(dBR(e.iniciado_em))}</td>
                    <td className="whitespace-nowrap">{dataBR(e.prazo_em)}</td>
                    <td className="whitespace-nowrap">{e.concluido_em ? dataBR(dBR(e.concluido_em)) : "—"}</td>
                    <td className={`whitespace-nowrap font-medium ${corSit[s]}`}>{s}</td>
                  </tr>
                ); })}</tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader titulo="Liderança" subtitulo="Desempenho da equipe de Projetos no Sourcing e na Simulação" />
      <form method="get" className="card flex flex-wrap items-end gap-3 px-4 py-3">
        <label className="text-xs font-medium text-muted">Mês de início
          <select name="mes" defaultValue={todos ? "todos" : mes} className="input mt-1 h-8 w-auto! min-w-[160px]">
            <option value="todos">Todos</option>{meses.map((m) => <option key={m} value={m}>{mesTxt(m)}</option>)}
          </select>
        </label>
        <button className="btn-primary h-8 text-xs">Filtrar</button>
      </form>
      {bloco("Sourcing", "Sourcing")}
      {bloco("Simulação", "Simulação")}
    </div>
  );
}
