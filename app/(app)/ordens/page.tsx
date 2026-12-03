import Link from "next/link";
import { base } from "@/lib/dados";
import { dataBR, nomeExibicao, nomesResponsaveis, GERENCIAMENTO_CURTO } from "@/lib/format";
import PageHeader from "@/components/ui/PageHeader";
import KpiCard from "@/components/ui/KpiCard";
import EmptyState from "@/components/ui/EmptyState";

export const dynamic = "force-dynamic";

type Ordem = { processo_id: string; fechada_em: string; valor_ci: number | null; valor_total: number | null; valor_gerenciamento: number | null };
type Proc = { id: string; codigo: string; cliente: string; cliente_id: string | null; plano: string; status: string; gerenciamento: string | null; produtos: string | null };
type EtapaHo = { processo_id: string; responsaveis: string[]; responsaveis_label: string | null };

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const num = (v: number | string | null | undefined) => (v === null || v === undefined ? 0 : Number(v));
const brl = (v: number | string | null | undefined) => (v === null || v === undefined ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(v)));
const usd = (v: number | string | null | undefined) => (v === null || v === undefined ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD" }).format(Number(v)));
const STATUS: Record<string, string> = { ativo: "Ativo", pausado: "Pausado", concluido: "Concluído", cancelado: "Cancelado" };

export default async function Ordens({ searchParams }: { searchParams: Promise<{ ano?: string; tri?: string; cliente?: string }> }) {
  const sp = await searchParams;
  const { supabase, user, mapaPerfis, hoje } = await base();
  const { data: eu } = await supabase.from("profiles").select("admin,acesso_handover").eq("id", user.id).maybeSingle();
  if (!eu?.admin && !eu?.acesso_handover) {
    return <div className="space-y-5"><PageHeader titulo="Ordens" /><EmptyState titulo="Sem acesso" texto="Este painel é do Handover e dos administradores." /></div>;
  }

  const anoAtual = Number(hoje.slice(0, 4));
  const ano = /^\d{4}$/.test(sp.ano ?? "") ? Number(sp.ano) : anoAtual;
  const tri = ["1", "2", "3", "4"].includes(sp.tri ?? "") ? Number(sp.tri) : 0;
  const clienteId = sp.cliente ?? "";

  const { data: ordensRaw } = await supabase.from("processo_ordem").select("processo_id,fechada_em,valor_ci,valor_total,valor_gerenciamento").not("fechada_em", "is", null);
  const ordens = (ordensRaw ?? []) as Ordem[];
  const ids = ordens.map((o) => o.processo_id);
  const [{ data: procRaw }, { data: etRaw }] = ids.length ? await Promise.all([
    supabase.from("processos").select("id,codigo,cliente,cliente_id,plano,status,gerenciamento,produtos").in("id", ids).neq("status", "cancelado"),
    supabase.from("processo_etapas").select("processo_id,responsaveis,responsaveis_label").eq("nome", "Handover").in("processo_id", ids),
  ]) : [{ data: [] }, { data: [] }];
  const procs = new Map(((procRaw ?? []) as Proc[]).map((p) => [p.id, p]));
  const handover = new Map(((etRaw ?? []) as EtapaHo[]).map((e) => [e.processo_id, e]));

  type Linha = Ordem & { p: Proc; chave: string; n: number };
  const todas: Linha[] = ordens.filter((o) => procs.has(o.processo_id))
    .map((o) => { const p = procs.get(o.processo_id)!; return { ...o, p, chave: p.cliente_id ?? p.cliente, n: 0 }; })
    .sort((a, b) => a.fechada_em.localeCompare(b.fechada_em) || a.p.codigo.localeCompare(b.p.codigo));
  // posição da ordem entre todas as ordens do cliente (conjunto completo)
  const contador = new Map<string, number>();
  for (const l of todas) { const n = (contador.get(l.chave) ?? 0) + 1; contador.set(l.chave, n); l.n = n; }

  const triDe = (d: string) => Math.ceil(Number(d.slice(5, 7)) / 3);
  const anosDisp = [...new Set([anoAtual, ...todas.map((l) => Number(l.fechada_em.slice(0, 4)))])].sort((a, b) => b - a);
  const clientes = [...new Map(todas.map((l) => [l.p.cliente_id ?? "", l.p.cliente])).entries()].filter(([id]) => id).sort((a, b) => a[1].localeCompare(b[1]));

  const doAno = todas.filter((l) => Number(l.fechada_em.slice(0, 4)) === ano && (!clienteId || l.p.cliente_id === clienteId));
  const filtradas = doAno.filter((l) => !tri || triDe(l.fechada_em) === tri).sort((a, b) => b.fechada_em.localeCompare(a.fechada_em));

  const totalValor = filtradas.reduce((s, l) => s + num(l.valor_total), 0);
  const totalGer = filtradas.reduce((s, l) => s + num(l.valor_gerenciamento), 0);
  const comGer = filtradas.filter((l) => l.valor_gerenciamento !== null && num(l.valor_gerenciamento) > 0);
  const ticket = comGer.length ? totalGer / comGer.length : null;

  const porTri = [1, 2, 3, 4].map((t) => {
    const it = doAno.filter((l) => triDe(l.fechada_em) === t);
    return { t, n: it.length, valor: it.reduce((s, l) => s + num(l.valor_total), 0), ger: it.reduce((s, l) => s + num(l.valor_gerenciamento), 0) };
  });

  const porCliente = [...new Map(todas.filter((l) => !clienteId || l.p.cliente_id === clienteId).map((l) => [l.chave, l.p.cliente])).entries()].map(([chave, nome]) => {
    const it = todas.filter((l) => l.chave === chave);
    return { chave, nome, n: it.length, valor: it.reduce((s, l) => s + num(l.valor_total), 0), ger: it.reduce((s, l) => s + num(l.valor_gerenciamento), 0), ultima: it[it.length - 1].fechada_em };
  }).sort((a, b) => b.ger - a.ger);

  const mesTxt = (d: string) => `${MESES[Number(d.slice(5, 7)) - 1]}/${d.slice(2, 4)}`;
  const resp = (id: string) => {
    const e = handover.get(id);
    if (!e) return "—";
    const t = nomesResponsaveis(e.responsaveis ?? [], e.responsaveis_label, mapaPerfis);
    return t ? nomeExibicao(t) === t ? t : t : "—";
  };

  return (
    <div className="space-y-5">
      <PageHeader titulo="Ordens" subtitulo="Ordens fechadas, valores e gerenciamento — painel do Handover" />

      <form method="get" className="card flex flex-wrap items-end gap-3 px-4 py-3">
        <label className="text-xs font-medium text-muted">Ano
          <select name="ano" defaultValue={String(ano)} className="input mt-1 h-8 w-auto! min-w-[90px]">{anosDisp.map((a) => <option key={a} value={a}>{a}</option>)}</select>
        </label>
        <label className="text-xs font-medium text-muted">Trimestre
          <select name="tri" defaultValue={tri ? String(tri) : ""} className="input mt-1 h-8 w-auto! min-w-[110px]">
            <option value="">Todos</option>{[1, 2, 3, 4].map((t) => <option key={t} value={t}>T{t}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-muted">Cliente
          <select name="cliente" defaultValue={clienteId} className="input mt-1 h-8 w-auto! min-w-[180px]">
            <option value="">Todos</option>{clientes.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
          </select>
        </label>
        <button className="btn-primary h-8 text-xs">Filtrar</button>
        <Link href="/ordens" className="h-8 self-end py-1.5 text-xs text-muted hover:text-ink">Limpar</Link>
      </form>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Resumo">
        <KpiCard rotulo="Ordens no período" valor={filtradas.length} />
        <KpiCard rotulo="Valor total" valor={brl(totalValor)} />
        <KpiCard rotulo="Gerenciamento" valor={brl(totalGer)} />
        <KpiCard rotulo="Ticket médio de gerenciamento" valor={ticket === null ? "—" : brl(ticket)} contexto={comGer.length ? `${comGer.length} ordem(ns) com gerenciamento` : undefined} />
      </section>

      <section className="card overflow-hidden">
        <div className="card-header"><div><h2 className="card-title">Ordens</h2><p className="card-sub">Pela data de fechamento da ordem</p></div></div>
        {filtradas.length ? (
          <div className="scroll-x">
            <table className="table-base min-w-[1200px]">
              <thead><tr><th>Código</th><th>Cliente</th><th>Produto</th><th>Responsável</th><th>Status</th><th>Mês</th><th>Trimestre</th><th>Gerenciamento</th><th>Nº da ordem</th><th className="text-right">Valor CI (US$)</th><th className="text-right">Valor total (R$)</th><th className="text-right">Gerenciamento (R$)</th><th /></tr></thead>
              <tbody>
                {filtradas.map((l) => (
                  <tr key={l.processo_id}>
                    <td className="whitespace-nowrap"><Link prefetch={false} href={`/processos/${l.processo_id}`} className="font-medium text-ink hover:text-primary-2">{l.p.codigo}</Link></td>
                    <td>{l.p.cliente}</td>
                    <td className="text-muted">{l.p.produtos || "—"}</td>
                    <td className="whitespace-nowrap">{resp(l.processo_id)}</td>
                    <td>{STATUS[l.p.status] ?? l.p.status}</td>
                    <td className="whitespace-nowrap">{mesTxt(l.fechada_em)}</td>
                    <td className="whitespace-nowrap">T{triDe(l.fechada_em)}/{l.fechada_em.slice(2, 4)}</td>
                    <td className="whitespace-nowrap">{l.p.gerenciamento ? GERENCIAMENTO_CURTO[l.p.gerenciamento] ?? l.p.gerenciamento : "—"}</td>
                    <td className="num">{l.n}ª</td>
                    <td className="num text-right whitespace-nowrap">{usd(l.valor_ci)}</td>
                    <td className="num text-right whitespace-nowrap">{brl(l.valor_total)}</td>
                    <td className="num text-right whitespace-nowrap">{brl(l.valor_gerenciamento)}</td>
                    <td><Link prefetch={false} href={`/processos/${l.processo_id}?tab=ordem`} className="text-xs text-primary-2 hover:underline">Editar</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState compacto titulo="Nenhuma ordem no período" />}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="card-header"><div><h2 className="card-title">Por trimestre</h2><p className="card-sub">{ano}</p></div></div>
          <div className="scroll-x">
            <table className="table-base">
              <thead><tr><th>Trimestre</th><th className="text-right">Ordens</th><th className="text-right">Valor total</th><th className="text-right">Gerenciamento</th></tr></thead>
              <tbody>{porTri.map((r) => (
                <tr key={r.t}><td>T{r.t}/{String(ano).slice(2)}</td><td className="num text-right">{r.n}</td><td className="num text-right">{brl(r.valor)}</td><td className="num text-right">{brl(r.ger)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="card-header"><div><h2 className="card-title">Por cliente</h2><p className="card-sub">Todas as ordens, ordenado pelo gerenciamento</p></div></div>
          {porCliente.length ? (
            <div className="scroll-x">
              <table className="table-base">
                <thead><tr><th>Cliente</th><th className="text-right">Ordens</th><th className="text-right">Valor total</th><th className="text-right">Gerenciamento</th><th>Última ordem</th></tr></thead>
                <tbody>{porCliente.map((r) => (
                  <tr key={r.chave}><td>{r.nome}</td><td className="num text-right">{r.n}</td><td className="num text-right">{brl(r.valor)}</td><td className="num text-right">{brl(r.ger)}</td><td className="whitespace-nowrap">{dataBR(r.ultima)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          ) : <EmptyState compacto titulo="Sem ordens" />}
        </section>
      </div>
    </div>
  );
}
