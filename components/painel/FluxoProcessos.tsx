import Link from "next/link";
import {
  Activity, AlertTriangle, ArrowRight, CalendarDays, Calculator, CircleCheck, CircleDot, Clock, ClipboardList, FileText,
  Flag, Ship, ShieldCheck, Truck, UserRound,
} from "lucide-react";
import { nomeCurto } from "@/lib/status";
import { fmt1 } from "@/lib/dados";
import PeriodoSelect from "./PeriodoSelect";

export type Tom = "ok" | "warn" | "bad" | "neutro";
export type EtapaFluxo = {
  id: number; ordem: number; nome: string; area: string; tipo: string;
  emAndamento: number; atrasadas: number; atencao: number; mediaReal: number | null; meta: number | null; passagens: number;
};
/** situação da etapa: cinza = ninguém passou no período; vermelho = média acima da meta; laranja = há atraso/atenção agora */
export function tomEtapa(e: EtapaFluxo): Tom {
  if (e.emAndamento === 0 && e.passagens === 0) return "neutro";
  if (e.tipo === "tarefa" && e.mediaReal !== null && e.meta && e.mediaReal > e.meta * 1.15) return "bad";
  if (e.atrasadas > 0 || e.atencao > 0 || (e.tipo === "tarefa" && e.mediaReal !== null && e.meta && e.mediaReal > e.meta)) return "warn";
  return "ok";
}

const TOM = {
  ok: { topo: "bg-ok", bola: "bg-ok text-white", chip: "bg-ok-soft text-ok-ink", ponto: "bg-ok", rotulo: "No prazo" },
  warn: { topo: "bg-warn", bola: "bg-warn text-white", chip: "bg-warn-soft text-warn-ink", ponto: "bg-warn", rotulo: "Atenção" },
  bad: { topo: "bg-bad", bola: "bg-bad text-white", chip: "bg-bad-soft text-bad-ink", ponto: "bg-bad", rotulo: "Atrasado" },
  neutro: { topo: "bg-line-strong", bola: "bg-subtle text-white", chip: "bg-sunken text-muted", ponto: "bg-subtle", rotulo: "Não iniciado" },
} as const;

function iconeDa(e: { nome: string; area: string }) {
  const n = e.nome.toLowerCase();
  if (n.includes("onboarding") || n.includes("apresentação /")) return UserRound;
  if (n.includes("estimativa") || n.includes("simulação")) return Calculator;
  if (n.includes("projeto") || n.includes("sourcing")) return FileText;
  if (n.includes("ordem") || n.includes("processo") || n.includes("handover")) return ClipboardList;
  if (n.includes("booking")) return CalendarDays;
  if (n.includes("viagem")) return Ship;
  if (n.includes("desembara")) return ShieldCheck;
  if (n.includes("liberado")) return CircleCheck;
  if (n.includes("transporte")) return Truck;
  if (n.includes("chegou")) return Flag;
  return CircleDot;
}

const d = (n: number | null) => (n === null ? "—" : `${fmt1(n)} d`);

function Bola({ tom, n, grande = false }: { tom: Tom; n: number; grande?: boolean }) {
  return (
    <span className={`num inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${TOM[tom].bola} ${grande ? "h-8 w-8 text-[13px]" : "h-5 w-5 text-[10.5px]"}`}>{n}</span>
  );
}

function CardEtapa({ e }: { e: EtapaFluxo }) {
  const tom = tomEtapa(e);
  const Icone = iconeDa(e);
  return (
    <Link prefetch={false} href={`/processos?etapa=${e.id}`}
      className="group relative flex h-full flex-col overflow-hidden rounded-lg border border-line bg-surface px-3.5 pt-4 pb-3 shadow-[var(--shadow-card)] transition hover:-translate-y-0.5 hover:border-primary-2/40">
      <span className={`absolute inset-x-0 top-0 h-[3px] ${TOM[tom].topo}`} aria-hidden />
      <div className="flex items-center gap-2.5">
        <Bola tom={tom} n={e.ordem} grande />
        <Icone size={17} strokeWidth={1.8} className="text-muted" aria-hidden />
      </div>
      <p className="mt-3 line-clamp-2 min-h-[38px] text-[14px] leading-[19px] font-semibold text-ink group-hover:text-primary" title={e.nome}>{nomeCurto(e.nome).replace(" · ", " / ")}</p>
      <p className="num mt-2 text-[20px] leading-none font-semibold text-ink">{e.emAndamento}</p>
      <p className="text-[12px] text-muted">{e.emAndamento === 1 ? "processo" : "processos"}</p>
      <div className="mt-3 grid grid-cols-2 divide-x divide-line rounded-md bg-sunken/70 py-1.5 text-center whitespace-nowrap">
        <div className="leading-tight"><span className="num inline-flex items-center gap-1 text-[12px] font-medium text-ink"><Clock size={11} className="text-subtle" aria-hidden />{e.tipo === "tarefa" ? d(e.mediaReal) : "—"}</span><span className="block text-[10px] text-subtle">média</span></div>
        <div className="leading-tight"><span className="num block text-[12px] font-medium text-ink">{e.tipo === "tarefa" ? d(e.meta) : e.tipo === "marco" ? "marco" : "—"}</span><span className="block text-[10px] text-subtle">meta</span></div>
      </div>
      <p className={`mt-2 flex min-h-4 items-center gap-1 text-[11.5px] font-medium ${e.atrasadas ? "text-bad-ink" : "text-warn-ink"}`}>
        {e.atrasadas > 0 ? <><AlertTriangle size={12} /> {e.atrasadas} atrasado{e.atrasadas > 1 ? "s" : ""}</>
          : e.atencao > 0 ? <><Clock size={12} /> {e.atencao} em atenção</> : null}
      </p>
    </Link>
  );
}

export default function FluxoProcessos({ etapas, periodo }: { etapas: EtapaFluxo[]; periodo: string }) {
  return (
    <section className="space-y-4" aria-labelledby="fluxo-titulo">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary-soft text-primary-2"><Activity size={22} /></span>
          <div>
            <h2 id="fluxo-titulo" className="text-[18px] font-semibold tracking-tight text-ink">Fluxo dos processos</h2>
            <p className="text-[13px] text-muted">Cada etapa mostra quantos processos estão nela, tempo médio e meta. Clique para ver os processos.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <div className="hidden items-center gap-4 text-[12px] text-muted lg:flex">
            {(["ok", "warn", "bad", "neutro"] as Tom[]).map((t) => (
              <span key={t} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${TOM[t].ponto}`} />{t === "ok" ? "Dentro do prazo" : TOM[t].rotulo}</span>
            ))}
          </div>
          <PeriodoSelect valor={periodo} />
        </div>
      </div>

      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 lg:gap-5 3xl:grid-cols-10">
        {etapas.map((e, i) => (
          <li key={e.id} className="relative">
            <CardEtapa e={e} />
            {i < etapas.length - 1 && (
              <ArrowRight size={14} aria-hidden
                className={`absolute top-1/2 -right-[17px] hidden -translate-y-1/2 text-subtle lg:block ${(i + 1) % 5 === 0 ? "lg:hidden 3xl:block" : ""}`} />
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
