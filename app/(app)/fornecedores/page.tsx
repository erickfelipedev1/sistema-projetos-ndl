import { ExternalLink, FileSpreadsheet, Plus, Search, Star, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import type { Anexo, Fornecedor } from "@/lib/types";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import Modal from "@/components/ui/Modal";
import SubmitButton from "@/components/ui/SubmitButton";
import FornecedorForm from "@/components/fornecedores/FornecedorForm";
import ImportarFornecedores from "@/components/fornecedores/ImportarFornecedores";
import { excluirFornecedor } from "@/app/actions";

export const dynamic = "force-dynamic";

function Avaliacao({ n }: { n: number | null }) {
  if (!n) return <span className="text-xs text-subtle">—</span>;
  return (
    <span className="inline-flex items-center gap-0.5" title={`${n}/5`}>
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} size={12} className={i < n ? "fill-warn text-warn" : "text-line"} />
      ))}
    </span>
  );
}

export default async function Fornecedores({ searchParams }: { searchParams: Promise<{ q?: string; origem?: string; segmento?: string }> }) {
  const { q = "", origem = "", segmento = "" } = await searchParams;
  const supabase = await createClient();
  // o PostgREST devolve no máximo 1000 linhas por consulta: pagina para trazer todos
  const todas = async <T,>(consulta: (de: number, ate: number) => PromiseLike<{ data: T[] | null }>) => {
    const lista: T[] = [];
    for (let de = 0; ; de += 1000) {
      const { data } = await consulta(de, de + 999);
      lista.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    return lista;
  };
  const [fornecedores, ligacoes, segmentosTodos, catalogosData, perfisData] = await Promise.all([
    todas<Fornecedor>((de, ate) => supabase.from("fornecedores").select("*").order("nome").order("id").range(de, ate)),
    todas<{ fornecedor_id: string; segmento_id: number }>((de, ate) => supabase.from("fornecedor_segmentos").select("fornecedor_id,segmento_id").order("fornecedor_id").order("segmento_id").range(de, ate)),
    todas<{ id: number; nome: string }>((de, ate) => supabase.from("segmentos").select("id,nome").order("nome").order("id").range(de, ate)),
    supabase.from("anexos").select("*").not("fornecedor_id", "is", null).order("created_at", { ascending: false }),
    supabase.from("profiles").select("id,nome"),
  ]);
  const nomeSegmento = new Map(segmentosTodos.map((s) => [s.id, s.nome]));
  const segmentosDe = new Map<string, { id: number; nome: string }[]>();
  for (const l of ligacoes) {
    const nome = nomeSegmento.get(l.segmento_id);
    if (nome) segmentosDe.set(l.fornecedor_id, [...(segmentosDe.get(l.fornecedor_id) ?? []), { id: l.segmento_id, nome }]);
  }
  const catalogosDe = new Map<string, Anexo[]>();
  for (const a of (catalogosData.data ?? []) as Anexo[]) if (a.fornecedor_id) catalogosDe.set(a.fornecedor_id, [...(catalogosDe.get(a.fornecedor_id) ?? []), a]);
  const autores = Object.fromEntries(((perfisData.data ?? []) as { id: string; nome: string | null }[]).map((p) => [p.id, p.nome ?? ""]));

  const origens = Array.from(new Set(fornecedores.map((f) => f.origem).filter(Boolean))).sort() as string[];
  const termo = q.trim().toLowerCase();
  const filtrados = fornecedores.filter((f) => {
    if (origem && f.origem !== origem) return false;
    if (segmento && !(segmentosDe.get(f.id) ?? []).some((x) => String(x.id) === segmento)) return false;
    if (!termo) return true;
    return [f.nome, f.produto, f.contato, f.email, f.origem].some((v) => v?.toLowerCase().includes(termo));
  });

  return (
    <div>
      <PageHeader titulo="Fornecedores" subtitulo={`${fornecedores.length} fornecedores cadastrados`}
        acoes={
          <div className="flex items-center gap-2">
            <Modal rotulo={<><FileSpreadsheet size={14} /> Importar planilha</>} botaoClasse="btn-ghost" titulo="Importar fornecedores" largura={760}>
              <ImportarFornecedores />
            </Modal>
            <Modal rotulo={<><Plus size={14} /> Novo fornecedor</>} botaoClasse="btn-primary" titulo="Novo fornecedor" largura={640}>
              <FornecedorForm />
            </Modal>
          </div>
        } />

      <form className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative max-w-md flex-1">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-subtle" />
          <input name="q" defaultValue={q} placeholder="Buscar por nome, produto, contato…" className="input pl-8" />
        </div>
        <select name="origem" defaultValue={origem} className="input w-auto">
          <option value="">Todas as origens</option>
          {origens.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        <select name="segmento" defaultValue={segmento} className="input w-auto max-w-[240px]" aria-label="Filtrar por segmento">
          <option value="">Todos os segmentos</option>
          {segmentosTodos.map((sg) => <option key={sg.id} value={sg.id}>{sg.nome}</option>)}
        </select>
        <button className="btn-ghost">Buscar</button>
      </form>

      <section className="card">
        {filtrados.length ? (
          <div className="scroll-x">
            <table className="table-base w-full table-fixed min-w-[960px]">
              <colgroup>
                <col className="w-[30%]" /><col className="w-[20%]" /><col className="w-[22%]" /><col className="w-[16%]" /><col className="w-[12%]" />
              </colgroup>
              <thead><tr><th>Fornecedor</th><th>Segmentos</th><th>Contato</th><th>Origem</th><th>Avaliação</th></tr></thead>
              <tbody>
                {filtrados.map((f) => (
                  <tr key={f.id} className="hover:bg-sunken/60 align-top">
                    <td className="overflow-hidden">
                      <Modal rotulo={<span className="line-clamp-2 font-medium text-ink hover:text-primary-2 cursor-pointer">{f.nome}</span>} botaoClasse="text-left" titulo={f.nome} largura={640}>
                        <FornecedorForm fornecedor={f} segmentos={segmentosDe.get(f.id) ?? []} catalogos={(catalogosDe.get(f.id) ?? []).map((a) => ({ id: a.id, nome: a.nome, tamanho: a.tamanho, autor: a.autor, created_at: a.created_at }))} autores={autores} />
                        <form action={excluirFornecedor} className="mt-3 border-t border-line pt-3">
                          <input type="hidden" name="id" value={f.id} />
                          <SubmitButton className="btn-quiet text-bad-ink" pendente="Excluindo…" confirmar={`Excluir o fornecedor ${f.nome}?`}><Trash2 size={13} /> Excluir fornecedor</SubmitButton>
                        </form>
                      </Modal>
                      {f.site && (
                        <a href={f.site.startsWith("http") ? f.site : `https://${f.site.split(" / ")[0]}`} target="_blank" rel="noreferrer"
                          className="mt-0.5 flex items-start gap-1 text-xs text-subtle hover:text-primary-2">
                          <ExternalLink size={11} className="mt-0.5 shrink-0" />
                          <span className="line-clamp-1 overflow-hidden break-all">{f.site}</span>
                        </a>
                      )}
                    </td>
                    <td className="overflow-hidden">
                      {(segmentosDe.get(f.id) ?? []).length ? (
                        <span className="flex flex-wrap gap-1">
                          {(segmentosDe.get(f.id) ?? []).slice(0, 3).map((sg) => <span key={sg.id} className="chip max-w-full truncate">{sg.nome}</span>)}
                          {(segmentosDe.get(f.id) ?? []).length > 3 && <span className="text-xs text-subtle">+{(segmentosDe.get(f.id) ?? []).length - 3}</span>}
                        </span>
                      ) : <span className="line-clamp-2 break-words text-muted">{f.produto ?? "—"}</span>}
                      {(catalogosDe.get(f.id) ?? []).length > 0 && <span className="mt-1 block text-[11px] text-subtle">{catalogosDe.get(f.id)!.length} catálogo{catalogosDe.get(f.id)!.length > 1 ? "s" : ""}</span>}
                    </td>
                    <td className="overflow-hidden text-muted">
                      <span className="line-clamp-1 break-words">{f.contato ?? "—"}</span>
                      {f.telefone && <span className="block truncate text-xs text-subtle">{f.telefone}</span>}
                      {f.email && <span className="block truncate text-xs text-subtle">{f.email}</span>}
                    </td>
                    <td className="overflow-hidden"><span className="chip max-w-full truncate">{f.origem ?? "—"}</span></td>
                    <td><Avaliacao n={f.avaliacao} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState titulo={termo || origem || segmento ? "Nenhum fornecedor encontrado" : "Nenhum fornecedor cadastrado"} texto="Cadastre os fornecedores que a equipe de sourcing já negociou ou conheceu em feiras." />}
      </section>
    </div>
  );
}
