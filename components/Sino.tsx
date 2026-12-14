"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bell, AtSign, Check, ListChecks, CircleCheck, ArrowRightCircle } from "lucide-react";
import { relativo } from "@/lib/status";
import { marcarNotificacaoLida, marcarTodasLidas } from "@/app/notificacoes-actions";

export type NotificacaoItem = { id: number; tipo: string; texto: string; link: string | null; lida_em: string | null; created_at: string };

const ICONES: Record<string, typeof AtSign> = { mencao: AtSign, demanda: ListChecks, checklist: CircleCheck, etapa: ArrowRightCircle };

const NENHUMA: ReadonlySet<number> = new Set();

export default function Sino({ itens, naoLidas: totalNaoLidas }: { itens: NotificacaoItem[]; naoLidas: number }) {
  const [aberto, setAberto] = useState(false);
  const [, start] = useTransition();
  // marcadas agora: somem da contagem na hora, sem esperar o servidor
  const [vistas, marcarVista] = useOptimistic(NENHUMA, (s: ReadonlySet<number>, id: number) => new Set(s).add(id));
  const naoLidas = Math.max(0, totalNaoLidas - itens.filter((n) => !n.lida_em && vistas.has(n.id)).length);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", tecla); };
  }, [aberto]);

  function marcar(n: NotificacaoItem) {
    start(async () => {
      marcarVista(n.id);
      await marcarNotificacaoLida(n.id);
    });
  }

  function abrir(n: NotificacaoItem) {
    setAberto(false);
    start(async () => {
      if (!n.lida_em) await marcarNotificacaoLida(n.id);
      router.push(n.link ?? "/");
    });
  }

  return (
    <div ref={ref} className="relative">
      <button type="button" className="btn-ghost relative w-8 px-0" aria-label="Notificações" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}>
        <Bell size={16} />
        {naoLidas > 0 && (
          <span className="num absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">
            {naoLidas > 99 ? "99+" : naoLidas}
          </span>
        )}
      </button>
      {aberto && (
        <div className="card absolute right-0 z-30 mt-1 max-h-[70vh] w-[360px] overflow-y-auto border border-line bg-surface shadow-[var(--shadow-pop)]">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="text-[13px] font-semibold text-ink">Notificações</span>
            {naoLidas > 0 && (
              <button type="button" className="btn-quiet h-7 text-xs" onClick={() => start(async () => { await marcarTodasLidas(); })}>Marcar todas como lidas</button>
            )}
          </div>
          {itens.length === 0 ? (
            <p className="px-3 py-6 text-center text-[13px] text-muted">Nenhuma notificação por aqui.</p>
          ) : (
            <ul className="divide-y divide-line">
              {itens.map((n) => {
                const Icone = ICONES[n.tipo] ?? Bell;
                const nova = !n.lida_em && !vistas.has(n.id);
                return (
                  <li key={n.id} className={`flex items-start ${nova ? "bg-primary-soft/40" : ""}`}>
                    <button type="button" onClick={() => abrir(n)} className="flex min-w-0 flex-1 items-start gap-2.5 px-3 py-2.5 text-left hover:bg-sunken">
                      <Icone size={15} className="mt-0.5 shrink-0 text-muted" />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-3 block text-[13px] whitespace-pre-line text-ink">{n.texto}</span>
                        <span className="block text-[11px] text-subtle">{relativo(n.created_at)}</span>
                      </span>
                    </button>
                    {nova && (
                      <button type="button" onClick={() => marcar(n)} title="Marcar como lida" aria-label="Marcar esta notificação como lida"
                        className="mt-2 mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-primary hover:border-primary hover:bg-primary hover:text-white">
                        <Check size={14} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
