import Link from "next/link";
import { RotateCcw } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { restaurarDaLixeira } from "@/app/actions";
import { dataBR } from "@/lib/format";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import SubmitButton from "@/components/ui/SubmitButton";

export const dynamic = "force-dynamic";

type Item = { id: string; codigo: string; cliente: string; contato: string | null; plano: string; status_antes: string | null; excluido_em: string; excluido_por: string | null };
const SITUACAO: Record<string, string> = { ativo: "Ativo", pausado: "Pausado", concluido: "Concluído", cancelado: "Cancelado" };

export default async function Lixeira() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lixeira_processos");
  const itens = (data ?? []) as Item[];
  return (
    <div>
      <PageHeader titulo="Lixeira" subtitulo="Testes e processos duplicados. Nada é apagado: restaurar devolve o processo para onde estava.">
        <Link href="/processos" className="mb-1 inline-block text-xs text-muted hover:text-ink">← Processos</Link>
      </PageHeader>
      {error ? (
        <p className="card px-4 py-3 text-[13px] text-muted">A lixeira ainda não foi ligada no banco (rodar a SQL 056).</p>
      ) : itens.length === 0 ? (
        <div className="card"><EmptyState titulo="A lixeira está vazia" /></div>
      ) : (
        <ul className="card divide-y divide-line">
          {itens.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
              <span className="num font-medium text-ink">{i.codigo}</span>
              <span className="text-ink">{i.cliente}</span>
              <span className="text-xs text-muted">{[i.contato, i.plano, SITUACAO[i.status_antes ?? ""]].filter(Boolean).join(" · ")}</span>
              <span className="ml-auto text-xs text-muted">{dataBR(i.excluido_em.slice(0, 10))}{i.excluido_por ? ` por ${i.excluido_por}` : ""}</span>
              <form action={restaurarDaLixeira}>
                <input type="hidden" name="processo_id" value={i.id} />
                <SubmitButton className="btn-ghost h-7 text-xs" pendente="Restaurando…"><RotateCcw size={13} /> Restaurar</SubmitButton>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
