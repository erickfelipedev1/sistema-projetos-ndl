import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// Recebe uma mensagem escrita pela NLG (Agenciamento/Transporte) na conversa de uma cotação de frete.
// Autenticação: "Authorization: Bearer <NLG_RECEBER_SECRET>". Idempotente por msg_id.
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
  const msg = texto(corpo?.texto, 4000);
  if (!UUID.test(origemId)) return NextResponse.json({ erro: "origem_id inválido" }, { status: 400 });
  if (!UUID.test(msgId)) return NextResponse.json({ erro: "msg_id inválido" }, { status: 400 });
  if (!msg) return NextResponse.json({ erro: "texto é obrigatório" }, { status: 400 });

  const admin = createAdminClient();
  const { error } = await admin.rpc("registrar_msg_entrada_nlg", { p_origem: origemId, p_msg: msgId, p_autor: autor, p_texto: msg });
  if (error) {
    if (error.message?.includes("Cotação não encontrada")) return NextResponse.json({ erro: "cotação não encontrada" }, { status: 404 });
    // corrida: a mesma mensagem chegou duas vezes ao mesmo tempo
    if (error.code === "23505") return NextResponse.json({ ok: true });
    return NextResponse.json({ erro: "Não consegui registrar a mensagem" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
