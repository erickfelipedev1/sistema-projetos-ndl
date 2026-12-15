"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { emailDoLogin } from "@/lib/login";
import Image from "next/image";

export default function LoginPage() {
  const router = useRouter();
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  async function entrar(login: string, pass: string) {
    const { error } = await createClient().auth.signInWithPassword({ email: emailDoLogin(login), password: pass });
    if (error) return false;
    router.push("/");
    router.refresh();
    return true;
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setCarregando(true);
    try {
      if (!(await entrar(usuario, senha))) setErro("Usuário ou senha inválidos");
    } catch (e) {
      setErro("Não foi possível concluir. Tente de novo em instantes.");
      console.error(e);
    } finally {
      setCarregando(false);
    }
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-[1fr_minmax(420px,520px)]">
      <section className="hidden flex-col justify-between bg-[#10304f] p-10 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <Image src="/marca-route-branco.svg" alt="Route" width={1770} height={545} unoptimized priority className="h-16 w-auto" />
        </div>
        <div className="max-w-md">
          <h1 className="text-[28px] leading-tight font-semibold">Central de operações dos processos de importação.</h1>
          <p className="mt-3 text-sm text-white/65">Da apresentação ao cliente até a mercadoria chegar: prazos, responsáveis, checklists e gargalos em um só lugar.</p>
          <ol className="mt-8 grid grid-cols-6 gap-1.5" aria-hidden>
            {["CS", "Projetos", "Agenc.", "CX", "Viagem", "Chegou"].map((t, i) => (
              <li key={t} className="text-center">
                <span className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold ${i < 3 ? "border-white bg-white text-[#10304f]" : i === 3 ? "border-white text-white" : "border-white/30 text-white/50"}`}>{i + 1}</span>
                <span className="mt-1.5 block text-[10.5px] text-white/60">{t}</span>
              </li>
            ))}
          </ol>
        </div>
        <p className="text-xs text-white/40">Grupo Now</p>
      </section>

      <section className="flex items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-sm">
          <Image src="/marca-route.svg" alt="Route" width={1770} height={545} unoptimized priority className="mx-auto mb-8 h-14 w-auto lg:hidden" />
            <form onSubmit={enviar} className="card space-y-4 p-6">
              <div>
                <h2 className="text-lg font-semibold">Entrar</h2>
                <p className="text-[13px] text-muted">Use o usuário e a senha que você recebeu.</p>
              </div>
                  <div><label className="label" htmlFor="u">Usuário</label><input id="u" className="input h-10" value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="Ex.: larissa" autoCapitalize="none" autoComplete="username" required /></div>
                  <div><label className="label" htmlFor="s">Senha</label><input id="s" className="input h-10" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" required /></div>
              {erro && <p className="rounded-md bg-bad-soft px-3 py-2 text-[13px] text-bad-ink">{erro}</p>}
              <button className="btn-primary h-10 w-full" disabled={carregando}>{carregando ? "Aguarde…" : "Entrar"}</button>
              <p className="text-center text-[12px] text-muted">Ainda não tem acesso? Peça a um administrador.</p>
            </form>
        </div>
      </section>
    </main>
  );
}
