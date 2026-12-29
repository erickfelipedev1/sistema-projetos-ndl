"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { limparSeg, normSeg } from "@/lib/segmentos";

function txt(fd: FormData, k: string) {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
}

function falhou(msg: string): never {
  throw new Error(msg);
}

async function exigirAdmin(supabase: Awaited<ReturnType<typeof createClient>>, msg = "Só um administrador pode alterar a configuração do fluxo") {
  const { data } = await supabase.rpc("is_admin");
  if (data !== true) falhou(msg);
}

/** dados da solicitação do cliente (o que antes vinha por e-mail para Projetos) */
function dadosSolicitacao(fd: FormData) {
  return {
    produtos: txt(fd, "produtos"), cnpj: txt(fd, "cnpj"), endereco: txt(fd, "endereco"), email: txt(fd, "email"),
    data_inicio: txt(fd, "data_inicio"), data_entrega: txt(fd, "data_entrega"),
  };
}

export async function criarProcesso(fd: FormData) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("criar_processo_solicitacao", {
    p_cliente: txt(fd, "cliente"),
    p_plano: txt(fd, "plano"),
    p_descricao: txt(fd, "descricao"),
    p_certificacao: fd.get("certificacao") === "on",
    p_cliente_id: txt(fd, "cliente_id") || null,
    p_contato: txt(fd, "contato") || null,
    p_gerenciamento: txt(fd, "gerenciamento") || null,
    p_dados: dadosSolicitacao(fd),
  });
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
  redirect(`/processos/${data}`);
}

export async function criarProcessoComId(fd: FormData): Promise<{ ok: true; id: string } | { ok: false; erro: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("criar_processo_solicitacao", {
    p_cliente: txt(fd, "cliente"),
    p_plano: txt(fd, "plano"),
    p_descricao: txt(fd, "descricao"),
    p_certificacao: fd.get("certificacao") === "on",
    p_cliente_id: txt(fd, "cliente_id") || null,
    p_contato: txt(fd, "contato") || null,
    p_gerenciamento: txt(fd, "gerenciamento") || null,
    p_dados: dadosSolicitacao(fd),
  });
  if (error) return { ok: false, erro: error.message };
  revalidatePath("/", "layout");
  return { ok: true, id: String(data) };
}

export async function avancarProcesso(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "processo_id");
  const { error } = await supabase.rpc("avancar_etapa", { p_processo_id: id, p_obs: txt(fd, "obs") });
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

export async function retornarProcesso(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "processo_id");
  const { error } = await supabase.rpc("retornar_etapa", { p_processo_id: id, p_motivo: txt(fd, "motivo") });
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

async function registrar(processoId: string, tipo: string, texto: string) {
  const supabase = await createClient();
  await supabase.from("processo_eventos").insert({ processo_id: processoId, tipo, texto });
}

export async function alterarPrazo(fd: FormData) {
  const supabase = await createClient();
  const peId = txt(fd, "pe_id");
  const processoId = txt(fd, "processo_id");
  const prazo = txt(fd, "prazo_em");
  const etapa = txt(fd, "etapa_nome");
  // prazo vem do plano: só administrador altera (exceção: etapas de "data de chegada")
  const { data: pe } = await supabase.from("processo_etapas").select("prazo_editavel").eq("id", peId).maybeSingle();
  if (!pe?.prazo_editavel) await exigirAdmin(supabase, "Só um administrador pode alterar o prazo de uma etapa");
  const { error } = await supabase.from("processo_etapas").update({ prazo_em: prazo || null }).eq("id", peId);
  if (error) falhou(error.message);
  const [y, m, d] = prazo.split("-");
  await registrar(processoId, "prazo", `Prazo de "${etapa}" alterado para ${prazo ? `${d}/${m}/${y}` : "sem prazo"}`);
  revalidatePath("/", "layout");
}

export async function alterarResponsaveis(fd: FormData) {
  const supabase = await createClient();
  const peId = txt(fd, "pe_id");
  const processoId = txt(fd, "processo_id");
  const etapa = txt(fd, "etapa_nome");
  const ids = fd.getAll("responsaveis").map(String).filter(Boolean);
  const { error } = await supabase.from("processo_etapas").update({ responsaveis: ids }).eq("id", peId);
  if (error) falhou(error.message);
  const { data: perfis } = await supabase.from("profiles").select("id,nome").in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  const nomes = (perfis ?? []).map((p) => p.nome).join(" / ") || "ninguém";
  await registrar(processoId, "responsavel", `Responsável de "${etapa}": ${nomes}`);
  revalidatePath("/", "layout");
}

export async function comentarProcesso(processoId: string, texto: string, mencionados: string[], topico: string | null = null, dados: Record<string, unknown> | null = null): Promise<{ ok: true; id: number } | { ok: false; erro: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("comentar_processo_topico", {
    p_processo_id: processoId, p_texto: texto, p_mencionados: mencionados, p_topico: topico, p_dados: dados,
  });
  if (error) return { ok: false, erro: error.message };
  revalidatePath(`/processos/${processoId}`);
  // o envio à NLG (comentário em pasta de frete) é feito pelo formulário depois que os arquivos sobem: enviarMensagemNLG
  return { ok: true, id: Number(data) };
}

// Envia um comentário da pasta do frete, com os arquivos já anexados a ele, à conversa da cotação no NowTrace NLG.
// Sem cotação já enviada nessa pasta não há para onde mandar: devolve ok sem fazer nada.
export async function enviarMensagemNLG(eventoId: number): Promise<{ ok: boolean; erro?: string }> {
  const supabase = await createClient();
  let cotacaoId: string | null = null;
  // devolve o erro do registro: se o status não for gravado, o aviso de falha não aparece e o usuário precisa saber
  const marcar = async (ok: boolean, erro: string | null): Promise<string | null> => {
    if (!cotacaoId) return null;
    const { error } = await supabase.rpc("registrar_envio_msg_nlg", { p_evento: eventoId, p_cotacao: cotacaoId, p_ok: ok, p_erro: erro });
    return error ? `Não consegui registrar o envio: ${error.message}` : null;
  };
  try {
    if (!Number.isInteger(eventoId)) return { ok: false, erro: "Comentário inválido" };
    const { data: ev, error: eEv } = await supabase.from("processo_eventos").select("id,tipo,texto,topico,processo_id,autor,dados").eq("id", eventoId).maybeSingle();
    if (eEv) return { ok: false, erro: `Não consegui ler o comentário: ${eEv.message}` };
    if (!ev || ev.tipo !== "comentario" || !ev.autor || ev.dados) return { ok: false, erro: "Comentário não encontrado" };
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || user.id !== ev.autor) return { ok: false, erro: "Só quem escreveu pode reenviar o comentário" };
    const tipo = ev.topico === "simulacao:frete_int" ? "int" : ev.topico === "simulacao:frete_rod" ? "rod" : null;
    if (!tipo) return { ok: false, erro: "Este comentário não é de uma pasta de frete" };

    const { data: cot, error: eCot } = await supabase.from("cotacoes_nlg").select("id")
      .eq("processo_id", ev.processo_id).eq("tipo", tipo).in("status", ["enviada", "respondida"])
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (eCot) return { ok: false, erro: `Não consegui consultar a cotação: ${eCot.message}` };
    if (!cot) return { ok: true };
    cotacaoId = cot.id as string;
    if ((ev.texto ?? "").length > 4000) {
      const erro = "Comentário com mais de 4000 caracteres: encurte para a NLG receber";
      return { ok: false, erro: (await marcar(false, erro)) ?? erro };
    }

    const url = process.env.NLG_URL?.replace(/\/$/, "");
    const chave = process.env.NLG_RECEBER_SECRET;
    if (!url || !chave) { const erro = "Integração com a NLG não configurada"; await marcar(false, erro); return { ok: false, erro }; }

    const [{ data: autor }, { data: arquivos, error: eArq }] = await Promise.all([
      supabase.from("profiles").select("nome").eq("id", ev.autor).maybeSingle(),
      supabase.from("anexos").select("nome,caminho,tipo_mime").eq("evento_id", ev.id).order("created_at").limit(11),
    ]);
    if (eArq) { const erro = `Não consegui ler os anexos: ${eArq.message}`; await marcar(false, erro); return { ok: false, erro }; }
    if ((arquivos ?? []).length > 10) {
      const erro = "Mais de 10 arquivos no mesmo comentário: a NLG recebe no máximo 10 por mensagem";
      return { ok: false, erro: (await marcar(false, erro)) ?? erro };
    }
    // links de 7 dias do Storage da Route; a NLG baixa e guarda uma cópia
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = createAdminClient();
    const lista: { nome: string; tipo_mime: string | null; url: string }[] = [];
    for (const a of (arquivos ?? []) as { nome: string; caminho: string; tipo_mime: string | null }[]) {
      const { data: s } = await admin.storage.from("anexos").createSignedUrl(a.caminho, 604800);
      if (!s?.signedUrl) { const erro = `Não consegui gerar o link do anexo ${a.nome}`; await marcar(false, erro); return { ok: false, erro }; }
      lista.push({ nome: a.nome, tipo_mime: a.tipo_mime, url: s.signedUrl });
    }
    let resp: Response;
    try {
      resp = await fetch(`${url}/api/cotacoes/mensagem`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${chave}` },
        body: JSON.stringify({ origem_id: cotacaoId, msg_id: String(ev.id), autor: autor?.nome ?? "Route", texto: ev.texto, anexos: lista }),
        signal: AbortSignal.timeout(lista.length ? 50000 : 10000),
      });
    } catch {
      const erro = "Sem resposta da NLG"; await marcar(false, erro); return { ok: false, erro };
    }
    const corpo = (await resp.json().catch(() => ({}))) as { erro?: string; anexos_recebidos?: number };
    if (!resp.ok) { const erro = `A NLG recusou a mensagem: ${corpo.erro ?? resp.status}`; await marcar(false, erro); return { ok: false, erro }; }
    // a NLG confirma quantos arquivos guardou; uma versão antiga dela ignoraria os arquivos e ainda responderia ok
    if (lista.length && corpo.anexos_recebidos !== lista.length) {
      const erro = "A NLG não confirmou o recebimento dos arquivos. Tente reenviar em alguns minutos";
      await marcar(false, erro); return { ok: false, erro };
    }
    const falhaRegistro = await marcar(true, null);
    if (falhaRegistro) return { ok: false, erro: falhaRegistro };
    revalidatePath(`/processos/${ev.processo_id}`);
    return { ok: true };
  } catch (e) {
    const erro = e instanceof Error ? e.message : "Erro inesperado ao enviar à NLG";
    await marcar(false, erro).catch(() => {});
    return { ok: false, erro };
  }
}

/** dados da ordem (Handover) — a RLS só deixa quem tem acesso ao Handover */
export async function salvarOrdem(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "processo_id");
  const valor = (k: string) => {
    const t = txt(fd, k).replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
    return t === "" || Number.isNaN(Number(t)) ? null : Number(t);
  };
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase.from("processo_ordem").upsert({
    processo_id: id,
    fechada_em: txt(fd, "fechada_em") || new Date().toISOString().slice(0, 10),
    valor_ci: valor("valor_ci"), valor_total: valor("valor_total"), valor_gerenciamento: valor("valor_gerenciamento"),
    observacoes: txt(fd, "observacoes") || null,
    updated_at: new Date().toISOString(), updated_by: user?.id ?? null,
  });
  if (error) falhou(error.message);
  revalidatePath(`/processos/${id}`);
  revalidatePath("/ordens");
}

export async function comentar(fd: FormData) {
  const texto = txt(fd, "texto");
  const processoId = txt(fd, "processo_id");
  if (!texto) return;
  await registrar(processoId, "comentario", texto);
  revalidatePath(`/processos/${processoId}`);
}

export async function editarProcesso(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "processo_id");
  const { error } = await supabase
    .from("processos")
    .update({
      ...(txt(fd, "cliente_id") ? { cliente_id: txt(fd, "cliente_id") } : { cliente: txt(fd, "cliente") }),
      plano: txt(fd, "plano") || null,
      descricao: txt(fd, "descricao") || null,
      certificacao: fd.get("certificacao") === "on",
      contato: txt(fd, "contato") || null,
      gerenciamento: txt(fd, "gerenciamento") || null,
      produtos: txt(fd, "produtos") || null,
      cnpj: txt(fd, "cnpj") || null,
      endereco: txt(fd, "endereco") || null,
      email: txt(fd, "email") || null,
      data_inicio: txt(fd, "data_inicio") || null,
      data_entrega: txt(fd, "data_entrega") || null,
    })
    .eq("id", id);
  if (error) falhou(error.message);
  const { error: e2 } = await supabase.rpc("recalcular_prazos_seguro", { p_processo_id: id });
  if (e2) falhou(e2.message);
  revalidatePath("/", "layout");
}

const semLixeira = (msg: string) => (/function .*lixeira|schema cache|status_check/i.test(msg) ? "A lixeira ainda não foi ligada no banco (rodar a SQL 056)" : msg);

export async function moverParaLixeira(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mover_para_lixeira", { p_processo_id: txt(fd, "processo_id") });
  if (error) falhou(semLixeira(error.message));
  revalidatePath("/", "layout");
  redirect("/processos/lixeira");
}

export async function restaurarDaLixeira(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "processo_id");
  const { error } = await supabase.rpc("restaurar_da_lixeira", { p_processo_id: id });
  if (error) falhou(semLixeira(error.message));
  revalidatePath("/", "layout");
  redirect(`/processos/${id}`);
}

export async function cancelarProcesso(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "processo_id");
  const reativar = txt(fd, "reativar") === "1";
  const { data: alterados, error } = await supabase.from("processos").update({ status: reativar ? "ativo" : "cancelado" }).eq("id", id).select("id");
  if (error) falhou(error.message);
  if (!alterados?.length) falhou("Este processo não está mais disponível (pode ter ido para a lixeira)");
  await registrar(id, "status", reativar ? "Processo reativado" : `Processo cancelado${txt(fd, "motivo") ? `: ${txt(fd, "motivo")}` : ""}`);
  revalidatePath("/", "layout");
}

// ---------- Configurações ----------

export async function salvarEtapa(fd: FormData) {
  const supabase = await createClient();
  await exigirAdmin(supabase);
  const id = Number(txt(fd, "id"));
  const prazo = txt(fd, "prazo_dias_uteis");
  const num = (k: string) => (txt(fd, k) === "" ? null : Number(txt(fd, k)));
  const payload = {
    ordem: Number(txt(fd, "ordem")),
    area: txt(fd, "area"),
    nome: txt(fd, "nome"),
    tipo: txt(fd, "tipo") || "tarefa",
    prazo_dias_uteis: prazo === "" ? null : Number(prazo),
    prazo_editavel: fd.get("prazo_editavel") === "on",
    responsaveis_label: txt(fd, "responsaveis_label") || null,
    responsaveis_padrao: fd.getAll("responsaveis_padrao").map(String).filter(Boolean),
    ativo: fd.get("ativo") === "on",
    prazo_flex: num("prazo_flex"),
    prazo_full: num("prazo_full"),
    prazo_premium: num("prazo_premium"),
    prazo_simulacao: num("prazo_simulacao"),
    prazo_com_certificacao: num("prazo_com_certificacao"),
  };
  const { error } = id
    ? await supabase.from("etapas").update(payload).eq("id", id)
    : await supabase.from("etapas").insert(payload);
  if (error) falhou(error.message);
  revalidatePath("/configuracoes");
}

export async function aplicarResponsaveisEmAndamento(fd: FormData) {
  // aplica os responsáveis padrão da etapa aos processos que estão nela agora
  const supabase = await createClient();
  await exigirAdmin(supabase);
  const id = Number(txt(fd, "id"));
  const { data: etapa } = await supabase.from("etapas").select("responsaveis_padrao").eq("id", id).single();
  if (!etapa) return;
  const { error } = await supabase
    .from("processo_etapas")
    .update({ responsaveis: etapa.responsaveis_padrao })
    .eq("etapa_id", id)
    .neq("status", "concluida");
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

export async function salvarFeriado(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.from("feriados").upsert({ data: txt(fd, "data"), descricao: txt(fd, "descricao") });
  if (error) falhou(error.message);
  revalidatePath("/configuracoes");
}

export async function removerFeriado(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.from("feriados").delete().eq("data", txt(fd, "data"));
  if (error) falhou(error.message);
  revalidatePath("/configuracoes");
}

export async function salvarMeuPerfil(fd: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  const { error } = await supabase.from("profiles").update({ nome: txt(fd, "nome"), ...(txt(fd, "cargo") ? { cargo: txt(fd, "cargo") } : {}) }).eq("id", user.id);
  if (error) falhou(error.message);
  await supabase.rpc("vincular_minhas_etapas");
  revalidatePath("/", "layout");
}

export async function sair() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

// ---------- Checklist ----------

export async function marcarChecklist(id: string, feito: boolean) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase
    .from("processo_checklist")
    .update({ feito, feito_por: feito ? user?.id ?? null : null, feito_em: feito ? new Date().toISOString() : null })
    .eq("id", id);
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

export async function alterarPrazoItemChecklist(id: string, prazo_em: string | null) {
  const supabase = await createClient();
  await exigirAdmin(supabase, "Só um administrador pode alterar o prazo de um item");
  const { error } = await supabase.from("processo_checklist").update({ prazo_em: prazo_em || null }).eq("id", id);
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

/** Handover: corrige a data em que o item foi feito (o banco confere quem pode e barra data futura) */
export async function alterarDataFeitoItem(id: string, data: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) falhou("Data inválida");
  const supabase = await createClient();
  const { error } = await supabase.from("processo_checklist").update({ feito_em: `${data}T12:00:00-03:00` }).eq("id", id).eq("feito", true);
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

export async function alterarResponsavelItemChecklist(id: string, responsavel_id: string | null) {
  const supabase = await createClient();
  const { error } = await supabase.from("processo_checklist").update({ responsavel_id: responsavel_id || null }).eq("id", id);
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

export async function adicionarItemChecklist(processo_etapa_id: string, titulo: string) {
  if (!titulo.trim()) falhou("Título do item é obrigatório");
  const supabase = await createClient();
  const { data: ultimo } = await supabase
    .from("processo_checklist")
    .select("ordem")
    .eq("processo_etapa_id", processo_etapa_id)
    .order("ordem", { ascending: false })
    .limit(1)
    .maybeSingle();
  const ordem = (ultimo?.ordem ?? 0) + 1;
  const { error } = await supabase.from("processo_checklist").insert({ processo_etapa_id, titulo: titulo.trim(), ordem });
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

export async function removerItemChecklist(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("processo_checklist").delete().eq("id", id);
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

export async function editarItemChecklist(id: string, titulo: string, descricao: string | null) {
  if (!titulo.trim()) falhou("Título do item é obrigatório");
  const supabase = await createClient();
  const { error } = await supabase.from("processo_checklist").update({ titulo: titulo.trim(), descricao: descricao?.trim() || null }).eq("id", id);
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

export async function reordenarChecklist(ids: string[]) {
  const supabase = await createClient();
  const { error } = await Promise.all(ids.map((id, idx) => supabase.from("processo_checklist").update({ ordem: (idx + 1) * 10 }).eq("id", id)))
    .then((resultados) => resultados.find((r) => r.error) ?? { error: null });
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

export async function salvarItemChecklist(fd: FormData) {
  const supabase = await createClient();
  await exigirAdmin(supabase);
  const id = Number(txt(fd, "id"));
  const payload = {
    etapa_id: Number(txt(fd, "etapa_id")),
    ordem: Number(txt(fd, "ordem")),
    titulo: txt(fd, "titulo"),
    descricao: txt(fd, "descricao") || null,
    ativo: fd.get("ativo") === "on",
    condicao: txt(fd, "condicao") || null,
    aguarda_cliente: fd.get("aguarda_cliente") === "on",
    prazo_depois: fd.get("aguarda_cliente") === "on" ? Number(txt(fd, "prazo_depois") || 1) : null,
    responsaveis: fd.getAll("item_responsaveis").map(String).filter(Boolean),
    prazo_item: txt(fd, "prazo_item") ? Number(txt(fd, "prazo_item")) : null,
    prazo_item_cert: txt(fd, "prazo_item_cert") ? Number(txt(fd, "prazo_item_cert")) : null,
  };
  const { error } = id
    ? await supabase.from("checklist_modelo").update(payload).eq("id", id)
    : await supabase.from("checklist_modelo").insert(payload);
  if (error) falhou(error.message);
  revalidatePath("/configuracoes");
  revalidatePath("/manual");
}

export async function salvarTexto(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.from("textos").upsert({ chave: txt(fd, "chave"), conteudo: txt(fd, "conteudo") });
  if (error) falhou(error.message);
  revalidatePath("/manual");
  revalidatePath("/configuracoes");
}

export async function salvarEmailModelo(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("email_modelos")
    .update({
      titulo: txt(fd, "titulo"),
      para: txt(fd, "para") || null,
      assunto: txt(fd, "assunto") || null,
      corpo: txt(fd, "corpo"),
      ativo: fd.get("ativo") === "on",
    })
    .eq("id", Number(txt(fd, "id")));
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

export async function definirSituacao(fd: FormData) {
  const supabase = await createClient();
  const peId = txt(fd, "pe_id");
  const processoId = txt(fd, "processo_id");
  const situacao = txt(fd, "situacao");
  const { error } = await supabase.from("processo_etapas").update({ situacao: situacao || null }).eq("id", peId);
  if (error) falhou(error.message);
  await supabase.from("processo_eventos").insert({
    processo_id: processoId, tipo: "situacao",
    texto: situacao ? `Situação atualizada: ${situacao}` : "Situação removida",
  });
  revalidatePath("/", "layout");
}

export async function salvarResponsaveisPadrao(fd: FormData) {
  const supabase = await createClient();
  await exigirAdmin(supabase);
  const id = Number(txt(fd, "id"));
  const ids = fd.getAll("responsaveis_padrao").map(String).filter(Boolean);
  const { error } = await supabase.from("etapas").update({ responsaveis_padrao: ids, responsaveis_label: txt(fd, "responsaveis_label") || null }).eq("id", id);
  if (error) falhou(error.message);
  if (fd.get("aplicar") === "on") {
    const { error: e2 } = await supabase.from("processo_etapas").update({ responsaveis: ids }).eq("etapa_id", id).neq("status", "concluida");
    if (e2) falhou(e2.message);
  }
  revalidatePath("/", "layout");
}

export async function salvarOrdemEtapas(fd: FormData) {
  const supabase = await createClient();
  await exigirAdmin(supabase);
  const pares = [...fd.entries()].filter(([k]) => k.startsWith("ordem_")).map(([k, v]) => [Number(k.slice(6)), Number(v)] as const);
  for (const [id, ordem] of pares) {
    const { error } = await supabase.from("etapas").update({ ordem }).eq("id", id);
    if (error) falhou(error.message);
  }
  revalidatePath("/", "layout");
}

export async function alterarMinhaSenha(fd: FormData) {
  const supabase = await createClient();
  const senha = txt(fd, "senha");
  if (senha.length < 6) falhou("A senha precisa ter pelo menos 6 caracteres");
  if (senha !== txt(fd, "confirma")) falhou("As senhas não conferem");
  const { error } = await supabase.auth.updateUser({ password: senha });
  if (error) falhou(error.message);
}

// ---------------------------------------------------------------------
// Clientes
// ---------------------------------------------------------------------
export async function salvarCliente(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "id");
  const dados = {
    nome: txt(fd, "nome"),
    cnpj: txt(fd, "cnpj") || null,
    contato: txt(fd, "contato") || null,
    email: txt(fd, "email") || null,
    telefone: txt(fd, "telefone") || null,
    observacoes: txt(fd, "observacoes") || null,
  };
  if (!dados.nome) falhou("Informe o nome do cliente");
  if (id) {
    const { error } = await supabase.from("clientes").update(dados).eq("id", id);
    if (error) falhou(error.code === "23505" ? "Já existe um cliente com esse nome" : error.message);
    revalidatePath("/", "layout");
    return;
  }
  const { data, error } = await supabase.from("clientes").insert(dados).select("id").single();
  if (error) falhou(error.code === "23505" ? "Já existe um cliente com esse nome" : error.message);
  revalidatePath("/clientes");
  redirect(`/clientes/${data.id}`);
}

// ---------------------------------------------------------------------
// Chat: demandas
// ---------------------------------------------------------------------
export async function concluirDemanda(fd: FormData) {
  const supabase = await createClient();
  const reabrir = txt(fd, "reabrir") === "1";
  const { error } = await supabase
    .from("mensagens")
    .update({ demanda_status: reabrir ? "aberta" : "concluida", demanda_concluida_em: reabrir ? null : new Date().toISOString() })
    .eq("id", Number(txt(fd, "id")));
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------------
// Anexos: link temporário para baixar e exclusão
// ---------------------------------------------------------------------
export async function linkAnexo(id: string): Promise<string | null> {
  const supabase = await createClient();
  const { data: a } = await supabase.from("anexos").select("caminho,nome").eq("id", id).maybeSingle();
  if (!a) return null;
  const { data } = await supabase.storage.from("anexos").createSignedUrl(a.caminho, 120, { download: a.nome });
  return data?.signedUrl ?? null;
}

export async function excluirAnexo(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "id");
  const { data: a } = await supabase.from("anexos").select("caminho,nome,processo_id").eq("id", id).maybeSingle();
  if (!a) return;
  await supabase.storage.from("anexos").remove([a.caminho]);
  const { error } = await supabase.from("anexos").delete().eq("id", id);
  if (error) falhou(error.message);
  if (a.processo_id) await registrar(a.processo_id, "anexo", `Arquivo removido: ${a.nome}`);
  revalidatePath("/", "layout");
}

// liberar / tirar um arquivo do portal do cliente
export async function compartilharAnexo(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("compartilhar_anexo", { p_anexo: txt(fd, "id"), p_visivel: txt(fd, "visivel") === "1" });
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

// portal: link temporário de um documento liberado (o banco confere se o processo é do cliente)
export async function linkDocumentoPortal(id: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("portal_documento", { p_anexo: id });
  const doc = (data as { caminho: string; nome: string }[] | null)?.[0];
  if (!doc) return null;
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { data: url } = await createAdminClient().storage.from("anexos").createSignedUrl(doc.caminho, 120, { download: doc.nome });
  return url?.signedUrl ?? null;
}

// Fornecedores do projeto (aba Fornecedores do processo)
export async function salvarFornecedorProcesso(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "id");
  const processoId = txt(fd, "processo_id");
  let fornecedorId = txt(fd, "fornecedor_id") || null;
  const dados = {
    fabrica: txt(fd, "fabrica"),
    contato_nome: txt(fd, "contato_nome") || null,
    telefone: txt(fd, "telefone") || null,
    email: txt(fd, "email") || null,
    site: txt(fd, "site") || null,
    negociacao: txt(fd, "negociacao") || null,
    escolhido: fd.get("escolhido") === "on",
    condicoes: txt(fd, "condicoes") || null,
  };
  const { data: antes } = id
    ? await supabase.from("processo_fornecedores").select("escolhido,fornecedor_id").eq("id", id).eq("processo_id", processoId).maybeSingle()
    : { data: null };
  if (id && !antes) falhou("Fornecedor não encontrado neste processo");
  // escolhido do cadastro geral: completa o que não foi preenchido (só ao adicionar ou ao trocar o vínculo)
  if (fornecedorId && (!id || antes?.fornecedor_id !== fornecedorId)) {
    const { data: c } = await supabase.from("fornecedores").select("nome,contato,telefone,email,site").eq("id", fornecedorId).maybeSingle();
    if (c) {
      dados.fabrica ||= c.nome;
      dados.contato_nome ??= c.contato; dados.telefone ??= c.telefone; dados.email ??= c.email; dados.site ??= c.site;
    }
  }
  if (!dados.fabrica) falhou("Informe o nome da fábrica");
  // novo no cadastro geral de Fornecedores
  if (!fornecedorId && fd.get("salvar_cadastro") === "on") {
    // já existe com esse nome? usa o do cadastro em vez de criar outro
    const { data: igual } = await supabase.from("fornecedores").select("id").ilike("nome", escapaLike(dados.fabrica)).limit(1);
    if (igual?.length) fornecedorId = igual[0].id;
    else {
      const { data: novo, error } = await supabase.from("fornecedores")
        .insert({ nome: dados.fabrica, contato: dados.contato_nome, telefone: dados.telefone, email: dados.email, site: dados.site })
        .select("id").single();
      if (error) falhou(error.message);
      fornecedorId = novo.id;
    }
  }
  const { error } = id
    ? await supabase.from("processo_fornecedores").update({ ...dados, fornecedor_id: fornecedorId, updated_at: new Date().toISOString() }).eq("id", id).eq("processo_id", processoId)
    : await supabase.from("processo_fornecedores").insert({ ...dados, fornecedor_id: fornecedorId, processo_id: processoId });
  if (error) falhou(error.message);
  if (!id) await registrar(processoId, "fornecedor", `Fornecedor adicionado: ${dados.fabrica}`);
  if (dados.escolhido && !antes?.escolhido) await registrar(processoId, "fornecedor", `Fornecedor escolhido pelo cliente: ${dados.fabrica}`);
  revalidatePath(`/processos/${processoId}`);
}

export async function excluirFornecedorProcesso(fd: FormData) {
  const supabase = await createClient();
  const processoId = txt(fd, "processo_id");
  const id = txt(fd, "id");
  const { data: f } = await supabase.from("processo_fornecedores").select("fabrica").eq("id", id).eq("processo_id", processoId).maybeSingle();
  if (!f) falhou("Fornecedor não encontrado neste processo");
  // os arquivos dele continuam na aba Documentos, mas saem do portal do cliente
  const { data: liberados } = await supabase.from("anexos").select("id").eq("processo_fornecedor_id", id).eq("visivel_cliente", true);
  for (const a of liberados ?? []) {
    const { error: e } = await supabase.rpc("compartilhar_anexo", { p_anexo: a.id, p_visivel: false });
    if (e) falhou(e.message);
  }
  const { error } = await supabase.from("processo_fornecedores").delete().eq("id", id).eq("processo_id", processoId);
  if (error) falhou(error.message);
  await registrar(processoId, "fornecedor", `Fornecedor removido: ${f.fabrica}`);
  revalidatePath(`/processos/${processoId}`);
}

// Habilitação de Radar (cadastro do cliente)
export async function salvarRadar(fd: FormData) {
  const supabase = await createClient();
  const clienteId = txt(fd, "cliente_id");
  const data = (k: string) => txt(fd, k) || null;
  const limite = txt(fd, "limite_usd").replace(/[^\d,.-]/g, "");
  // aceita "150.000", "150000" e "150.000,50"
  const limiteNum = limite ? Number(limite.includes(",") ? limite.replace(/\./g, "").replace(",", ".") : limite.replace(/\.(?=\d{3}(\D|$))/g, "")) : null;
  if (limiteNum != null && !Number.isFinite(limiteNum)) falhou("Limite inválido");
  const dados = {
    cliente_id: clienteId,
    status: txt(fd, "status") || "documentos",
    doc_identidade: fd.get("doc_identidade") === "on",
    doc_contrato_social: fd.get("doc_contrato_social") === "on",
    doc_ecpf: fd.get("doc_ecpf") === "on",
    modalidade: data("modalidade"),
    limite_usd: limiteNum,
    limite_periodo: data("limite_periodo"),
    deferido_em: data("deferido_em"),
    validade_ate: data("validade_ate"),
    dte_ecac: fd.get("dte_ecac") === "on",
    devolutiva_em: data("devolutiva_em"),
    procuracao_assinada: fd.get("procuracao_assinada") === "on",
    procuracao_firma: fd.get("procuracao_firma") === "on",
    procuracao_em: data("procuracao_em"),
    historico: data("historico"),
    updated_at: new Date().toISOString(),
  };
  const { data: eu } = await supabase.auth.getUser();
  const { error } = await supabase.from("cliente_radar").upsert({ ...dados, atualizado_por: eu.user?.id ?? null }, { onConflict: "cliente_id" });
  if (error) falhou(error.message);
  revalidatePath(`/clientes/${clienteId}`);
}

export async function registrarAnexo(processoId: string, nome: string, noPortal = false) {
  await registrar(processoId, "anexo", noPortal ? `Anexado e liberado no portal do cliente: ${nome}` : `Arquivo anexado: ${nome}`);
  revalidatePath(`/processos/${processoId}`);
}

// ---------------------------------------------------------------------
// Histórico de estimativas de custo (supabase/060): cada envio ao cliente é uma versão
// ---------------------------------------------------------------------
/** "1.234,56", "12.500" ou "1234.56" → número; vazio → null; inválido → NaN */
function valorBR(s: string): number | null {
  const t = s.replace(/[R$\s]/g, "");
  if (!t) return null;
  // ponto seguido de exatamente 3 dígitos é milhar ("12.500" = 12500), a menos que haja vírgula decimal
  const normal = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
  const n = Number(normal);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

/** o PDF já subiu (categoria "estimativa", ainda escondido); aqui nasce a versão e o PDF vai ao portal, numa transação só */
export async function registrarEstimativa(processoId: string, anexoId: string, valorTexto: string, observacao: string): Promise<{ ok: boolean; erro?: string; versao?: number }> {
  const supabase = await createClient();
  const valor = valorBR(valorTexto ?? "");
  if (valor !== null && Number.isNaN(valor)) return { ok: false, erro: "Valor inválido. Use só números, por exemplo 12.500,00." };
  const { data, error } = await supabase.rpc("registrar_estimativa", { p_processo_id: processoId, p_anexo: anexoId, p_valor: valor, p_obs: (observacao ?? "").slice(0, 300) });
  if (error) return { ok: false, erro: error.message };
  revalidatePath(`/processos/${processoId}`);
  return { ok: true, versao: Number(data) };
}

/** tira a versão do histórico e o PDF do portal (o arquivo continua no processo, só deixa de ser visível ao cliente) */
export async function excluirEstimativa(fd: FormData) {
  const supabase = await createClient();
  const { data: e } = await supabase.from("processo_estimativas").select("processo_id").eq("id", txt(fd, "id")).maybeSingle();
  const { error } = await supabase.rpc("remover_estimativa", { p_id: Number(txt(fd, "id")) });
  if (error) falhou(error.message);
  if (e?.processo_id) revalidatePath(`/processos/${e.processo_id}`);
}

export async function excluirCliente(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "id");
  const { count } = await supabase.from("processos").select("id", { count: "exact", head: true }).eq("cliente_id", id);
  if (count) falhou("Este cliente tem processos e não pode ser excluído");
  const { data: naLixeira } = await supabase.rpc("lixeira_processos").eq("cliente_id", id);
  if (Array.isArray(naLixeira) && naLixeira.length) falhou("Este cliente tem processo na lixeira e não pode ser excluído");
  const { error } = await supabase.from("clientes").delete().eq("id", id);
  if (error) falhou(error.message);
  revalidatePath("/clientes");
  redirect("/clientes");
}

// ---------------------------------------------------------------------
// Aguardando cliente: registrar a cobrança semanal
// ---------------------------------------------------------------------
export async function registrarCobranca(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("registrar_cobranca", { p_pe_id: txt(fd, "pe_id"), p_obs: txt(fd, "obs") || null });
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------------
// Administrador: cargo e acesso de administrador de uma pessoa
// ---------------------------------------------------------------------
export async function definirPessoa(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("definir_pessoa", {
    p_user: txt(fd, "id"), p_cargo: txt(fd, "cargo"), p_admin: fd.get("admin") === "on",
  });
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

export async function souAdmin() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("is_admin");
  return data === true;
}

export async function pausarProcesso(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("pausar_processo", {
    p_processo_id: txt(fd, "processo_id"), p_pausar: txt(fd, "retomar") !== "1", p_motivo: txt(fd, "motivo") || null,
  });
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

// Recotação: depois de apresentar a simulação, o CS volta o processo para Projeto (nova data e prazo)
export async function recotarProcesso(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("recotar_processo", {
    p_processo_id: txt(fd, "processo_id"), p_motivo: txt(fd, "motivo") || null,
  });
  if (error) falhou(error.message);
  revalidatePath("/", "layout");
}

/** dono do projeto (quem conduz o processo inteiro) — diferente do responsável de cada etapa */
export async function definirDonoProjeto(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "processo_id");
  const { error } = await supabase.rpc("definir_dono_projeto", { p_processo_id: id, p_dono: txt(fd, "dono") || null });
  if (error) falhou(error.message);
  revalidatePath(`/processos/${id}`);
  revalidatePath("/processos");
}

// Distribuição: a coordenação escolhe UMA pessoa para conduzir o projeto
// (na etapa Distribuição, isso conclui a etapa e abre o Projeto com ela)
export async function direcionarProjeto(fd: FormData) {
  const supabase = await createClient();
  const v = txt(fd, "voltar");
  // só caminhos internos fixos (evita redirect para fora)
  const voltar = v === "/distribuicao" || /^\/processos\/[0-9a-f-]{36}$/.test(v) ? v : "/distribuicao";
  const { error } = await supabase.rpc("direcionar_projeto", {
    p_processo_id: txt(fd, "processo_id"), p_responsavel: txt(fd, "responsavel"),
  });
  // o erro volta para a própria tela (em produção, erro lançado numa action vira mensagem genérica)
  if (error) redirect(`${voltar}${voltar.includes("?") ? "&" : "?"}erro=${encodeURIComponent(error.message)}`);
  revalidatePath("/", "layout");
  redirect(voltar);
}

// Encerrar sem ordem: o projeto termina sem virar ordem (resultado + motivo para os filtros dos Concluídos)
export async function encerrarSemOrdem(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "processo_id");
  const motivo = txt(fd, "motivo") === "Outro" ? `Outro: ${txt(fd, "outro")}`.replace(/:\s*$/, "") : txt(fd, "motivo");
  const { error } = await supabase.rpc("encerrar_sem_ordem", {
    p_processo_id: id, p_resultado: txt(fd, "resultado"), p_motivo: motivo, p_obs: txt(fd, "obs") || null,
  });
  if (error) redirect(`/processos/${id}?erro=${encodeURIComponent(error.message)}`);
  revalidatePath("/", "layout");
  redirect(`/processos/${id}`);
}

// Segmentos do sourcing: nome e fornecedores (um por linha)
export async function salvarSegmento(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.from("processo_segmentos")
    .update({ nome: txt(fd, "nome") || "Segmento", fornecedores: txt(fd, "fornecedores") || null })
    .eq("id", txt(fd, "id"));
  if (error) falhou(error.message);
  revalidatePath(`/processos/${txt(fd, "processo_id")}`);
}

// ---------------------------------------------------------------------
// Fornecedores
// ---------------------------------------------------------------------
export type EstadoForm = { erro?: string; ok?: boolean; valores?: Record<string, string> } | null;

const escapaLike = (t: string) => t.replace(/[\\%_]/g, "\\$&");

type SegmentoBruto = { id?: number | null; nome?: string };

/** devolve os segmentos escolhidos; os que não existem (comparando sem acento/maiúscula) são criados, sem duplicar */
async function resolverSegmentos(supabase: Awaited<ReturnType<typeof createClient>>, brutos: SegmentoBruto[]) {
  const todos: { id: number; nome: string }[] = [];
  for (let de = 0; ; de += 1000) {
    const { data } = await supabase.from("segmentos").select("id,nome").order("id").range(de, de + 999);
    todos.push(...((data ?? []) as { id: number; nome: string }[]));
    if (!data || data.length < 1000) break;
  }
  const porChave = new Map(todos.map((s) => [normSeg(s.nome), s]));
  const porId = new Map(todos.map((s) => [s.id, s]));
  const saida = new Map<number, { id: number; nome: string }>();
  const naoResolvidos: string[] = [];
  for (const b of brutos.slice(0, 60)) {
    const nome = limparSeg(String(b?.nome ?? ""));
    let s = typeof b?.id === "number" ? porId.get(b.id) : undefined;
    if (!s && nome) s = porChave.get(normSeg(nome));
    if (!s && nome.length >= 2) {
      const { data: novo, error } = await supabase.from("segmentos").insert({ nome }).select("id,nome").single();
      if (error) {
        // criado por outra pessoa ao mesmo tempo: busca o que já existe
        const { data: ja } = await supabase.from("segmentos").select("id,nome").ilike("nome", escapaLike(nome)).limit(1);
        s = (ja ?? [])[0] as { id: number; nome: string } | undefined;
      } else s = novo as { id: number; nome: string };
      if (s) porChave.set(normSeg(s.nome), s);
    }
    if (s) saida.set(s.id, s);
    else if (nome) naoResolvidos.push(nome);
  }
  return { segmentos: [...saida.values()], naoResolvidos };
}

export async function salvarFornecedor(_anterior: EstadoForm, fd: FormData): Promise<EstadoForm> {
  const supabase = await createClient();
  const id = txt(fd, "id");
  const nome = txt(fd, "nome");
  // devolve o que foi digitado junto com o erro, para o formulário não perder os campos
  const valores = Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
  const erro = (mensagem: string): EstadoForm => ({ erro: mensagem, valores });
  if (!nome) return erro("Informe o nome do fornecedor");

  // nome repetido (sem diferença de maiúscula); só confere quando o nome mudou, para não travar quem já era duplicado
  const { data: atual } = id ? await supabase.from("fornecedores").select("nome,produto").eq("id", id).maybeSingle() : { data: null };
  if (!atual || atual.nome.trim().toLowerCase() !== nome.toLowerCase()) {
    let consulta = supabase.from("fornecedores").select("id,nome").ilike("nome", escapaLike(nome)).limit(1);
    if (id) consulta = consulta.neq("id", id);
    const { data: igual } = await consulta;
    if (igual?.length) return erro(`Já existe um fornecedor com este nome: ${igual[0].nome}`);
  }

  let brutos: SegmentoBruto[] = [];
  try { const j = JSON.parse(txt(fd, "segmentos") || "[]"); if (Array.isArray(j)) brutos = j; } catch { /* campo vazio */ }
  const { segmentos, naoResolvidos } = await resolverSegmentos(supabase, brutos);
  if (naoResolvidos.length) return erro(`Não foi possível salvar o segmento: ${naoResolvidos.join(", ")}. Tente de novo.`);

  // sem nenhum segmento ligado ainda, mas com "produto" em texto: não apaga o texto antigo
  let produto: string | null = segmentos.map((s) => s.nome).join(", ") || null;
  if (id && !segmentos.length && atual?.produto) {
    const { count } = await supabase.from("fornecedor_segmentos").select("segmento_id", { count: "exact", head: true }).eq("fornecedor_id", id);
    if (!count) produto = atual.produto;
  }

  const dados = {
    nome, produto,
    contato: txt(fd, "contato") || null,
    origem: txt(fd, "origem") || null,
    telefone: txt(fd, "telefone") || null,
    email: txt(fd, "email") || null,
    site: txt(fd, "site") || null,
    avaliacao: txt(fd, "avaliacao") ? Number(txt(fd, "avaliacao")) : null,
    observacoes: txt(fd, "observacoes") || null,
  };
  let fornecedorId = id;
  if (id) {
    const { error } = await supabase.from("fornecedores").update(dados).eq("id", id);
    if (error) return erro(error.message);
  } else {
    const { data: novo, error } = await supabase.from("fornecedores").insert(dados).select("id").single();
    if (error) return erro(error.message);
    fornecedorId = novo.id;
  }
  // primeiro entram os novos, depois saem os que foram tirados (nunca fica sem nenhum se algo falhar no meio)
  if (segmentos.length) {
    const { error: e2 } = await supabase.from("fornecedor_segmentos")
      .upsert(segmentos.map((s) => ({ fornecedor_id: fornecedorId, segmento_id: s.id })), { onConflict: "fornecedor_id,segmento_id", ignoreDuplicates: true });
    if (e2) return erro(e2.message);
  }
  const remover = supabase.from("fornecedor_segmentos").delete().eq("fornecedor_id", fornecedorId);
  const { error: e1 } = segmentos.length ? await remover.not("segmento_id", "in", `(${segmentos.map((s) => s.id).join(",")})`) : await remover;
  if (e1) return erro(e1.message);
  revalidatePath("/fornecedores");
  return { ok: true };
}

export type FornecedorImport = {
  nome: string; produto: string | null; contato: string | null; origem: string | null; telefone: string | null;
  email: string | null; site: string | null; avaliacao: number | null; observacoes: string | null;
};

// Importação de planilha: recebe os itens já lidos no navegador e valida tudo de novo aqui
export async function importarFornecedores(itens: FornecedorImport[]): Promise<{ ok: boolean; erro?: string; importados?: number; jaExistiam?: number }> {
  if (!Array.isArray(itens) || !itens.length) return { ok: false, erro: "Nenhum fornecedor para importar" };
  if (itens.length > 2000) return { ok: false, erro: "A planilha tem mais de 2000 linhas; divida em partes" };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, erro: "Sessão expirada" };
  const { data: equipe } = await supabase.rpc("is_equipe");
  if (equipe !== true) return { ok: false, erro: "Só a equipe pode importar fornecedores" };

  const limpa = (v: unknown) => {
    if (typeof v !== "string") return null;
    const t = v.trim().slice(0, 2000);
    return t || null;
  };
  const chave = (n: string) => n.trim().toLowerCase();

  // o PostgREST devolve no máximo 1000 linhas por consulta: pagina para comparar com todos
  const vistos = new Set<string>();
  for (let de = 0; ; de += 1000) {
    const { data: pag, error: e1 } = await supabase.from("fornecedores").select("nome").order("id").range(de, de + 999);
    if (e1) return { ok: false, erro: e1.message };
    for (const f of (pag ?? []) as { nome: string }[]) vistos.add(chave(f.nome));
    if (!pag || pag.length < 1000) break;
  }

  const { data: perfil } = await supabase.from("profiles").select("nome").eq("id", user.id).maybeSingle();
  const autor = `${perfil?.nome || user.email || "Equipe"} (planilha)`;

  const novos: (FornecedorImport & { criado_por_nome: string })[] = [];
  let jaExistiam = 0;
  for (const it of itens) {
    const nome = limpa(it?.nome);
    if (!nome) continue;
    if (vistos.has(chave(nome))) { jaExistiam++; continue; }
    vistos.add(chave(nome));
    const av = Number(it.avaliacao);
    novos.push({
      nome, produto: limpa(it.produto), contato: limpa(it.contato), origem: limpa(it.origem), telefone: limpa(it.telefone),
      email: limpa(it.email), site: limpa(it.site), observacoes: limpa(it.observacoes),
      avaliacao: it.avaliacao != null && Number.isInteger(av) && av >= 1 && av <= 5 ? av : null,
      criado_por_nome: autor,
    });
  }
  for (let i = 0; i < novos.length; i += 500) {
    const { error } = await supabase.from("fornecedores").insert(novos.slice(i, i + 500));
    if (error) {
      if (i > 0) revalidatePath("/fornecedores");
      return { ok: false, erro: `${error.message}${i > 0 ? ` (${i} já foram importados)` : ""}` };
    }
  }
  // liga os novos aos segmentos (cria os que faltam); se a SQL 059 ainda não rodou, segue sem isso
  await supabase.rpc("sincronizar_segmentos_do_produto");
  revalidatePath("/fornecedores");
  return { ok: true, importados: novos.length, jaExistiam };
}

export async function excluirFornecedor(fd: FormData) {
  const supabase = await createClient();
  const id = txt(fd, "id");
  // catálogos do fornecedor: apaga os arquivos do armazenamento junto (as linhas saem em cascata)
  const { data: arqs } = await supabase.from("anexos").select("caminho").eq("fornecedor_id", id);
  const caminhos = ((arqs ?? []) as { caminho: string }[]).map((a) => a.caminho);
  const { error } = await supabase.from("fornecedores").delete().eq("id", id);
  if (error) falhou(error.message);
  if (caminhos.length) await supabase.storage.from("anexos").remove(caminhos);
  revalidatePath("/fornecedores");
}

// Envia o processo (Ordem concluída) para a NLG, sistema separado que cuida do Booking até a chegada.
// A NLG responde com o código do processo lá; o envio é idempotente (mesmo id = mesmo processo).
export async function enviarParaNLG(fd: FormData) {
  const id = txt(fd, "processo_id");
  const volta = `/processos/${id}`;
  const erro = (m: string): never => redirect(`${volta}?erro=${encodeURIComponent(m)}`);

  const url = process.env.NLG_URL?.replace(/\/$/, "");
  const chave = process.env.NLG_RECEBER_SECRET;
  if (!url || !chave) erro("Integração com a NLG não configurada (faltam NLG_URL e NLG_RECEBER_SECRET)");

  const supabase = await createClient();
  const { data: p } = await supabase.from("processos").select("*").eq("id", id).maybeSingle();
  if (!p) erro("Processo não encontrado");
  if (p.status !== "concluido") erro("Só dá para enviar quando a Ordem estiver concluída");
  const { data: c } = p.cliente_id
    ? await supabase.from("clientes").select("cnpj,contato,email,telefone").eq("id", p.cliente_id).maybeSingle()
    : { data: null };

  let resp: Response;
  try {
    resp = await fetch(`${url}/api/receber`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${chave}` },
      body: JSON.stringify({
        origem_id: p.id, origem_codigo: p.codigo, cliente: p.cliente, plano: p.plano, descricao: p.descricao,
        certificacao: p.certificacao, gerenciamento: p.gerenciamento,
        contato: p.contato ?? c?.contato ?? "", cnpj: c?.cnpj ?? "", email: c?.email ?? "", telefone: c?.telefone ?? "",
      }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return erro("Não consegui falar com a NLG (sem resposta). Tente de novo em instantes.");
  }
  const corpo = (await resp.json().catch(() => ({}))) as { codigo?: string; erro?: string };
  if (!resp.ok) erro(`A NLG recusou o envio: ${corpo.erro ?? resp.status}`);

  const { error } = await supabase.rpc("marcar_enviado_nlg", { p_processo_id: id, p_codigo: corpo.codigo ?? "" });
  if (error) erro(`Enviado, mas não consegui registrar aqui: ${error.message}`);
  revalidatePath("/", "layout");
  redirect(volta);
}

const MAX_DOCS_NLG = 100; // arquivos do processo que acompanham um pedido de cotação (limite também na API da NLG)

// Envia o pedido de frete (evento 'solicitacao_frete') ao NowTrace NLG, onde o Agenciamento/Transporte cota.
// Vão junto os arquivos do pedido e toda a documentação do processo.
// A resposta volta por HTTP em /api/cotacoes/resposta. Nunca lança: devolve { ok, erro }.
export async function enviarCotacaoNLG(eventoId: number): Promise<{ ok: boolean; erro?: string }> {
  const supabase = await createClient();
  let cotacaoId: string | null = null;
  const marcar = async (ok: boolean, nlgId: string | null, erro: string | null) => {
    if (!cotacaoId) return;
    await supabase.rpc("marcar_cotacao_nlg_enviada", { p_id: cotacaoId, p_ok: ok, p_nlg_id: nlgId, p_erro: erro });
  };
  try {
    if (!Number.isInteger(eventoId)) return { ok: false, erro: "Pedido inválido" };
    const { data: cid, error: e1 } = await supabase.rpc("criar_cotacao_nlg", { p_evento_id: eventoId });
    if (e1 || !cid) return { ok: false, erro: e1?.message ?? "Não consegui registrar a cotação" };
    cotacaoId = cid as string;

    const url = process.env.NLG_URL?.replace(/\/$/, "");
    const chave = process.env.NLG_RECEBER_SECRET;
    if (!url || !chave) {
      const erro = "Integração com a NLG não configurada";
      await marcar(false, null, erro);
      return { ok: false, erro };
    }

    const { data: ev } = await supabase.from("processo_eventos").select("texto,dados,topico,processo_id,autor").eq("id", eventoId).maybeSingle();
    if (!ev) { const erro = "Pedido não encontrado"; await marcar(false, null, erro); return { ok: false, erro }; }
    const [{ data: p }, { data: cot }, { data: autor }, { data: anexos }, { data: doProcesso, error: eDocs }] = await Promise.all([
      supabase.from("processos").select("id,codigo,cliente,plano").eq("id", ev.processo_id).maybeSingle(),
      supabase.from("cotacoes_nlg").select("prazo").eq("id", cotacaoId).maybeSingle(),
      ev.autor ? supabase.from("profiles").select("nome").eq("id", ev.autor).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from("anexos").select("nome,caminho,tipo_mime").eq("evento_id", eventoId).limit(10),
      // toda a documentação do processo (do que o usuário pode ver) vai junto, menos o que a própria NLG já devolveu
      supabase.from("anexos").select("nome,caminho,tipo_mime,evento_id,categoria").eq("processo_id", ev.processo_id).or("categoria.is.null,categoria.neq.cotacao_nlg").order("created_at").limit(400),
    ]);
    if (!p) { const erro = "Processo não encontrado"; await marcar(false, null, erro); return { ok: false, erro }; }
    if (eDocs) { const erro = `Não consegui ler os arquivos do processo: ${eDocs.message}`; await marcar(false, null, erro); return { ok: false, erro }; }
    const documentos = ((doProcesso ?? []) as { nome: string; caminho: string; tipo_mime: string | null; evento_id: number | null; categoria: string | null }[])
      .filter((a) => a.evento_id !== eventoId && a.categoria !== "cotacao_nlg");
    if ((doProcesso ?? []).length >= 400) { const erro = "O processo tem arquivos demais (400 ou mais) para enviar à NLG. Remova os desnecessários e envie de novo"; await marcar(false, null, erro); return { ok: false, erro }; }
    if (documentos.length > MAX_DOCS_NLG) {
      const erro = `O processo tem ${documentos.length} arquivos e a NLG recebe no máximo ${MAX_DOCS_NLG} por pedido. Remova os desnecessários e envie de novo`;
      await marcar(false, null, erro); return { ok: false, erro };
    }

    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = createAdminClient();
    type ArquivoNLG = { nome: string; tipo_mime: string | null; url: string };
    const assinar = async (arqs: { nome: string; caminho: string; tipo_mime: string | null }[]): Promise<ArquivoNLG[] | string> => {
      if (!arqs.length) return [];
      const { data: s, error: eS } = await admin.storage.from("anexos").createSignedUrls(arqs.map((a) => a.caminho), 604800);
      if (eS || !s) return `Não consegui gerar os links dos arquivos: ${eS?.message ?? "erro"}`;
      const porCaminho = new Map(s.map((x) => [x.path, x.signedUrl]));
      const saida: ArquivoNLG[] = [];
      for (const a of arqs) {
        const u = porCaminho.get(a.caminho);
        if (!u) return `Não consegui gerar o link do arquivo ${a.nome}`;
        saida.push({ nome: a.nome, tipo_mime: a.tipo_mime, url: u });
      }
      return saida;
    };
    const listaOuErro = await assinar((anexos ?? []) as { nome: string; caminho: string; tipo_mime: string | null }[]);
    const docsOuErro = await assinar(documentos);
    if (typeof listaOuErro === "string" || typeof docsOuErro === "string") {
      const erro = typeof listaOuErro === "string" ? listaOuErro : (docsOuErro as string);
      await marcar(false, null, erro); return { ok: false, erro };
    }
    const lista = listaOuErro;
    const listaDocs = docsOuErro;

    let resp: Response;
    try {
      resp = await fetch(`${url}/api/cotacoes`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${chave}` },
        body: JSON.stringify({
          origem_id: cotacaoId,
          tipo: ev.topico === "simulacao:frete_int" ? "int" : "rod",
          processo: { id: p.id, codigo: p.codigo, cliente: p.cliente, plano: p.plano },
          solicitante: autor?.nome ?? "—",
          prazo: cot?.prazo ?? null,
          texto: ev.texto,
          dados: ev.dados ?? {},
          anexos: lista,
          documentos: listaDocs,
        }),
        signal: AbortSignal.timeout(lista.length || listaDocs.length ? 100000 : 15000),
      });
    } catch {
      const erro = listaDocs.length || lista.length
        ? "A NLG não respondeu a tempo. Ela pode ainda estar recebendo os arquivos: espere alguns minutos e use Enviar à NLG (não duplica)"
        : "Sem resposta da NLG";
      await marcar(false, null, erro);
      return { ok: false, erro };
    }
    const corpo = (await resp.json().catch(() => ({}))) as { id?: string; erro?: string; documentos_recebidos?: number };
    if (!resp.ok) {
      const erro = `A NLG recusou o pedido: ${corpo.erro ?? resp.status}`;
      await marcar(false, null, erro);
      return { ok: false, erro };
    }
    // a NLG confirma quantos arquivos do processo guardou; uma versão antiga dela os ignoraria e ainda responderia ok
    if (listaDocs.length && corpo.documentos_recebidos !== listaDocs.length) {
      const erro = "A NLG não confirmou o recebimento da documentação do cliente. Tente enviar de novo em alguns minutos";
      await marcar(false, corpo.id ?? null, erro);
      return { ok: false, erro };
    }
    await marcar(true, corpo.id ?? null, null);
    revalidatePath(`/processos/${p.id}`);
    return { ok: true };
  } catch (e) {
    const erro = e instanceof Error ? e.message : "Erro inesperado ao enviar à NLG";
    await marcar(false, null, erro).catch(() => {});
    return { ok: false, erro };
  }
}
