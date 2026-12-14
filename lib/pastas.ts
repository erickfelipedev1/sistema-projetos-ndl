/** pastas de comentários do processo (processo_eventos.topico) — ver supabase/039 */
export type Pasta = {
  chave: string | null;
  rotulo: string;
  grupo: "Geral" | "Simulação" | "Handover" | "Pré-Embarque";
  dica: string;
  restrita?: "handover" | "pre";
  frete?: "int" | "rod";
};

export const PASTAS: Pasta[] = [
  { chave: null, rotulo: "Geral", grupo: "Geral", dica: "Recados e arquivos da equipe sobre o processo." },
  { chave: "simulacao:frete_int", rotulo: "Frete internacional", grupo: "Simulação", frete: "int",
    dica: "Pedido de cotação: vai para o Agenciamento da NLG (NowTrace) e a resposta volta sozinha para esta pasta." },
  { chave: "simulacao:frete_rod", rotulo: "Frete rodoviário", grupo: "Simulação", frete: "rod",
    dica: "Pedido de cotação do rodoviário: vai para o Transporte da NLG (NowTrace) e a resposta volta sozinha para esta pasta." },
  { chave: "simulacao:solicitacao", rotulo: "Solicitação de simulação", grupo: "Simulação",
    dica: "Pedidos para quem monta a simulação (Alycia), que recebe o aviso no sino. Não precisa de resposta aqui." },
  { chave: "simulacao:montagem", rotulo: "Montagem e feedback", grupo: "Simulação",
    dica: "Planilha da simulação, observações para o CS (NCM, certificação, radar) e o retorno do cliente." },
  { chave: "handover:documentacao", rotulo: "Documentação", grupo: "Handover", restrita: "handover",
    dica: "Documentos da ordem: estimativa fechada pelo cliente, CI e PL fechados, frete fechado, documentos para NCM." },
  { chave: "handover:auditoria", rotulo: "Auditoria de fábrica", grupo: "Handover", restrita: "handover",
    dica: "Relatório da auditoria, feita antes do pagamento." },
  { chave: "handover:qualidade", rotulo: "Controle de qualidade", grupo: "Handover", restrita: "handover",
    dica: "Inspeção no fim da produção e o documento que formaliza." },
  { chave: "handover:pagamento", rotulo: "Pagamento", grupo: "Handover", restrita: "handover",
    dica: "SWIFT, contrato de câmbio e comprovantes." },
  { chave: "handover:radar", rotulo: "Radar", grupo: "Handover", restrita: "handover",
    dica: "Processo do radar, limite do cliente e contrato." },
  { chave: "pre:documentos", rotulo: "Documentos", grupo: "Pré-Embarque", restrita: "pre",
    dica: "Troca entre CX, Agenciamento e Desembaraço: CI, PL, frete fechado, solicitações." },
  { chave: "pre:update", rotulo: "Update", grupo: "Pré-Embarque", restrita: "pre",
    dica: "Andamento do embarque: aprovação de documentos, número do container, datas." },
];

export function pastaDe(chave: string | null | undefined) {
  return PASTAS.find((p) => p.chave === (chave || null)) ?? PASTAS[0];
}
