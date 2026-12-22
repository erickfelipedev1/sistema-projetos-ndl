"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, FileUp, Loader2, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { excluirEstimativa, linkAnexo, registrarEstimativa } from "@/app/actions";
import SubmitButton from "@/components/ui/SubmitButton";
import { ehPdf, LIMITE_MB, tamanhoTexto } from "@/components/anexos/Anexos";
import { dataBR } from "@/lib/format";
import { paraDataBR } from "@/lib/diasUteis";

export type VersaoEstimativa = { id: number; versao: number; valor: number | null; observacao: string | null; created_at: string; anexo_id: string | null; arquivo: string | null; tamanho: number | null; autor: string | null };

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function nomeSeguro(nome: string) {
  const limpo = nome.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/_+/g, "_");
  return limpo.slice(-120) || "arquivo";
}

function Baixar({ anexoId }: { anexoId: string }) {
  const [carregando, setCarregando] = useState(false);
  return (
    <button type="button" className="rounded p-1.5 text-subtle hover:bg-sunken hover:text-ink" title="Baixar" aria-label="Baixar"
      onClick={async () => {
        setCarregando(true);
        const url = await linkAnexo(anexoId).catch(() => null);
        setCarregando(false);
        if (url) window.location.href = url;
      }}>
      {carregando ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
    </button>
  );
}

/** Histórico de estimativas de custo do processo: cada envio ao cliente é uma versão (v1, v2…), todas visíveis no portal. */
export default function EstimativasCusto({ processoId, etapaId, versoes, podeEditar }: { processoId: string; etapaId: string | null; versoes: VersaoEstimativa[]; podeEditar: boolean }) {
  const router = useRouter();
  const arquivoRef = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [valor, setValor] = useState("");
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [, startTransition] = useTransition();
  const proxima = (versoes[0]?.versao ?? 0) + 1;

  async function enviar() {
    setErro(null);
    if (!arquivo) return setErro("Escolha o PDF da estimativa.");
    if (!ehPdf(arquivo.name)) return setErro("O portal do cliente aceita só PDF. Converta o arquivo e tente de novo.");
    if (arquivo.size > LIMITE_MB * 1024 * 1024) return setErro(`Arquivo acima de ${LIMITE_MB} MB.`);
    setEnviando(true);
    const supabase = createClient();
    let caminho: string | null = null;
    let anexoId: string | null = null;
    try {
      caminho = `${processoId}/estimativas/${crypto.randomUUID()}-${nomeSeguro(arquivo.name)}`;
      const up = await supabase.storage.from("anexos").upload(caminho, arquivo, { contentType: arquivo.type || undefined, upsert: false });
      if (up.error) throw new Error(up.error.message);
      const { data: anexo, error } = await supabase.from("anexos").insert({
        processo_id: processoId, processo_etapa_id: etapaId, categoria: "estimativa",   // fica escondido até a versão ser criada
        nome: arquivo.name, caminho, tamanho: arquivo.size, tipo_mime: arquivo.type || null,
      }).select("id").single();
      if (error) throw new Error(error.message);
      anexoId = (anexo as { id: string }).id;
      const r = await registrarEstimativa(processoId, anexoId, valor, obs);
      if (!r.ok) throw new Error(r.erro ?? "Não foi possível registrar a versão");
      setArquivo(null); setValor(""); setObs("");
      if (arquivoRef.current) arquivoRef.current.value = "";
      startTransition(() => router.refresh());
    } catch (e) {
      // desfaz o que já subiu: não deixa PDF solto no portal sem a versão
      if (anexoId) await supabase.from("anexos").delete().eq("id", anexoId);
      if (caminho) await supabase.storage.from("anexos").remove([caminho]);   // se isto falhar, o PDF fica só interno (nunca vai ao portal sem a versão)
      const msg = e instanceof Error ? e.message : String(e);
      setErro(/bucket not found/i.test(msg) ? "O armazenamento de arquivos ainda não foi configurado (bucket \"anexos\")." : `Não foi possível enviar: ${msg}`);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title">Estimativas de custo</h2>
          <p className="card-sub">Cada estimativa enviada ao cliente fica guardada como uma versão. O cliente vê todas no portal, da mais recente para a mais antiga.</p>
        </div>
        {versoes.length > 0 && <span className="chip bg-sunken text-muted">{versoes.length} {versoes.length === 1 ? "versão" : "versões"}</span>}
      </div>

      {versoes.length === 0 ? (
        <p className="px-4 py-5 text-[13px] text-muted">Nenhuma estimativa enviada ainda.</p>
      ) : (
        <ul className="divide-y divide-line">
          {versoes.map((v, i) => (
            <li key={v.id} className="flex items-start gap-3 px-4 py-3">
              <span className={`num mt-0.5 grid h-7 min-w-9 place-items-center rounded-md px-1.5 text-xs font-semibold ${i === 0 ? "bg-primary-soft text-primary" : "bg-sunken text-muted"}`}>v{v.versao}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-ink">
                  <span className="num">{dataBR(paraDataBR(v.created_at))}</span>
                  {v.valor != null && <span className="num ml-2 font-medium">{brl(v.valor)}</span>}
                  {i === 0 && <span className="chip ml-2 bg-ok-soft text-ok-ink">atual</span>}
                </p>
                {v.observacao && <p className="mt-0.5 text-[13px] text-muted">{v.observacao}</p>}
                <p className="mt-0.5 truncate text-xs text-subtle" title={v.arquivo ?? undefined}>
                  {v.arquivo ? `${v.arquivo}${v.tamanho ? ` · ${tamanhoTexto(v.tamanho)}` : ""}` : "arquivo removido"}{v.autor ? ` · ${v.autor}` : ""}
                </p>
              </div>
              {v.anexo_id && v.arquivo && <Baixar anexoId={v.anexo_id} />}
              {podeEditar && (
                <form action={excluirEstimativa}>
                  <input type="hidden" name="id" value={v.id} />
                  <SubmitButton className="rounded p-1.5 text-subtle hover:bg-sunken hover:text-bad-ink" pendente="…"
                    confirmar={`Tirar a v${v.versao} do histórico? O cliente deixa de vê-la no portal.`}>
                    <Trash2 size={15} aria-label={`Remover v${v.versao}`} />
                  </SubmitButton>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}

      {podeEditar && (
        <div className="space-y-3 border-t border-line px-4 py-3">
          <p className="text-[13px] font-medium text-ink">Enviar nova versão (v{proxima})</p>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,.8fr)]">
            <div>
              <label className="label" htmlFor="est-arquivo">PDF da estimativa</label>
              <input id="est-arquivo" ref={arquivoRef} type="file" accept=".pdf,application/pdf" className="input"
                onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
            </div>
            <div>
              <label className="label" htmlFor="est-valor">Valor total (R$), opcional</label>
              <input id="est-valor" inputMode="decimal" className="input" placeholder="12.500,00" value={valor} onChange={(e) => setValor(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="est-obs">O que mudou, opcional (o cliente lê isto)</label>
            <input id="est-obs" className="input" maxLength={300} placeholder="Ex.: frete internacional atualizado" value={obs} onChange={(e) => setObs(e.target.value)} />
          </div>
          {erro && <p role="alert" className="text-xs text-bad-ink">{erro}</p>}
          <button type="button" className="btn-primary" disabled={enviando || !arquivo} onClick={enviar}>
            {enviando ? <Loader2 size={14} className="animate-spin" /> : <FileUp size={14} />} {enviando ? "Enviando…" : "Enviar ao cliente"}
          </button>
          <p className="text-xs text-subtle">O PDF vai direto para o portal do cliente, na pasta da Simulação.</p>
        </div>
      )}
    </section>
  );
}
