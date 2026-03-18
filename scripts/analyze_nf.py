#!/usr/bin/env python3
import json
import re
import sys
from collections import defaultdict

import fitz
import numpy as np
from rapidocr_onnxruntime import RapidOCR


UNIDADES = {"UND", "UN", "CX", "PC", "PCT", "KG", "LT", "L", "M", "PAR", "KIT"}
OCR_ENGINE = RapidOCR()


def limpar(texto):
    return re.sub(r"\s+", " ", texto or "").strip()


def parse_numero(valor):
    if not valor:
        return 0.0
    valor = valor.replace(".", "").replace(",", ".")
    try:
        return float(valor)
    except Exception:
        return 0.0


def campo(valor, confianca, fonte):
    return {"valor": limpar(valor), "confianca": confianca, "fonte": fonte}


def agrupar_linhas(page):
    rows = defaultdict(list)
    for x0, y0, x1, y1, word, *_rest in page.get_text("words"):
        key = round(y0 / 2.5) * 2.5
        rows[key].append((x0, word))

    linhas = []
    for y in sorted(rows.keys()):
        partes = sorted(rows[y], key=lambda item: item[0])
        texto = limpar(" ".join(word for _x, word in partes))
        if texto:
            linhas.append({"y": y, "texto": texto, "partes": partes})
    return linhas


def detectar_campos(linhas, fonte):
    texto_total = "\n".join(l["texto"] for l in linhas)
    upper_total = texto_total.upper()
    bloco_emitente = upper_total.split("DESTINATARIO/REMETENTE")[0]
    contrato = None
    fornecedor = None
    cnpj = None
    pregao = None

    emitente_linhas = bloco_emitente.split("\n")
    for idx, linha in enumerate(emitente_linhas):
        if re.search(r"(COMERCIO|SERVICOS|VESTUARIO)", linha, re.I):
            prox = " ".join(emitente_linhas[idx:idx + 5])
            if "LTDA" in prox:
                fornecedor = campo(f"{linha} LTDA (FILIAL)", "media", fonte)
                break

    for idx, linha in enumerate(emitente_linhas):
        if fornecedor is None and "LTDA" in linha:
            anterior = emitente_linhas[idx - 1] if idx > 0 else ""
            nome = limpar(f"{anterior} {linha}")
            nome = re.sub(r"^(?:DANFE|DOCUMENTO|AUXILIAR|FISCAL|ELETRONICA|0-ENTRADA|1-SAIDA|SERIE:?2|NF-E)\s*", "", nome, flags=re.I)
            if len(nome) > 8:
                fornecedor = campo(nome, "media", fonte)
                break

    for idx, linha in enumerate(emitente_linhas):
        if re.search(r"CNPJ/CPF", linha, re.I):
            candidatos = emitente_linhas[idx:idx + 3]
            for cand in candidatos:
                m = re.search(r"(\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2})", cand)
                if m:
                    cnpj = campo(m.group(1), "alta", fonte)
                    break
            if cnpj:
                break

    m = re.search(r"CONTRATO\s*N?\s*([0-9]{1,5}/[0-9]{4})", upper_total, re.I)
    if m:
        contrato = campo(m.group(1), "alta", fonte)

    m = re.search(r"(?:PREGAO|PRECO)\s*N?\s*([0-9]{1,5}/[0-9]{4})", upper_total, re.I)
    if m:
        pregao = campo(m.group(1), "media", fonte)

    for idx, linha in enumerate(linhas):
        texto = linha["texto"]

        if contrato is None:
            m = re.search(r"(?:contrato|ct)\s*(?:n[.o]|numero)?\s*[:\-]?\s*([A-Z]{0,4}-?\d{1,4}/\d{4}|[A-Z0-9\-./]{5,24})", texto, re.I)
            if m:
                contrato = campo(m.group(1), "alta", fonte)

        if cnpj is None:
            m = re.search(r"(\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2})", texto)
            if m:
                cnpj = campo(m.group(1), "alta" if re.search(r"cnpj", texto, re.I) else "media", fonte)

        if pregao is None:
            m = re.search(r"preg[aã]o\s+(?:eletr[oô]nico\s*)?(?:n[.o]|numero)?\s*[:\-]?\s*([A-Z0-9\-./]{3,24})", texto, re.I)
            if m:
                pregao = campo(m.group(1), "alta", fonte)

        if fornecedor is None:
            m = re.search(r"(?:razao social|nome/razao social|emitente|fornecedor|prestador)\s*[:\-]?\s*(.+)$", texto, re.I)
            if m and len(limpar(m.group(1))) > 4:
                fornecedor = campo(m.group(1), "alta", fonte)
            elif re.search(r"(?:razao social|emitente|fornecedor)", texto, re.I) and idx + 1 < len(linhas):
                prox = linhas[idx + 1]["texto"]
                if re.search(r"\b(LTDA|ME|EPP|EIRELI|S/A|SA|COMERCIO|INDUSTRIA|SERVICOS|DISTRIBUIDORA)\b", prox, re.I):
                    fornecedor = campo(prox, "media", fonte)

    if fornecedor is None:
        for linha in linhas:
            texto = linha["texto"]
            if re.search(r"\b(LTDA|ME|EPP|EIRELI|S/A|SA|COMERCIO|INDUSTRIA|SERVICOS|DISTRIBUIDORA)\b", texto, re.I):
                fornecedor = campo(texto, "baixa", fonte)
                break

    return {
        "contrato": contrato,
        "fornecedor": fornecedor,
        "cnpj": cnpj,
        "pregaoEletronico": pregao,
    }


def parse_item_from_text(texto):
    texto = limpar(texto)
    patterns = [
        re.compile(r"^(\d{1,6})\s+(.+?)\s+(UND|UN|CX|PC|PCT|KG|LT|L|M|PAR|KIT)\s+(\d+(?:[.,]\d+)?)\s+(\d+(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{2}))\s+(\d+(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{2}))$", re.I),
        re.compile(r"^(\d{1,6})\s+(.+?)\s+(\d+(?:[.,]\d+)?)\s+(UND|UN|CX|PC|PCT|KG|LT|L|M|PAR|KIT)\s+(\d+(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{2}))\s+(\d+(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{2}))$", re.I),
    ]

    for idx, pattern in enumerate(patterns):
        m = pattern.match(texto)
        if not m:
            continue
        if idx == 0:
            codigo, descricao, unidade, qtd, valor_unit, _valor_total = m.groups()
        else:
            codigo, descricao, qtd, unidade, valor_unit, _valor_total = m.groups()
        qtd_num = parse_numero(qtd)
        return {
            "codigo": codigo,
            "descricao": limpar(descricao),
            "unidade": unidade.upper(),
            "quantidadeSolicitada": qtd_num,
            "quantidadeRecebida": qtd_num,
            "valorUnitario": parse_numero(valor_unit),
            "status": "OK",
        }

    tokens = texto.split()
    if len(tokens) >= 6 and re.fullmatch(r"\d{1,6}", tokens[0]):
        numero_tokens = [t for t in tokens if re.fullmatch(r"\d+(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d+)", t)]
        unidade = next((t for t in tokens if t.upper() in UNIDADES), None)
        if len(numero_tokens) >= 2 and unidade:
            codigo = tokens[0]
            idx_unidade = tokens.index(unidade)
            descricao = " ".join(tokens[1:idx_unidade]).strip()
            qtd_token = tokens[idx_unidade + 1] if idx_unidade + 1 < len(tokens) else "1"
            return {
                "codigo": codigo,
                "descricao": limpar(descricao),
                "unidade": unidade.upper(),
                "quantidadeSolicitada": parse_numero(qtd_token),
                "quantidadeRecebida": parse_numero(qtd_token),
                "valorUnitario": parse_numero(numero_tokens[-2]),
                "status": "OK",
            }

    return None


def detectar_itens(linhas):
    def extrair_codigo(texto):
        m = re.search(r"\b(\d{5,6})\b", limpar(texto or ""))
        return m.group(1) if m else None

    itens_por_codigo = []
    codigos_vistos = set()
    for idx, linha in enumerate(linhas):
        codigo_linha = extrair_codigo(linha["texto"])
        if not codigo_linha or codigo_linha in codigos_vistos:
            continue

        anteriores = [linhas[j]["texto"] for j in range(max(0, idx - 5), idx)]
        desc_line = next((x for x in reversed(anteriores) if re.search(r"(MARIZOPOLIS|ANOS|CAMISETA|BERMUDA|JAQUETA)", x, re.I)), "")
        detail_line = next((x for x in reversed(anteriores) if re.search(r"\bUN\b", x)), "")
        qty_line = next(
            (
                x
                for x in reversed(anteriores)
                if len(re.findall(r"\d+(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d+)", x)) >= 2 and " UN " not in f" {x} "
            ),
            desc_line,
        )

        if not desc_line or not detail_line:
            continue

        unidade_match = re.search(r"\b(UND|UN|CX|PC|PCT|KG|LT|L|M|PAR|KIT)\b", detail_line, re.I)
        qtd_nums_desc = re.findall(r"\d+(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d+)", desc_line)
        qtd_nums = qtd_nums_desc if len(qtd_nums_desc) >= 2 else re.findall(r"\d+(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d+)", qty_line)
        descricao = re.sub(r"\s+\d+(?:[.,]\d+)?\s+\d+(?:\.\d{3})*,\d{2}.*$", "", desc_line).strip()
        descricao = re.sub(r"\s+", " ", descricao).strip(" -")

        if unidade_match and len(qtd_nums) >= 2 and descricao:
            itens_por_codigo.append({
                "codigo": codigo_linha,
                "descricao": descricao,
                "unidade": unidade_match.group(1).upper(),
                "quantidadeSolicitada": parse_numero(qtd_nums[0]),
                "quantidadeRecebida": parse_numero(qtd_nums[0]),
                "valorUnitario": parse_numero(qtd_nums[1]),
                "status": "OK",
            })
            codigos_vistos.add(codigo_linha)

    if itens_por_codigo:
        return itens_por_codigo

    itens = []
    ultimo = None

    for linha in linhas:
        texto = linha["texto"]
        if re.search(r"^(codigo|c[oó]digo).*descri", texto, re.I):
            continue
        if re.search(r"^(total|base|valor|imposto|tributo|chave|dados adicionais)", texto, re.I):
            continue

        item = parse_item_from_text(texto)
        if item:
            itens.append(item)
            ultimo = item
            continue

        if ultimo and len(texto) > 5 and not re.search(r"\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}", texto):
            if not re.search(r"\b(?:total|cfop|ncm|tributo|valor|icms|ipi|pis|cofins)\b", texto, re.I):
                ultimo["descricao"] = limpar(f"{ultimo['descricao']} {texto}")

    return itens


def ocr_page(page):
    pix = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
    img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    resultado, _vis = OCR_ENGINE(img)
    if not resultado:
        return []

    rows = defaultdict(list)
    for item in resultado:
        box, text, _score = item
        xs = [p[0] for p in box]
        ys = [p[1] for p in box]
        x = min(xs)
        y = sum(ys) / len(ys)
        key = round(y / 8) * 8
        rows[key].append((x, text))

    linhas = []
    for y in sorted(rows.keys()):
        partes = sorted(rows[y], key=lambda item: item[0])
        texto = limpar(" ".join(word for _x, word in partes))
        if texto:
            linhas.append({"y": y, "texto": texto, "partes": partes})
    return linhas


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "missing_path"}))
        return

    path = sys.argv[1]
    doc = fitz.open(path)
    linhas = []
    fonte = "pdf"
    for page in doc:
        linhas.extend(agrupar_linhas(page))

    if not linhas:
        fonte = "ocr"
        for page in doc:
            linhas.extend(ocr_page(page))

    texto = "\n".join(linha["texto"] for linha in linhas)
    campos = detectar_campos(linhas, fonte)
    itens = detectar_itens(linhas)

    print(
        json.dumps(
            {
                "ok": True,
                "texto": texto,
                "extracao": campos,
                "itens": itens,
            },
            ensure_ascii=True,
        )
    )


if __name__ == "__main__":
    main()
