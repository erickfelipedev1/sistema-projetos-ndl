"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCcw, TriangleAlert } from "lucide-react";
import { enviarMensagemNLG } from "@/app/actions";

/** aviso num comentário da pasta do frete que não chegou à NLG, com botão para reenviar */
export default function ReenviarNLG({ eventoId }: { eventoId: number }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-bad-ink">
      <TriangleAlert size={13} className="shrink-0" />
      <span>Não chegou à NLG.</span>
      <button type="button" className="btn-ghost h-6 text-[11.5px]" disabled={pendente}
        onClick={() => { setMsg(null); iniciar(async () => { const r = await enviarMensagemNLG(eventoId); if (!r.ok) setMsg(r.erro ?? "Não foi possível reenviar"); router.refresh(); }); }}>
        <RefreshCcw size={11} /> {pendente ? "Reenviando…" : "Reenviar à NLG"}
      </button>
      {msg && <span>{msg}</span>}
    </div>
  );
}
