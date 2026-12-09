"use client";

import { useState, useTransition } from "react";
import { Download } from "lucide-react";
import { importarFornecedores, type FornecedorImport } from "@/app/actions";

const MAX_LINHAS = 2000;
const MAX_TEXTO = 2000;

const CAMPOS = ["nome", "produto", "contato", "origem", "telefone", "email", "site", "avaliacao", "observacoes"] as const;
type Campo = (typeof CAMPOS)[number];

const SINONIMOS: Record<string, Campo> = {
  nome: "nome", fornecedor: "nome", empresa: "nome", fabrica: "nome",
  produto: "produto", produtos: "produto",
  contato: "contato", responsavel: "contato",
  origem: "origem", pais: "origem", cidade: "origem",
  telefone: "telefone", fone: "telefone", whatsapp: "telefone", celular: "telefone",
  email: "email", site: "site", website: "site", url: "site",
  avaliacao: "avaliacao", nota: "avaliacao",
  observacoes: "observacoes", obs: "observacoes", observacao: "observacoes", notas: "observacoes",
};

const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

function celula(v: unknown): string | null {
  if (v == null) return null;
  const t = (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "number" ? String(v) : String(v)).trim();
  return t ? t.slice(0, MAX_TEXTO) : null;
}

type Previa = { validos: FornecedorImport[]; repetidos: number; semNome: number; ignoradas: string[]; avaliacoesInvalidas: number };

async function baixarModelo() {
  const { default: writeExcelFile } = await import("write-excel-file/browser");
  const cab = ["Nome", "Produto", "Contato", "Origem", "Telefone", "E-mail", "Site", "Avaliação", "Observações"];
  const exemplo = ["Fábrica Exemplo Ltda", "Garrafas térmicas", "Li Wei", "China", "+86 138 0000 0000", "contato@exemplo.com", "exemplo.com", 4, "Conhecido na Canton Fair"];
  const larguras = [28, 24, 18, 14, 20, 26, 18, 11, 36];
  const dados = [
    cab.map((c) => ({ value: c, fontWeight: "bold" as const })),
    exemplo.map((v) => (typeof v === "number" ? { value: v, type: Number } : { value: v, type: String })),
  ];
  await writeExcelFile(dados, { columns: larguras.map((width) => ({ width })) }).toFile("modelo-fornecedores.xlsx");
}

export default function ImportarFornecedores() {
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [lendo, setLendo] = useState(false);
  const [resultado, setResultado] = useState<{ importados: number; jaExistiam: number } | null>(null);
  const [pendente, iniciar] = useTransition();

  async function aoEscolher(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    setPrevia(null); setErro(null); setResultado(null);
    if (!arquivo) return;
    setLendo(true);
    try {
      const { readSheet } = await import("read-excel-file/browser");
      const linhas = (await readSheet(arquivo)) as unknown[][];
      if (!linhas.length) throw new Error("A planilha está vazia");
      const mapa = new Map<number, Campo>();
      const ignoradas: string[] = [];
      linhas[0].forEach((h, i) => {
        if (h == null || String(h).trim() === "") return;
        const campo = SINONIMOS[norm(h)];
        if (campo && ![...mapa.values()].includes(campo)) mapa.set(i, campo);
        else ignoradas.push(String(h).trim());
      });
      if (![...mapa.values()].includes("nome")) throw new Error("Não encontrei a coluna de nome. Use um cabeçalho como Nome, Fornecedor ou Empresa na primeira linha.");
      const dados = linhas.slice(1).filter((l) => l.some((c) => c != null && String(c).trim() !== ""));
      if (dados.length > MAX_LINHAS) throw new Error(`A planilha tem ${dados.length} linhas; o máximo é ${MAX_LINHAS} por importação.`);

      const validos: FornecedorImport[] = [];
      const vistos = new Set<string>();
      let repetidos = 0, semNome = 0, avaliacoesInvalidas = 0;
      for (const l of dados) {
        const o: Record<Campo, string | null> = { nome: null, produto: null, contato: null, origem: null, telefone: null, email: null, site: null, avaliacao: null, observacoes: null };
        mapa.forEach((campo, i) => { o[campo] = celula(l[i]); });
        if (!o.nome) { semNome++; continue; }
        const k = o.nome.toLowerCase();
        if (vistos.has(k)) { repetidos++; continue; }
        vistos.add(k);
        let avaliacao: number | null = null;
        if (o.avaliacao != null) {
          const n = Number(o.avaliacao.replace(",", "."));
          if (Number.isInteger(n) && n >= 1 && n <= 5) avaliacao = n; else avaliacoesInvalidas++;
        }
        validos.push({ ...o, nome: o.nome, avaliacao });
      }
      setPrevia({ validos, repetidos, semNome, ignoradas, avaliacoesInvalidas });
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível ler a planilha");
    } finally {
      setLendo(false);
    }
  }

  function importar() {
    if (!previa) return;
    setErro(null);
    iniciar(async () => {
      try {
        const r = await importarFornecedores(previa.validos);
        if (!r.ok) setErro(r.erro ?? "Não foi possível importar");
        else { setResultado({ importados: r.importados ?? 0, jaExistiam: r.jaExistiam ?? 0 }); setPrevia(null); }
      } catch {
        setErro("Não foi possível importar. Tente novamente.");
      }
    });
  }

  return (
    <div className="space-y-4 text-[13px]">
      <p className="text-muted">
        Colunas aceitas: Nome (obrigatória), Produto, Contato, Origem, Telefone, E-mail, Site, Avaliação (1 a 5) e Observações.
        Só a primeira aba é lida. Fornecedor com nome já cadastrado (ou repetido na planilha) é ignorado.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-ghost" onClick={() => baixarModelo()}><Download size={14} /> Baixar modelo</button>
        <input type="file" accept=".xlsx" onChange={aoEscolher} className="text-xs" />
      </div>

      {lendo && <p className="text-muted">Lendo a planilha…</p>}
      {erro && <p className="rounded-md border border-bad/30 bg-bad-soft px-3 py-2 text-bad-ink">{erro}</p>}
      {resultado && (
        <p className="rounded-md border border-ok/30 bg-ok-soft px-3 py-2 text-ok-ink">
          {resultado.importados} importados · {resultado.jaExistiam} já existiam
        </p>
      )}

      {previa && (
        <>
          <div className="space-y-1">
            <p className="font-medium text-ink">
              {previa.validos.length} para importar · {previa.repetidos} repetidos na planilha · {previa.semNome} sem nome (ignorados)
            </p>
            <p className="text-xs text-subtle">Os que já existem no cadastro só são identificados ao importar; o resultado mostra quantos foram ignorados.</p>
            {previa.ignoradas.length > 0 && <p className="text-xs text-subtle">Colunas ignoradas: {previa.ignoradas.join(", ")}</p>}
            {previa.avaliacoesInvalidas > 0 && <p className="text-xs text-warn-ink">{previa.avaliacoesInvalidas} avaliações fora de 1–5 serão importadas em branco.</p>}
          </div>
          {previa.validos.length > 0 && (
            <div className="scroll-x">
              <table className="table-base w-full min-w-[640px]">
                <thead><tr><th>Nome</th><th>Produto</th><th>Contato</th><th>Origem</th><th>Aval.</th></tr></thead>
                <tbody>
                  {previa.validos.slice(0, 20).map((f, i) => (
                    <tr key={i}>
                      <td>{f.nome}</td><td className="text-muted">{f.produto ?? "—"}</td><td className="text-muted">{f.contato ?? "—"}</td>
                      <td className="text-muted">{f.origem ?? "—"}</td><td className="text-muted">{f.avaliacao ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {previa.validos.length > 20 && <p className="mt-1 text-xs text-subtle">Mostrando as 20 primeiras linhas.</p>}
            </div>
          )}
          <button type="button" className="btn-primary" disabled={pendente || !previa.validos.length} onClick={importar}>
            {pendente ? "Importando…" : `Importar ${previa.validos.length} fornecedores`}
          </button>
        </>
      )}
    </div>
  );
}
