"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, CalendarDays, Check, Download, Eye, FileText, Hourglass, Loader2, LogOut, PackageCheck, Search, X } from "lucide-react";
import type { PortalDados, PortalDocumento, PortalProcesso } from "@/lib/types";
import { linkDocumentoPortal } from "@/app/actions";
import { tamanhoTexto } from "@/components/anexos/Anexos";
import { dataBR } from "@/lib/format";
import { paraDataBR } from "@/lib/diasUteis";
import { nomeCurto } from "@/lib/status";

/* Portal do cliente (mesmo visual do portal do NowTrace): banner com o nome do cliente, três indicadores,
   um cartão por processo (etapas, previsão e o que está acontecendo) e painel lateral com datas e documentos.
   O cliente vê só etapas e datas — sem responsáveis, checklist, comentários ou arquivos internos. */

const dia = (ts: string | null) => (ts ? paraDataBR(ts) : null);
const dBR = (ts: string | null) => (ts ? dataBR(dia(ts)) : "—");
const atraso = (i = 0, passo = 70) => ({ animationDelay: `${i * passo}ms` }) as React.CSSProperties;

const atualDe = (p: PortalProcesso) => p.etapas.find((e) => e.status === "em_andamento");
const feitasDe = (p: PortalProcesso) => p.etapas.filter((e) => e.status === "concluida").length;
const concluidoDe = (p: PortalProcesso) => p.status === "concluido";
const aguardando = (p: PortalProcesso) => !concluidoDe(p) && !!atualDe(p)?.aguardando_cliente;

// o que acontece em cada etapa, em palavras do cliente
const SOBRE: Record<string, string> = {
  Onboarding: "Recebemos o seu pedido e estamos organizando as informações.",
  "Distribuição": "Estamos definindo quem vai conduzir o seu projeto.",
  Sourcing: "Estamos buscando e avaliando fornecedores para o seu produto.",
  "Simulação": "Estamos calculando os custos da importação.",
  Handover: "Pedido fechado: acompanhamos pagamentos, produção, qualidade e embarque.",
  "Pré-Embarque": "A carga está sendo preparada para embarcar.",
};

const titulo = (p: PortalProcesso) => (!p.plano ? "Importação" : p.plano === "Simulação" ? "Simulação de custos" : `Sourcing ${p.plano}`);

const cartao = "rounded-[10px] border border-nv-line bg-nv-card";

function Chip({ cor, children }: { cor: string; children: React.ReactNode }) {
  return <span className="inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap" style={{ background: `${cor}26`, color: cor }}>{children}</span>;
}

function Situacao({ p }: { p: PortalProcesso }) {
  if (concluidoDe(p)) return <Chip cor="#18A879"><PackageCheck size={13} /> Concluído</Chip>;
  if (p.status === "pausado") return <Chip cor="#9BAABD">Pausado</Chip>;
  if (aguardando(p)) return <Chip cor="#F28C28"><Hourglass size={13} /> Aguardando você</Chip>;
  return <Chip cor="#2789D8">Em andamento</Chip>;
}

function Trilha({ p }: { p: PortalProcesso }) {
  const concl = concluidoDe(p);
  return (
    <ol className="flex items-start" aria-label="Etapas do processo">
      {p.etapas.map((e, i) => {
        const feita = concl || e.status === "concluida", em = !concl && e.status === "em_andamento";
        return (
          <li key={e.ordem} className="relative flex flex-1 flex-col items-center text-center">
            {i > 0 && <span aria-hidden className={`absolute top-[11px] right-1/2 left-[-50%] h-[3px] rounded-full ${feita || em ? "bg-nv-green" : "bg-nv-line"}`} />}
            <span className={`relative z-10 grid h-6 w-6 place-items-center rounded-full border-2 ${feita ? "border-nv-green bg-nv-green text-nv-bg" : em ? "nv-pulso border-nv-blue bg-nv-blue" : "border-nv-line bg-nv-card"}`}>
              {feita ? <Check size={13} strokeWidth={3.5} /> : em ? <span className="h-2 w-2 rounded-full bg-white" /> : null}
            </span>
            <span className={`mt-1.5 hidden text-[11.5px] leading-tight sm:block ${em ? "font-semibold text-nv-text" : feita ? "text-nv-muted" : "text-nv-faint"}`}>{nomeCurto(e.nome)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Cartao({ p, i, ativo, onAbrir }: { p: PortalProcesso; i: number; ativo: boolean; onAbrir: () => void }) {
  const atual = atualDe(p);
  const concl = concluidoDe(p);
  const espera = aguardando(p);
  return (
    <button type="button" onClick={onAbrir} style={atraso(i + 4, 80)} aria-pressed={ativo}
      className={`${cartao} nv-anim group grid w-full gap-4 p-5 text-left transition-[transform,border-color,box-shadow] duration-300 hover:-translate-y-1 hover:border-nv-blue/60 hover:shadow-[0_22px_44px_-18px_rgba(0,0,0,.75)] ${ativo ? "border-nv-blue" : espera ? "border-nv-orange/60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="num text-[13px] font-semibold text-nv-blue">{p.codigo}</p>
          <h2 className="mt-0.5 text-[17px] font-semibold text-nv-text">{titulo(p)}</h2>
          <div className="mt-2"><Situacao p={p} /></div>
        </div>
        <div className="sm:text-right">
          <p className="text-[11px] tracking-[.12em] text-nv-muted uppercase">{concl ? "Concluído em" : "Previsão de entrega"}</p>
          <p className={`num mt-0.5 text-[22px] leading-tight font-semibold ${concl ? "text-nv-green" : "text-nv-text"}`}>{concl ? dBR(p.concluido_em) : p.previsao ? dataBR(p.previsao) : "a definir"}</p>
        </div>
      </div>
      <Trilha p={p} />
      {espera ? (
        <p className="rounded-lg px-3 py-2 text-[13px] text-nv-orange" style={{ background: "#F28C281F" }}>
          <strong className="font-semibold">Precisamos do seu retorno:</strong> {atual?.aguardando_o_que ?? "fale com o seu atendimento"}.
        </p>
      ) : !concl && p.status !== "pausado" && atual ? (
        <p className="text-[13px] text-nv-muted"><strong className="font-semibold text-nv-text">Agora: {nomeCurto(atual.nome)}.</strong> {SOBRE[atual.nome] ?? ""}</p>
      ) : null}
      <span className="text-xs font-medium text-nv-blue group-hover:underline">Ver datas e documentos →</span>
    </button>
  );
}

function Kpi({ label, valor, sub, cor, i, ativo, onClick }: { label: string; valor: number; sub: string; cor: string; i: number; ativo: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={ativo} style={atraso(i, 90)}
      className={`${cartao} nv-anim group relative flex min-w-0 flex-col gap-1.5 overflow-hidden p-3 text-left sm:gap-2 sm:p-4 transition-[transform,background-color,border-color] duration-300 hover:-translate-y-1 hover:bg-nv-hover ${ativo ? "border-nv-blue" : ""}`}>
      <span aria-hidden className={`absolute inset-x-0 top-0 h-[3px] origin-left transition-transform duration-500 ${ativo ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100"}`} style={{ background: cor }} />
      <span className="text-[11.5px] leading-tight font-medium text-nv-muted sm:text-[12.5px]">{label}</span>
      <span className="num text-[26px] leading-none sm:text-[30px] font-semibold tracking-tight" style={{ color: valor && cor !== "#2789D8" ? cor : "#F4F6FA" }}>{valor}</span>
      <span className="hidden text-xs text-nv-muted sm:block">{sub}</span>
    </button>
  );
}

function Documento({ d }: { d: PortalDocumento }) {
  const [carregando, setCarregando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  return (
    <li className="flex items-center gap-2.5 py-2.5">
      <FileText size={16} className="shrink-0 text-nv-muted" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] text-nv-text" title={d.nome}>{d.nome}</p>
        <p className="text-[11px] text-nv-faint">{tamanhoTexto(d.tamanho)}{d.tamanho ? " · " : ""}{dBR(d.em)}{falhou ? " · não foi possível baixar, tente de novo" : ""}</p>
      </div>
      <button type="button" disabled={carregando}
        className="nv-press inline-flex h-8 items-center gap-1.5 rounded-md border border-nv-line bg-nv-panel px-2.5 text-xs text-nv-text hover:bg-nv-hover disabled:opacity-60"
        onClick={async () => {
          setCarregando(true); setFalhou(false);
          const url = await linkDocumentoPortal(d.id).catch(() => null);
          setCarregando(false);
          if (url) window.location.href = url; else setFalhou(true);
        }}>
        {carregando ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Baixar
      </button>
    </li>
  );
}

function Painel({ p, onClose }: { p: PortalProcesso; onClose: () => void }) {
  const atual = atualDe(p);
  const concl = concluidoDe(p);
  const feitas = feitasDe(p), total = p.etapas.length;
  return (
    <>
      <div className="fixed inset-0 z-20 bg-[#030a14]/60" onClick={onClose} aria-hidden />
      <aside className="nv-painel fixed top-0 right-0 bottom-0 z-30 flex w-[min(480px,100%)] flex-col overflow-y-auto border-l border-nv-line bg-nv-card text-nv-text" aria-label="Detalhe do processo">
        <div className="flex items-start justify-between gap-3 border-b border-nv-line p-5">
          <div className="min-w-0">
            <p className="num text-[13px] font-semibold text-nv-blue">{p.codigo}{p.plano ? ` · Plano ${p.plano}` : ""}</p>
            <h3 className="mt-1 text-[17px] font-semibold">{titulo(p)}</h3>
            <div className="mt-2.5"><Situacao p={p} /></div>
          </div>
          <button onClick={onClose} aria-label="Fechar detalhes" className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-nv-muted hover:bg-nv-hover hover:text-nv-text"><X size={17} /></button>
        </div>
        <div className="grid gap-6 p-5">
          <section className="rounded-[10px] border border-nv-line bg-nv-panel p-4">
            <div className="flex items-start gap-3">
              <CalendarDays size={18} className="mt-0.5 text-nv-muted" />
              <div>
                <p className="text-xs text-nv-muted">{concl ? "Concluído em" : "Previsão de entrega"}</p>
                <p className="num mt-0.5 text-[22px] leading-tight font-semibold">{concl ? dBR(p.concluido_em) : p.previsao ? dataBR(p.previsao) : "A definir"}</p>
                <p className="num mt-0.5 text-xs text-nv-muted">aberto em {dBR(p.aberto_em)}</p>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-nv-line"><div className="nv-encher h-full rounded-full bg-nv-green" style={{ width: `${total ? (feitas / total) * 100 : 0}%`, animationDelay: "250ms" }} /></div>
              <span className="num shrink-0 text-xs text-nv-muted">{feitas}/{total} etapas</span>
            </div>
          </section>

          {aguardando(p) && (
            <p className="rounded-lg px-3 py-2.5 text-[13px] text-nv-orange" style={{ background: "#F28C281F" }}>
              <strong className="font-semibold">Estamos aguardando {atual?.aguardando_o_que ?? "o seu retorno"}.</strong> Assim que recebermos, seguimos com o processo.
            </p>
          )}

          {(p.documentos?.length ?? 0) > 0 && (
            <section>
              <h4 className="mb-1 text-[11px] font-semibold tracking-[.12em] text-nv-muted uppercase">Documentos ({p.documentos!.length})</h4>
              <ul className="divide-y divide-nv-line border-y border-nv-line">{p.documentos!.map((d) => <Documento key={d.id} d={d} />)}</ul>
            </section>
          )}

          <section>
            <h4 className="mb-3 text-[11px] font-semibold tracking-[.12em] text-nv-muted uppercase">Etapas</h4>
            <ol>
              {p.etapas.map((e, i) => {
                const feita = concl || e.status === "concluida", em = !concl && e.status === "em_andamento";
                return (
                  <li key={e.ordem} className="relative grid grid-cols-[26px_1fr] gap-3 pb-5 last:pb-0">
                    {i < p.etapas.length - 1 && <span aria-hidden className={`absolute top-[26px] -bottom-0.5 left-[11px] border-l-[3px] ${feita ? "border-solid border-nv-green" : "border-dashed border-nv-line"}`} />}
                    <span className={`relative z-10 grid h-6 w-6 place-items-center rounded-full border-2 ${feita ? "border-nv-green bg-nv-green text-nv-bg" : em ? "border-nv-blue bg-nv-blue" : "border-nv-line bg-nv-card"}`}>
                      {feita ? <Check size={13} strokeWidth={3.5} /> : em ? <span className="h-2 w-2 rounded-full bg-white" /> : null}
                    </span>
                    <div className="min-w-0">
                      <p className={`text-[14px] ${em ? "font-semibold text-nv-text" : feita ? "font-medium text-nv-text" : "text-nv-faint"}`}>{nomeCurto(e.nome)}</p>
                      <p className="num text-xs text-nv-muted">
                        {feita && e.concluido_em ? `concluída em ${dBR(e.concluido_em)}` : em && e.iniciado_em ? `desde ${dBR(e.iniciado_em)}` : feita ? "concluída" : "a seguir"}
                      </p>
                      {em && SOBRE[e.nome] && <p className="mt-1 text-[12.5px] text-nv-muted">{SOBRE[e.nome]}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      </aside>
    </>
  );
}

type Filtro = "" | "andamento" | "aguardando" | "concluido";

export default function PortalView({ dados, modo = "cliente", voltarHref, sair, nomeUsuario }: {
  dados: PortalDados; modo?: "cliente" | "previa"; voltarHref?: string; sair?: () => Promise<void>; nomeUsuario?: string | null;
}) {
  const [filtro, setFiltro] = useState<Filtro>("");
  const [q, setQ] = useState("");
  const [aberto, setAberto] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const procs = useMemo(() => dados?.processos ?? [], [dados]);
  const dataHoje = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" });

  const nAg = procs.filter(aguardando).length;
  const nCon = procs.filter(concluidoDe).length;
  const nAnd = procs.length - nCon;
  const termo = q.trim().toLowerCase();
  const prioridade = (p: PortalProcesso) => (aguardando(p) ? 0 : concluidoDe(p) ? 3 : p.status === "pausado" ? 2 : 1);
  const visiveis = procs
    .filter((p) => (filtro === "" ? !concluidoDe(p) : filtro === "andamento" ? !concluidoDe(p) : filtro === "aguardando" ? aguardando(p) : concluidoDe(p)))
    .filter((p) => !termo || [p.codigo, p.descricao, p.plano].join(" ").toLowerCase().includes(termo))
    .sort((a, b) => prioridade(a) - prioridade(b));
  const sel = procs.find((p) => p.id === aberto) ?? null;
  const escolher = (f: Filtro) => setFiltro(filtro === f ? "" : f);

  return (
    <div className="min-h-screen bg-nv-bg text-nv-text">
      {/* banner */}
      <div className="relative isolate overflow-hidden">
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(1200px_420px_at_85%_-10%,rgba(242,140,40,.22),transparent_60%),radial-gradient(900px_400px_at_10%_0%,rgba(39,137,216,.28),transparent_65%)]" />
        <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-24 bg-gradient-to-b from-transparent to-nv-bg" />
        <div className="mx-auto max-w-[1180px] px-4 pt-4 sm:px-8">
          <header className="nv-desce flex flex-wrap items-center gap-x-5 gap-y-3">
            <div className="flex items-center gap-3">
              <Image src="/marca-rota4s-branco.png" alt="Rota 4S" width={862} height={160} priority className="h-8 w-auto" />
              <span className="border-l border-nv-line pl-3 text-[11px] leading-tight text-nv-muted">Portal do cliente</span>
            </div>
            <span className="ml-auto hidden items-center gap-2 text-[13px] text-nv-muted md:flex"><CalendarDays size={16} /> {dataHoje}</span>
            {modo === "cliente" && sair && (
              <div className="ml-auto flex items-center gap-3 md:ml-0">
                {nomeUsuario && <span className="hidden text-[13px] text-nv-muted lg:inline">{nomeUsuario}</span>}
                <form action={sair}><button className="nv-press inline-flex h-10 items-center gap-1.5 rounded-lg border border-nv-line bg-nv-panel px-3.5 text-[13px] text-nv-text hover:bg-nv-hover"><LogOut size={14} /> Sair</button></form>
              </div>
            )}
          </header>

          {modo === "previa" && (
            <div className="nv-desce mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-nv-line bg-nv-panel px-4 py-2.5 text-[13px]">
              <span className="flex items-center gap-2"><Eye size={15} className="text-nv-blue" /> Pré-visualização: é assim que o cliente vê o portal.</span>
              {voltarHref && <Link href={voltarHref} className="flex items-center gap-1.5 font-medium hover:text-nv-blue"><ArrowLeft size={14} /> Voltar ao cliente</Link>}
            </div>
          )}

          <div className="pt-8 pb-24 sm:pt-10 sm:pb-28">
            <p className="flex items-center gap-2 text-[11px] font-semibold tracking-[.16em] text-nv-muted uppercase"><span aria-hidden className="nv-cresce-x h-0.5 w-6 bg-nv-orange" /> Acompanhamento do seu projeto</p>
            <h1 className="nv-titulo mt-2 text-[26px] leading-[1.1] font-bold tracking-tight uppercase sm:text-[34px]">{dados?.cliente.nome ?? "Portal do cliente"}</h1>
            <p className="nv-anim mt-2 text-[15px] text-nv-text/90" style={atraso(5)}>Da busca de fornecedores ao embarque, tudo em um só lugar.</p>
          </div>
        </div>
      </div>

      <main className="relative z-10 mx-auto -mt-14 max-w-[1180px] space-y-5 px-4 pb-12 sm:px-8">
        {!dados ? (
          <div className={`${cartao} nv-anim p-10 text-center`}>
            <p className="text-[15px] font-semibold">Acesso sem cliente vinculado</p>
            <p className="mt-1 text-[13px] text-nv-muted">Fale com a equipe Rota 4S para liberar o seu acesso.</p>
          </div>
        ) : (
          <>
            <section className="grid grid-cols-3 gap-2 sm:gap-3" aria-label="Indicadores">
              <Kpi i={0} label="Em andamento" valor={nAnd} sub="seguindo o fluxo" cor="#2789D8" ativo={filtro === "andamento"} onClick={() => escolher("andamento")} />
              <Kpi i={1} label="Aguardando você" valor={nAg} sub={nAg ? "precisamos do seu retorno" : "nada pendente"} cor="#F28C28" ativo={filtro === "aguardando"} onClick={() => escolher("aguardando")} />
              <Kpi i={2} label="Concluídos" valor={nCon} sub="processos entregues" cor="#18A879" ativo={filtro === "concluido"} onClick={() => escolher("concluido")} />
            </section>

            <section aria-label="Processos">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="mr-auto text-[15px] font-semibold">
                  {filtro === "aguardando" ? "Aguardando você" : filtro === "concluido" ? "Concluídos" : "Em andamento"}
                  <span className="num ml-2 text-nv-muted">{visiveis.length}</span>
                </h2>
                {procs.length > 6 && (
                  <label className="relative w-full sm:w-72">
                    <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-nv-muted" />
                    <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar processo…" aria-label="Buscar processo"
                      className="h-10 w-full rounded-lg border border-nv-line bg-nv-panel pr-3 pl-9 text-[13.5px] text-nv-text placeholder:text-nv-faint focus:border-nv-blue focus:outline-none" />
                  </label>
                )}
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                {visiveis.length ? visiveis.map((p, i) => <Cartao key={p.id} p={p} i={i} ativo={aberto === p.id} onAbrir={() => setAberto(p.id)} />)
                  : <p className={`${cartao} p-8 text-center text-[13px] text-nv-muted lg:col-span-2`}>{termo ? "Nenhum processo encontrado." : filtro === "concluido" ? "Nenhum processo concluído ainda." : filtro === "aguardando" ? "Nada pendente com você." : "Nenhum processo em andamento."}</p>}
              </div>
            </section>
            <p className="text-center text-xs text-nv-faint">Dúvidas sobre o seu processo? Fale com o seu atendimento (CS) da Rota 4S.</p>
          </>
        )}
      </main>

      {sel && <Painel p={sel} onClose={() => setAberto(null)} />}
    </div>
  );
}
