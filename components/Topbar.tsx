import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import Sino from "@/components/Sino";

export default async function Topbar() {
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  const uid = session?.user?.id;
  const campos = "id,tipo,texto,link,lida_em,created_at";
  // as 30 últimas + as não lidas mais antigas: marcando uma a uma, as de trás vão aparecendo
  const [{ data: ultimas }, { data: pendentes, count }] = uid ? await Promise.all([
    supabase.from("notificacoes").select(campos).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(30),
    supabase.from("notificacoes").select(campos, { count: "exact" }).is("lida_em", null).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50),
  ]) : [{ data: [] }, { data: [], count: 0 }];
  const notifs = [...new Map([...(ultimas ?? []), ...(pendentes ?? [])].map((n) => [n.id, n])).values()]
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  const hoje = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" });
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-surface/95 px-5 backdrop-blur">
      <form action="/processos" className="relative w-full max-w-md">
        <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-subtle" />
        <input name="q" placeholder="Buscar processo, empresa ou contato…" className="input h-8 bg-sunken pl-8" aria-label="Buscar processos" />
      </form>
      <div className="ml-auto flex items-center gap-3">
        <Sino itens={notifs} naoLidas={count ?? 0} />
        <span className="hidden text-xs text-muted first-letter:uppercase xl:inline">{hoje}</span>
        <Link href="/processos/novo" className="btn-primary"><Plus size={15} /> Novo processo</Link>
      </div>
    </header>
  );
}
