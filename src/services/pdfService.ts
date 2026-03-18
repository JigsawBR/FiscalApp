import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { cargoExtenso, formatarDataTermo, formatarMoeda, montarParagrafoConclusao, montarParagrafoPrincipal, totalItens } from "../lib/oficioTemplate";
import type { ContratoInput, ItemConferencia, TermoRecebimentoData } from "../types";
import { gerarOficioLocal } from "./localOficioService";
import { estaEmTauri } from "./storageService";

const PAGE_W = 595.2;
const PAGE_H = 841.92;
const LEFT = 40;
const TABLE_LEFT = 51;
const TABLE_RIGHT = 543;
const TABLE_COLS = [TABLE_LEFT, 104, 364, 418, 470, 520, TABLE_RIGHT];
const TABLE_HEADER_TOP = 594;
const TABLE_ROW_H = 16;

function quebrarTexto(texto: string, limite: number): string[] {
  const palavras = texto.split(/\s+/);
  const linhas: string[] = [];
  let atual = "";

  for (const palavra of palavras) {
    const candidato = atual ? `${atual} ${palavra}` : palavra;
    if (candidato.length > limite) {
      if (atual) {
        linhas.push(atual);
      }
      atual = palavra;
    } else {
      atual = candidato;
    }
  }

  if (atual) {
    linhas.push(atual);
  }

  return linhas;
}

function normalizarNumeroOficio(valor: string, ano: number): string {
  const limpo = valor.trim();
  if (!limpo) {
    return `001/${ano}`;
  }
  if (limpo.includes("/")) {
    return limpo;
  }
  return `${limpo}/${ano}`;
}

function cobrirArea(page: import("pdf-lib").PDFPage, x: number, y: number, width: number, height: number): void {
  page.drawRectangle({
    x,
    y,
    width,
    height,
    color: rgb(1, 1, 1)
  });
}

function desenharTextoEmLinhas(
  page: import("pdf-lib").PDFPage,
  linhas: string[],
  x: number,
  yInicial: number,
  font: import("pdf-lib").PDFFont,
  size: number,
  step: number
): number {
  let y = yInicial;
  for (const linha of linhas) {
    page.drawText(linha, {
      x,
      y,
      size,
      font,
      color: rgb(0.08, 0.08, 0.08)
    });
    y -= step;
  }
  return y;
}

function desenharTabela(page: import("pdf-lib").PDFPage, itens: ItemConferencia[], font: import("pdf-lib").PDFFont, bold: import("pdf-lib").PDFFont): void {
  const rows = Math.max(itens.length + 1, 2);
  const tableHeight = TABLE_ROW_H * (rows + 1);
  const yBottom = TABLE_HEADER_TOP - tableHeight;

  cobrirArea(page, TABLE_LEFT - 2, yBottom - 2, TABLE_RIGHT - TABLE_LEFT + 4, tableHeight + 4);

  page.drawRectangle({
    x: TABLE_LEFT,
    y: yBottom,
    width: TABLE_RIGHT - TABLE_LEFT,
    height: tableHeight,
    borderWidth: 1,
    borderColor: rgb(0.65, 0.65, 0.65)
  });

  for (const x of TABLE_COLS.slice(1, -1)) {
    page.drawLine({
      start: { x, y: yBottom },
      end: { x, y: TABLE_HEADER_TOP },
      thickness: 0.7,
      color: rgb(0.75, 0.75, 0.75)
    });
  }

  for (let i = 1; i <= rows; i += 1) {
    const y = TABLE_HEADER_TOP - i * TABLE_ROW_H;
    page.drawLine({
      start: { x: TABLE_LEFT, y },
      end: { x: TABLE_RIGHT, y },
      thickness: 0.6,
      color: rgb(0.82, 0.82, 0.82)
    });
  }

  const headers = ["CODIGO", "DISCRIMINACAO", "UNIDADE", "QUANTIDADE", "P.UNITARIO", "P. TOTAL"];
  const headerX = [55, 112, 372, 423, 474, 524];

  headers.forEach((header, index) => {
    page.drawText(header, {
      x: headerX[index],
      y: TABLE_HEADER_TOP - 11,
      size: 7.4,
      font: bold,
      color: rgb(0.12, 0.12, 0.12)
    });
  });

  let y = TABLE_HEADER_TOP - 27;
  for (const item of itens) {
    const totalLinha = item.quantidadeRecebida * item.valorUnitario;
    const linhasDescricao = quebrarTexto(item.descricao, 38);

    page.drawText(item.codigo || "-", { x: 55, y, size: 8.3, font, color: rgb(0.1, 0.1, 0.1) });
    page.drawText(linhasDescricao[0] || "-", { x: 112, y, size: 8.3, font, color: rgb(0.1, 0.1, 0.1) });
    page.drawText(item.unidade || "UND", { x: 376, y, size: 8.3, font, color: rgb(0.1, 0.1, 0.1) });
    page.drawText(formatarMoeda(item.quantidadeRecebida), { x: 426, y, size: 8.3, font, color: rgb(0.1, 0.1, 0.1) });
    page.drawText(formatarMoeda(item.valorUnitario), { x: 475, y, size: 8.3, font, color: rgb(0.1, 0.1, 0.1) });
    page.drawText(formatarMoeda(totalLinha), { x: 524, y, size: 8.3, font, color: rgb(0.1, 0.1, 0.1) });

    if (linhasDescricao[1]) {
      page.drawText(linhasDescricao[1], { x: 112, y: y - 9, size: 8.1, font, color: rgb(0.1, 0.1, 0.1) });
    }

    y -= TABLE_ROW_H;
  }

  const total = totalItens(itens);
  page.drawText("TOTAL", { x: 479, y, size: 8.8, font: bold, color: rgb(0.08, 0.08, 0.08) });
  page.drawText(formatarMoeda(total), { x: 524, y, size: 8.8, font: bold, color: rgb(0.08, 0.08, 0.08) });
}

async function carregarPaginaTemplate(cargo: TermoRecebimentoData["cargoResponsavel"]): Promise<Uint8Array> {
  const response = await fetch("/split.pdf");
  if (!response.ok) {
    throw new Error("Nao foi possivel carregar o template split.pdf");
  }

  const templateBytes = new Uint8Array(await response.arrayBuffer());
  const templateDoc = await PDFDocument.load(templateBytes);
  const outputDoc = await PDFDocument.create();
  const pageIndex = cargo === "GESTOR_DE_CONTRATOS" && templateDoc.getPageCount() > 1 ? 1 : 0;
  const [page] = await outputDoc.copyPages(templateDoc, [pageIndex]);
  outputDoc.addPage(page);

  return outputDoc.save();
}

export async function gerarPdfOficio(params: {
  numeroOficio: string;
  contrato: ContratoInput;
  termo: TermoRecebimentoData;
  itens: ItemConferencia[];
  observacoes: string;
}): Promise<Uint8Array> {
  if (estaEmTauri()) {
    return gerarOficioLocal(params);
  }

  const baseBytes = await carregarPaginaTemplate(params.termo.cargoResponsavel);
  const doc = await PDFDocument.load(baseBytes);
  const page = doc.getPage(0);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const anoAtual = new Date().getFullYear();
  const numeroOficio = normalizarNumeroOficio(params.numeroOficio, anoAtual);

  cobrirArea(page, 44, 700, 160, 28);
  page.drawText(`OFICIO N ${numeroOficio}`, {
    x: 52,
    y: 709,
    size: 12,
    font: bold,
    color: rgb(0.08, 0.08, 0.08)
  });

  cobrirArea(page, 36, 598, 520, 82);
  const paragrafoPrincipal = quebrarTexto(
    montarParagrafoPrincipal({
      termo: params.termo,
      objetoContrato: params.contrato.objeto
    }),
    100
  );
  desenharTextoEmLinhas(page, paragrafoPrincipal, LEFT, 655, font, 10.8, 14);

  desenharTabela(page, params.itens, font, bold);

  cobrirArea(page, 36, 250, 525, 115);
  const total = totalItens(params.itens);
  const paragrafoConclusao = quebrarTexto(
    montarParagrafoConclusao({
      termo: params.termo,
      total,
      observacoes: params.observacoes
    }),
    102
  );
  desenharTextoEmLinhas(page, paragrafoConclusao, LEFT, 340, font, 10.8, 14);

  cobrirArea(page, 330, 170, 190, 28);
  page.drawText(`${params.termo.municipioUf}, ${formatarDataTermo(params.termo.dataRecebimentoIso)}`, {
    x: 352,
    y: 182,
    size: 10.3,
    font,
    color: rgb(0.08, 0.08, 0.08)
  });

  cobrirArea(page, 160, 80, 260, 60);
  page.drawLine({
    start: { x: 210, y: 118 },
    end: { x: 392, y: 118 },
    thickness: 0.8,
    color: rgb(0.55, 0.55, 0.55)
  });
  page.drawText(params.termo.nomeResponsavel, {
    x: 214,
    y: 104,
    size: 10,
    font,
    color: rgb(0.08, 0.08, 0.08)
  });
  page.drawText(cargoExtenso(params.termo.cargoResponsavel), {
    x: 238,
    y: 86,
    size: 10.6,
    font: bold,
    color: rgb(0.08, 0.08, 0.08)
  });

  const bytes = await doc.save();
  return new Uint8Array(bytes);
}
