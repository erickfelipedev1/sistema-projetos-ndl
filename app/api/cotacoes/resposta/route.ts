import { randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Recebe a resposta da cotação de frete vinda do NowTrace NLG.
// Autenticação: "Authorization: Bearer <NLG_RECEBER_SECRET>". Idempotente por origem_id.
function chaveValida(req: Request) {
  const esperado = process.env.NLG_RECEBER_SECRET;
  if (!esperado || esperado.length < 24) return false;
  const recebido = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const LIMITE = 50 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function urlPermitida(u: string) {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && x.hostname.endsWith(".supabase.co") && x.pathname.startsWith("/storage/v1/object/sign/anexos/");
  } catch {
    return false;
  }
}

const nomeSeguro = (n: string) => n.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "").slice(-120) || "arquivo";
const dataBR = (iso: string) => iso.split("-").reverse().join("/");

export async function POST(req: Request) {
  if (!chaveValida(req)) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });

  let corpo: Record<string, unknown>;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "JSON inválido" }, { status: 400 });
  }

  const origemId = texto(corpo.origem_id, 64);
  const valor = texto(corpo.valor, 500);
  const moeda = texto(corpo.moeda, 20);
  const obs = texto(corpo.obs, 4000);
  const por = texto(corpo.respondido_por, 200);
  const validade = typeof corpo.validade === "string" ? corpo.validade.trim() : null;
  if (!UUID.test(origemId)) return NextResponse.json({ erro: "origem_id inválido" }, { status: 400 });
  if (!valor) return NextResponse.json({ erro: "valor é obrigatório" }, { status: 400 });
  if (!moeda) return NextResponse.json({ erro: "moeda é obrigatória" }, { status: 400 });
  if (validade !== null && !/^\d{4}-\d{2}-\d{2}$/.test(validade)) return NextResponse.json({ erro: "validade inválida" }, { status: 400 });
  if (!por) return NextResponse.json({ erro: "respondido_por é obrigatório" }, { status: 400 });

  const brutos = corpo.anexos ?? [];
  if (!Array.isArray(brutos) || brutos.length > 10) return NextResponse.json({ erro: "anexos inválidos (máx. 10)" }, { status: 400 });
  const anexos: { nome: string; tipo_mime: string; url: string }[] = [];
  for (const a of brutos as Record<string, unknown>[]) {
    const url = typeof a?.url === "string" ? a.url : "";
    if (!urlPermitida(url)) return NextResponse.json({ erro: "URL de anexo não permitida" }, { status: 400 });
    anexos.push({ nome: nomeSeguro(texto(a.nome, 200)), tipo_mime: texto(a.tipo_mime, 100) || "application/octet-stream", url });
  }

  const admin = createAdminClient();
  const { data: cot } = await admin.from("cotacoes_nlg").select("id,processo_id,tipo,status").eq("id", origemId).maybeSingle();
  if (!cot) return NextResponse.json({ erro: "cotação não encontrada" }, { status: 404 });
  if (cot.status === "respondida") return NextResponse.json({ ok: true });

  // baixa os arquivos e sobe no bucket próprio
  const subidos: { nome: string; caminho: string; tamanho: number; tipo_mime: string }[] = [];
  const limpar = async () => { if (subidos.length) await admin.storage.from("anexos").remove(subidos.map((s) => s.caminho)); };
  type Resultado = { ok: true } | { ok: false; status: number; erro: string };
  const resultados: Resultado[] = await Promise.all(anexos.map(async (a): Promise<Resultado> => {
    let buf: ArrayBuffer;
    try {
      const r = await fetch(a.url, { signal: AbortSignal.timeout(45000), redirect: "error" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const len = Number(r.headers.get("content-length") ?? 0);
      if (len > LIMITE) throw new Error("arquivo acima de 50 MB");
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

  const linhas = [
    `Cotação da NLG — frete ${cot.tipo === "int" ? "internacional" : "rodoviário"}`,
    `Valor: ${valor}`,
    `Moeda: ${moeda}`,
    ...(validade ? [`Validade: ${dataBR(validade)}`] : []),
    ...(obs ? [`Obs: ${obs}`] : []),
    `Respondido por: ${por}`,
  ];
  const { error } = await admin.rpc("registrar_resposta_cotacao_nlg", {
    p_origem: cot.id,
    p_texto: linhas.join("\n"),
    p_resposta: { valor, moeda, validade, obs: obs || null, respondido_por: por },
    p_anexos: subidos,
  });
  if (error) {
    await limpar();
    // corrida: outra requisição já registrou a resposta
    if (error.message?.includes("COTACAO_JA_RESPONDIDA")) return NextResponse.json({ ok: true });
    return NextResponse.json({ erro: "Não consegui registrar a resposta" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
