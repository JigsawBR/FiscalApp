#!/usr/bin/env python3
import io
import json
import sys
from datetime import datetime
from pathlib import Path

import fitz
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


PAGE_W, PAGE_H = A4


def formatar_data(data_iso):
    try:
        ano, mes, dia = data_iso.split("-")
        return f"{dia}/{mes}/{ano}"
    except Exception:
        return data_iso


def formatar_moeda(valor):
    s = f"{float(valor):,.2f}"
    return s.replace(",", "X").replace(".", ",").replace("X", ".")


def cargo_extenso(cargo):
    return "Gestor de Contratos" if cargo == "GESTOR_DE_CONTRATOS" else "Fiscal de Contratos"


def total_itens(itens):
    return sum(float(item.get("quantidadeRecebida", 0)) * float(item.get("valorUnitario", 0)) for item in itens)


def numero_oficio(valor):
    valor = (valor or "").strip()
    ano_atual = datetime.now().year
    if not valor:
        return f"001/{ano_atual}"
    if "/" in valor:
        return valor
    return f"{valor}/{ano_atual}"


def template_background_reader(template_path):
    doc = fitz.open(template_path)
    page = doc[0]
    pix = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
    png_bytes = pix.tobytes("png")
    doc.close()
    return ImageReader(io.BytesIO(png_bytes))


def estilos():
    base = getSampleStyleSheet()
    return {
        "titulo": ParagraphStyle(
            "Titulo",
            parent=base["Normal"],
            fontName="Times-Bold",
            fontSize=12,
            leading=14,
            alignment=TA_CENTER,
            spaceAfter=6,
        ),
        "oficio": ParagraphStyle(
            "Oficio",
            parent=base["Normal"],
            fontName="Times-Bold",
            fontSize=12,
            leading=14,
            alignment=TA_LEFT,
            spaceAfter=10,
        ),
        "corpo": ParagraphStyle(
            "Corpo",
            parent=base["Normal"],
            fontName="Times-Roman",
            fontSize=12,
            leading=18,
            alignment=TA_JUSTIFY,
            firstLineIndent=24,
            spaceAfter=10,
        ),
        "tabela": ParagraphStyle(
            "Tabela",
            parent=base["Normal"],
            fontName="Times-Roman",
            fontSize=7.2,
            leading=8.2,
            alignment=TA_LEFT,
        ),
        "tabela_head": ParagraphStyle(
            "TabelaHead",
            parent=base["Normal"],
            fontName="Times-Bold",
            fontSize=7.1,
            leading=8,
            alignment=TA_CENTER,
        ),
        "nota": ParagraphStyle(
            "Nota",
            parent=base["Normal"],
            fontName="Times-Italic",
            fontSize=10,
            leading=11,
            alignment=TA_LEFT,
            spaceAfter=8,
        ),
        "cidade": ParagraphStyle(
            "Cidade",
            parent=base["Normal"],
            fontName="Times-Roman",
            fontSize=12,
            leading=14,
            alignment=TA_RIGHT,
            spaceAfter=18,
        ),
        "assinatura": ParagraphStyle(
            "Assinatura",
            parent=base["Normal"],
            fontName="Times-Bold",
            fontSize=12,
            leading=14,
            alignment=TA_CENTER,
        ),
    }


def tabela_itens(itens):
    s = estilos()
    linhas = [[
        Paragraph("CÓDIGO", s["tabela_head"]),
        Paragraph("DISCRIMINAÇÃO", s["tabela_head"]),
        Paragraph("UNIDADE", s["tabela_head"]),
        Paragraph("QUANTIDADE", s["tabela_head"]),
        Paragraph("P.UNITÁRIO", s["tabela_head"]),
        Paragraph("P. TOTAL", s["tabela_head"]),
    ]]

    for item in itens:
        quantidade = float(item.get("quantidadeRecebida", 0))
        valor_unit = float(item.get("valorUnitario", 0))
        linhas.append(
            [
                Paragraph(str(item.get("codigo", "-")), s["tabela"]),
                Paragraph(str(item.get("descricao", "-")), s["tabela"]),
                Paragraph(str(item.get("unidade", "UND")), s["tabela"]),
                Paragraph(formatar_moeda(quantidade), s["tabela"]),
                Paragraph(formatar_moeda(valor_unit), s["tabela"]),
                Paragraph(formatar_moeda(quantidade * valor_unit), s["tabela"]),
            ]
        )

    linhas.append([
        "",
        "",
        "",
        "",
        Paragraph("TOTAL", s["tabela_head"]),
        Paragraph(formatar_moeda(total_itens(itens)), s["tabela_head"]),
    ])

    tabela = Table(
        linhas,
        colWidths=[20 * mm, 72 * mm, 17 * mm, 22 * mm, 22 * mm, 22 * mm],
        repeatRows=1,
        hAlign="LEFT",
    )
    tabela.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.whitesmoke),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.black),
                ("GRID", (0, 0), (-1, -1), 0.45, colors.grey),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ALIGN", (2, 1), (-1, -1), "RIGHT"),
                ("ALIGN", (4, -1), (-1, -1), "RIGHT"),
                ("LEFTPADDING", (0, 0), (-1, -1), 3),
                ("RIGHTPADDING", (0, 0), (-1, -1), 3),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    return tabela


def gerar_pdf(payload, output_path, template_path):
    if not template_path.exists():
        raise FileNotFoundError(f"Template nao encontrado: {template_path}")

    bg_reader = template_background_reader(template_path)
    styles = estilos()
    termo = payload["termo"]
    contrato = payload["contrato"]
    itens = payload["itens"]
    total = total_itens(itens)

    def on_page(canvas_obj, _doc):
        canvas_obj.drawImage(bg_reader, 0, 0, width=PAGE_W, height=PAGE_H)

    doc = SimpleDocTemplate(
        str(output_path),
        pagesize=A4,
        leftMargin=30 * mm,
        rightMargin=20 * mm,
        topMargin=60 * mm,
        bottomMargin=30 * mm,
    )

    historia = []
    historia.append(Paragraph("TERMO DE RECEBIMENTO DE PRODUTOS", styles["titulo"]))
    historia.append(Paragraph(f"OFÍCIO N° {numero_oficio(payload['numeroOficio'])}", styles["oficio"]))

    principal = (
        f"Atesto que {termo['nomeResponsavel']}, CPF {termo['cpfResponsavel']}, representado como "
        f"{cargo_extenso(termo['cargoResponsavel'])}, recebeu e verificou os produtos no dia "
        f"{formatar_data(termo['dataRecebimentoIso'])} conforme o Pregão Eletrônico nº {termo['pregaoNumero']}, "
        f"referente a {contrato['objeto']}."
    )
    historia.append(Paragraph(principal, styles["corpo"]))
    historia.append(Spacer(1, 6 * mm))
    historia.append(tabela_itens(itens))
    historia.append(Spacer(1, 4 * mm))
    historia.append(Paragraph("(*) Anexar notas fiscais ou recibos válidos.", styles["nota"]))

    if payload["observacoes"].strip():
        conclusao = payload["observacoes"].strip()
    else:
        conclusao = (
            f"Nestes termos, os produtos entregues estão de acordo com o Pregão Eletrônico nº {termo['pregaoNumero']} "
            f"e totalizam o valor de R$ {formatar_moeda(total)}. Declaro ainda que o produto recebido está de acordo "
            f"com os padrões de qualidade aceitos por esta instituição, pelo qual concedemos a aceitabilidade, "
            f"comprometendo-nos a dar a destinação final aos produtos recebidos."
        )
    historia.append(Paragraph(conclusao, styles["corpo"]))
    historia.append(Spacer(1, 18 * mm))
    historia.append(Paragraph(f"{termo['municipioUf']}, {formatar_data(termo['dataRecebimentoIso'])}", styles["cidade"]))
    historia.append(Spacer(1, 14 * mm))
    historia.append(Paragraph("________________________________________", styles["assinatura"]))
    historia.append(Paragraph(cargo_extenso(termo["cargoResponsavel"]), styles["assinatura"]))

    doc.build(historia, onFirstPage=on_page, onLaterPages=on_page)


def main():
    if len(sys.argv) < 3:
        print(json.dumps({"ok": False, "error": "missing_args"}))
        return

    payload_path = Path(sys.argv[1])
    output_path = Path(sys.argv[2])
    template_path = Path(__file__).resolve().parent.parent / "public" / "teste.pdf"

    payload = json.loads(payload_path.read_text())
    gerar_pdf(payload, output_path, template_path)
    print(json.dumps({"ok": True, "output": str(output_path)}))


if __name__ == "__main__":
    main()
