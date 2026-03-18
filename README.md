# FiscalApp (MVP local-first)

Implementacao inicial baseada nas instrucoes do `FiscalApp.pdf`, com foco no fluxo:

1. Importar NF/Solicitacao
2. Conferir itens
3. Gerar oficio de atesto em PDF
4. Armazenar junto dos anexos em estrutura por ano/contrato

## Stack aplicada

- Desktop: Tauri 2 (`src-tauri`)
- Frontend: React + TypeScript + Vite
- Banco local: SQLite via Prisma (schema pronto)
- OCR local: Tesseract.js
- PDF: pdf-lib

## Funcionalidades implementadas

- Dashboard com KPIs:
  - contratos ativos
  - ocorrencias abertas
  - prazos proximos
  - documentos sem tag
- Busca global ("busca em crise") em documentos, ocorrencias e diario.
- Modulos com navegacao lateral:
  - Dashboard
  - Recebimentos
  - Ocorrencias
  - Diario
- Persistencia local com `localStorage` para:
  - historico de recebimentos
  - ocorrencias com timeline
  - diario de fiscalizacao
- Fluxo completo de recebimento.
- Cadastro rapido dos dados do contrato.
- Importacao de documentos (NF/Solicitacao).
- OCR local sob demanda (`Rodar OCR Local`).
- Sugestao automatica de itens para conferencia por parsing de texto.
- Ajuste manual de quantidades recebidas com status automatico:
  - `OK`
  - `DIVERGE`
  - `AUSENTE`
- Geracao de oficio em PDF com dados do contrato e tabela de itens conferidos.
- Armazenamento local no padrao do PDF:
  - `~/FiscalDoc/Recebimentos/<ANO>/<CONTRATO_FORNECEDOR>/`
- Fallback para navegador: baixa os PDFs via download.

## Estrutura criada

- `src/App.tsx`: shell do app + dashboard + recebimentos + ocorrencias + diario
- `src/lib/localStore.ts`: persistencia local do estado
- `src/services/recebimentoService.ts`: orquestracao do processo
- `src/services/pdfService.ts`: geracao do oficio
- `src/services/ocrService.ts`: OCR local
- `src/services/storageService.ts`: escrita local no `Home` via plugin FS do Tauri
- `src/lib/itemParser.ts`: parser simples de itens
- `src/lib/oficioTemplate.ts`: template textual do oficio
- `prisma/schema.prisma`: modelos `Contrato`, `Recebimento`, `RecebimentoItem`

## Como rodar

Prerequisitos: Node.js 20+, Rust, Tauri CLI prerequisites do SO.

```bash
cp .env.example .env
npm install
npm run dev
```

Para executar como desktop Tauri:

```bash
npm run tauri dev
```

## Observacoes

- O parser de itens esta em versao inicial (regex). Pode ser refinado para layouts reais de NF/Solicitacao.
- O OCR local depende da qualidade dos arquivos e pode exigir ajustes por tipo de documento.
- O schema Prisma foi preparado; a persistencia no SQLite ainda nao foi conectada na UI (proximo passo natural).
