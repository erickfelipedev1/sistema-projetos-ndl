import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CalendarClock, ChevronRight, CircleCheck, Download, RotateCcw, XCircle, Pencil, RefreshCcw, Trash2 } from "lucide-react";
import { base, duracaoUteis } from "@/lib/dados";
import type { Anexo, ChecklistItem, ClienteRadar, Evento, Processo, ProcessoEtapa, ProcessoFornecedor, Segmento, CotacaoNLG } from "@/lib/types";
import { RADAR_STATUS, radarResumo } from "@/lib/radar";
import FornecedoresProcesso from "@/components/processos/FornecedoresProcesso";
import PedidoFrete from "@/components/processos/PedidoFrete";
import CotacaoStatus from "@/components/processos/CotacaoStatus";
import { PASTAS, pastaDe } from "@/lib/pastas";
import { dataBR, dataHoraBR, nomeExibicao, nomesResponsaveis, GERENCIAMENTO_LABEL, MOTIVOS_ENCERRAMENTO, RESULTADO_LABEL } from "@/lib/format";
import { normaliza } from "@/lib/login";
import { addDiasUteis, diasUteisEntre, paraDataBR } from "@/lib/diasUteis";
import { du, limparPasso, nomeCurto, prazoTexto, statusPrazo } from "@/lib/status";
import Tabs from "@/components/ui/Tabs";
import StatusBadge from "@/components/ui/StatusBadge";
import { Responsavel } from "@/components/ui/Avatar";
import Modal, { Drawer } from "@/components/ui/Modal";
import Menu from "@/components/ui/Menu";
import SubmitButton from "@/components/ui/SubmitButton";
import EmptyState from "@/components/ui/EmptyState";
import ActivityTimeline from "@/components/ui/ActivityTimeline";
import ComentarForm from "@/components/processos/ComentarForm";
import ListaComentarios, { type ComentarioView } from "@/components/processos/ListaComentarios";
import ProcessTimeline, { estadoDe } from "@/components/processos/ProcessTimeline";
import { PlanoTag } from "@/components/processos/ProcessCard";
import Checklist from "@/components/Checklist";
import CobrancaForm from "@/components/processos/CobrancaForm";
import { Hourglass } from "lucide-react";
import Anexos, { type GrupoAnexos } from "@/components/anexos/Anexos";
import EstimativasCusto from "@/components/processos/EstimativasCusto";
import { podeEditarEtapa, podeMarcarItem, responsaveisDoItem } from "@/lib/permissoes";
import { CircleStop, Lock, Pause, Play, RefreshCcw as Recotar } from "lucide-react";
import {
  alterarPrazo, alterarResponsaveis, definirDonoProjeto, salvarOrdem, avancarProcesso, cancelarProcesso, moverParaLixeira, comentar, definirSituacao, direcionarProjeto, editarProcesso, encerrarSemOrdem, pausarProcesso, recotarProcesso, retornarProcesso, enviarParaNLG, salvarSegmento,
} from "@/app/actions";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // as ações desta página enviam arquivos à NLG (pedido e conversa da cotação de frete)

export default async function DetalheProcesso({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; etapa?: string; erro?: string; pasta?: string }> }) {
  const { id } = await params;
  const { tab: tabParam = "checklist", etapa: etapaParam, erro, pasta: pastaParam } = await searchParams;
  const tab = tabParam === "anexos" ? "documentos" : tabParam === "emails" ? "checklist" : tabParam;   // Anexos virou Documentos; E-mails saiu
  const { supabase, user, perfis, todosPerfis, mapaPerfis, feriados, hoje } = await base();

  // começa junto com o resto (antes esperava as outras consultas terminarem)
  const cotacoesP = supabase.from("cotacoes_nlg").select("*").eq("processo_id", id).order("created_at", { ascending: false }).then((r) => r);
  // o checklist é buscado pelas etapas do processo (antes o banco varria o checklist de todos os processos)
  const etapasP = supabase.from("processo_etapas").select("*").eq("processo_id", id).order("ordem").then((r) => r);
  const checklistP = etapasP.then((r) => supabase.from("processo_checklist").select("*")
    .in("processo_etapa_id", ((r.data ?? []) as { id: string }[]).map((e) => e.id)).order("ordem"));
  const [{ data: proc }, { data: etapasData }, { data: eventosData }, { data: checkData }, { data: anexosData }, { data: clientesData }, { data: modelosResp }, { data: segmentosData }, { data: fornecedoresData }, { data: catalogoData }, { data: radarData }, { data: ordemData }, { data: estimativasData }] = await Promise.all([
    supabase.from("processos").select("*").eq("id", id).maybeSingle(),
    etapasP,
    supabase.from("processo_eventos").select("*").eq("processo_id", id).order("created_at", { ascending: false }),
    checklistP,
    supabase.from("anexos").select("*").eq("processo_id", id).order("created_at", { ascending: false }),
    supabase.from("clientes").select("id,nome").order("nome"),
    supabase.from("checklist_modelo").select("id,responsaveis,responsaveis_label"),
    supabase.from("processo_segmentos").select("*").eq("processo_id", id).order("ordem"),
    supabase.from("processo_fornecedores").select("*").eq("processo_id", id).order("created_at"),
    // o catálogo (milhares de linhas) só é usado na aba Fornecedores
    tabParam === "fornecedores"
      ? supabase.from("fornecedores").select("id,nome,produto").order("nome").limit(2000)
      : Promise.resolve({ data: [] }),
    supabase.from("processos").select("clientes(cliente_radar(*))").eq("id", id).maybeSingle(),
    supabase.from("processo_ordem").select("*").eq("processo_id", id).maybeSingle(),   // RLS: só quem tem acesso ao Handover
    // histórico de estimativas de custo (supabase/060): só a aba Portal do cliente usa
    tabParam === "portal"
      ? supabase.from("processo_estimativas").select("id,versao,valor,observacao,created_at,anexo_id,criado_por,anexos(nome,tamanho)").eq("processo_id", id).is("removida_em", null).order("versao", { ascending: false })
      : Promise.resolve({ data: [] }),
  ]);
  const segmentos = (segmentosData ?? []) as Segmento[];
  const respItens: Record<number, string> = Object.fromEntries(((modelosResp ?? []) as { id: number; responsaveis: string[]; responsaveis_label: string | null }[])
    .map((m) => [m.id, (m.responsaveis ?? []).map((r) => mapaPerfis.get(r)?.nome).filter(Boolean).join(" / ") || m.responsaveis_label || ""])
    .filter(([, v]) => v));
  const eu = perfis.find((pf) => pf.id === user.id);
  const modelosMap = new Map(((modelosResp ?? []) as { id: number; responsaveis: string[]; responsaveis_label: string | null }[]).map((m) => [m.id, m]));
  if (!proc) notFound();

  const p = proc as Processo;
  const etapas = (etapasData ?? []) as ProcessoEtapa[];
  const eventos = (eventosData ?? []) as Evento[];
  const checklist = (checkData ?? []) as ChecklistItem[];
  const atual = etapas.find((e) => e.status === "em_andamento");
  const idxAtual = atual ? etapas.indexOf(atual) : -1;
  const proxima = idxAtual >= 0 ? etapas[idxAtual + 1] : undefined;
  const nomes = Object.fromEntries(todosPerfis.map((pf) => [pf.id, nomeExibicao(pf.nome ?? pf.email)]));
  const pessoasChecklist = perfis.map((pf) => ({ id: pf.id, nome: nomeExibicao(pf.nome ?? pf.email) }));
  const resp = (e: ProcessoEtapa) => nomesResponsaveis(e.responsaveis, e.responsaveis_label, mapaPerfis);

  const diasAtual = atual?.prazo_em ? diasUteisEntre(hoje, atual.prazo_em, feriados) : null;
  const atrasada = !!(atual?.prazo_em && atual.prazo_em < hoje);
  const podeAtual = podeEditarEtapa(eu, atual);
  const podeProc = !!eu?.admin || (p.status !== "concluido" && podeAtual);
  const donoAtual = atual ? (atual.responsaveis.map((r) => mapaPerfis.get(r)?.nome).filter(Boolean).join(" / ") || atual.responsaveis_label || "") : "";
  const aguardandoNLG = !!atual?.aguardando_nlg;
  const aguardando = !!atual?.aguardando_cliente && !aguardandoNLG;
  const baseCobranca = atual?.ultima_cobranca ?? atual?.aguardando_desde ?? null;
  const proximaCobranca = baseCobranca ? new Date(new Date(paraDataBR(baseCobranca) + "T12:00:00").getTime() + 7 * 86400000).toISOString().slice(0, 10) : null;
  const cobrarHoje = aguardando && !!proximaCobranca && proximaCobranca <= hoje;
  const diasEsperando = atual?.aguardando_desde ? diasUteisEntre(paraDataBR(atual.aguardando_desde), hoje, feriados) : 0;
  const espera = { aguardando_nlg: aguardandoNLG, aguardando_cliente: aguardando, cobrar_hoje: cobrarHoje };
  const stAtual = statusPrazo(diasAtual, atrasada, espera);
  const checkAtual = atual ? checklist.filter((c) => c.processo_etapa_id === atual.id) : [];
  const bloqueados: Record<string, string> = {};
  for (const c of checkAtual) {
    const resp = c.responsavel_id ? [c.responsavel_id] : c.modelo_id ? responsaveisDoItem(modelosMap.get(c.modelo_id), perfis) : [];
    if (!podeMarcarItem(eu, resp, atual)) {
      bloqueados[c.id] = resp.length ? `Só ${resp.map((x) => mapaPerfis.get(x)?.nome).filter(Boolean).join(" / ")} pode marcar` : `Só ${atual?.area ?? "a área da etapa"} pode marcar`;
    }
  }
  const pendentes = checkAtual.filter((c) => !c.feito);
  const proximaAcao = atual?.situacao ?? (pendentes[0] ? limparPasso(pendentes[0].titulo) : null);

  // etapa escolhida na linha do tempo (para ver o checklist e os e-mails de qualquer etapa)
  const etapaVista = etapas.find((e) => e.id === etapaParam) ?? atual;
  const verOutra = !!etapaVista && etapaVista.id !== atual?.id;
  const checkVista = etapaVista ? checklist.filter((c) => c.processo_etapa_id === etapaVista.id) : [];
  const bloqueadosVista: Record<string, string> = {};
  if (verOutra && etapaVista) {
    for (const c of checkVista) {
      if (etapaVista.status === "pendente") { bloqueadosVista[c.id] = "Esta etapa ainda não começou"; continue; }
      const resp = c.responsavel_id ? [c.responsavel_id] : c.modelo_id ? responsaveisDoItem(modelosMap.get(c.modelo_id), perfis) : [];
      if (!podeMarcarItem(eu, resp, etapaVista)) {
        bloqueadosVista[c.id] = resp.length ? `Só ${resp.map((x) => mapaPerfis.get(x)?.nome).filter(Boolean).join(" / ")} pode marcar` : `Só ${etapaVista.area} pode marcar`;
      }
    }
  }

  // pastas de comentários: Geral, Simulação (fretes e montagem), Handover e Pré-Embarque (restritas)
  const veHandover = !!(eu?.admin || eu?.acesso_handover);   // aba Ordem (valores)
  // pastas do Handover: também Agenciamento e Desembaraço (supabase/043)
  const vePastasHandover = veHandover || /^(agenciamento|desembaraco)/.test(normaliza(eu?.cargo ?? ""));
  const vePre = !!(eu?.admin || eu?.acesso_pre_embarque);
  const pastasVisiveis = PASTAS.filter((pa) =>
    (pa.grupo !== "Simulação" || p.plano !== "Handover") && (pa.restrita !== "handover" || vePastasHandover) && (pa.restrita !== "pre" || vePre));
  const pasta = pastasVisiveis.find((pa) => pa.chave === (pastaParam || null)) ?? pastasVisiveis[0];
  const todosComentarios = eventos.filter((e) => e.tipo === "comentario" || e.tipo === "solicitacao_frete");
  const comentarios = todosComentarios.filter((e) => (e.topico ?? null) === pasta.chave);
  const contaPasta = (chave: string | null) => todosComentarios.filter((e) => (e.topico ?? null) === chave).length;
  const ordem = ordemData as { fechada_em: string; valor_ci: number | null; valor_total: number | null; valor_gerenciamento: number | null; observacoes: string | null } | null;
  const temOrdem = veHandover && (!!ordem || p.plano === "Handover" || ["Handover", "Pré-Embarque"].includes(atual?.nome ?? ""));
  let nOrdemCliente: number | null = null;
  if (tabParam === "ordem" && ordem) {
    const { data: ordensCli } = await supabase.from("processo_ordem").select("processo_id, fechada_em, processos!inner(cliente_id)")
      .eq("processos.cliente_id", p.cliente_id).neq("processos.status", "cancelado").lte("fechada_em", ordem.fechada_em);
    nOrdemCliente = (ordensCli ?? []).length || 1;
  }
  const iniciaisFrete: Record<string, string> = { cnpj: p.cnpj ?? "", mercadoria: p.produtos ?? "", produto: p.produtos ?? "", cliente: p.cliente };
  const { data: cotacoesData } = await cotacoesP;
  const cotacoesPasta = ((cotacoesData ?? []) as CotacaoNLG[]).filter((c) => pasta.frete && c.tipo === pasta.frete);
  const comCotacao = new Set(((cotacoesData ?? []) as CotacaoNLG[]).map((c) => c.evento_id));
  const pedidosSemCotacao = comentarios.filter((e) => e.tipo === "solicitacao_frete" && !comCotacao.has(e.id)).map((e) => ({ id: e.id, created_at: e.created_at }));
  const pastaHref = (chave: string | null) => `/processos/${id}?tab=comentarios${chave ? `&pasta=${chave}` : ""}`;
  // o PDF da estimativa é gerido pelo histórico de versões (aba Portal do cliente), não pelos grupos de arquivos
  const anexos = ((anexosData ?? []) as Anexo[]).filter((a) => a.categoria !== "estimativa");
  // anexos enviados junto com comentários: links assinados (bucket privado) só quando a aba está aberta
  const urlsAnexos = new Map<string, string>();
  if (tab === "comentarios") {
    const doComentario = anexos.filter((a) => a.evento_id);
    if (doComentario.length) {
      const { data: urls } = await supabase.storage.from("anexos").createSignedUrls(doComentario.map((a) => a.caminho), 3600);
      for (const u of urls ?? []) if (u.path && u.signedUrl) urlsAnexos.set(u.path, u.signedUrl);
    }
  }
  const nomesPessoas = perfis.map((pf) => nomeExibicao(pf.nome ?? pf.email)).filter(Boolean);
  const pessoasMencao = perfis.filter((pf) => pf.id !== user.id).map((pf) => ({ id: pf.id, nome: nomeExibicao(pf.nome ?? pf.email) })).filter((x) => x.nome);
  // conversa com a NLG: comentários da pasta do frete que não chegaram à NLG (para reenviar)
  const falhaNlg = new Set<number>();
  const enviadoNlg = new Set<number>();
  if (pasta.frete && comentarios.length) {
    const { data: msgs } = await supabase.from("cotacao_msgs_nlg").select("evento_id,status").eq("sentido", "saida").in("evento_id", comentarios.map((c) => c.id));
    for (const m of (msgs ?? []) as { evento_id: number; status: string }[]) (m.status === "erro" ? falhaNlg : enviadoNlg).add(m.evento_id);
    // comentário meu, de texto, que nem chegou a ser enviado (aba fechada durante o upload dos arquivos): também pode reenviar
    if (cotacoesPasta.some((c) => c.status === "enviada" || c.status === "respondida")) {
      const comRegistro = new Set((msgs ?? []).map((m) => (m as { evento_id: number }).evento_id));
      for (const c of comentarios) if (c.tipo === "comentario" && !c.dados && c.autor === user.id && !comRegistro.has(c.id)) falhaNlg.add(c.id);
    }
  }
  const comentariosView: ComentarioView[] = comentarios.map((c) => {
    const dadosEv = (c.dados ?? null) as { formulario?: string; autor_nome?: string; respondido_por?: string } | null;
    const daNlg = dadosEv?.formulario === "mensagem_nlg" || dadosEv?.formulario === "resposta_nlg";
    return {
    id: c.id, texto: c.texto, created_at: c.created_at, pedido: c.tipo === "solicitacao_frete",
    nlg: daNlg,
    falhaNlg: falhaNlg.has(c.id),
    enviadoNlg: enviadoNlg.has(c.id),
    autor: daNlg ? (dadosEv?.autor_nome ?? dadosEv?.respondido_por ?? "NLG")
      : c.autor ? nomeExibicao(mapaPerfis.get(c.autor)?.nome ?? mapaPerfis.get(c.autor)?.email) || null : null,
    anexos: anexos.filter((a) => a.evento_id === c.id).map((a) => ({ id: a.id, nome: a.nome, tamanho: a.tamanho, tipo_mime: a.tipo_mime, url: urlsAnexos.get(a.caminho) ?? null })),
    };
  });
  const anexosAtual = atual ? anexos.filter((a) => a.processo_etapa_id === atual.id) : [];
  const anexosSolicitacao = anexos.filter((a) => a.categoria === "solicitacao");
  // a aba Documentos saiu (arquivos vão nos comentários): só aparece se o processo tiver arquivos antigos soltos
  const anexosAntigos = anexos.filter((a) => !a.evento_id && !a.processo_fornecedor_id && a.categoria !== "solicitacao" && a.categoria !== "radar" && a.categoria !== "planilha_simulacao");
  const anexosPlanilha = anexos.filter((a) => a.categoria === "planilha_simulacao");
  const inicioProj = p.data_inicio ?? paraDataBR(p.created_at);
  // prazo do projeto = até o fim da Simulação (o Handover depende de o cliente fechar a ordem);
  // depois dela, vale o prazo da etapa atual
  const simEtapa = etapas.find((e) => e.nome === "Simulação");
  const noProjeto = !!atual && !!simEtapa && atual.ordem <= simEtapa.ordem;
  // esperando a NLG ou o cliente: o prazo está parado, não há data para mostrar
  const prazoPausado = !!atual && p.status === "ativo" && !atual.prazo_em && (!!atual.aguardando_nlg || !!atual.aguardando_cliente);
  // na Distribuição o prazo ainda não corre: começa quando o projeto é direcionado (supabase/051)
  const naDistribuicao = p.status === "ativo" && atual?.nome === "Distribuição" && !atual.prazo_em;
  const limiteProj = !atual || p.status !== "ativo" || prazoPausado || naDistribuicao ? null : !noProjeto ? atual.prazo_em
    : addDiasUteis(atual.prazo_em && atual.prazo_em > hoje ? atual.prazo_em : hoje,
        etapas.filter((e) => e.ordem > atual.ordem && e.ordem <= simEtapa!.ordem && e.status === "pendente").reduce((s, e) => s + (e.prazo_dias_uteis ?? 0), 0), feriados);
  const limiteAtrasado = !!limiteProj && limiteProj < hoje;
  // Handover: sem prazo e sem aba Segmentos (o CX já recebe a negociação fechada)
  const hoEtapa = etapas.find((e) => e.nome === "Handover");
  const semSegmentos = p.plano === "Handover" || (!!atual && !!hoEtapa && atual.ordem >= hoEtapa.ordem);
  const fornecedoresProc = (fornecedoresData ?? []) as ProcessoFornecedor[];
  type ComRadar = { cliente_radar: ClienteRadar | ClienteRadar[] | null };
  const cliRel = (radarData as { clientes: ComRadar | ComRadar[] | null } | null)?.clientes;
  const radarRel = (Array.isArray(cliRel) ? cliRel[0] : cliRel)?.cliente_radar;
  const radar = Array.isArray(radarRel) ? radarRel[0] ?? null : radarRel ?? null;
  const nomeFornecedor = new Map(fornecedoresProc.map((f) => [f.id, f.fabrica]));
  // pasta em que o arquivo aparece no portal (mesma regra de supabase/055)
  const pastaPortal = (a: { processo_etapa_id?: string | null; processo_fornecedor_id?: string | null }) => {
    const e = a.processo_etapa_id ? etapas.find((x) => x.id === a.processo_etapa_id) : a.processo_fornecedor_id ? etapas.find((x) => x.nome === "Sourcing") : null;
    return e ? nomeCurto(e.nome) : "Outros";
  };
  const gruposAnexos: GrupoAnexos[] = [
    { chave: "portal", titulo: "No portal do cliente", destaque: true, compartilhar: true,
      sub: "O cliente vê e baixa estes arquivos no portal, em pastas por etapa (ex.: Sourcing, estimativa de custos na Simulação). Só PDF. Escolha a pasta e anexe: já vai liberado.",
      vazio: "Nada liberado ainda. Anexe aqui ou use o olho em qualquer PDF abaixo ou na aba Fornecedores.",
      anexos: anexos.filter((a) => a.visivel_cliente).map((a) => ({ ...a, nome: `${pastaPortal(a)} · ${a.nome}` })),
      destino: { processo_id: p.id, visivel_cliente: true },
      pastas: etapas.map((e) => ({ id: e.id, nome: nomeCurto(e.nome) })), pastaPadrao: atual?.id ?? null },
    ...(atual ? [{ chave: atual.id, titulo: `${atual.ordem}. ${nomeCurto(atual.nome)}`, sub: "Etapa atual · interno", compartilhar: true,
      anexos: anexosAtual, destino: { processo_id: p.id, processo_etapa_id: atual.id } }] : []),
    { chave: "geral", titulo: "Arquivos do cliente / gerais", sub: "Documentos do processo que não são de uma etapa específica · interno", compartilhar: true,
      anexos: anexos.filter((a) => !a.processo_etapa_id && !a.processo_fornecedor_id), destino: { processo_id: p.id } },
    ...(anexos.some((a) => a.processo_fornecedor_id) ? [{ chave: "fornecedores", titulo: "Dos fornecedores", sub: "Anexados na aba Fornecedores · interno", compartilhar: true,
      anexos: anexos.filter((a) => a.processo_fornecedor_id).map((a) => ({ ...a, nome: `${nomeFornecedor.get(a.processo_fornecedor_id!) ?? ""} · ${a.nome}` })) }] : []),
    ...etapas.filter((e) => e.id !== atual?.id && (e.status !== "pendente" || anexos.some((a) => a.processo_etapa_id === e.id))).map((e) => ({
      chave: e.id, titulo: `${e.ordem}. ${nomeCurto(e.nome)}`, sub: e.status === "concluida" ? "Concluída · interno" : "Interno", compartilhar: true,
      anexos: anexos.filter((a) => a.processo_etapa_id === e.id), destino: { processo_id: p.id, processo_etapa_id: e.id },
    })),
  ];

  const tabHref = (t: string) => `/processos/${id}?tab=${t}`;
  const tabHrefEtapa = (t: string) => `/processos/${id}?tab=${t}${etapaParam ? `&etapa=${etapaParam}` : ""}`;
  const statusProcesso = p.status === "concluido" ? { tipo: "concluido" as const, texto: "Concluído" }
    : p.status === "pausado" ? { tipo: "sem_prazo" as const, texto: "Pausado" }
    : p.status === "cancelado" ? { tipo: "cancelado" as const, texto: "Cancelado" }
    : { tipo: stAtual, texto: atrasada ? "Em atraso" : "Em andamento" };

  return (
    <div className="space-y-4">
      {erro && <p role="alert" className="rounded-md border border-bad/40 bg-bad-soft px-3 py-2 text-[13px] text-bad-ink">{erro}</p>}
      {/* breadcrumb + cabeçalho */}
      <div>
        <nav className="mb-2 flex items-center gap-1 text-xs text-muted" aria-label="Trilha">
          <Link href="/processos" className="hover:text-ink">Processos</Link><ChevronRight size={12} /><Link href={`/clientes/${p.cliente_id}`} className="hover:text-ink">{p.cliente}</Link><ChevronRight size={12} /><span className="text-ink">{p.codigo}</span>
        </nav>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight"><Link href={`/clientes/${p.cliente_id}`} className="hover:text-primary-2">{p.cliente}</Link></h1>
              <span className="text-xs text-subtle">{p.codigo}</span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <PlanoTag plano={p.plano} />
              {p.certificacao && <span className="chip border border-line bg-surface text-muted">Com certificação</span>}
              {p.gerenciamento && <span className="chip border border-line bg-surface text-muted">{GERENCIAMENTO_LABEL[p.gerenciamento]}</span>}
              {!p.gerenciamento && p.status === "ativo" && <span className="chip bg-warn-soft text-warn-ink">Tipo de ordem não definido</span>}
              {(p.recotacoes ?? 0) > 0 && (
                <span className="chip bg-primary-soft text-primary" title="Data em que o processo voltou para o Sourcing">
                  <Recotar size={11} /> Recotação {p.recotacoes} · {dataBR(p.ultima_recotacao_em)}
                </span>
              )}
              {p.status === "concluido" && p.resultado && <span className="chip bg-warn-soft text-warn-ink" title={p.motivo_encerramento ?? undefined}>Encerrado sem ordem · {RESULTADO_LABEL[p.resultado]}{p.motivo_encerramento ? ` · ${p.motivo_encerramento}` : ""}</span>}
              {p.enviado_nlg_em && <span className="chip bg-ok-soft text-ok-ink" title="Este processo seguiu para o sistema da NLG">Enviado para a NLG em {dataBR(p.enviado_nlg_em)}{p.enviado_nlg_codigo ? ` · ${p.enviado_nlg_codigo}` : ""}</span>}
              {p.contato && <span className="text-xs text-muted">· Contato: {p.contato}</span>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {(p.status === "concluido" ? !!eu?.admin : !!atual && idxAtual > 0 && podeAtual) && (
              <Modal rotulo={<><RotateCcw size={14} /> Voltar etapa</>} titulo="Voltar uma etapa" descricao="A etapa atual volta a ficar pendente e a anterior é reaberta.">
                <form action={retornarProcesso} className="space-y-3">
                  <input type="hidden" name="processo_id" value={p.id} />
                  <div><label className="label">Motivo</label><input name="motivo" className="input" placeholder="Ex.: avancei por engano" /></div>
                  <div className="flex justify-end"><SubmitButton>Voltar etapa</SubmitButton></div>
                </form>
              </Modal>
            )}
            {p.status === "ativo" && atual?.nome === "Simulação" && p.plano !== "Simulação" && podeAtual && (
              <Modal rotulo={<><Recotar size={14} /> Recotar</>} botaoClasse="btn-primary" titulo="Recotar este processo" descricao="O cliente vai cotar de novo: o processo volta para o Sourcing, com o checklist do Sourcing e da Simulação desmarcado e novo prazo contado a partir de hoje. A data da recotação fica registrada.">
                <form action={recotarProcesso} className="space-y-3">
                  <input type="hidden" name="processo_id" value={p.id} />
                  <div><label className="label">Motivo / o que o cliente pediu</label><input name="motivo" className="input" placeholder="Ex.: nova quantidade, outro fornecedor" /></div>
                  <div className="flex justify-end"><SubmitButton>Recotar e voltar para o Sourcing</SubmitButton></div>
                </form>
              </Modal>
            )}
            {p.status === "concluido" && !p.resultado && !p.enviado_nlg_em && !!eu && (
              <Modal rotulo="Enviar para a NLG" botaoClasse="btn-primary" titulo="Enviar para a NLG" descricao="A NLG abre este processo já no Booking, com cliente, plano e contato. Só envie se este processo vai seguir para importação — o envio não pode ser desfeito por aqui.">
                <form action={enviarParaNLG} className="space-y-3">
                  <input type="hidden" name="processo_id" value={p.id} />
                  <div className="flex justify-end"><SubmitButton pendente="Enviando…">Enviar para a NLG</SubmitButton></div>
                </form>
              </Modal>
            )}
            {p.status === "ativo" && podeProc && (
              <Modal rotulo={<><Pause size={14} /> Pausar</>} titulo="Pausar processo" descricao="O processo sai do kanban e dos prazos até ser retomado. Fica na aba Pausados.">
                <form action={pausarProcesso} className="space-y-3">
                  <input type="hidden" name="processo_id" value={p.id} />
                  <div><label className="label">Motivo</label><input name="motivo" className="input" placeholder="Ex.: cliente pediu para aguardar" /></div>
                  <div className="flex justify-end"><SubmitButton>Pausar processo</SubmitButton></div>
                </form>
              </Modal>
            )}
            {p.status === "pausado" && podeProc && (
              <form action={pausarProcesso}>
                <input type="hidden" name="processo_id" value={p.id} /><input type="hidden" name="retomar" value="1" />
                <SubmitButton className="btn-primary" pendente="Retomando…"><Play size={14} /> Retomar processo</SubmitButton>
              </form>
            )}
            {p.status === "ativo" && podeProc && (
              <Modal rotulo={<><CircleStop size={14} /> Encerrar sem ordem</>} titulo="Encerrar sem ordem" descricao="O projeto termina aqui sem virar ordem e vai para a aba Concluídos com o resultado e o motivo, para o diagnóstico dos projetos. Um administrador pode reabrir depois.">
                <form action={encerrarSemOrdem} className="space-y-3">
                  <input type="hidden" name="processo_id" value={p.id} />
                  <fieldset>
                    <legend className="label">Resultado</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="flex cursor-pointer items-center gap-2 rounded-md border border-line px-3 py-2 text-[13px] has-checked:border-primary has-checked:bg-primary-soft"><input type="radio" name="resultado" value="deu_preco" required /> Deu preço</label>
                      <label className="flex cursor-pointer items-center gap-2 rounded-md border border-line px-3 py-2 text-[13px] has-checked:border-primary has-checked:bg-primary-soft"><input type="radio" name="resultado" value="nao_deu_preco" /> Não deu preço</label>
                    </div>
                  </fieldset>
                  <div>
                    <label className="label" htmlFor="motivo-enc">Motivo</label>
                    <select id="motivo-enc" name="motivo" required defaultValue="" className="input">
                      <option value="" disabled>Escolher…</option>
                      {MOTIVOS_ENCERRAMENTO.map((m) => <option key={m}>{m}</option>)}
                    </select>
                  </div>
                  <div><label className="label" htmlFor="outro-enc">Se for &quot;Outro&quot;, qual?</label><input id="outro-enc" name="outro" className="input" /></div>
                  <div><label className="label" htmlFor="obs-enc">Observação (opcional)</label><textarea id="obs-enc" name="obs" rows={2} className="textarea" /></div>
                  <div className="flex justify-end"><SubmitButton>Encerrar sem ordem</SubmitButton></div>
                </form>
              </Modal>
            )}
            {p.status === "ativo" && podeProc && (
              <Modal rotulo={<><XCircle size={14} /> Cancelar processo</>} botaoClasse="btn-danger" titulo="Cancelar processo" descricao="O processo sai do kanban e vai para a aba Cancelados. Dá para reativar depois.">
                <form action={cancelarProcesso} className="space-y-3">
                  <input type="hidden" name="processo_id" value={p.id} />
                  <div><label className="label">Motivo</label><input name="motivo" className="input" required /></div>
                  <div className="flex justify-end"><SubmitButton className="btn bg-bad text-white hover:bg-bad-ink">Cancelar processo</SubmitButton></div>
                </form>
              </Modal>
            )}
            {podeProc && (
              <Modal rotulo={<><Trash2 size={14} /> Lixeira</>} titulo="Enviar para a lixeira" descricao="Use para testes e processos duplicados. Ele some das telas e do portal do cliente. Nada é apagado: dá para restaurar em Processos > Lixeira.">
                <form action={moverParaLixeira}>
                  <input type="hidden" name="processo_id" value={p.id} />
                  <div className="flex justify-end"><SubmitButton className="btn bg-bad text-white hover:bg-bad-ink">Enviar para a lixeira</SubmitButton></div>
                </form>
              </Modal>
            )}
            <Menu>
              <Link href={tabHref("dados")} className="flex h-8 items-center gap-2 rounded px-2 text-[13px] hover:bg-sunken"><Pencil size={14} /> Editar dados</Link>
              {p.status === "cancelado" && podeProc && (
                <form action={cancelarProcesso}>
                  <input type="hidden" name="processo_id" value={p.id} /><input type="hidden" name="reativar" value="1" />
                  <button className="flex h-8 w-full items-center gap-2 rounded px-2 text-[13px] hover:bg-sunken"><RefreshCcw size={14} /> Reativar processo</button>
                </form>
              )}
              <Link href={tabHref("historico")} className="flex h-8 items-center gap-2 rounded px-2 text-[13px] hover:bg-sunken"><CalendarClock size={14} /> Ver histórico</Link>
            </Menu>
          </div>
        </div>
      </div>

      {p.status === "pausado" && (
        <p className="flex items-center gap-2 rounded-md border border-line bg-sunken px-4 py-2.5 text-[13px] text-muted">
          <Pause size={15} /> Processo <strong className="font-medium text-ink">pausado</strong>: fora do kanban e sem contar prazo. {podeProc ? "Use \"Retomar processo\" para voltar ao fluxo." : ""}
        </p>
      )}

      {/* faixa-resumo */}
      <section className="card grid grid-cols-2 divide-line md:grid-cols-5 md:divide-x">
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium text-muted">Dono do projeto</p>
          <div className="mt-1.5">{p.dono_id ? <Responsavel ids={[p.dono_id]} label={null} mapa={mapaPerfis} tamanho={26} sub="conduz o processo todo" /> : <span className="text-[13px] text-muted">Não definido</span>}</div>
          {podeProc && p.status !== "excluido" && (
            <Modal rotulo={p.dono_id ? "Trocar dono" : "Definir dono"} titulo="Dono do projeto">
              <form action={definirDonoProjeto} className="space-y-3">
                <input type="hidden" name="processo_id" value={p.id} />
                <p className="text-xs text-muted">O dono acompanha o processo do início ao fim. O responsável de cada etapa continua sendo definido na própria etapa.</p>
                <select name="dono" defaultValue={p.dono_id ?? ""} className="input">
                  <option value="">Sem dono</option>
                  {perfis.map((pf) => <option key={pf.id} value={pf.id}>{pf.nome ?? pf.email}</option>)}
                </select>
                <div className="flex justify-end"><SubmitButton>Salvar</SubmitButton></div>
              </form>
            </Modal>
          )}
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium text-muted">Responsável da etapa</p>
          <div className="mt-1.5">{atual ? <Responsavel ids={atual.responsaveis} label={atual.responsaveis_label} mapa={mapaPerfis} tamanho={26} sub={atual.area} /> : <span className="text-muted">—</span>}</div>
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium text-muted">Etapa atual</p>
          {atual ? (
            <>
              <p className="mt-1 text-[13px] font-semibold text-ink">{atual.ordem}. {nomeCurto(atual.nome)}</p>
              <p className="truncate text-xs text-muted" title={proximaAcao ?? undefined}>{atual.situacao ?? (aguardando ? `aguardando cliente${cobrarHoje ? " · cobrar" : ""}` : atrasada ? `${du(Math.abs(diasAtual ?? 0))} acima do prazo` : proximaAcao ? `próximo: ${proximaAcao}` : "em andamento")}</p>
            </>
          ) : <p className="mt-1 text-[13px] text-muted">{p.status === "concluido" ? "Processo finalizado" : "—"}</p>}
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium text-muted">{noProjeto ? "Entregar o projeto até" : p.status === "ativo" && limiteProj ? `Prazo de ${atual ? nomeCurto(atual.nome) : "—"}` : "Início"}</p>
          <p className={`num mt-1 text-[18px] leading-tight font-semibold ${limiteAtrasado ? "text-bad-ink" : "text-ink"}`}>{limiteProj ? dataBR(limiteProj) : prazoPausado ? "pausado" : naDistribuicao ? "a definir" : dataBR(inicioProj)}</p>
          <p className="text-xs text-muted">
            {limiteProj ? `${limiteAtrasado ? `${du(diasUteisEntre(limiteProj, hoje, feriados))} de atraso` : `faltam ${du(diasUteisEntre(hoje, limiteProj, feriados))}`} · início ${dataBR(inicioProj)}` : p.status === "concluido" ? `Finalizado em ${dataBR(p.concluido_em ? paraDataBR(p.concluido_em) : null)}` : prazoPausado ? `aguardando ${atual?.aguardando_nlg ? "a NLG" : "o cliente"} · início ${dataBR(inicioProj)}` : naDistribuicao ? "o prazo começa ao direcionar o projeto" : atual?.nome === "Handover" ? "Handover sem prazo fixo" : ""}
          </p>
          {p.data_entrega && <p className="text-xs text-muted">Entrega combinada: <span className="num text-ink">{dataBR(p.data_entrega)}</span></p>}
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium text-muted">Status</p>
          <div className="mt-1.5"><StatusBadge tipo={statusProcesso.tipo} texto={statusProcesso.texto} /></div>
          <p className="mt-1 text-xs text-muted">Aberto em {dataBR(p.created_at)}</p>
        </div>
      </section>

      {/* timeline */}
      <section className="card px-4 pt-4 pb-3">
        <ProcessTimeline etapas={etapas} hoje={hoje} processoId={p.id} selecionada={etapaVista?.id} responsavel={(e) => {
          const n = e.responsaveis.map((r) => mapaPerfis.get(r)?.nome).filter(Boolean);
          return n.length ? n.join(" / ") : e.responsaveis_label ?? "—";
        }} />
        <p className="mt-1 text-center text-[11px] text-muted">Clique numa etapa para ver o checklist dela.</p>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {/* etapa atual */}
          {p.status === "ativo" && atual && (
            <section className="card">
              <div className="card-header">
                <div className="min-w-0">
                  <p className="eyebrow">Etapa atual · {atual.area}</p>
                  <h2 className="text-[15px] font-semibold text-ink">{atual.nome}</h2>
                </div>
                <StatusBadge tipo={stAtual} texto={naDistribuicao ? "Aguardando direcionar" : prazoTexto(diasAtual, atrasada, espera)} />
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-line px-4 py-3 text-[13px] md:grid-cols-5">
                <div className="min-w-0"><dt className="text-[11px] text-muted">Responsável</dt><dd className="mt-1 min-w-0"><Responsavel ids={atual.responsaveis} label={atual.responsaveis_label} mapa={mapaPerfis} /></dd></div>
                <div><dt className="text-[11px] text-muted">Prazo</dt><dd className="mt-1">{atual.prazo_dias_uteis != null ? du(atual.prazo_dias_uteis) : atual.nome === "Handover" ? "sem prazo fixo" : naDistribuicao ? "começa ao direcionar" : "—"}</dd></div>
                <div><dt className="text-[11px] text-muted">Início</dt><dd className="num mt-1">{dataHoraBR(atual.iniciado_em)}</dd></div>
                <div><dt className="text-[11px] text-muted">Previsão</dt><dd className={`num mt-1 ${atrasada ? "font-medium text-bad-ink" : ""}`}>{aguardandoNLG ? <span className="text-sky-700">pausado · NLG</span> : aguardando ? <span className="text-primary">pausado</span> : dataBR(atual.prazo_em)}</dd></div>
                <div><dt className="text-[11px] text-muted">Checklist</dt><dd className="num mt-1">{checkAtual.length ? `${checkAtual.length - pendentes.length}/${checkAtual.length}` : "—"}</dd></div>
              </dl>

              {aguardandoNLG && (
                <div className="flex flex-wrap items-center gap-3 border-b border-line bg-sky-50 px-4 py-3">
                  <Hourglass size={16} className="text-sky-700" />
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="font-medium text-ink">Aguardando a cotação da NLG · prazo pausado</p>
                    <p className="text-xs text-muted">O pedido de frete está com a NLG. A resposta volta sozinha para a pasta do frete e o prazo volta a correr.</p>
                  </div>
                </div>
              )}

              {aguardando && (
                <div className={`flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 ${cobrarHoje ? "bg-warn-soft/60" : "bg-primary-soft/50"}`}>
                  <Hourglass size={16} className={cobrarHoje ? "text-warn-ink" : "text-primary"} />
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="font-medium text-ink">
                      {pendentes[0] ? limparPasso(pendentes[0].titulo).split(" — ")[0] : "Aguardando o cliente"} · prazo pausado
                    </p>
                    <p className="text-xs text-muted">
                      Desde {atual.aguardando_desde ? dataBR(paraDataBR(atual.aguardando_desde)) : "—"} ({du(diasEsperando)})
                      {" · "}{atual.ultima_cobranca ? `última cobrança ${dataBR(paraDataBR(atual.ultima_cobranca))}` : "ainda não cobrado"}
                      {" · "}<span className={cobrarHoje ? "font-medium text-warn-ink" : ""}>{cobrarHoje ? "cobrar o cliente esta semana" : `próxima cobrança ${dataBR(proximaCobranca)}`}</span>
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-subtle">Quando o cliente responder, marque o item no checklist — a etapa ganha {du(pendentes[0]?.prazo_depois ?? 1)} para terminar.</p>
                  </div>
                  {podeAtual && <CobrancaForm peId={atual.id} />}
                </div>
              )}

              {!podeAtual && (
                <p className="flex items-center gap-2 border-b border-line bg-sunken/60 px-4 py-2.5 text-xs text-muted">
                  <Lock size={13} /> Somente leitura: esta etapa é de <strong className="font-medium text-ink">{atual.area}{donoAtual ? ` (${donoAtual})` : ""}</strong>. Você pode ver, comentar e anexar arquivos.
                </p>
              )}

              {/* situação */}
              {podeAtual ? <form action={definirSituacao} className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                <input type="hidden" name="pe_id" value={atual.id} /><input type="hidden" name="processo_id" value={p.id} />
                <label htmlFor="situacao" className="text-xs font-medium text-muted">Por que está aqui?</label>
                <input id="situacao" name="situacao" defaultValue={atual.situacao ?? ""} className="input h-8 min-w-[220px] flex-1" placeholder="Ex.: aguardando confirmação do fornecedor" />
                <SubmitButton className="btn-ghost">Salvar situação</SubmitButton>
              </form> : atual.situacao ? <p className="border-b border-line px-4 py-2.5 text-[13px]"><span className="text-xs font-medium text-muted">Situação: </span>{atual.situacao}</p> : null}

              {/* ações */}
              <div className="flex flex-wrap items-center gap-2 px-4 py-3">
                {podeAtual && atual.nome === "Distribuição" && (
                  <form action={direcionarProjeto} className="flex w-full flex-wrap items-center gap-2 border-b border-line pb-3">
                    <input type="hidden" name="processo_id" value={p.id} />
                    <input type="hidden" name="voltar" value={`/processos/${p.id}`} />
                    <label htmlFor="conduz" className="text-xs font-medium text-muted">Quem conduz o projeto?</label>
                    <select id="conduz" name="responsavel" required defaultValue="" className="input h-8 w-auto! min-w-[180px]">
                      <option value="" disabled>Escolher…</option>
                      {(perfis.some((pf) => pf.cargo && normaliza(pf.cargo) === "projetos") ? perfis.filter((pf) => pf.cargo && normaliza(pf.cargo) === "projetos") : perfis)
                        .map((pf) => <option key={pf.id} value={pf.id}>{nomeExibicao(pf.nome ?? pf.email)}</option>)}
                    </select>
                    <SubmitButton className="btn-primary h-8 text-xs" pendente="Direcionando…">{p.plano === "Simulação" ? "Direcionar e iniciar a Simulação" : "Direcionar e iniciar o Sourcing"} <ArrowRight size={13} /></SubmitButton>
                    <p className="w-full text-[11px] text-subtle">Sourcing (Premium, Full ou Flex): Gabriella, Giovanna ou Victor. O plano Simulação vai direto para a Alycia, sem passar pela Distribuição.</p>
                  </form>
                )}
                {podeAtual && (<>
                {atual.nome !== "Distribuição" && <Modal rotulo={<><CircleCheck size={15} /> Concluir etapa e avançar</>} botaoClasse="btn-primary" titulo={`Concluir "${nomeCurto(atual.nome)}"`}
                  descricao={proxima ? `A próxima etapa, ${nomeCurto(proxima.nome)}, começa agora com prazo de ${proxima.prazo_dias_uteis != null ? du(proxima.prazo_dias_uteis) : "—"}.` : "O processo será finalizado."}>
                  <form action={avancarProcesso} className="space-y-3">
                    <input type="hidden" name="processo_id" value={p.id} />
                    {pendentes.length > 0 && (
                      <p className="rounded-md bg-warn-soft px-3 py-2 text-xs text-warn-ink">Ainda {pendentes.length === 1 ? "falta 1 item" : `faltam ${pendentes.length} itens`} do checklist desta etapa.</p>
                    )}
                    <div><label className="label">Observação (opcional)</label><textarea name="obs" rows={3} className="textarea" placeholder="Ex.: booking confirmado, nº 12345" /></div>
                    <div className="flex justify-end"><SubmitButton>Concluir e avançar <ArrowRight size={14} /></SubmitButton></div>
                  </form>
                </Modal>}
                {(atual.prazo_editavel || eu?.admin) && <Modal rotulo={<><CalendarClock size={14} /> {atual.prazo_editavel ? "Definir data de chegada" : "Ajustar prazo"}</>} titulo={atual.prazo_editavel ? "Data prevista (ETA)" : "Ajustar prazo da etapa"}>
                  <form action={alterarPrazo} className="space-y-3">
                    <input type="hidden" name="processo_id" value={p.id} /><input type="hidden" name="pe_id" value={atual.id} /><input type="hidden" name="etapa_nome" value={atual.nome} />
                    <div><label className="label">Nova data</label><input type="date" name="prazo_em" defaultValue={atual.prazo_em ?? ""} className="input" /></div>
                    <div className="flex justify-end"><SubmitButton>Salvar prazo</SubmitButton></div>
                  </form>
                </Modal>}
                <Modal rotulo="Trocar responsável" titulo="Responsáveis desta etapa">
                  <form action={alterarResponsaveis} className="space-y-3">
                    <input type="hidden" name="processo_id" value={p.id} /><input type="hidden" name="pe_id" value={atual.id} /><input type="hidden" name="etapa_nome" value={atual.nome} />
                    <div className="max-h-72 divide-y divide-line overflow-y-auto rounded-md border border-line">
                      {perfis.map((pf) => (
                        <label key={pf.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[13px] hover:bg-sunken">
                          <input type="checkbox" name="responsaveis" value={pf.id} defaultChecked={atual.responsaveis.includes(pf.id)} />
                          <span className="flex-1">{pf.nome ?? pf.email}</span>
                          <span className="text-xs text-muted">{pf.cargo}</span>
                        </label>
                      ))}
                    </div>
                    <div className="flex justify-end"><SubmitButton>Salvar responsáveis</SubmitButton></div>
                  </form>
                </Modal>
                </>)}
                <Link href={atual.nome === "Simulação" ? pastaHref("simulacao:frete_int") : atual.nome === "Handover" && vePastasHandover ? pastaHref("handover:documentacao") : atual.nome === "Pré-Embarque" && vePre ? pastaHref("pre:documentos") : tabHref("comentarios")}
                  className="text-xs text-primary-2 hover:underline">
                  {atual.nome === "Simulação" ? "Pedidos de frete, planilha e feedback: pastas da Simulação" : ["Handover", "Pré-Embarque"].includes(atual.nome) ? `Documentos: pastas do ${atual.nome}` : "Arquivos e recados: aba Comentários"}
                </Link>
              </div>
            </section>
          )}

          {/* abas */}
          <section className="card">
            <div className="px-4 pt-1">
              <Tabs ativo={tab} className="border-b-0" itens={[
                { chave: "checklist", rotulo: "Checklist", href: tabHrefEtapa("checklist"), contagem: checkAtual.length ? checkAtual.length - pendentes.length : undefined },
                ...(semSegmentos ? [] : [{ chave: "segmentos", rotulo: "Segmentos", href: tabHref("segmentos"), contagem: segmentos.length || undefined }]),
                { chave: "fornecedores", rotulo: "Fornecedores", href: tabHref("fornecedores"), contagem: fornecedoresProc.length || undefined },
                { chave: "portal", rotulo: "Portal do cliente", href: tabHref("portal"), contagem: anexos.filter((a) => a.visivel_cliente).length || undefined },
                ...(anexosAntigos.length || tab === "documentos" ? [{ chave: "documentos", rotulo: "Arquivos antigos", href: tabHref("documentos"), contagem: anexosAntigos.length || undefined }] : []),
                { chave: "comentarios", rotulo: "Comentários", href: tabHref("comentarios"), contagem: todosComentarios.length || undefined },
                ...(temOrdem ? [{ chave: "ordem", rotulo: "Ordem", href: tabHref("ordem") }] : []),
                { chave: "historico", rotulo: "Histórico", href: tabHref("historico") },
                { chave: "dados", rotulo: "Dados", href: tabHref("dados") },
              ]} />
            </div>
            <div className="border-t border-line p-4">
              {tab === "checklist" && (
                <div className="space-y-4">
                  {etapaVista ? (
                    <div>
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <p className="text-xs font-medium text-muted">{etapaVista.ordem}. {nomeCurto(etapaVista.nome)}</p>
                        {verOutra && (
                          <>
                            <span className="chip bg-sunken text-muted">{etapaVista.status === "concluida" ? "Concluída" : etapaVista.status === "em_andamento" ? "Em andamento" : "Ainda não começou"}</span>
                            <Link prefetch={false} scroll={false} href={tabHref("checklist")} className="text-xs text-primary-2 hover:underline">Voltar para a etapa atual</Link>
                          </>
                        )}
                      </div>
                      {verOutra && etapaVista.status === "pendente" && (
                        <p className="mb-2 rounded-md bg-sunken px-3 py-2 text-xs text-muted">Esta etapa ainda não começou: dá para ver os itens, mas só dá para marcar quando ela estiver em andamento.</p>
                      )}
                      {checkVista.length ? (
                        <Checklist realizado={etapaVista.nome === "Handover"} podePrazo={!!eu?.admin} itens={checkVista} nomes={nomes} responsaveis={respItens} bloqueados={verOutra ? bloqueadosVista : bloqueados} pessoas={pessoasChecklist} processoEtapaId={etapaVista.id}
                          editavel={!(verOutra && etapaVista.status === "pendente")} />
                      ) : <EmptyState compacto titulo="Esta etapa não tem checklist" texto="Itens podem ser configurados em Configurações › Checklists." />}
                    </div>
                  ) : <EmptyState compacto titulo="Esta etapa não tem checklist" texto="Itens podem ser configurados em Configurações › Checklists." />}
                  {!p.gerenciamento && p.status === "ativo" && (
                    <p className="rounded-md bg-warn-soft px-3 py-2 text-xs text-warn-ink">
                      Defina o tipo de ordem (gerenciamento próprio ou terceirizado) na aba <Link href={tabHref("dados")} className="font-medium underline">Dados</Link> para liberar o checklist das etapas pós-fechamento.
                    </p>
                  )}
                  <details className="rounded-md border border-line">
                    <summary className="flex cursor-pointer items-center justify-between px-3 py-2 text-[13px] font-medium">Checklist das outras etapas <ChevronRight size={14} className="text-subtle" /></summary>
                    <div className="divide-y divide-line border-t border-line">
                      {etapas.filter((e) => e.id !== atual?.id).map((e) => {
                        const c = checklist.filter((x) => x.processo_etapa_id === e.id);
                        if (!c.length) return null;
                        const f = c.filter((x) => x.feito).length;
                        return (
                          <div key={e.id} className="px-3 py-2">
                            <p className="flex items-center justify-between text-[12.5px]"><span className="font-medium text-ink">{e.ordem}. {nomeCurto(e.nome)}</span><span className="num text-muted">{f}/{c.length}</span></p>
                            <ul className="mt-1 space-y-0.5">
                              {c.map((x) => <li key={x.id} className={`text-xs ${x.feito ? "text-ok-ink" : "text-muted"}`}>{x.feito ? "✓" : "○"} {limparPasso(x.titulo)}{e.nome === "Handover" && x.feito && x.feito_em ? <span className="num text-subtle"> · {dataBR(paraDataBR(x.feito_em))}</span> : null}</li>)}
                            </ul>
                          </div>
                        );
                      })}
                    </div>
                  </details>
                </div>
              )}

              {tab === "segmentos" && (
                <div className="space-y-3">
                  <Anexos autores={nomes} grupos={[{
                    chave: "solicitacao", titulo: "Solicitação de sourcing do cliente", destaque: true,
                    sub: "Documento preenchido pelo cliente: descrição completa dos itens, valor-alvo, quantidade e links de referência.",
                    vazio: "Nenhum documento ainda. Arraste aqui ou clique para anexar.",
                    anexos: anexosSolicitacao, destino: { processo_id: p.id, categoria: "solicitacao" },
                  }]} />
                  <p className="text-xs text-muted">
                    Segmentos do sourcing{p.plano ? ` (${p.plano}: ${p.plano === "Premium" ? "6 segmentos e 12 fornecedores, 2 por segmento" : p.plano === "Full" ? "1 segmento e 3 fornecedores" : "1 segmento e 2 fornecedores"})` : ""}.
                    Dê um nome a cada segmento e liste os fornecedores escolhidos, um por linha.
                  </p>
                  {p.plano === "Simulação" ? (
                    <EmptyState compacto titulo="Processo de simulação" texto="No plano Simulação não há sourcing: o cliente já tem o fornecedor, então não há segmentos." />
                  ) : !p.plano ? (
                    <EmptyState compacto titulo="Defina o plano do processo" texto="Os segmentos aparecem assim que o plano (Flex, Full ou Premium) for escolhido na aba Dados." />
                  ) : segmentos.length ? (
                    <div className="grid gap-3 lg:grid-cols-2">
                      {segmentos.map((s) => {
                        const feitos = (s.fornecedores ?? "").split("\n").map((l) => l.trim()).filter(Boolean).length;
                        return (
                          <form key={s.id} action={salvarSegmento} className="card space-y-2 p-3">
                            <input type="hidden" name="id" value={s.id} /><input type="hidden" name="processo_id" value={p.id} />
                            <div className="flex items-center gap-2">
                              <input name="nome" defaultValue={s.nome} disabled={!podeProc} className="input h-8 font-medium" aria-label="Nome do segmento" />
                              <span className={`chip shrink-0 ${feitos >= s.meta_fornecedores ? "bg-ok-soft text-ok-ink" : "bg-sunken text-muted"}`}>{feitos}/{s.meta_fornecedores} fornecedor{s.meta_fornecedores > 1 ? "es" : ""}</span>
                            </div>
                            <textarea name="fornecedores" defaultValue={s.fornecedores ?? ""} disabled={!podeProc} rows={Math.max(2, s.meta_fornecedores)} className="textarea" placeholder="Um fornecedor por linha" />
                            {podeProc && <div className="flex justify-end"><SubmitButton className="btn-ghost h-7 text-xs">Salvar segmento</SubmitButton></div>}
                          </form>
                        );
                      })}
                    </div>
                  ) : <EmptyState compacto titulo="Nenhum segmento ainda" texto="Eles são criados quando o processo tem plano." />}
                </div>
              )}

              {tab === "fornecedores" && (
                <FornecedoresProcesso processoId={p.id} fornecedores={fornecedoresProc} anexos={anexos} autores={nomes}
                  catalogo={(catalogoData ?? []) as { id: string; nome: string; produto: string | null }[]} />
              )}

              {tab === "portal" && (
                <div className="space-y-3">
                  <p className="text-xs text-muted">
                    Documentos que o cliente vê e baixa no portal, em pastas por etapa. Escolha a pasta, clique em Anexar (ou arraste o arquivo) — só PDF.
                    Para conferir, use <Link href={`/clientes/${p.cliente_id}/portal`} className="font-medium text-primary-2 hover:underline">Ver como o cliente</Link>.
                  </p>
                  <EstimativasCusto processoId={p.id} etapaId={etapas.find((e) => e.nome === "Simulação")?.id ?? null} podeEditar={podeProc}
                    versoes={((estimativasData ?? []) as unknown as { id: number; versao: number; valor: number | null; observacao: string | null; created_at: string; anexo_id: string | null; criado_por: string | null;
                      anexos: { nome: string; tamanho: number | null } | { nome: string; tamanho: number | null }[] | null }[]).map((v) => {
                      const arq = Array.isArray(v.anexos) ? v.anexos[0] : v.anexos;
                      return { id: v.id, versao: v.versao, valor: v.valor, observacao: v.observacao, created_at: v.created_at, anexo_id: v.anexo_id,
                        arquivo: arq?.nome ?? null, tamanho: arq?.tamanho ?? null, autor: v.criado_por ? nomes[v.criado_por] ?? null : null };
                    })} />
                  <Anexos grupos={gruposAnexos.filter((g) => g.chave === "portal")} autores={nomes} />
                </div>
              )}

              {tab === "documentos" && (
                <div className="space-y-3">
                  <p className="text-xs text-muted">Arquivos enviados antes da mudança para os Comentários. O primeiro bloco é o que o cliente vê no portal; o olho libera ou tira um arquivo do portal.</p>
                  <Anexos grupos={gruposAnexos} autores={nomes} />
                </div>
              )}

              {tab === "comentarios" && (
                <div className="grid gap-4 lg:grid-cols-[200px_minmax(0,1fr)]">
                  <nav aria-label="Pastas" className="space-y-3">
                    {(["Geral", "Simulação", "Handover", "Pré-Embarque"] as const).map((g) => {
                      const doGrupo = pastasVisiveis.filter((pa) => pa.grupo === g);
                      if (!doGrupo.length) return null;
                      return (
                        <div key={g}>
                          {g !== "Geral" && <p className="eyebrow mb-1 flex items-center gap-1">{g}{doGrupo[0].restrita && <Lock size={10} />}</p>}
                          <ul className="space-y-0.5">
                            {doGrupo.map((pa) => {
                              const n = contaPasta(pa.chave);
                              const on = pa.chave === pasta.chave;
                              return (
                                <li key={pa.chave ?? "geral"}>
                                  <Link prefetch={false} scroll={false} href={pastaHref(pa.chave)} aria-current={on ? "page" : undefined}
                                    className={`flex h-8 items-center justify-between rounded-md px-2.5 text-[13px] ${on ? "bg-primary-soft font-medium text-primary" : "text-ink hover:bg-sunken"}`}>
                                    {pa.rotulo}{n > 0 && <span className="num text-[11px] text-muted">{n}</span>}
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      );
                    })}
                  </nav>
                  <div className="min-w-0 space-y-4">
                    <div>
                      <p className="text-[13px] font-semibold text-ink">{pasta.grupo !== "Geral" ? `${pasta.grupo} · ` : ""}{pasta.rotulo}</p>
                      <p className="text-xs text-muted">{pasta.dica}{pasta.restrita ? (pasta.restrita === "handover" ? " Só quem tem acesso ao Handover, o Agenciamento e o Desembaraço veem esta pasta." : " Só quem tem acesso ao Pré-Embarque vê esta pasta.") : ""}</p>
                    </div>
                    {pasta.chave === "simulacao:montagem" && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-sunken/50 px-4 py-3">
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-ink">Modelo da planilha de estimativa de custos</p>
                          <p className="text-xs text-muted">Planilha-base (importação) para montar a simulação. Baixe, preencha só os campos em laranja claro e anexe abaixo.</p>
                        </div>
                        <a href="/api/modelos/estimativa" className="btn-ghost shrink-0"><Download size={14} /> Baixar modelo</a>
                      </div>
                    )}
                    {pasta.chave === "simulacao:montagem" && (
                      <Anexos autores={nomes} grupos={[{
                        chave: "planilha", titulo: "Planilha da simulação", destaque: true,
                        sub: "A planilha de custos da Alycia. Ao anexar, o CS recebe o aviso no sino para apresentar ao cliente.",
                        vazio: "Nenhuma planilha ainda. Arraste aqui ou clique para anexar.",
                        anexos: anexosPlanilha, destino: { processo_id: p.id, processo_etapa_id: simEtapa?.id ?? null, categoria: "planilha_simulacao" },
                      }]} />
                    )}
                    {(cotacoesPasta.length > 0 || (!!pasta.frete && pedidosSemCotacao.length > 0)) && <CotacaoStatus cotacoes={cotacoesPasta} pendentes={pasta.frete ? pedidosSemCotacao : []} hoje={hoje} />}
                    {pasta.frete && pasta.chave && <PedidoFrete processoId={p.id} tipo={pasta.frete} topico={pasta.chave} iniciais={iniciaisFrete} />}
                    <ComentarForm key={pasta.chave ?? "geral"} processoId={p.id} pessoas={pessoasMencao} topico={pasta.chave} paraNLG={!!pasta.frete && cotacoesPasta.some((c) => c.status === "enviada" || c.status === "respondida")} />
                    {comentariosView.length ? (
                      <ListaComentarios itens={comentariosView} nomesPessoas={nomesPessoas} />
                    ) : <EmptyState compacto titulo="Nada nesta pasta ainda" />}
                  </div>
                </div>
              )}

              {tab === "ordem" && temOrdem && (
                <form action={salvarOrdem} className="grid max-w-4xl gap-4 md:grid-cols-2 xl:grid-cols-4">
                  <input type="hidden" name="processo_id" value={p.id} />
                  <p className="text-xs text-muted md:col-span-2 xl:col-span-4">
                    Dados da ordem para o acompanhamento da liderança (página Ordens). Só quem tem acesso ao Handover vê.
                    {nOrdemCliente ? <> Esta é a <strong className="text-ink">{nOrdemCliente}ª ordem</strong> de {p.cliente}.</> : null}
                  </p>
                  <div><label className="label" htmlFor="o-data">Ordem fechada em</label><input id="o-data" type="date" name="fechada_em" defaultValue={ordem?.fechada_em ?? hoje} className="input" /></div>
                  <div><label className="label" htmlFor="o-ci">Valor da CI (US$)</label><input id="o-ci" name="valor_ci" inputMode="decimal" defaultValue={ordem?.valor_ci != null ? String(ordem.valor_ci).replace(".", ",") : ""} className="input" placeholder="0,00" /></div>
                  <div><label className="label" htmlFor="o-total">Valor total do processo (R$)</label><input id="o-total" name="valor_total" inputMode="decimal" defaultValue={ordem?.valor_total != null ? String(ordem.valor_total).replace(".", ",") : ""} className="input" placeholder="da estimativa fechada" /></div>
                  <div><label className="label" htmlFor="o-ger">Gerenciamento (R$)</label><input id="o-ger" name="valor_gerenciamento" inputMode="decimal" defaultValue={ordem?.valor_gerenciamento != null ? String(ordem.valor_gerenciamento).replace(".", ",") : ""} className="input" placeholder="0,00" /></div>
                  <div className="md:col-span-2 xl:col-span-4"><label className="label" htmlFor="o-obs">Observações</label><textarea id="o-obs" name="observacoes" rows={2} defaultValue={ordem?.observacoes ?? ""} className="textarea" /></div>
                  <p className="text-xs text-muted md:col-span-2 xl:col-span-4">Tipo de ordem: <strong className="text-ink">{p.gerenciamento ? GERENCIAMENTO_LABEL[p.gerenciamento] : "não definido (aba Dados)"}</strong> · Produto: <strong className="text-ink">{p.produtos ?? "—"}</strong></p>
                  <div className="md:col-span-2 xl:col-span-4"><SubmitButton>Salvar ordem</SubmitButton></div>
                </form>
              )}

              {tab === "historico" && (
                <div className="grid gap-6 2xl:grid-cols-[1.4fr_1fr]">
                  <div className="scroll-x">
                    <table className="table-base min-w-[640px]">
                      <thead><tr><th>Etapa</th><th>Responsável</th><th>Início</th><th>Prazo</th><th>Conclusão</th><th className="text-right">Prev.</th><th className="text-right">Real.</th></tr></thead>
                      <tbody>
                        {etapas.map((e) => {
                          const st = estadoDe(e, hoje);
                          const fim = e.concluido_em ?? (e.status === "em_andamento" ? new Date().toISOString() : null);
                          const real = duracaoUteis(e.iniciado_em, fim, feriados);
                          return (
                            <tr key={e.id} className={e.status === "em_andamento" ? "bg-primary-soft/40" : ""}>
                              <td><span className="num text-subtle">{e.ordem}.</span> <span className={e.status === "pendente" ? "text-muted" : "text-ink"}>{nomeCurto(e.nome)}</span></td>
                              <td className="text-muted">{resp(e)}</td>
                              <td className="num text-muted">{e.iniciado_em ? dataBR(paraDataBR(e.iniciado_em)) : "—"}</td>
                              <td className="num text-muted">{dataBR(e.prazo_em)}</td>
                              <td className="num text-muted">{e.concluido_em ? dataBR(paraDataBR(e.concluido_em)) : "—"}</td>
                              <td className="num text-right text-muted">{e.prazo_dias_uteis ?? "—"}</td>
                              <td className={`num text-right ${st === "concluida_atraso" || st === "atrasada" ? "font-semibold text-bad-ink" : "text-ink"}`}>{real ?? "—"}{e.status === "em_andamento" && real !== null ? "…" : ""}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div>
                    <p className="mb-3 text-xs font-medium text-muted">Registro de atividades</p>
                    <ActivityTimeline mostrarProcesso={false} itens={eventos.map((e) => ({ ...e, autor: e.autor ? mapaPerfis.get(e.autor)?.nome ?? null : null }))} />
                  </div>
                </div>
              )}

              {tab === "dados" && (
                <form action={editarProcesso}><fieldset disabled={!podeProc} className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  {!podeProc && <p className="flex items-center gap-2 rounded-md bg-sunken px-3 py-2 text-xs text-muted md:col-span-2"><Lock size={13} /> Só quem é da etapa atual ({atual?.area ?? "—"}) ou um administrador pode alterar os dados.</p>}
                  <input type="hidden" name="processo_id" value={p.id} />
                  <p className="eyebrow md:col-span-2 xl:col-span-4">Solicitação do cliente</p>
                  <div className="xl:col-span-2">
                    <label className="label">Nome da empresa</label>
                    <select name="cliente_id" defaultValue={p.cliente_id} className="input" required>
                      {((clientesData ?? []) as { id: string; nome: string }[]).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                    </select>
                    <p className="mt-1 text-[11px] text-muted">Para cadastrar ou renomear, use <Link href={`/clientes/${p.cliente_id}`} className="text-primary-2 hover:underline">Clientes</Link>.</p>
                  </div>
                  <div className="xl:col-span-2"><label className="label">Nome do cliente</label><input name="contato" defaultValue={p.contato ?? ""} className="input" /></div>
                  <div><label className="label">CNPJ</label><input name="cnpj" defaultValue={p.cnpj ?? ""} className="input" /></div>
                  <div><label className="label">E-mail</label><input name="email" type="email" defaultValue={p.email ?? ""} className="input" /></div>
                  <div className="md:col-span-2"><label className="label">Endereço</label><input name="endereco" defaultValue={p.endereco ?? ""} className="input" /></div>
                  <div className="md:col-span-2 xl:col-span-4"><label className="label">Produtos</label><textarea name="produtos" defaultValue={p.produtos ?? ""} rows={3} className="textarea" /></div>
                  <div><label className="label">Data de início</label><input name="data_inicio" type="date" defaultValue={p.data_inicio ?? ""} className="input" /></div>
                  <div><label className="label">Data de entrega</label><input name="data_entrega" type="date" defaultValue={p.data_entrega ?? ""} className="input" /></div>
                  <p className="eyebrow mt-2 md:col-span-2 xl:col-span-4">Serviço</p>
                  <div>
                    <label className="label">Plano</label>
                    <select name="plano" defaultValue={p.plano ?? ""} className="input"><option value="">—</option><option>Flex</option><option>Full</option><option>Premium</option><option>Simulação</option><option>Handover</option></select>
                  </div>
                  <div>
                    <label className="label">Tipo de ordem</label>
                    <select name="gerenciamento" defaultValue={p.gerenciamento ?? ""} className="input">
                      <option value="">Ainda não definido</option><option value="proprio">Gerenciamento próprio</option><option value="ntl">Gerenciamento terceirizado</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-2 self-end pb-2 text-[13px] md:col-span-2"><input type="checkbox" name="certificacao" defaultChecked={p.certificacao} /> Produto com certificação</label>
                  <div className="md:col-span-2 xl:col-span-4"><label className="label">Observações</label><textarea name="descricao" defaultValue={p.descricao ?? ""} rows={3} className="textarea" /></div>
                  <p className="text-xs text-muted md:col-span-2 xl:col-span-4">Mudar plano ou certificação recalcula os prazos das etapas não concluídas; mudar o tipo de ordem ajusta o checklist.</p>
                  <div className="md:col-span-2 xl:col-span-4"><SubmitButton>Salvar alterações</SubmitButton></div>
                </fieldset></form>
              )}
            </div>
          </section>
        </div>

        {/* lateral */}
        <aside className="space-y-4">
          {/* arquivos enviados na criação: sempre à vista (a aba Segmentos some no Handover) */}
          <Anexos autores={nomes} grupos={[{
            chave: "solicitacao-lateral", titulo: "Arquivos da solicitação", destaque: anexosSolicitacao.length > 0,
            sub: "Enviados na criação do processo ou anexados aqui.",
            vazio: "Nenhum arquivo. Arraste aqui ou clique em Anexar.",
            anexos: anexosSolicitacao, destino: { processo_id: p.id, categoria: "solicitacao" },
          }]} />
          <section className="card">
            <div className="card-header"><h2 className="card-title">Informações do processo</h2></div>
            <dl className="divide-y divide-line text-[13px]">
              {[
                ["Empresa", p.cliente], ["Cliente", p.contato ?? "—"], ["CNPJ", p.cnpj ?? "—"], ["E-mail", p.email ?? "—"],
                ["Produtos", p.produtos ?? "—"], ["Código", p.codigo], ["Plano", p.plano ?? "—"],
                ["Certificação", p.certificacao ? "Sim" : "Não"], ["Tipo de ordem", p.gerenciamento ? GERENCIAMENTO_LABEL[p.gerenciamento] : "Não definido"],
                ["Radar", radar ? `${RADAR_STATUS[radar.status]}${radarResumo(radar) ? ` · ${radarResumo(radar)}` : ""}` : "Não registrado"],
                ["Início", dataBR(inicioProj)], ["Entrega", p.data_entrega ? dataBR(p.data_entrega) : "—"], ["Observações", p.descricao ?? "—"],
              ].map(([k, v]) => (
                <div key={k} className="grid grid-cols-[110px_1fr] gap-2 px-4 py-2"><dt className="text-muted">{k}</dt><dd className="text-ink">{v}</dd></div>
              ))}
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
