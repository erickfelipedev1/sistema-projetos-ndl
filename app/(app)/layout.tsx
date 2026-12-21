import { Suspense } from "react";
import { redirect } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import Topbar from "@/components/Topbar";
import { createClient } from "@/lib/supabase/server";
import { sair } from "@/app/actions";
import { nomeExibicao } from "@/lib/format";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  // sessão lida do cookie local — já validada pelo middleware nesta mesma requisição,
  // então não precisa de outra ida ao servidor de auth (getUser() faria essa ida de novo)
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) redirect("/login");
  const [{ data: perfil }, { count: ativos }, { data: etapasAtuais }, { data: conversas }, { count: demandas }] = await Promise.all([
    supabase.from("profiles").select("nome,cargo,trocar_senha,tipo,admin,acesso_handover,lider").eq("id", user.id).maybeSingle(),
    supabase.from("processos").select("id", { count: "exact", head: true }).eq("status", "ativo"),
    // uma leitura só da view (ela é pesada): serve às contagens "minhas" e "sourcing"
    supabase.from("v_etapas_atuais").select("nome,responsaveis,atrasada"),
    supabase.rpc("chat_conversas"),
    supabase.from("mensagens").select("id", { count: "exact", head: true }).eq("demanda_para", user.id).eq("demanda_status", "aberta"),
  ]);
  const atuais = (etapasAtuais ?? []) as { nome: string; responsaveis: string[]; atrasada: boolean }[];
  const minhas = atuais.filter((e) => e.responsaveis.includes(user.id));
  const aguardandoSourcing = atuais.filter((e) => e.nome === "Distribuição" || (e.nome === "Sourcing" && e.responsaveis.length !== 1)).length;
  if (perfil?.trocar_senha) redirect("/trocar-senha");
  if (perfil?.tipo === "cliente") redirect("/portal");
  // só entra quem é da equipe; sem perfil (ou se a leitura falhar), não mostra nada do sistema
  if (perfil?.tipo !== "equipe") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas p-4">
        <div className="card max-w-sm p-6 text-center">
          <h1 className="text-lg font-semibold">Acesso não liberado</h1>
          <p className="mt-1 text-[13px] text-muted">Não encontramos seu perfil. Recarregue a página e, se continuar, fale com um administrador.</p>
        </div>
      </main>
    );
  }
  const naoLidas = ((conversas ?? []) as { nao_lidas: number }[]).reduce((s, c) => s + (c.nao_lidas ?? 0), 0);

  return (
    <div className="flex min-h-screen">
      <Suspense fallback={<aside className="w-16 shrink-0 bg-[#10304f] lg:w-[228px]" />}>
        <Sidebar
          nome={nomeExibicao(perfil?.nome ?? user?.email)}
          cargo={perfil?.cargo ?? null}
          contagens={{ ativos: ativos ?? 0, minhas: minhas.length, atrasadasMinhas: minhas.filter((m) => m.atrasada).length, chat: naoLidas, demandas: demandas ?? 0, sourcing: aguardandoSourcing }}
          acessos={{ ordens: !!(perfil?.admin || perfil?.acesso_handover), lideranca: !!perfil?.lider }}
          sair={sair}
        />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="flex-1 px-5 py-5 xl:px-7">{children}</main>
      </div>
    </div>
  );
}
