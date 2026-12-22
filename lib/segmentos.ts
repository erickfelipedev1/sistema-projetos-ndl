/** compara segmentos sem acento, maiúscula ou espaço duplicado (mesma regra do navegador e do servidor) */
export const normSeg = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
/** nome de segmento: sem separadores (vírgula, ponto e vírgula, barra), espaços limpos, até 80 caracteres */
export const limparSeg = (s: string) => s.replace(/[,;/]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
