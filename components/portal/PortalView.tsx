"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft, ArrowRight, Calculator, CalendarDays, Check, ClipboardList, Download, Eye, Folder, FolderOpen,
  Handshake, Hourglass, Loader2, LogOut, PackageCheck, Search, Ship, Users, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { PortalDados, PortalDocumento, PortalEtapa, PortalProcesso } from "@/lib/types";
import { linkDocumentoPortal } from "@/app/actions";
import { tamanhoTexto } from "@/components/anexos/Anexos";
import { dataBR } from "@/lib/format";
import { paraDataBR } from "@/lib/diasUteis";
import { nomeCurto } from "@/lib/status";

/* Portal do cliente (visual do portal do NowTrace). Tela inicial: indicadores e um cartão por processo.
   Ao abrir um processo: rastreio no estilo das transportadoras (etapas com ícone, "você está aqui"),
   histórico com datas e documentos em pastas por etapa (só PDF — supabase/055).
   O cliente vê só etapas, datas e documentos liberados — sem responsáveis, checklist ou comentários. */

const dia = (ts: string | null) => (ts ? paraDataBR(ts) : null);
const dBR = (ts: string | null) => (ts ? dataBR(dia(ts)) : "—");
const dCurta = (ts: string | null) => (ts ? dBR(ts).slice(0, 5) : "");
const hora = (ts: string) => new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const atraso = (i = 0, passo = 70) => ({ animationDelay: `${i * passo}ms` }) as React.CSSProperties;

const atualDe = (p: PortalProcesso) => p.etapas.find((e) => e.status === "em_andamento");
const feitasDe = (p: PortalProcesso) => p.etapas.filter((e) => e.status === "concluida").length;
const concluidoDe = (p: PortalProcesso) => p.status === "concluido";
const aguardando = (p: PortalProcesso) => !concluidoDe(p) && !!atualDe(p)?.aguardando_cliente;
const proximaDe = (p: PortalProcesso) => { const a = atualDe(p); return a ? p.etapas.find((e) => e.ordem > a.ordem && e.status === "pendente") : undefined; };

// o que acontece em cada etapa, em palavras do cliente
const SOBRE: Record<string, string> = {
  Onboarding: "Recebemos o seu pedido e estamos organizando as informações.",
  "Distribuição": "Estamos definindo quem vai conduzir o seu projeto.",
  Sourcing: "Estamos buscando e avaliando fornecedores para o seu produto.",
  "Simulação": "Estamos calculando os custos da importação.",
  Handover: "Pedido fechado: acompanhamos pagamentos, produção, qualidade e embarque.",
  "Pré-Embarque": "A carga está sendo preparada para embarcar.",
};
const ICONE: Record<string, LucideIcon> = {
  Onboarding: ClipboardList, "Distribuição": Users, Sourcing: Search, "Simulação": Calculator, Handover: Handshake, "Pré-Embarque": Ship,
};
const iconeDe = (nome: string) => ICONE[nome] ?? Check;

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

const estadoDe = (p: PortalProcesso, e: PortalEtapa) =>
  concluidoDe(p) || e.status === "concluida" ? "feita" : e.status === "em_andamento" ? "agora" : "falta";

/** trilha de etapas com ícones; grande = rastreio do processo aberto */
function Trilha({ p, grande = false }: { p: PortalProcesso; grande?: boolean }) {
  const bola = grande ? "h-11 w-11" : "h-8 w-8";
  const meio = grande ? "top-[21px]" : "top-[15px]";
  return (
    <ol className={`flex items-start ${grande ? "pt-7" : ""}`} aria-label="Etapas do processo">
      {p.etapas.map((e, i) => {
        const st = estadoDe(p, e);
        const Icone = st === "feita" ? Check : iconeDe(e.nome);
        const antesFeita = i > 0 && st !== "falta";
        return (
          <li key={e.ordem} className="relative flex min-w-0 flex-1 flex-col items-center text-center" aria-current={st === "agora" ? "step" : undefined}>
            {i > 0 && <span aria-hidden className={`absolute ${meio} right-1/2 left-[-50%] h-[3px] rounded-full ${antesFeita ? "bg-nv-green" : "bg-nv-line"}`} />}
            {grande && st === "agora" && (
              <span className="absolute -top-7 rounded-full bg-nv-orange px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap text-nv-bg">Você está aqui</span>
            )}
            <span className={`relative z-10 grid ${bola} place-items-center rounded-full border-2 ${
              st === "feita" ? "border-nv-green bg-nv-green text-nv-bg" : st === "agora" ? "nv-pulso border-nv-blue bg-nv-blue text-white" : "border-nv-line bg-nv-panel text-nv-faint"}`}>
              <Icone size={grande ? (st === "feita" ? 20 : 19) : (st === "feita" ? 15 : 14)} strokeWidth={st === "feita" ? 3 : 2} />
            </span>
            <span className={`mt-1.5 w-full truncate px-0.5 leading-tight ${grande ? "text-[11px] sm:text-[13px]" : "hidden text-[11.5px] sm:block"} ${
              st === "agora" ? "font-semibold text-nv-text" : st === "feita" ? "text-nv-muted" : "text-nv-faint"}`}>{nomeCurto(e.nome)}</span>
            {grande && (
              <span className="num mt-0.5 hidden text-[11.5px] text-nv-muted sm:block">
                {st === "feita" ? dCurta(e.concluido_em) : st === "agora" ? (e.iniciado_em ? `desde ${dCurta(e.iniciado_em)}` : "agora") : "a seguir"}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** rastreio no celular: etapas em coluna, com data */
function TrilhaVertical({ p }: { p: PortalProcesso }) {
  return (
    <ol aria-label="Etapas do processo">
      {p.etapas.map((e, i) => {
        const st = estadoDe(p, e);
        const Icone = st === "feita" ? Check : iconeDe(e.nome);
        return (
          <li key={e.ordem} className="relative grid grid-cols-[40px_1fr] gap-3 pb-4 last:pb-0" aria-current={st === "agora" ? "step" : undefined}>
            {i < p.etapas.length - 1 && <span aria-hidden className={`absolute top-10 -bottom-0.5 left-[19px] w-[3px] rounded-full ${st === "feita" ? "bg-nv-green" : "bg-nv-line"}`} />}
            <span className={`relative z-10 grid h-10 w-10 place-items-center rounded-full border-2 ${
              st === "feita" ? "border-nv-green bg-nv-green text-nv-bg" : st === "agora" ? "nv-pulso border-nv-blue bg-nv-blue text-white" : "border-nv-line bg-nv-panel text-nv-faint"}`}>
              <Icone size={st === "feita" ? 18 : 17} strokeWidth={st === "feita" ? 3 : 2} />
            </span>
            <span className="min-w-0 pt-1">
              <span className={`flex flex-wrap items-center gap-2 text-[14px] ${st === "agora" ? "font-semibold text-nv-text" : st === "feita" ? "text-nv-text/90" : "text-nv-faint"}`}>
                {nomeCurto(e.nome)}
                {st === "agora" && <span className="rounded-full bg-nv-orange px-2 py-px text-[10.5px] font-semibold text-nv-bg">Você está aqui</span>}
              </span>
              <span className="num block text-xs text-nv-muted">
                {st === "feita" ? (e.concluido_em ? `concluída em ${dBR(e.concluido_em)}` : "concluída") : st === "agora" ? (e.iniciado_em ? `desde ${dBR(e.iniciado_em)}` : "em andamento") : "a seguir"}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Cartao({ p, i, onAbrir }: { p: PortalProcesso; i: number; onAbrir: () => void }) {
  const atual = atualDe(p);
  const prox = proximaDe(p);
  const concl = concluidoDe(p);
  const espera = aguardando(p);
  const nDocs = p.documentos?.length ?? 0;
  return (
    <button type="button" onClick={onAbrir} style={atraso(i + 4, 80)}
      className={`${cartao} nv-anim group grid w-full min-w-0 grid-cols-1 gap-4 p-5 text-left transition-[transform,border-color,box-shadow] duration-300 hover:-translate-y-1 hover:border-nv-blue/60 hover:shadow-[0_22px_44px_-18px_rgba(0,0,0,.75)] ${espera ? "border-nv-orange/60" : ""}`}>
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
        <p className="text-[13px] text-nv-muted">
          <strong className="font-semibold text-nv-text">Agora: {nomeCurto(atual.nome)}.</strong> {SOBRE[atual.nome] ?? ""}
          {prox && <span className="mt-0.5 block text-nv-faint">Próximo passo: {nomeCurto(prox.nome)}</span>}
        </p>
      ) : null}
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-nv-blue">
        <span className="group-hover:underline">Acompanhar processo →</span>
        {nDocs > 0 && <span className="flex items-center gap-1 text-nv-muted"><Folder size={13} /> {nDocs} {nDocs === 1 ? "documento" : "documentos"}</span>}
      </span>
    </button>
  );
}

function Kpi({ label, valor, sub, cor, i, ativo, onClick }: { label: string; valor: number; sub: string; cor: string; i: number; ativo: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={ativo} style={atraso(i, 90)}
      className={`${cartao} nv-anim group relative flex min-w-0 flex-col gap-1.5 overflow-hidden p-3 text-left transition-[transform,background-color,border-color] duration-300 hover:-translate-y-1 hover:bg-nv-hover sm:gap-2 sm:p-4 ${ativo ? "border-nv-blue" : ""}`}>
      <span aria-hidden className={`absolute inset-x-0 top-0 h-[3px] origin-left transition-transform duration-500 ${ativo ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100"}`} style={{ background: cor }} />
      <span className="text-[11.5px] leading-tight font-medium text-nv-muted sm:text-[12.5px]">{label}</span>
      <span className="num text-[26px] leading-none font-semibold tracking-tight sm:text-[30px]" style={{ color: valor && cor !== "#2789D8" ? cor : "#F4F6FA" }}>{valor}</span>
      <span className="hidden text-xs text-nv-muted sm:block">{sub}</span>
    </button>
  );
}

function Documento({ d }: { d: PortalDocumento }) {
  const [carregando, setCarregando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  return (
    <li className="flex items-center gap-2.5 py-2.5">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[#e5484d26] text-[9.5px] font-bold text-[#ff8a8d]">PDF</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] text-nv-text" title={d.nome}>{d.nome}</p>
        <p className="num text-[11px] text-nv-faint">entregue em {dBR(d.em)}{d.tamanho ? ` · ${tamanhoTexto(d.tamanho)}` : ""}{falhou ? " · não foi possível baixar, tente de novo" : ""}</p>
      </div>
      <button type="button" disabled={carregando} aria-label={`Baixar ${d.nome}`}
        className="nv-press inline-flex h-8 items-center gap-1.5 rounded-md border border-nv-line bg-nv-panel px-2.5 text-xs text-nv-text hover:bg-nv-hover disabled:opacity-60"
        onClick={async () => {
          setCarregando(true); setFalhou(false);
          const url = await linkDocumentoPortal(d.id).catch(() => null);
          setCarregando(false);
          if (url) window.location.href = url; else setFalhou(true);
        }}>
        {carregando ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} <span className="hidden sm:inline">Baixar</span>
      </button>
    </li>
  );
}

const pastaDe = (d: PortalDocumento) => (d.etapa ? nomeCurto(d.etapa) : "Outros documentos");

/** documentos em pastas, uma por etapa (como um Drive) */
function Pastas({ p }: { p: PortalProcesso }) {
  // as versões da estimativa de custo têm bloco próprio (Estimativas), não repetem nas pastas
  const docs = useMemo(() => (p.documentos ?? []).filter((d) => d.estimativa_versao == null), [p]);
  const pastas = useMemo(() => {
    const m = new Map<string, { nome: string; ordem: number; docs: PortalDocumento[] }>();
    for (const d of docs) {
      const nome = pastaDe(d);
      const g = m.get(nome) ?? { nome, ordem: d.etapa_ordem ?? 999, docs: [] };
      g.docs.push(d); m.set(nome, g);
    }
    return [...m.values()].sort((a, b) => a.ordem - b.ordem);
  }, [docs]);
  const [aberta, setAberta] = useState<string | null>(docs[0] ? pastaDe(docs[0]) : null);

  if (!pastas.length) {
    return (
      <div className="rounded-[10px] border border-dashed border-nv-line px-4 py-8 text-center">
        <Folder size={26} className="mx-auto text-nv-faint" />
        <p className="mt-2 text-[13px] text-nv-muted">Ainda não há documentos.</p>
        <p className="mt-0.5 text-xs text-nv-faint">Eles aparecem aqui, em pastas por etapa, conforme o projeto avança.</p>
      </div>
    );
  }
  return (
    <ul className="grid grid-cols-1 gap-2">
      {pastas.map((g) => {
        const aberto = aberta === g.nome;
        const Icone = aberto ? FolderOpen : Folder;
        return (
          <li key={g.nome} className={`min-w-0 rounded-[10px] border ${aberto ? "border-nv-blue/50 bg-nv-panel" : "border-nv-line bg-nv-panel/60"}`}>
            <button type="button" onClick={() => setAberta(aberto ? null : g.nome)} aria-expanded={aberto}
              className="flex w-full items-center gap-3 px-4 py-3 text-left">
              <Icone size={22} className={aberto ? "text-nv-orange" : "text-nv-muted"} />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-nv-text">{g.nome}</span>
                <span className="num block text-xs text-nv-muted">{g.docs.length} {g.docs.length === 1 ? "arquivo" : "arquivos"} · último em {dBR(g.docs[0].em)}</span>
              </span>
              <ArrowRight size={15} className={`text-nv-muted transition-transform ${aberto ? "rotate-90" : ""}`} />
            </button>
            {aberto && <ul className="divide-y divide-nv-line border-t border-nv-line px-4">{g.docs.map((d) => <Documento key={d.id} d={d} />)}</ul>}
          </li>
        );
      })}
    </ul>
  );
}

/** histórico das estimativas de custo: todas as versões enviadas, da mais recente para a mais antiga */
function Estimativas({ p }: { p: PortalProcesso }) {
  const versoes = useMemo(() => (p.documentos ?? []).filter((d) => d.estimativa_versao != null).sort((a, b) => (b.estimativa_versao ?? 0) - (a.estimativa_versao ?? 0)), [p]);
  if (!versoes.length) return null;
  return (
    <section className={`${cartao} nv-anim min-w-0 p-5`} style={atraso(3)}>
      <h3 className="mb-4 flex items-center justify-between text-[11px] font-semibold tracking-[.14em] text-nv-muted uppercase">
        Estimativas de custo <span className="num font-normal tracking-normal normal-case">{versoes.length} {versoes.length === 1 ? "versão" : "versões"}</span>
      </h3>
      <ul className="divide-y divide-nv-line">
        {versoes.map((d, i) => (
          <li key={d.id} className="flex items-start gap-3 py-3">
            <span className={`num mt-0.5 grid h-7 min-w-9 place-items-center rounded-md px-1.5 text-xs font-semibold ${i === 0 ? "bg-nv-orange/20 text-nv-orange" : "bg-nv-hover text-nv-muted"}`}>v{d.estimativa_versao}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] text-nv-text">
                <span className="num">{dBR(d.em)}</span>
                {d.estimativa_valor != null && <span className="num ml-2 font-semibold">{d.estimativa_valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>}
                {i === 0 && <span className="ml-2 rounded bg-nv-orange/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-nv-orange">mais recente</span>}
              </p>
              {d.estimativa_obs && <p className="mt-0.5 text-[12.5px] text-nv-muted">{d.estimativa_obs}</p>}
            </div>
            <BaixarEstimativa d={d} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function BaixarEstimativa({ d }: { d: PortalDocumento }) {
  const [carregando, setCarregando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  return (
    <span className="flex flex-col items-end">
      <button type="button" disabled={carregando} aria-label={`Baixar estimativa v${d.estimativa_versao}`}
        className="nv-press inline-flex h-8 items-center gap-1.5 rounded-md border border-nv-line bg-nv-panel px-2.5 text-xs text-nv-text hover:bg-nv-hover disabled:opacity-60"
        onClick={async () => {
          setCarregando(true); setFalhou(false);
          const url = await linkDocumentoPortal(d.id).catch(() => null);
          setCarregando(false);
          if (url) window.location.href = url; else setFalhou(true);
        }}>
        {carregando ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} <span className="hidden sm:inline">Baixar PDF</span>
      </button>
      {falhou && <span className="mt-1 text-[11px] text-nv-faint">não foi possível baixar, tente de novo</span>}
    </span>
  );
}

/** histórico com data e hora, do mais recente para o mais antigo */
function Historico({ p }: { p: PortalProcesso }) {
  const [tudo, setTudo] = useState(false);
  const eventos = useMemo(() => {
    const ev: { ts: string; texto: string; sub?: string; tipo: "etapa" | "doc" | "fim" | "inicio" }[] = [{ ts: p.aberto_em, texto: "Processo aberto", tipo: "inicio" }];
    for (const e of p.etapas) {
      if (e.iniciado_em) ev.push({ ts: e.iniciado_em, texto: `${nomeCurto(e.nome)} iniciada`, sub: SOBRE[e.nome], tipo: "etapa" });
      if (e.concluido_em) ev.push({ ts: e.concluido_em, texto: `${nomeCurto(e.nome)} concluída`, tipo: "fim" });
    }
    for (const d of p.documentos ?? []) ev.push(d.estimativa_versao != null ? { ts: d.em, texto: `Estimativa de custo v${d.estimativa_versao} enviada`, sub: d.nome, tipo: "doc" } : { ts: d.em, texto: "Documento entregue", sub: `${pastaDe(d)} · ${d.nome}`, tipo: "doc" });
    if (concluidoDe(p) && p.concluido_em) ev.push({ ts: p.concluido_em, texto: "Processo concluído", tipo: "fim" });
    return ev.sort((a, b) => b.ts.localeCompare(a.ts));
  }, [p]);
  const lista = tudo ? eventos : eventos.slice(0, 6);
  return (
    <div>
      <ol>
        {lista.map((ev, i) => (
          <li key={`${ev.ts}-${i}`} className="relative grid grid-cols-[78px_18px_1fr] gap-2 pb-4 last:pb-0">
            <span className="num pt-px text-right text-xs leading-tight text-nv-muted">{dBR(ev.ts)}<span className="block text-nv-faint">{hora(ev.ts)}</span></span>
            <span className="relative flex justify-center">
              {i < lista.length - 1 && <span aria-hidden className="absolute top-3 -bottom-4 w-px bg-nv-line" />}
              <span className={`relative mt-1 h-2.5 w-2.5 rounded-full ${i === 0 ? "bg-nv-orange ring-4 ring-nv-orange/20" : ev.tipo === "doc" ? "bg-nv-blue" : ev.tipo === "fim" ? "bg-nv-green" : "bg-nv-muted"}`} />
            </span>
            <span className="min-w-0">
              <span className={`block text-[13.5px] ${i === 0 ? "font-semibold text-nv-text" : "text-nv-text/90"}`}>{ev.texto}</span>
              {ev.sub && <span className="block truncate text-xs text-nv-muted" title={ev.sub}>{ev.sub}</span>}
            </span>
          </li>
        ))}
      </ol>
      {eventos.length > 6 && (
        <button type="button" onClick={() => setTudo(!tudo)} className="mt-3 text-xs font-medium text-nv-blue hover:underline">
          {tudo ? "Mostrar menos" : `Ver histórico completo (${eventos.length})`}
        </button>
      )}
    </div>
  );
}

/** processo aberto: rastreio, agora/próximo, histórico e documentos */
function Rastreio({ p, onVoltar }: { p: PortalProcesso; onVoltar: () => void }) {
  const atual = atualDe(p);
  const prox = proximaDe(p);
  const concl = concluidoDe(p);
  const feitas = concl ? p.etapas.length : feitasDe(p), total = p.etapas.length;
  return (
    <div className="space-y-4">
      <button type="button" onClick={onVoltar} className="nv-anim inline-flex items-center gap-1.5 rounded-lg border border-nv-line bg-nv-panel px-3 py-2 text-[13px] text-nv-text hover:bg-nv-hover">
        <ArrowLeft size={15} /> Todos os processos
      </button>

      <section className={`${cartao} nv-anim p-5 sm:p-6`} style={atraso(1)}>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <p className="num text-[13px] font-semibold text-nv-blue">{p.codigo}{p.plano ? ` · Plano ${p.plano}` : ""}</p>
            <h2 className="mt-0.5 text-[21px] font-semibold">{titulo(p)}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2"><Situacao p={p} /><span className="num text-xs text-nv-muted">aberto em {dBR(p.aberto_em)}</span></div>
          </div>
          <div className="sm:text-right">
            <p className="text-[11px] tracking-[.12em] text-nv-muted uppercase">{concl ? "Concluído em" : "Previsão de entrega"}</p>
            <p className={`num mt-0.5 text-[28px] leading-tight font-semibold ${concl ? "text-nv-green" : ""}`}>{concl ? dBR(p.concluido_em) : p.previsao ? dataBR(p.previsao) : "A definir"}</p>
            <div className="mt-1.5 flex items-center gap-2 sm:justify-end">
              <div className="h-1.5 w-28 overflow-hidden rounded-full bg-nv-line"><div className="nv-encher h-full rounded-full bg-nv-green" style={{ width: `${total ? (feitas / total) * 100 : 0}%`, animationDelay: "250ms" }} /></div>
              <span className="num text-xs text-nv-muted">{feitas}/{total} etapas</span>
            </div>
          </div>
        </div>

        <div className="mt-6 hidden border-t border-nv-line pt-5 sm:block"><Trilha p={p} grande /></div>
        <div className="mt-5 border-t border-nv-line pt-5 sm:hidden"><TrilhaVertical p={p} /></div>

        {aguardando(p) ? (
          <p className="mt-5 rounded-lg px-4 py-3 text-[13.5px] text-nv-orange" style={{ background: "#F28C281F" }}>
            <strong className="font-semibold">Estamos aguardando {atual?.aguardando_o_que ?? "o seu retorno"}.</strong> Assim que recebermos, seguimos com o processo.
          </p>
        ) : !concl && atual ? (
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-nv-blue/40 bg-nv-blue/10 px-4 py-3">
              <p className="text-[11px] font-semibold tracking-[.12em] text-nv-blue uppercase">Agora</p>
              <p className="mt-0.5 text-[14px] font-semibold">{nomeCurto(atual.nome)}</p>
              {SOBRE[atual.nome] && <p className="mt-0.5 text-[12.5px] text-nv-muted">{SOBRE[atual.nome]}</p>}
            </div>
            {prox && (
              <div className="rounded-lg border border-nv-line bg-nv-panel px-4 py-3">
                <p className="text-[11px] font-semibold tracking-[.12em] text-nv-muted uppercase">Próximo passo</p>
                <p className="mt-0.5 text-[14px] font-semibold">{nomeCurto(prox.nome)}</p>
                {SOBRE[prox.nome] && <p className="mt-0.5 text-[12.5px] text-nv-muted">{SOBRE[prox.nome]}</p>}
              </div>
            )}
          </div>
        ) : null}
      </section>

      <Estimativas p={p} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <section className={`${cartao} nv-anim min-w-0 p-5`} style={atraso(3)}>
          <h3 className="mb-4 text-[11px] font-semibold tracking-[.14em] text-nv-muted uppercase">Histórico</h3>
          <Historico p={p} />
        </section>
        <section className={`${cartao} nv-anim min-w-0 p-5`} style={atraso(4)}>
          <h3 className="mb-4 flex items-center justify-between text-[11px] font-semibold tracking-[.14em] text-nv-muted uppercase">
            Documentos <span className="num font-normal tracking-normal normal-case">{(p.documentos ?? []).filter((d) => d.estimativa_versao == null).length} em PDF</span>
          </h3>
          <Pastas p={p} />
        </section>
      </div>
    </div>
  );
}

type Filtro = "" | "andamento" | "aguardando" | "concluido";

export default function PortalView({ dados, modo = "cliente", voltarHref, sair, nomeUsuario }: {
  dados: PortalDados; modo?: "cliente" | "previa"; voltarHref?: string; sair?: () => Promise<void>; nomeUsuario?: string | null;
}) {
  const [filtro, setFiltro] = useState<Filtro>("");
  const [q, setQ] = useState("");
  const [aberto, setAberto] = useState<string | null>(null);
  const topo = useRef<HTMLElement>(null);
  const primeira = useRef(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (primeira.current) { primeira.current = false; return; }
    topo.current?.scrollIntoView({ block: "start" });
  }, [aberto]);

  const procs = useMemo(() => dados?.processos ?? [], [dados]);
  const dataHoje = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" });

  const nAg = procs.filter(aguardando).length;
  const nCon = procs.filter(concluidoDe).length;
  const nAnd = procs.length - nCon;
  const termo = q.trim().toLowerCase();
  const prioridade = (p: PortalProcesso) => (aguardando(p) ? 0 : concluidoDe(p) ? 3 : p.status === "pausado" ? 2 : 1);
  const visiveis = procs
    .filter((p) => (filtro === "aguardando" ? aguardando(p) : filtro === "concluido" ? concluidoDe(p) : !concluidoDe(p)))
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
              <Image src="/marca-route-branco.svg" alt="Route" width={1770} height={545} unoptimized priority className="h-10 w-auto" />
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

      <main ref={topo} className="relative z-10 mx-auto -mt-14 max-w-[1180px] scroll-mt-4 space-y-5 px-4 pb-12 sm:px-8">
        {!dados ? (
          <div className={`${cartao} nv-anim p-10 text-center`}>
            <p className="text-[15px] font-semibold">Acesso sem cliente vinculado</p>
            <p className="mt-1 text-[13px] text-nv-muted">Fale com a equipe Route para liberar o seu acesso.</p>
          </div>
        ) : sel ? (
          <Rastreio key={sel.id} p={sel} onVoltar={() => setAberto(null)} />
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
                    {q && <button type="button" onClick={() => setQ("")} aria-label="Limpar busca" className="absolute top-1/2 right-2 -translate-y-1/2 text-nv-muted"><X size={14} /></button>}
                  </label>
                )}
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                {visiveis.length ? visiveis.map((p, i) => <Cartao key={p.id} p={p} i={i} onAbrir={() => setAberto(p.id)} />)
                  : <p className={`${cartao} p-8 text-center text-[13px] text-nv-muted lg:col-span-2`}>{termo ? "Nenhum processo encontrado." : filtro === "concluido" ? "Nenhum processo concluído ainda." : filtro === "aguardando" ? "Nada pendente com você." : "Nenhum processo em andamento."}</p>}
              </div>
            </section>
          </>
        )}
        <p className="text-center text-xs text-nv-faint">Dúvidas sobre o seu processo? Fale com o seu atendimento (CS) da Route.</p>
      </main>
    </div>
  );
}
