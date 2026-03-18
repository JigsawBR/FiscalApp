import type { CampoDetectado, ExtracaoNf } from "../types";

function limparTexto(texto: string): string {
  return texto.replace(/\s+/g, " ").trim();
}

function linhasTexto(texto: string): string[] {
  return texto
    .replace(/\u00a0/g, " ")
    .replace(/\r/g, "")
    .split("\n")
    .map((linha) => limparTexto(linha))
    .filter(Boolean);
}

function criarCampo(valor: string, fonte: CampoDetectado["fonte"], confianca: CampoDetectado["confianca"]): CampoDetectado {
  return { valor: limparTexto(valor), fonte, confianca };
}

function detectarContrato(linhas: string[], fonte: CampoDetectado["fonte"]): CampoDetectado | undefined {
  const regexes = [
    /(?:contrato|ct)\s*(?:n[.o]|n[oou]mero|numero)?\s*[:\-]?\s*([A-Z]{0,4}-?\d{1,4}\/\d{4})/i,
    /(?:contrato|ct)\s*[:\-]?\s*([A-Z0-9\-./]{5,24})/i
  ];

  for (const linha of linhas) {
    for (const regex of regexes) {
      const valor = linha.match(regex)?.[1];
      if (valor) {
        return criarCampo(valor, fonte, "alta");
      }
    }
  }

  return undefined;
}

function detectarCnpj(linhas: string[], fonte: CampoDetectado["fonte"]): CampoDetectado | undefined {
  const regex = /(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})/;

  for (const linha of linhas) {
    const valor = linha.match(regex)?.[1];
    if (valor) {
      return criarCampo(valor, fonte, /cnpj/i.test(linha) ? "alta" : "media");
    }
  }

  return undefined;
}

function pareceNomeEmpresa(linha: string): boolean {
  return /\b(LTDA|ME|EPP|EIRELI|S\/A|SA|COMERCIO|INDUSTRIA|SERVICOS|DISTRIBUIDORA)\b/i.test(linha);
}

function detectarFornecedor(linhas: string[], fonte: CampoDetectado["fonte"]): CampoDetectado | undefined {
  for (let i = 0; i < linhas.length; i += 1) {
    const linha = linhas[i];

    if (/(razao social|nome\/razao social|emitente|fornecedor|prestador)/i.test(linha)) {
      const direto = linha.match(/(?:razao social|nome\/razao social|emitente|fornecedor|prestador)\s*[:\-]?\s*(.+)$/i)?.[1];
      if (direto && direto.length > 4) {
        return criarCampo(direto, fonte, "alta");
      }

      const proxima = linhas[i + 1];
      if (proxima && pareceNomeEmpresa(proxima)) {
        return criarCampo(proxima, fonte, "media");
      }
    }
  }

  const linhaEmpresarial = linhas.find(pareceNomeEmpresa);
  if (linhaEmpresarial) {
    return criarCampo(linhaEmpresarial, fonte, "baixa");
  }

  return undefined;
}

function detectarPregao(linhas: string[], fonte: CampoDetectado["fonte"]): CampoDetectado | undefined {
  const regexes = [
    /preg[aã]o\s+eletr[oô]nico\s*(?:n[.o]|n[oou]mero|numero)?\s*[:\-]?\s*([A-Z0-9\-./]{3,24})/i,
    /preg[aã]o\s*(?:eletr[oô]nico)?\s*[:\-]?\s*([A-Z0-9\-./]{3,24})/i
  ];

  for (const linha of linhas) {
    for (const regex of regexes) {
      const valor = linha.match(regex)?.[1];
      if (valor) {
        return criarCampo(valor, fonte, "alta");
      }
    }
  }

  return undefined;
}

export function extrairCamposNf(texto: string, fonte: CampoDetectado["fonte"]): ExtracaoNf {
  const linhas = linhasTexto(texto);

  return {
    contrato: detectarContrato(linhas, fonte),
    fornecedor: detectarFornecedor(linhas, fonte),
    cnpj: detectarCnpj(linhas, fonte),
    pregaoEletronico: detectarPregao(linhas, fonte)
  };
}

export function textoPareceFraco(texto: string): boolean {
  const linhas = linhasTexto(texto);
  if (linhas.length < 5) {
    return true;
  }

  const comprimento = limparTexto(texto).length;
  return comprimento < 120;
}
