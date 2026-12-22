"use client";

import { useActionState } from "react";
import type { Fornecedor } from "@/lib/types";
import { salvarFornecedor, type EstadoForm } from "@/app/actions";
import SubmitButton from "@/components/ui/SubmitButton";
import SegmentosSelect, { type Segmento } from "./SegmentosSelect";
import Anexos, { type AnexoView } from "@/components/anexos/Anexos";

export default function FornecedorForm({ fornecedor, segmentos = [], catalogos = [], autores = {} }: {
  fornecedor?: Fornecedor; segmentos?: Segmento[]; catalogos?: AnexoView[]; autores?: Record<string, string>;
}) {
  const [estado, acao] = useActionState<EstadoForm, FormData>(salvarFornecedor, null);
  // depois de um erro o React limpa os campos: reaproveita o que a pessoa tinha digitado
  const v = (campo: string, padrao: string | number | null | undefined) => estado?.valores?.[campo] ?? padrao ?? "";
  return (
    <div className="space-y-4">
      <form action={acao} className="grid gap-3 sm:grid-cols-2">
        {fornecedor && <input type="hidden" name="id" value={fornecedor.id} />}
        <div className="sm:col-span-2"><label className="label" htmlFor="f-nome">Nome do fornecedor *</label><input id="f-nome" name="nome" required defaultValue={v("nome", fornecedor?.nome)} className="input" placeholder="Ex.: Jiangsu Hongmao Sports Co., Ltd" /></div>
        <div className="sm:col-span-2">
          <label className="label">Segmentos</label>
          <SegmentosSelect inicial={segmentos} />
          <p className="mt-1 text-[11px] text-subtle">Escolha um ou mais. Se não achar, digite e crie: o sistema não deixa cadastrar o mesmo segmento duas vezes.</p>
        </div>
        <div><label className="label" htmlFor="f-origem">Origem</label><input id="f-origem" name="origem" defaultValue={v("origem", fornecedor?.origem)} className="input" placeholder="Ex.: Canton Fair" /></div>
        <div><label className="label" htmlFor="f-contato">Contato</label><input id="f-contato" name="contato" defaultValue={v("contato", fornecedor?.contato)} className="input" /></div>
        <div><label className="label" htmlFor="f-tel">Telefone / WhatsApp</label><input id="f-tel" name="telefone" defaultValue={v("telefone", fornecedor?.telefone)} className="input" /></div>
        <div><label className="label" htmlFor="f-email">E-mail</label><input id="f-email" name="email" type="email" defaultValue={v("email", fornecedor?.email)} className="input" /></div>
        <div><label className="label" htmlFor="f-site">Site</label><input id="f-site" name="site" defaultValue={v("site", fornecedor?.site)} className="input" /></div>
        <div>
          <label className="label" htmlFor="f-aval">Avaliação</label>
          <select id="f-aval" name="avaliacao" defaultValue={v("avaliacao", fornecedor?.avaliacao)} className="input">
            <option value="">—</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
        <div className="sm:col-span-2"><label className="label" htmlFor="f-obs">Observações</label><textarea id="f-obs" name="observacoes" rows={3} defaultValue={v("observacoes", fornecedor?.observacoes)} className="textarea" /></div>
        {estado?.erro && <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-[13px] text-bad-ink sm:col-span-2">{estado.erro}</p>}
        {estado?.ok && <p role="status" className="rounded-md bg-ok-soft px-3 py-2 text-[13px] text-ok-ink sm:col-span-2">Fornecedor salvo.</p>}
        <div className="flex justify-end sm:col-span-2"><SubmitButton>{fornecedor ? "Salvar fornecedor" : "Cadastrar fornecedor"}</SubmitButton></div>
      </form>

      {fornecedor && (
        <div className="border-t border-line pt-3">
          <Anexos autores={autores} grupos={[{
            chave: "catalogo", titulo: "Catálogos do fornecedor", sub: "Vale para todos os projetos que usarem este fornecedor (só PDF)",
            anexos: catalogos, destino: { fornecedor_id: fornecedor.id, categoria: "catalogo", somentePdf: true }, destaque: true,
            vazio: "Nenhum catálogo. Clique em Anexar e envie o PDF.",
          }]} />
        </div>
      )}
    </div>
  );
}
