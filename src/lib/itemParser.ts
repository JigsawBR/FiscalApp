import type { ItemConferencia } from "../types";

function limparTexto(texto: string): string {
  return texto.replace(/\s+/g, " ").trim();
}

function parseNumero(valor: string | undefined): number {
  if (!valor) {
    return 0;
  }

  const limpo = valor.replace(/\./g, "").replace(",", ".");
  const numero = Number(limpo);
  return Number.isFinite(numero) ? numero : 0;
}

function linhasTexto(texto: string): string[] {
  return texto
    .replace(/\u00a0/g, " ")
    .replace(/\r/g, "")
    .split("\n")
    .map((linha) => limparTexto(linha))
    .filter(Boolean);
}

export function extrairItensPorTexto(texto: string): ItemConferencia[] {
  const linhas = linhasTexto(texto);
  const itens: ItemConferencia[] = [];
  let ultimoItem: ItemConferencia | null = null;

  const regexes = [
    /^(\d{1,6})\s+(.+?)\s+(UND|UN|CX|PC|PCT|KG|LT|L|M|PAR|KIT)\s+(\d+(?:[.,]\d+)?)\s+(\d+(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{2}))\s+(\d+(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{2}))$/i,
    /^(\d{1,6})\s+(.+?)\s+(\d+(?:[.,]\d+)?)\s+(UND|UN|CX|PC|PCT|KG|LT|L|M|PAR|KIT)\s+(\d+(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{2}))\s+(\d+(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{2}))$/i
  ];

  for (const linha of linhas) {
    let capturado = false;

    for (const regex of regexes) {
      const match = linha.match(regex);
      if (!match) {
        continue;
      }

      const formatoComUnidadeAntesQtd = regex === regexes[0];
      const codigo = match[1];
      const descricao = match[2];
      const unidade = formatoComUnidadeAntesQtd ? match[3] : match[4];
      const quantidade = formatoComUnidadeAntesQtd ? match[4] : match[3];
      const valorUnitario = formatoComUnidadeAntesQtd ? match[5] : match[5];

      ultimoItem = {
        codigo,
        descricao: limparTexto(descricao),
        unidade: unidade.toUpperCase(),
        quantidadeSolicitada: parseNumero(quantidade),
        quantidadeRecebida: parseNumero(quantidade),
        valorUnitario: parseNumero(valorUnitario),
        status: "OK"
      };

      itens.push(ultimoItem);
      capturado = true;
      break;
    }

    if (capturado) {
      continue;
    }

    if (ultimoItem && !/^(TOTAL|VALOR|CNPJ|CHAVE|DADOS|TRIBUTOS|BASE)/i.test(linha) && linha.length > 4) {
      const semValores = !/\d+(?:\.\d{3})*,\d{2}/.test(linha) && !/\b(UND|UN|CX|PC|PCT|KG|LT|L|M|PAR|KIT)\b/i.test(linha);
      if (semValores) {
        ultimoItem.descricao = limparTexto(`${ultimoItem.descricao} ${linha}`);
      }
    }
  }

  if (itens.length > 0) {
    return itens;
  }

  return [];
}
