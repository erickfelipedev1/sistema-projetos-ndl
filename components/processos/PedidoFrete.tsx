"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Paperclip, Send, X } from "lucide-react";
import { comentarProcesso, enviarCotacaoNLG } from "@/app/actions";
import { enviarArquivosProcesso, LIMITE_MB, tamanhoTexto } from "@/components/anexos/Anexos";

type Campo = { k: string; rotulo: string; tipo?: "texto" | "area" | "opcoes"; opcoes?: string[]; dica?: string; largo?: boolean };

const INTERNACIONAL: Campo[] = [
  { k: "tipo", rotulo: "Tipo de cotação", tipo: "opcoes", opcoes: ["Aéreo", "Marítimo", "Outros"] },
  { k: "quimico", rotulo: "Produto químico / contém baterias", tipo: "opcoes", opcoes: ["Não", "Sim"] },
  { k: "condicao", rotulo: "Condição", tipo: "opcoes", opcoes: ["EXW", "FOB", "Outra"] },
  { k: "condicao_info", rotulo: "Endereço completo / Zip Code (EXW), porto de embarque (FOB) ou qual condição", tipo: "area", largo: true,
    dica: "Mais de um endereço de coleta? Informe todos." },
  { k: "quantidade", rotulo: "Quantidade total (caixas, pallets, container)" },
  { k: "dimensoes", rotulo: "Dimensões (C × L × A)" },
  { k: "cbm", rotulo: "CBM / m³ total" },
  { k: "peso", rotulo: "Peso bruto total" },
  { k: "cnpj", rotulo: "CNPJ do cliente", dica: "Se não tiver, informe." },
  { k: "mercadoria", rotulo: "Mercadoria / HS Code" },
  { k: "valor", rotulo: "Valor total da mercadoria" },
  { k: "destino", rotulo: "Porto de destino" },
  { k: "finalidade", rotulo: "Outras informações", tipo: "opcoes", opcoes: ["QPB — Quotation for Project Budget", "POC — Potential Order Closing"] },
  { k: "obs", rotulo: "Obs. do processo", tipo: "area", largo: true },
];

const RODOVIARIO: Campo[] = [
  { k: "cliente", rotulo: "Cliente" },
  { k: "coleta", rotulo: "Coleta" },
  { k: "entrega", rotulo: "Entrega", largo: true },
  { k: "peso", rotulo: "Peso" },
  { k: "quantidade", rotulo: "Quantidade" },
  { k: "medidas", rotulo: "Medidas (C × L × A)" },
  { k: "valor", rotulo: "Valor da carga" },
  { k: "imo", rotulo: "IMO", tipo: "opcoes", opcoes: ["Não", "Sim"] },
  { k: "produto", rotulo: "Produto" },
  { k: "container", rotulo: "Tipo de container" },
  { k: "obs", rotulo: "Observações", tipo: "area", largo: true },
];

/** formulário de pedido de cotação de frete (vira comentário na pasta do frete + demanda para o Agenciamento) */
export default function PedidoFrete({ processoId, tipo, topico, iniciais }: {
  processoId: string; tipo: "int" | "rod"; topico: string; iniciais: Record<string, string>;
}) {
  const campos = tipo === "int" ? INTERNACIONAL : RODOVIARIO;
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [v, setV] = useState<Record<string, string>>(iniciais);
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const arqRef = useRef<HTMLInputElement>(null);
  const perigoso = tipo === "int" ? v.quimico === "Sim" : v.imo === "Sim";

  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    if (enviando) return;
    if (perigoso && !arquivos.length) return setErro(tipo === "int" ? "Produto químico/bateria: anexe a MSDS / Test report." : "Carga IMO: anexe a MSDS.");
    const grandes = arquivos.filter((f) => f.size > LIMITE_MB * 1024 * 1024);
    if (grandes.length) return setErro(`Arquivo acima de ${LIMITE_MB} MB: ${grandes.map((g) => g.name).join(", ")}`);
    setErro(null);
    setEnviando(true);
    const linhas = campos.filter((c) => (v[c.k] ?? "").trim()).map((c) => `${c.rotulo}: ${v[c.k].trim()}`);
    const texto = `Pedido de cotação de frete ${tipo === "int" ? "internacional" : "rodoviário"}\n${linhas.join("\n")}`;
    const r = await comentarProcesso(processoId, texto, [], topico, { ...v, formulario: tipo });
    if (!r.ok) { setEnviando(false); return setErro(r.erro); }
    const falhas = arquivos.length ? await enviarArquivosProcesso(processoId, arquivos, r.id) : [];
    // sempre envia à NLG, mesmo se algum anexo falhou (vão os que subiram)
    const nlg = await enviarCotacaoNLG(r.id);
    setEnviando(false);
    router.refresh();
    setAberto(false); setArquivos([]);
    const msgs: string[] = [];
    if (falhas.length) msgs.push(`Não foi possível anexar: ${falhas.join(", ")}. Anexe de novo na pasta.`);
    if (!nlg.ok) msgs.push(`Pedido salvo, mas não foi para a NLG: ${nlg.erro ?? "erro desconhecido"} — use Enviar à NLG na pasta.`);
    if (msgs.length) setErro(msgs.join(" "));
    if (nlg.ok) setAviso("Pedido enviado para a NLG");
  }

  if (!aberto) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={() => { setAviso(null); setErro(null); setAberto(true); }}>
          <Send size={14} /> Pedir cotação de frete {tipo === "int" ? "internacional" : "rodoviário"}
        </button>
        {aviso && <span className="text-[13px] text-ok-ink">{aviso}</span>}
        {erro && <span className="text-[13px] text-bad-ink">{erro}</span>}
      </div>
    );
  }

  return (
    <form onSubmit={enviar} className="space-y-3 rounded-md border border-line bg-sunken/40 p-4">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-semibold text-ink">Solicitação de cotação · frete {tipo === "int" ? "internacional" : "rodoviário"}</p>
        <button type="button" className="text-subtle hover:text-ink" aria-label="Fechar" onClick={() => setAberto(false)}><X size={16} /></button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {campos.map((c) => (
          <div key={c.k} className={c.largo || c.tipo === "area" ? "md:col-span-2" : ""}>
            {c.tipo === "opcoes" ? (
              <fieldset>
                <legend className="label">{c.rotulo}</legend>
                <div className="flex flex-wrap gap-1.5">
                  {c.opcoes!.map((o) => (
                    <label key={o} className="flex cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-[12.5px] has-checked:border-primary has-checked:bg-primary-soft">
                      <input type="radio" name={c.k} value={o} checked={v[c.k] === o} onChange={() => setV((x) => ({ ...x, [c.k]: o }))} /> {o}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : (
              <>
                <label className="label" htmlFor={`f-${c.k}`}>{c.rotulo}</label>
                {c.tipo === "area"
                  ? <textarea id={`f-${c.k}`} rows={2} className="textarea" value={v[c.k] ?? ""} onChange={(e) => setV((x) => ({ ...x, [c.k]: e.target.value }))} />
                  : <input id={`f-${c.k}`} className="input" value={v[c.k] ?? ""} onChange={(e) => setV((x) => ({ ...x, [c.k]: e.target.value }))} />}
              </>
            )}
            {c.dica && <p className="mt-1 text-[11px] text-muted">{c.dica}</p>}
          </div>
        ))}
      </div>
      <div>
        <input ref={arqRef} type="file" multiple className="hidden" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.zip"
          onChange={(e) => { setArquivos((a) => [...a, ...Array.from(e.target.files ?? [])]); if (arqRef.current) arqRef.current.value = ""; }} />
        <button type="button" className="btn-ghost h-8 text-xs" onClick={() => arqRef.current?.click()}><Paperclip size={14} /> Anexar documentos da carga</button>
        <span className={`ml-2 text-[11.5px] ${perigoso ? "font-medium text-warn-ink" : "text-muted"}`}>
          {tipo === "int" ? "Produto químico/baterias: enviar MSDS / Test report." : "Carga IMO: enviar a MSDS."}
        </span>
        {arquivos.length > 0 && (
          <ul className="mt-2 space-y-1">
            {arquivos.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded bg-surface px-2.5 py-1.5 text-[12.5px]">
                <Paperclip size={12} className="shrink-0 text-subtle" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="num text-[11px] text-muted">{tamanhoTexto(f.size)}</span>
                <button type="button" className="text-subtle hover:text-bad-ink" aria-label={`Remover ${f.name}`} onClick={() => setArquivos((a) => a.filter((_, j) => j !== i))}><X size={13} /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {erro && <p className="text-[13px] text-bad-ink">{erro}</p>}
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11.5px] text-muted">A cotação é feita pela NLG ({tipo === "int" ? "Agenciamento" : "Transporte"}) e volta sozinha para esta pasta.</p>
        <button type="submit" className="btn-primary" disabled={enviando}>{enviando ? "Enviando…" : "Enviar pedido"}</button>
      </div>
    </form>
  );
}
