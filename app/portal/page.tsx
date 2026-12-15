import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { sair } from "@/app/actions";
import type { PortalDados } from "@/lib/types";
import PortalView from "@/components/portal/PortalView";

export const dynamic = "force-dynamic";

export default async function Portal() {
  const supabase = await createClient();
  // sessão lida do cookie local — o middleware já validou nesta mesma requisição
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) redirect("/login");
  const [{ data: perfil }, { data }] = await Promise.all([
    supabase.from("profiles").select("nome,tipo,trocar_senha").eq("id", user.id).maybeSingle(),
    supabase.rpc("portal_processos"),
  ]);
  if (perfil?.trocar_senha) redirect("/trocar-senha");
  if (perfil?.tipo !== "cliente") redirect("/clientes");

  return <PortalView dados={data as PortalDados} modo="cliente" sair={sair} nomeUsuario={perfil?.nome} />;
}
