import { randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Recebe uma mensagem escrita pela NLG (Agenciamento/Transporte) na conversa de uma cotação de frete.
// Autenticação: "Authorization: Bearer <NLG_RECEBER_SECRET>". Idempotente por msg_id.
// Os anexos chegam como URL assinada do Storage da NLG e são copiados para o bucket "anexos".
function chaveValida(req: Request) {
  const esperado = process.env.NLG_RECEBER_SECRET;
  if (!esperado || esperado.length < 24) return false;
  const recebido = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIMITE = 50 * 1024 * 1024;

function urlPermitida(u: string) {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && x.hostname.endsWith(".supabase.co") && x.pathname.startsWith("/storage/v1/object/sign/anexos/");
  } catch {
    return false;
  }
}

const nomeSeguro = (n: string) => n.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "").slice(-120) || "arquivo";

export async function POST(req: Request) {
  if (!chaveValida(req)) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });

  let corpo: Record<string, unknown>;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "JSON inválido" }, { status: 400 });
  }

  const origemId = texto(corpo?.origem_id, 64);
  const msgId = texto(corpo?.msg_id, 64);
  const autor = texto(corpo?.autor, 120);
  if (!UUID.test(origemId)) return NextResponse.json({ erro: "origem_id inválido" }, { status: 400 });
  if (!UUID.test(msgId)) return NextResponse.json({ erro: "msg_id inválido" }, { status: 400 });

  const brutos = corpo?.anexos ?? [];
  if (!Array.isArray(brutos) || brutos.length > 10) return NextResponse.json({ erro: "anexos inválidos (máx. 10)" }, { status: 400 });
  const anexos: { nome: string; tipo_mime: string; url: string }[] = [];
  for (const a of brutos as Record<string, unknown>[]) {
    const url = typeof a?.url === "string" ? a.url : "";
    if (!urlPermitida(url)) return NextResponse.json({ erro: "URL de anexo não permitida" }, { status: 400 });
    anexos.push({ nome: nomeSeguro(texto(a.nome, 200)), tipo_mime: texto(a.tipo_mime, 100) || "application/octet-stream", url });
  }

  // mensagem só com arquivos: o texto padrão é "Anexo", como nos comentários da Route
  const msg = texto(corpo?.texto, 4000) || (anexos.length ? "Anexo" : "");
  if (!msg) return NextResponse.json({ erro: "texto é obrigatório" }, { status: 400 });

  const admin = createAdminClient();
  const { data: cot } = await admin.from("cotacoes_nlg").select("id,processo_id").eq("id", origemId).maybeSingle();
  if (!cot) return NextResponse.json({ erro: "cotação não encontrada" }, { status: 404 });

  // reenvio de uma mensagem que já chegou: não baixa os arquivos de novo
  const { data: jaTem } = await admin.from("cotacao_msgs_nlg").select("evento_id").eq("nlg_msg_id", msgId).maybeSingle();
  if (jaTem) return NextResponse.json({ ok: true, anexos_recebidos: anexos.length });

  const subidos: { nome: string; caminho: string; tamanho: number; tipo_mime: string }[] = [];
  const limpar = async (caminhos = subidos.map((s) => s.caminho)) => { if (caminhos.length) await admin.storage.from("anexos").remove(caminhos); };

  type Resultado = { ok: true } | { ok: false; status: number; erro: string };
  const resultados: Resultado[] = await Promise.all(anexos.map(async (a): Promise<Resultado> => {
    let buf: ArrayBuffer;
    try {
      const r = await fetch(a.url, { signal: AbortSignal.timeout(45000), redirect: "error" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      if (Number(r.headers.get("content-length") ?? 0) > LIMITE) throw new Error("arquivo acima de 50 MB");
      buf = await r.arrayBuffer();
      if (buf.byteLength > LIMITE) throw new Error("arquivo acima de 50 MB");
    } catch (e) {
      return { ok: false, status: 422, erro: `Falha ao baixar o anexo ${a.nome}: ${e instanceof Error ? e.message : "erro"}` };
    }
    const caminho = `${cot.processo_id}/cotacao_nlg/${randomUUID()}-${a.nome}`;
    const { error } = await admin.storage.from("anexos").upload(caminho, buf, { contentType: a.tipo_mime, upsert: false });
    if (error) return { ok: false, status: 500, erro: "Falha ao gravar o anexo" };
    subidos.push({ nome: a.nome, caminho, tamanho: buf.byteLength, tipo_mime: a.tipo_mime });
    return { ok: true };
  }));
  const falha = resultados.find((r) => !r.ok);
  if (falha && !falha.ok) {
    await limpar();
    return NextResponse.json({ erro: falha.erro }, { status: falha.status });
  }

  const { error } = await admin.rpc("registrar_msg_entrada_nlg", {
    p_origem: origemId, p_msg: msgId, p_autor: autor, p_texto: msg, p_anexos: subidos,
  });
  if (error) {
    await limpar();
    if (error.message?.includes("Cotação não encontrada")) return NextResponse.json({ erro: "cotação não encontrada" }, { status: 404 });
    // corrida: a mesma mensagem chegou duas vezes ao mesmo tempo
    if (error.code === "23505") return NextResponse.json({ ok: true, anexos_recebidos: anexos.length });
    return NextResponse.json({ erro: "Não consegui registrar a mensagem" }, { status: 500 });
  }

  // se a mensagem já existia (corrida), a função não registrou estes arquivos: apaga os que ficaram soltos.
  // Se a conferência falhar, não apaga nada (melhor um arquivo solto do que um link quebrado).
  if (subidos.length) {
    const { data: reg, error: eReg } = await admin.from("anexos").select("caminho").in("caminho", subidos.map((s) => s.caminho));
    if (!eReg) {
      const registrados = new Set((reg ?? []).map((r) => r.caminho as string));
      await limpar(subidos.map((s) => s.caminho).filter((c) => !registrados.has(c)));
    }
  }
  // anexos_recebidos deixa o remetente conferir que os arquivos chegaram (uma versão antiga da API não devolve isto)
  return NextResponse.json({ ok: true, anexos_recebidos: subidos.length });
}
