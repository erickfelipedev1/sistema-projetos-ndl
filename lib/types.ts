export type Profile = { id: string; nome: string | null; email: string | null; cargo?: string | null; usuario?: string | null; tipo?: "equipe" | "cliente"; cliente_id?: string | null; admin?: boolean; acesso_handover?: boolean; acesso_pre_embarque?: boolean; lider?: boolean; ativo?: boolean };

export type Etapa = {
  id: number;
  ordem: number;
  area: string;
  nome: string;
  tipo: "tarefa" | "marco" | "final";
  prazo_dias_uteis: number | null;
  prazo_editavel: boolean;
  responsaveis_label: string | null;
  responsaveis_padrao: string[];
  ativo: boolean;
  prazo_flex: number | null;
  prazo_full: number | null;
  prazo_premium: number | null;
  prazo_simulacao?: number | null;
  prazo_com_certificacao: number | null;
};

export type EtapaAtual = {
  id: string;
  processo_id: string;
  etapa_id: number | null;
  ordem: number;
  area: string;
  nome: string;
  tipo: string;
  prazo_dias_uteis: number | null;
  prazo_editavel: boolean;
  responsaveis: string[];
  responsaveis_label: string | null;
  iniciado_em: string | null;
  prazo_em: string | null;
  codigo: string;
  cliente: string;
  plano: string | null;
  descricao: string | null;
  processo_criado_em: string;
  dias_restantes: number | null;
  atrasada: boolean;
  certificacao: boolean;
  checklist_total: number;
  checklist_feitos: number;
  gerenciamento: "ntl" | "proprio" | null;
  situacao: string | null;
  proxima_acao: string | null;
  ultima_atualizacao: string | null;
  contato: string | null;
  aguardando_cliente: boolean;
  aguardando_nlg: boolean;
  aguardando_desde: string | null;
  ultima_cobranca: string | null;
  proxima_cobranca: string | null;
  cobrar_hoje: boolean;
  cliente_id: string;
};

export type ProcessoEtapa = {
  id: string;
  processo_id: string;
  etapa_id: number | null;
  ordem: number;
  area: string;
  nome: string;
  tipo: string;
  prazo_dias_uteis: number | null;
  prazo_editavel: boolean;
  responsaveis: string[];
  responsaveis_label: string | null;
  status: "pendente" | "em_andamento" | "concluida";
  iniciado_em: string | null;
  prazo_em: string | null;
  concluido_em: string | null;
  concluido_por: string | null;
  situacao: string | null;
  aguardando_cliente: boolean;
  aguardando_nlg: boolean;
  aguardando_desde: string | null;
  ultima_cobranca: string | null;
  retomado_em: string | null;
};

/** pedido de cotação de frete enviado ao NowTrace NLG (supabase/046) */
export type CotacaoNLG = {
  id: string;
  processo_id: string;
  evento_id: number;
  tipo: "int" | "rod";
  status: "enviando" | "enviada" | "erro" | "respondida";
  prazo: string | null;
  enviado_em: string | null;
  erro: string | null;
  nlg_id: string | null;
  respondido_em: string | null;
  resposta: Record<string, unknown> | null;
  evento_resposta_id: number | null;
  criado_por: string | null;
  created_at: string;
};

export type Processo = {
  id: string;
  /** dono do projeto: quem conduz o processo inteiro (supabase/058) */
  dono_id?: string | null;
  codigo: string;
  cliente: string;
  cliente_id: string;
  plano: string | null;
  descricao: string | null;
  status: "ativo" | "pausado" | "concluido" | "cancelado" | "excluido";
  created_at: string;
  concluido_em: string | null;
  certificacao: boolean;
  contato: string | null;
  gerenciamento: "ntl" | "proprio" | null;
  enviado_nlg_em?: string | null;
  enviado_nlg_codigo?: string | null;
  resultado?: "deu_preco" | "nao_deu_preco" | null;
  motivo_encerramento?: string | null;
  recotacoes?: number;
  ultima_recotacao_em?: string | null;
  produtos?: string | null;
  cnpj?: string | null;
  endereco?: string | null;
  email?: string | null;
  data_inicio?: string | null;
  data_entrega?: string | null;
};

export type Segmento = {
  id: string;
  processo_id: string;
  ordem: number;
  nome: string;
  meta_fornecedores: number;
  fornecedores: string | null;
};

export type Evento = {
  id: number;
  processo_id: string;
  autor: string | null;
  tipo: string;
  texto: string;
  created_at: string;
  topico?: string | null;
  dados?: Record<string, unknown> | null;
};

export type Desempenho = {
  etapa_id: number;
  ordem: number;
  area: string;
  nome: string;
  tipo: string;
  prazo_dias_uteis: number | null;
  concluidas: number;
  media_dias_uteis: number | null;
  concluidas_com_atraso: number;
  em_andamento: number;
  atrasadas_agora: number;
  prazo_flex: number | null;
  prazo_full: number | null;
  prazo_premium: number | null;
  prazo_simulacao?: number | null;
  prazo_com_certificacao: number | null;
};

export type ChecklistItem = {
  id: string;
  processo_etapa_id: string;
  modelo_id?: number | null;
  avisado_em?: string | null;
  ordem: number;
  titulo: string;
  descricao: string | null;
  feito: boolean;
  feito_por: string | null;
  feito_em: string | null;
  aguarda_cliente: boolean;
  prazo_depois: number | null;
  prazo_em: string | null;
  responsavel_id: string | null;
};

export type ChecklistModelo = {
  id: number;
  etapa_id: number;
  ordem: number;
  titulo: string;
  descricao: string | null;
  ativo: boolean;
  condicao: "ntl" | "proprio" | null;
  aguarda_cliente: boolean;
  prazo_depois: number | null;
  responsaveis: string[];
  responsaveis_label: string | null;
  prazo_item: number | null;
  prazo_item_cert: number | null;
};

export type EmailModelo = {
  id: number;
  chave: string;
  etapa_id: number | null;
  ordem: number;
  titulo: string;
  para: string | null;
  assunto: string | null;
  corpo: string;
  condicao: "ntl" | "proprio" | null;
  ativo: boolean;
};

export type Cliente = {
  id: string;
  nome: string;
  cnpj: string | null;
  contato: string | null;
  email: string | null;
  telefone: string | null;
  observacoes: string | null;
  created_at: string;
};

/** Habilitação de Radar (Siscomex) do cliente */
export type ClienteRadar = {
  cliente_id: string;
  status: "documentos" | "em_analise" | "habilitado" | "indeferido" | "inativo";
  doc_identidade: boolean;
  doc_contrato_social: boolean;
  doc_ecpf: boolean;
  modalidade: string | null;
  limite_usd: number | null;
  limite_periodo: string | null;
  deferido_em: string | null;
  validade_ate: string | null;
  dte_ecac: boolean;
  devolutiva_em: string | null;
  procuracao_assinada: boolean;
  procuracao_firma: boolean;
  procuracao_em: string | null;
  historico: string | null;
  updated_at: string;
};

export type Fornecedor = {
  id: string;
  nome: string;
  produto: string | null;
  contato: string | null;
  origem: string | null;
  telefone: string | null;
  email: string | null;
  site: string | null;
  avaliacao: number | null;
  observacoes: string | null;
  criado_por_nome: string | null;
  monday_id: string | null;
  created_at: string;
};

export type Anexo = {
  id: string;
  processo_id: string | null;
  processo_etapa_id: string | null;
  cliente_id: string | null;
  nome: string;
  caminho: string;
  tamanho: number | null;
  tipo_mime: string | null;
  autor: string | null;
  created_at: string;
  evento_id?: number | null;
  processo_fornecedor_id?: string | null;
  fornecedor_id?: string | null;
  visivel_cliente?: boolean;
  categoria?: string | null;
  compartilhado_em?: string | null;
};

/** fornecedor negociado num projeto (aba Fornecedores do processo) */
export type ProcessoFornecedor = {
  id: string;
  processo_id: string;
  fornecedor_id: string | null;
  fabrica: string;
  contato_nome: string | null;
  telefone: string | null;
  email: string | null;
  site: string | null;
  negociacao: string | null;
  escolhido: boolean;
  condicoes: string | null;
  created_at: string;
  updated_at: string;
};

export type Conversa = {
  id: string;
  tipo: "canal" | "direta";
  nome: string | null;
  outro_id: string | null;
  ultima_texto: string | null;
  ultima_em: string | null;
  nao_lidas: number;
};

export type Mensagem = {
  id: number;
  conversa_id: string;
  autor: string;
  texto: string;
  processo_id: string | null;
  demanda_para: string | null;
  demanda_prazo: string | null;
  demanda_status: "aberta" | "concluida" | "cancelada" | null;
  demanda_concluida_em: string | null;
  created_at: string;
  checklist_id?: string | null;
};

export type PortalEtapa = { ordem: number; nome: string; area: string; tipo: string; status: "pendente" | "em_andamento" | "concluida"; iniciado_em: string | null; concluido_em: string | null; aguardando_cliente?: boolean; aguardando_o_que?: string | null };
export type PortalDocumento = { id: string; nome: string; tamanho: number | null; tipo_mime: string | null; em: string; etapa?: string | null; etapa_ordem?: number | null;
  /** quando o documento é uma versão da estimativa de custo (supabase/060) */
  estimativa_versao?: number | null; estimativa_valor?: number | null; estimativa_obs?: string | null };
export type PortalProcesso = { id: string; codigo: string; plano: string | null; status: string; descricao: string | null; aberto_em: string; concluido_em: string | null; previsao: string | null; etapas: PortalEtapa[]; documentos?: PortalDocumento[] };
export type PortalDados = { cliente: { id: string; nome: string }; processos: PortalProcesso[] } | null;
