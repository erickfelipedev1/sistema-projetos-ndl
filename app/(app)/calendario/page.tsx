import Link from "next/link";
import { CheckSquare, ChevronLeft, ChevronRight, CircleDot, Flag } from "lucide-react";
import { base } from "@/lib/dados";
import { nomeExibicao } from "@/lib/format";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";

export const dynamic = "force-dynamic";

type Tipo = "entrega" | "etapa" | "item";
type Evento = {
  chave: string; tipo: Tipo; data: string; rotulo: string; processoId: string;
  codigo: string; cliente: string; clienteId: string | null; pausado: boolean; resp: string[];
  congelado: boolean; // processo pausado ou ainda na Distribuição: o prazo não corre, então nunca conta como atrasado
};
type ProcMin = { id: string; codigo: string; cliente: string; cliente_id: string | null; status: string };

const STATUS_ATIVOS = ["ativo", "pausado"];
const DIAS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];
const TIPO_INFO: Record<Tipo, { icone: typeof Flag; nome: string; cor: string }> = {
  entrega: { icone: Flag, nome: "Entrega do projeto", cor: "text-primary" },
  etapa: { icone: CircleDot, nome: "Prazo de etapa", cor: "text-primary-2" },
  item: { icone: CheckSquare, nome: "Item do checklist", cor: "text-muted" },
};

// ---- datas como string YYYY-MM-DD, aritmética em UTC ----
const utc = (s: string) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const somaDias = (s: string, n: number) => iso(utc(s) + n * 86400000);
const diaSemana = (s: string) => (new Date(utc(s)).getUTCDay() + 6) % 7; // 0 = segunda
const inicioSemana = (s: string) => somaDias(s, -diaSemana(s));
const dataValida = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(utc(s)) === s;
const fmtUTC = (s: string, o: Intl.DateTimeFormatOptions) => new Date(utc(s)).toLocaleDateString("pt-BR", { ...o, timeZone: "UTC" });

function tituloPeriodo(visao: string, ini: string, ancora: string) {
  if (visao === "mes") return fmtUTC(ancora, { month: "long", year: "numeric" });
  const fim = somaDias(ini, 6);
  const [a, b] = [ini, fim].map((d) => d.slice(0, 7));
  const dia = (d: string) => fmtUTC(d, { day: "numeric" });
  const mes = (d: string) => fmtUTC(d, { month: "short" }).replace(".", "");
  const ano = fmtUTC(fim, { year: "numeric" });
  return a === b ? `${dia(ini)} – ${dia(fim)} ${mes(fim)} ${ano}` : `${dia(ini)} ${mes(ini)} – ${dia(fim)} ${mes(fim)} ${ano}`;
}

export default async function Calendario({ searchParams }: { searchParams: Promise<{ visao?: string; data?: string; resp?: string; cliente?: string }> }) {
  const sp = await searchParams;
  const { supabase, user, perfis, mapaPerfis } = await base();
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const visao = sp.visao === "semana" ? "semana" : "mes";
  const ancora = dataValida(sp.data) ? sp.data! : hoje;
  const resp = sp.resp ?? "";
  const cliente = sp.cliente ?? "";

  let gIni: string; let gFim: string;
  if (visao === "semana") { gIni = inicioSemana(ancora); gFim = somaDias(gIni, 6); }
  else {
    const p = ancora.slice(0, 7);
    const ultimo = iso(Date.UTC(+p.slice(0, 4), +p.slice(5, 7), 0));
    gIni = inicioSemana(`${p}-01`); gFim = somaDias(inicioSemana(ultimo), 6);
  }
  // busca tudo até o fim da grade: o que for < hoje alimenta "Atrasados"
  const limite = gFim > hoje ? gFim : hoje;

  const procSel = "processos!inner(id,codigo,cliente,cliente_id,status)";
  // o PostgREST devolve no máximo 1000 linhas por consulta: pagina até acabar
  async function todas(fazer: (de: number, ate: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) {
    const out: unknown[] = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await fazer(de, de + 999);
      if (error) throw new Error(error.message);
      out.push(...(data ?? []));
      if (!data || data.length < 1000) return out;
    }
  }
  const [ent, etp, itn, procs, dist] = await Promise.all([
    todas((de, ate) => supabase.from("processos").select("id,codigo,cliente,cliente_id,status,data_entrega")
      .in("status", STATUS_ATIVOS).not("data_entrega", "is", null).lte("data_entrega", limite).order("id").range(de, ate)),
    todas((de, ate) => supabase.from("processo_etapas").select(`id,nome,prazo_em,responsaveis,aguardando_cliente,aguardando_nlg,processo_id,${procSel}`)
      .neq("status", "concluida").not("prazo_em", "is", null).lte("prazo_em", limite).in("processos.status", STATUS_ATIVOS).order("id").range(de, ate)),
    todas((de, ate) => supabase.from("processo_checklist").select(`id,titulo,prazo_em,responsavel_id,processo_etapas!inner(id,responsaveis,processo_id,${procSel})`)
      .eq("feito", false).not("prazo_em", "is", null).lte("prazo_em", limite).in("processo_etapas.processos.status", STATUS_ATIVOS).order("id").range(de, ate)),
    todas((de, ate) => supabase.from("processos").select("cliente_id,cliente").in("status", STATUS_ATIVOS).order("id").range(de, ate)),
    todas((de, ate) => supabase.from("processo_etapas").select("processo_id").eq("nome", "Distribuição").eq("status", "em_andamento").order("id").range(de, ate)),
  ]);

  const um = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);
  const naDistribuicao = new Set((dist as { processo_id: string }[]).map((d) => d.processo_id));
  const eventos: Evento[] = [];
  for (const p of (ent ?? []) as (ProcMin & { data_entrega: string })[]) {
    eventos.push({ chave: `e-${p.id}`, tipo: "entrega", data: p.data_entrega, rotulo: "Entrega do projeto", processoId: p.id, codigo: p.codigo, cliente: p.cliente, clienteId: p.cliente_id, pausado: p.status === "pausado", congelado: p.status === "pausado" || naDistribuicao.has(p.id), resp: [] });
  }
  type EtRow = { id: string; nome: string; prazo_em: string; responsaveis: string[] | null; aguardando_cliente: boolean; aguardando_nlg: boolean; processo_id: string; processos: ProcMin | ProcMin[] | null };
  for (const e of (etp ?? []) as unknown as EtRow[]) {
    const p = um(e.processos); if (!p) continue;
    eventos.push({ chave: `s-${e.id}`, tipo: "etapa", data: e.prazo_em, rotulo: e.nome, processoId: e.processo_id, codigo: p.codigo, cliente: p.cliente, clienteId: p.cliente_id, pausado: p.status === "pausado" || e.aguardando_cliente || e.aguardando_nlg, congelado: p.status === "pausado", resp: e.responsaveis ?? [] });
  }
  type EtMin = { id: string; responsaveis: string[] | null; processo_id: string; processos: ProcMin | ProcMin[] | null };
  type ItRow = { id: string; titulo: string; prazo_em: string; responsavel_id: string | null; processo_etapas: EtMin | EtMin[] | null };
  for (const i of (itn ?? []) as unknown as ItRow[]) {
    const e = um(i.processo_etapas); const p = e && um(e.processos); if (!e || !p) continue;
    eventos.push({ chave: `i-${i.id}`, tipo: "item", data: i.prazo_em, rotulo: i.titulo, processoId: e.processo_id, codigo: p.codigo, cliente: p.cliente, clienteId: p.cliente_id, pausado: p.status === "pausado", congelado: p.status === "pausado", resp: i.responsavel_id ? [i.responsavel_id] : e.responsaveis ?? [] });
  }

  const filtrados = eventos.filter((e) => {
    if (resp && (e.tipo === "entrega" || !e.resp.includes(resp))) return false;
    if (cliente && e.clienteId !== cliente) return false;
    return true;
  }).sort((a, b) => a.data.localeCompare(b.data) || a.codigo.localeCompare(b.codigo));

  const atrasados = filtrados.filter((e) => e.data < hoje && !e.congelado);
  const porDia = new Map<string, Evento[]>();
  for (const e of filtrados) if (e.data >= gIni && e.data <= gFim) porDia.set(e.data, [...(porDia.get(e.data) ?? []), e]);

  const clientes = Array.from(new Map(((procs ?? []) as { cliente_id: string | null; cliente: string }[])
    .filter((p) => p.cliente_id).map((p) => [p.cliente_id!, p.cliente])).entries()).sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));

  const href = (o: { visao?: string; data?: string }) => {
    const q = new URLSearchParams({ visao: o.visao ?? visao, data: o.data ?? ancora });
    if (resp) q.set("resp", resp);
    if (cliente) q.set("cliente", cliente);
    return `/calendario?${q}`;
  };
  const passo = visao === "semana" ? 7 : 0;
  const anterior = passo ? somaDias(ancora, -7) : iso(Date.UTC(+ancora.slice(0, 4), +ancora.slice(5, 7) - 2, 1));
  const proximo = passo ? somaDias(ancora, 7) : iso(Date.UTC(+ancora.slice(0, 4), +ancora.slice(5, 7), 1));

  const dias = Array.from({ length: (utc(gFim) - utc(gIni)) / 86400000 + 1 }, (_, i) => somaDias(gIni, i));
  const mesAtual = ancora.slice(0, 7);
  const total = dias.reduce((s, d) => s + (porDia.get(d)?.length ?? 0), 0);

  function Item({ e, completo }: { e: Evento; completo?: boolean }) {
    const info = TIPO_INFO[e.tipo]; const Icone = info.icone;
    const atrasado = e.data < hoje && !e.congelado;
    return (
      <Link prefetch={false} href={`/processos/${e.processoId}`} title={`${info.nome} · ${e.codigo} · ${e.cliente} · ${e.rotulo}`}
        className={`block rounded border px-1.5 py-1 text-[11px] leading-tight transition-colors hover:border-line-strong ${atrasado ? "border-bad/40 bg-bad/5" : "border-line bg-surface"}`}>
        <span className={`flex items-center gap-1 font-medium ${atrasado ? "text-bad-ink" : "text-ink"}`}>
          <Icone size={11} className={`shrink-0 ${atrasado ? "text-bad-ink" : info.cor}`} />
          <span className={completo ? "break-words" : "truncate"}>{e.rotulo}</span>
        </span>
        <span className="block truncate text-subtle">{e.codigo} · {e.cliente}</span>
        {e.pausado && <span className="chip mt-0.5 bg-sunken text-muted">pausado</span>}
      </Link>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader titulo="Calendário" subtitulo="Prazos de entregas, etapas e itens de checklist pendentes." />

      <form className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="visao" value={visao} />
        <input type="hidden" name="data" value={ancora} />
        <select name="resp" defaultValue={resp} className="input w-auto">
          <option value="">Todos os responsáveis</option>
          <option value={user.id}>Meus prazos</option>
          {perfis.filter((p) => p.id !== user.id).map((p) => <option key={p.id} value={p.id}>{nomeExibicao(p.nome)}</option>)}
        </select>
        <select name="cliente" defaultValue={cliente} className="input w-auto">
          <option value="">Todos os clientes</option>
          {clientes.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
        </select>
        <button className="btn-ghost">Filtrar</button>
        {(resp || cliente) && <Link href={`/calendario?visao=${visao}&data=${ancora}`} className="text-xs text-primary-2 hover:underline">Limpar</Link>}
        {resp && !mapaPerfis.get(resp) && <span className="text-xs text-subtle">Responsável não encontrado</span>}
        {resp && <span className="text-xs text-subtle">Entregas do projeto não têm responsável e ficam ocultas.</span>}
      </form>

      {atrasados.length > 0 && (
        <details className="card border-bad/40">
          <summary className="cursor-pointer px-4 py-2.5 text-[13px] font-semibold text-bad-ink">Atrasados ({atrasados.length})</summary>
          <ul className="divide-y divide-line border-t border-line">
            {atrasados.map((e) => {
              const info = TIPO_INFO[e.tipo]; const Icone = info.icone;
              return (
                <li key={e.chave}>
                  <Link prefetch={false} href={`/processos/${e.processoId}`} className="flex flex-wrap items-center gap-3 px-4 py-2 hover:bg-sunken/60">
                    <span className="num w-24 text-xs font-medium text-bad-ink">{fmtUTC(e.data, { day: "2-digit", month: "2-digit", year: "numeric" })}</span>
                    <Icone size={13} className={info.cor} aria-label={info.nome} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{e.rotulo}</span>
                    {e.pausado && <span className="chip bg-sunken text-muted">pausado</span>}
                    <span className="text-xs text-muted">{e.codigo} · {e.cliente}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </details>
      )}

      <section className="card">
        <div className="card-header flex-wrap gap-2">
          <div className="flex items-center gap-1.5">
            <Link href={href({ data: anterior })} className="btn-ghost h-8 px-2" aria-label="Anterior"><ChevronLeft size={14} /> anterior</Link>
            <Link href={href({ data: hoje })} className="btn-ghost h-8">Hoje</Link>
            <Link href={href({ data: proximo })} className="btn-ghost h-8 px-2" aria-label="Próximo">próximo <ChevronRight size={14} /></Link>
          </div>
          <h2 className="card-title first-letter:uppercase">{tituloPeriodo(visao, gIni, ancora)}</h2>
          <div className="flex items-center gap-1.5">
            <Link href={href({ visao: "mes" })} className={visao === "mes" ? "btn-primary h-8" : "btn-ghost h-8"}>Mês</Link>
            <Link href={href({ visao: "semana" })} className={visao === "semana" ? "btn-primary h-8" : "btn-ghost h-8"}>Semana</Link>
          </div>
        </div>

        {visao === "semana" && total === 0 && <EmptyState titulo="Nenhum prazo nesta semana" />}
        <div className="scroll-x">
          <div className="min-w-[860px]">
            <div className="grid grid-cols-7 border-y border-line bg-sunken text-[11px] font-semibold tracking-wide text-muted uppercase">
              {DIAS.map((d) => <div key={d} className="px-2 py-1.5">{d}</div>)}
            </div>
            <div className="grid grid-cols-7">
              {dias.map((d, idx) => {
                const evs = porDia.get(d) ?? [];
                const fora = visao === "mes" && d.slice(0, 7) !== mesAtual;
                const fds = idx % 7 >= 5;
                const ehHoje = d === hoje;
                const limiteCel = visao === "mes" ? 3 : evs.length;
                return (
                  <div key={d} className={`border-r border-b border-line p-1.5 ${visao === "semana" ? "min-h-[220px]" : "min-h-[110px]"} ${fds ? "bg-sunken/50" : ""} ${fora ? "opacity-50" : ""}`}>
                    <div className="mb-1">
                      <span className={`num inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-medium ${ehHoje ? "bg-primary text-white" : "text-muted"}`}>
                        {visao === "semana" ? fmtUTC(d, { day: "numeric", month: "short" }).replace(".", "") : +d.slice(8)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {evs.slice(0, limiteCel).map((e) => <Item key={e.chave} e={e} completo={visao === "semana"} />)}
                      {evs.length > limiteCel && (
                        <details>
                          <summary className="cursor-pointer text-[11px] font-medium text-primary-2 hover:underline">+{evs.length - limiteCel}</summary>
                          <div className="mt-1 space-y-1">
                            {evs.slice(limiteCel).map((e) => <Item key={e.chave} e={e} />)}
                          </div>
                        </details>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-4 px-4 py-2 text-[11px] text-muted">
          {(Object.keys(TIPO_INFO) as Tipo[]).map((t) => {
            const I = TIPO_INFO[t].icone;
            return <span key={t} className="inline-flex items-center gap-1"><I size={11} className={TIPO_INFO[t].cor} /> {TIPO_INFO[t].nome}</span>;
          })}
        </div>
      </section>
    </div>
  );
}
