import { extrairItensPorTexto } from "../lib/itemParser";
import type { DocumentoImportado, ItemConferencia, RecebimentoPayload } from "../types";
import { gerarPdfOficio } from "./pdfService";
import { salvarRecebimento } from "./storageService";

function normalizarNome(nome: string): string {
  return nome.replace(/[^a-zA-Z0-9._-]+/g, "_");
}

function detectarTipo(nomeArquivo: string): "NF" | "SOLICITACAO" {
  const lower = nomeArquivo.toLowerCase();
  if (lower.includes("solicit") || lower.includes("pedido")) {
    return "SOLICITACAO";
  }
  return "NF";
}

export function montarDocumentoImportado(params: {
  nomeArquivo: string;
  mimeType: string;
  bytes: Uint8Array;
  textoExtraido: string;
}): DocumentoImportado {
  return {
    nomeArquivo: params.nomeArquivo,
    mimeType: params.mimeType,
    bytes: params.bytes,
    textoExtraido: params.textoExtraido,
    tipo: detectarTipo(params.nomeArquivo)
  };
}

export function sugerirItens(documentos: DocumentoImportado[]): ItemConferencia[] {
  const textoCombinado = documentos.map((d) => d.textoExtraido).join("\n");
  return extrairItensPorTexto(textoCombinado);
}

export async function concluirRecebimento(payload: RecebimentoPayload): Promise<{ destino: string }> {
  const ano = String(new Date().getFullYear());
  const nomePastaContrato = `${normalizarNome(payload.contrato.numero)}_${normalizarNome(payload.contrato.fornecedor)}`;
  const nomeOficio = `OF-${normalizarNome(payload.numeroOficio)}_${ano}_Atesto.pdf`;

  const oficioBytes = await gerarPdfOficio({
    numeroOficio: payload.numeroOficio,
    contrato: payload.contrato,
    termo: payload.termo,
    itens: payload.itens,
    observacoes: payload.observacoes
  });

  const anexos = payload.documentos.map((doc) => ({
    nome: normalizarNome(doc.nomeArquivo),
    bytes: doc.bytes
  }));

  return salvarRecebimento({
    ano,
    pastaContrato: nomePastaContrato,
    nomeOficio,
    oficioBytes,
    anexos
  });
}
