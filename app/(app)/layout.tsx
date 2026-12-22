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
  const [{ data: perfil }, { count: ativos }, { data: etapasAtuais }] = await Promise.all([
    supabase.from("profiles").select("nome,cargo,trocar_senha,tipo,admin,acesso_handover").eq("id", user.id).maybeSingle(),
    supabase.from("processos").select("id", { count: "exact", head: true }).eq("status", "ativo"),
    // uma leitura só da view (ela é pesada): serve à contagem de "Distribuição"
    supabase.from("v_etapas_atuais").select("nome,responsaveis,atrasada"),
  ]);
  const atuais = (etapasAtuais ?? []) as { nome: string; responsaveis: string[]; atrasada: boolean }[];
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

  return (
    <div className="flex min-h-screen">
      <Suspense fallback={<aside className="w-16 shrink-0 bg-[#10304f] lg:w-[228px]" />}>
        <Sidebar
          nome={nomeExibicao(perfil?.nome ?? user?.email)}
          cargo={perfil?.cargo ?? null}
          contagens={{ ativos: ativos ?? 0, sourcing: aguardandoSourcing }}
          acessos={{ ordens: !!(perfil?.admin || perfil?.acesso_handover) }}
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
