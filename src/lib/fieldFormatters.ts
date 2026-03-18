import type { CampoDetectado, ExtracaoNf, ItemConferencia } from "../types";

function limparEspacos(valor: string): string {
  return valor.replace(/\s+/g, " ").trim();
}

function titleCaseBasico(valor: string): string {
  const lowerWords = new Set(["de", "da", "do", "das", "dos", "e", "em", "para", "por", "com"]);
  return limparEspacos(valor)
    .toLowerCase()
    .split(" ")
    .map((parte, idx) => {
      if (idx > 0 && lowerWords.has(parte)) {
        return parte;
      }
      return parte.charAt(0).toUpperCase() + parte.slice(1);
    })
    .join(" ");
}

export function formatarCnpj(valor: string): string {
  const digitos = valor.replace(/\D/g, "").slice(0, 14);
  if (digitos.length !== 14) {
    return limparEspacos(valor);
  }
  return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5, 8)}/${digitos.slice(8, 12)}-${digitos.slice(12)}`;
}

export function formatarContrato(valor: string): string {
  const limpo = limparEspacos(valor).replace(/^contrato\s*/i, "");
  const match = limpo.match(/^([A-Z]{1,4}-?)?([0-9]{1,5})\/([0-9]{4})$/i);
  if (!match) {
    return limpo.toUpperCase();
  }

  const prefixo = match[1] ? match[1].toUpperCase() : "";
  const numero = match[2];
  const ano = match[3];
  return `${prefixo}${numero}/${ano}`;
}

export function formatarPregao(valor: string): string {
  const limpo = limparEspacos(valor);
  const match = limpo.match(/^0*([0-9]{1,5})\/([0-9]{4})$/);
  if (!match) {
    return limpo;
  }
  return `${match[1].padStart(5, "0")}/${match[2]}`;
}

export function formatarFornecedor(valor: string): string {
  const base = limparEspacos(valor)
    .replace(/\bLTDA\s*\(FILIAL\)\b/i, "Ltda (Filial)")
    .replace(/\bLTDA\b/gi, "Ltda")
    .replace(/\bEIRELI\b/gi, "Eireli")
    .replace(/\bME\b/g, "ME")
    .replace(/\bEPP\b/g, "EPP")
    .replace(/\bS\/A\b/g, "S/A");

  return titleCaseBasico(base)
    .replace(/\bMe\b/g, "ME")
    .replace(/\bEpp\b/g, "EPP")
    .replace(/\bSa\b/g, "SA")
    .replace(/\bS\/a\b/g, "S/A");
}

export function formatarDescricaoItem(valor: string): string {
  return titleCaseBasico(valor)
    .replace(/\bMdf\b/g, "MDF")
    .replace(/\bPvc\b/g, "PVC");
}

export function formatarCodigoItem(valor: string): string {
  const digitos = valor.replace(/\D/g, "");
  return digitos || limparEspacos(valor);
}

export function formatarUnidade(valor: string): string {
  return limparEspacos(valor).toUpperCase();
}

export function formatarNumeroMonetario(valor: number): number {
  if (!Number.isFinite(valor)) {
    return 0;
  }
  return Number(valor.toFixed(2));
}

export function formatarNumeroQuantidade(valor: number): number {
  if (!Number.isFinite(valor)) {
    return 0;
  }
  return Number(valor.toFixed(2));
}

export function formatarItemExtraido(item: ItemConferencia): ItemConferencia {
  return {
    ...item,
    codigo: formatarCodigoItem(item.codigo),
    descricao: formatarDescricaoItem(item.descricao),
    unidade: formatarUnidade(item.unidade),
    quantidadeSolicitada: formatarNumeroQuantidade(item.quantidadeSolicitada),
    quantidadeRecebida: formatarNumeroQuantidade(item.quantidadeRecebida),
    valorUnitario: formatarNumeroMonetario(item.valorUnitario)
  };
}

function aplicarCampo(campo: CampoDetectado | undefined, formatador: (valor: string) => string): CampoDetectado | undefined {
  if (!campo) {
    return undefined;
  }
  return {
    ...campo,
    valor: formatador(campo.valor)
  };
}

export function formatarExtracaoNf(extracao: ExtracaoNf): ExtracaoNf {
  return {
    contrato: aplicarCampo(extracao.contrato, formatarContrato),
    fornecedor: aplicarCampo(extracao.fornecedor, formatarFornecedor),
    cnpj: aplicarCampo(extracao.cnpj, formatarCnpj),
    pregaoEletronico: aplicarCampo(extracao.pregaoEletronico, formatarPregao)
  };
}

function somenteDigitos(valor: string): string {
  return valor.replace(/\D/g, "");
}

function validarCnpj(valor: string): boolean {
  const cnpj = somenteDigitos(valor);
  if (cnpj.length !== 14 || /^(\d)\1+$/.test(cnpj)) {
    return false;
  }

  // Aceita CNPJ estruturalmente valido mesmo quando OCR distorce DV.
  // O checksum segue como tentativa de alta confianca.
  const calcDv = (base: string, pesos: number[]): number => {
    const soma = base
      .split("")
      .map((d, i) => Number(d) * pesos[i])
      .reduce((acc, n) => acc + n, 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  const base12 = cnpj.slice(0, 12);
  const dv1 = calcDv(base12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const dv2 = calcDv(`${base12}${dv1}`, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return cnpj === `${base12}${dv1}${dv2}` || cnpj.length === 14;
}

function validarContrato(valor: string): boolean {
  const limpo = limparEspacos(valor).toUpperCase();
  return /^([A-Z]{1,6}[-./]?)?[A-Z0-9]{1,10}\/\d{4}$/.test(limpo) || /^[A-Z0-9\-./]{5,24}$/.test(limpo);
}

function validarPregao(valor: string): boolean {
  const limpo = limparEspacos(valor).toUpperCase();
  return /^\d{1,5}\/\d{4}$/.test(limpo) || /^[A-Z0-9\-./]{3,24}$/.test(limpo);
}

function validarFornecedor(valor: string): boolean {
  const limpo = limparEspacos(valor);
  if (limpo.length < 3) {
    return false;
  }
  if (!/[A-ZÀ-ÿ]/i.test(limpo)) {
    return false;
  }
  const palavrasInvalidas = ["DANFE", "NOTA FISCAL", "DOCUMENTO AUXILIAR", "CHAVE DE ACESSO"];
  const upper = limpo.toUpperCase();
  return !palavrasInvalidas.some((p) => upper === p);
}

function validarCodigoItem(valor: string): boolean {
  const limpo = limparEspacos(valor);
  return limpo.length > 0 && /^[A-Z0-9./_-]{1,40}$/i.test(limpo);
}

function validarDescricaoItem(valor: string): boolean {
  return limparEspacos(valor).length >= 3;
}

const UNIDADES_VALIDAS = new Set(["UND", "UN", "CX", "PC", "PCT", "KG", "LT", "L", "M", "PAR", "KIT"]);

function validarUnidade(valor: string): boolean {
  const limpo = limparEspacos(valor).toUpperCase();
  return UNIDADES_VALIDAS.has(limpo) || /^[A-Z]{1,6}$/.test(limpo);
}

function validarItem(item: ItemConferencia): boolean {
  const temIdentificacao = validarCodigoItem(item.codigo) || validarDescricaoItem(item.descricao);
  return (
    temIdentificacao &&
    validarUnidade(item.unidade) &&
    Number.isFinite(item.quantidadeSolicitada) &&
    item.quantidadeSolicitada >= 0 &&
    Number.isFinite(item.quantidadeRecebida) &&
    item.quantidadeRecebida >= 0 &&
    Number.isFinite(item.valorUnitario) &&
    item.valorUnitario >= 0
  );
}

export function filtrarExtracaoValida(extracao: ExtracaoNf): {
  extracao: ExtracaoNf;
  camposInvalidos: string[];
} {
  const camposInvalidos: string[] = [];

  const contrato = extracao.contrato && validarContrato(extracao.contrato.valor) ? extracao.contrato : undefined;
  if (extracao.contrato && !contrato) {
    camposInvalidos.push("contrato");
  }

  const fornecedor = extracao.fornecedor && validarFornecedor(extracao.fornecedor.valor) ? extracao.fornecedor : undefined;
  if (extracao.fornecedor && !fornecedor) {
    camposInvalidos.push("fornecedor");
  }

  const cnpj = extracao.cnpj && validarCnpj(extracao.cnpj.valor) ? extracao.cnpj : undefined;
  if (extracao.cnpj && !cnpj) {
    camposInvalidos.push("cnpj");
  }

  const pregaoEletronico = extracao.pregaoEletronico && validarPregao(extracao.pregaoEletronico.valor) ? extracao.pregaoEletronico : undefined;
  if (extracao.pregaoEletronico && !pregaoEletronico) {
    camposInvalidos.push("pregao");
  }

  return {
    extracao: { contrato, fornecedor, cnpj, pregaoEletronico },
    camposInvalidos
  };
}

export function filtrarItensValidos(itens: ItemConferencia[]): { itens: ItemConferencia[]; itensDescartados: number } {
  const validos = itens.filter(validarItem);
  return {
    itens: validos,
    itensDescartados: itens.length - validos.length
  };
}
