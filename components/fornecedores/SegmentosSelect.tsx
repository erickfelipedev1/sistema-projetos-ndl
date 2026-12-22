"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { limparSeg as limpar, normSeg } from "@/lib/segmentos";

export type Segmento = { id: number | null; nome: string };

let cache: { id: number; nome: string }[] | null = null;

async function carregar() {
  if (cache) return cache;
  const supabase = createClient();
  const todos: { id: number; nome: string }[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await supabase.from("segmentos").select("id,nome").order("nome").range(de, de + 999);
    if (error) throw error;
    todos.push(...((data ?? []) as { id: number; nome: string }[]));
    if (!data || data.length < 1000) break;
  }
  cache = todos;
  return todos;
}

/** Segmentos do fornecedor: lista com busca, várias escolhas e criação sem duplicar. Envia tudo em um campo JSON. */
export default function SegmentosSelect({ inicial, name = "segmentos" }: { inicial: Segmento[]; name?: string }) {
  const [sel, setSel] = useState<Segmento[]>(inicial);
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [opcoes, setOpcoes] = useState<{ id: number; nome: string }[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const raiz = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto || opcoes.length) return;
    carregar().then(setOpcoes).catch(() => setErro("Não foi possível carregar a lista de segmentos"));
  }, [aberto, opcoes.length]);

  useEffect(() => {
    const fora = (e: MouseEvent) => { if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false); };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, []);

  const chaves = useMemo(() => new Set(sel.map((s) => normSeg(s.nome))), [sel]);
  const termo = normSeg(busca);
  const filtradas = useMemo(
    () => opcoes.filter((o) => !chaves.has(normSeg(o.nome)) && (!termo || normSeg(o.nome).includes(termo))).slice(0, 40),
    [opcoes, chaves, termo],
  );
  const existente = opcoes.find((o) => normSeg(o.nome) === termo);
  const podeCriar = !!limpar(busca) && !existente && !chaves.has(termo);

  function escolher(s: Segmento) {
    if (chaves.has(normSeg(s.nome))) return;
    setSel((a) => [...a, s]);
    setBusca("");
  }
  function criar() {
    const nome = limpar(busca);
    if (!nome) return;
    const ja = opcoes.find((o) => normSeg(o.nome) === normSeg(nome));
    escolher(ja ? { id: ja.id, nome: ja.nome } : { id: null, nome });
  }

  return (
    <div ref={raiz} className="relative">
      <input type="hidden" name={name} value={JSON.stringify(sel)} />
      <div className="input flex min-h-[38px] flex-wrap items-center gap-1.5 py-1" onClick={() => setAberto(true)}>
        {sel.map((s) => (
          <span key={s.nome} className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-xs text-primary-2">
            {s.nome}
            <button type="button" aria-label={`Remover ${s.nome}`} onClick={(e) => { e.stopPropagation(); setSel((a) => a.filter((x) => x.nome !== s.nome)); }}><X size={11} /></button>
          </span>
        ))}
        <input
          value={busca} placeholder={sel.length ? "" : "Buscar ou criar segmento…"} aria-label="Buscar segmento"
          onChange={(e) => { setBusca(e.target.value); setAberto(true); }} onFocus={() => setAberto(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); if (!termo) return; if (existente) escolher({ id: existente.id, nome: existente.nome }); else if (podeCriar) criar(); }
            if (e.key === "Backspace" && !busca && sel.length) setSel((a) => a.slice(0, -1));
            if (e.key === "Escape") setAberto(false);
          }}
          className="min-w-[8rem] flex-1 border-0 bg-transparent p-0.5 text-[13px] outline-none" />
        <ChevronDown size={14} className="text-subtle" aria-hidden />
      </div>
      {aberto && (
        <ul role="listbox" className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-line bg-surface py-1 text-[13px] shadow-lg">
          {erro && <li className="px-3 py-2 text-bad-ink">{erro}</li>}
          {!erro && !opcoes.length && <li className="px-3 py-2 text-muted">Carregando…</li>}
          {filtradas.map((o) => (
            <li key={o.id}><button type="button" role="option" aria-selected={false} className="block w-full px-3 py-1.5 text-left hover:bg-sunken" onClick={() => escolher({ id: o.id, nome: o.nome })}>{o.nome}</button></li>
          ))}
          {podeCriar && (
            <li><button type="button" className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-primary-2 hover:bg-sunken" onClick={criar}><Plus size={13} /> Criar “{limpar(busca)}”</button></li>
          )}
          {!!opcoes.length && !filtradas.length && !podeCriar && <li className="px-3 py-2 text-muted">Nenhum segmento encontrado</li>}
        </ul>
      )}
    </div>
  );
}
