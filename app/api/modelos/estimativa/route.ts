import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// Modelo da planilha de estimativa de custos. O arquivo fica no Storage privado (bucket "anexos", raiz),
// fora do repositório. Só quem está logado baixa; o link assinado vale 60 segundos.
const CAMINHO = "modelo-estimativa-de-custos.xlsx";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ erro: "Não autenticado" }, { status: 401 });

  const admin = createAdminClient();
  const { data, error } = await admin.storage.from("anexos").createSignedUrl(CAMINHO, 60, { download: "Modelo - Estimativa de custos.xlsx" });
  if (error || !data?.signedUrl) return NextResponse.json({ erro: "O modelo ainda não foi publicado" }, { status: 404 });
  return NextResponse.redirect(data.signedUrl);
}
