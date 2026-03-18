import type { ItemConferencia, TermoRecebimentoData } from "../types";

export function formatarMoeda(valor: number): string {
  return valor.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

export function formatarDataTermo(dataIso: string): string {
  const [ano, mes, dia] = dataIso.split("-");
  if (!ano || !mes || !dia) {
    return new Date().toLocaleDateString("pt-BR");
  }
  return `${dia}/${mes}/${ano}`;
}

export function cargoExtenso(cargo: TermoRecebimentoData["cargoResponsavel"]): string {
  return cargo === "GESTOR_DE_CONTRATOS" ? "Gestor de Contratos" : "Fiscal de Contratos";
}

export function totalItens(itens: ItemConferencia[]): number {
  return itens.reduce((acc, item) => acc + item.quantidadeRecebida * item.valorUnitario, 0);
}

export function montarParagrafoPrincipal(params: {
  termo: TermoRecebimentoData;
  objetoContrato: string;
}): string {
  const dataPt = formatarDataTermo(params.termo.dataRecebimentoIso);
  const cargo = cargoExtenso(params.termo.cargoResponsavel);

  return `Atesto que ${params.termo.nomeResponsavel}, CPF ${params.termo.cpfResponsavel}, representado como ${cargo}, recebeu e verificou os produtos no dia ${dataPt} conforme o Pregao Eletronico n ${params.termo.pregaoNumero}, referente a ${params.objetoContrato}:`;
}

export function montarParagrafoConclusao(params: {
  termo: TermoRecebimentoData;
  total: number;
  observacoes: string;
}): string {
  const base = `Nestes termos, os produtos entregues estao de acordo com o Pregao Eletronico n ${params.termo.pregaoNumero} e totalizam o valor de R$ ${formatarMoeda(params.total)}.`;

  if (!params.observacoes.trim()) {
    return `${base} Declaro ainda que o produto recebido esta de acordo com os padroes de qualidade aceitos por esta instituicao, pelo qual concedemos a aceitabilidade.`;
  }

  return `${base} ${params.observacoes.trim()}`;
}
