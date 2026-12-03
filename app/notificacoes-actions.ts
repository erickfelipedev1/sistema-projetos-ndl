"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function marcarNotificacaoLida(id: number) {
  const supabase = await createClient();
  await supabase.from("notificacoes").update({ lida_em: new Date().toISOString() }).eq("id", id).is("lida_em", null);
  revalidatePath("/", "layout");
}

export async function marcarTodasLidas() {
  const supabase = await createClient();
  await supabase.from("notificacoes").update({ lida_em: new Date().toISOString() }).is("lida_em", null);
  revalidatePath("/", "layout");
}
