"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function salvarAcessos(fd: FormData) {
  const supabase = await createClient();
  const id = String(fd.get("id") ?? "");
  if (!id) throw new Error("Pessoa inválida");
  // a função no banco confere se quem chama é administrador
  const { error } = await supabase.rpc("definir_acessos", {
    p_id: id,
    p_handover: fd.get("acesso_handover") === "on",
    p_pre: fd.get("acesso_pre_embarque") === "on",
    p_lider: fd.get("lider") === "on",
  });
  if (error) throw new Error(error.message);
  revalidatePath("/configuracoes");
}
