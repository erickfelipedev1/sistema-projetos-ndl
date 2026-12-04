"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, Clock, RefreshCcw, Send, TriangleAlert } from "lucide-react";
import { enviarCotacaoNLG } from "@/app/actions";
import { dataBR } from "@/lib/format";
import { paraDataBR } from "@/lib/diasUteis";
import type { CotacaoNLG } from "@/lib/types";

/** situação do pedido de frete na NLG (a resposta em si aparece como comentário na pasta) */
export default function CotacaoStatus({ cotacoes, pendentes = [], hoje }: { cotacoes: CotacaoNLG[]; pendentes?: { id: number; created_at: string }[]; hoje: string }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  function reenviar(eventoId: number) {
    setMsg(null);
    iniciar(async () => {
      const r = await enviarCotacaoNLG(eventoId);
      if (!r.ok) setMsg(r.erro ?? "Não foi possível reenviar");
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      {pendentes.map((p) => (
        <div key={`p-${p.id}`} className="flex flex-wrap items-center gap-2 rounded-md border border-warn/30 bg-warn-soft px-3 py-2 text-[12.5px] text-warn-ink">
          <TriangleAlert size={14} className="shrink-0" />
          <span className="min-w-0 flex-1">Pedido ainda não enviado à NLG</span>
          <button type="button" className="btn-ghost h-7 text-xs" disabled={pendente} onClick={() => reenviar(p.id)}>
            <Send size={12} /> {pendente ? "Enviando…" : "Enviar à NLG"}
          </button>
        </div>
      ))}
      {cotacoes.map((c) => {
        const travada = c.status === "enviando" && Date.now() - new Date(c.created_at).getTime() > 60000;
        const atrasada = c.status === "enviada" && !!c.prazo && c.prazo < hoje;
        const reenviavel = c.status === "erro" || travada;
        const [Icone, cor, texto] =
          c.status === "respondida" ? [CircleCheck, "border-ok/30 bg-ok-soft text-ok-ink", `Respondida em ${c.respondido_em ? dataBR(paraDataBR(c.respondido_em)) : "—"}`]
          : c.status === "erro" ? [TriangleAlert, "border-bad/30 bg-bad-soft text-bad-ink", `Erro ao enviar: ${c.erro ?? "falha desconhecida"}`]
          : c.status === "enviando" ? [Clock, "border-line bg-sunken text-muted", "Enviando…"]
          : [Clock, atrasada ? "border-bad/30 bg-bad-soft text-bad-ink" : "border-sky-200 bg-sky-50 text-sky-800",
              `Enviada à NLG${c.prazo ? ` · prazo ${dataBR(c.prazo).slice(0, 5)}${atrasada ? " (atrasada)" : ""}` : ""}`];
        return (
          <div key={c.id} className={`flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-[12.5px] ${cor}`}>
            <Icone size={14} className="shrink-0" />
            <span className="min-w-0 flex-1">{texto}</span>
            {reenviavel && (
              <button type="button" className="btn-ghost h-7 text-xs" disabled={pendente} onClick={() => reenviar(c.evento_id)}>
                <RefreshCcw size={12} /> {pendente ? "Reenviando…" : "Reenviar"}
              </button>
            )}
          </div>
        );
      })}
      {msg && <p className="text-[12px] text-bad-ink">{msg}</p>}
    </div>
  );
}
