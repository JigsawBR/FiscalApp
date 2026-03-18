import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { filtrarExtracaoValida, filtrarItensValidos, formatarExtracaoNf, formatarItemExtraido } from "./lib/fieldFormatters";
import { loadJson, saveJson } from "./lib/localStore";
import { extrairCamposNf, textoPareceFraco } from "./services/nfParserService";
import { extrairTextoPdf, renderizarPaginasPdfComoImagens } from "./services/pdfTextService";
import { analisarNfLocal } from "./services/localNfAnalysisService";
import { concluirRecebimento, montarDocumentoImportado, sugerirItens } from "./services/recebimentoService";
import { extrairTextoLocal } from "./services/ocrService";
import { estaEmTauri } from "./services/storageService";
import type {
  CargoResponsavel,
  ContratoInput,
  Criticidade,
  DiarioRegistro,
  DiarioTipo,
  DocumentoImportado,
  ExtracaoNf,
  ItemConferencia,
  Ocorrencia,
  RecebimentoRegistro,
  StatusOcorrencia,
  TermoRecebimentoData
} from "./types";

type Modulo = "DASHBOARD" | "RECEBIMENTOS" | "OCORRENCIAS" | "DIARIO";

const STORAGE_KEYS = {
  recebimentos: "fiscalapp.recebimentos",
  ocorrencias: "fiscalapp.ocorrencias",
  diario: "fiscalapp.diario"
};

const contratoInicial: ContratoInput = {
  numero: "CT-045/2026",
  fornecedor: "SegTech Ltda",
  cnpj: "00.000.000/0001-00",
  objeto: "Fornecimento de equipamentos"
};

const ocorrenciaInicial = {
  titulo: "",
  contratoNumero: "CT-045/2026",
  tipo: "Atraso na entrega",
  criticidade: "MEDIA" as Criticidade,
  prazoRespostaIso: new Date().toISOString().slice(0, 10),
  descricao: "",
  documentoRelacionado: ""
};

const diarioInicial = {
  contratoNumero: "CT-045/2026",
  tipo: "VISTORIA" as DiarioTipo,
  descricao: ""
};

const termoInicial: TermoRecebimentoData = {
  nomeResponsavel: "Jose Matheus de Almeida Silva",
  cpfResponsavel: "132.901.664-57",
  cargoResponsavel: "FISCAL_DE_CONTRATOS",
  municipioUf: "Marizopolis-PB",
  pregaoNumero: "00026/2025",
  dataRecebimentoIso: new Date().toISOString().slice(0, 10)
};

const extracaoInicial: ExtracaoNf = {};

function gerarId(): string {
  return `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
}

function formatarData(dataIso: string): string {
  return new Date(dataIso).toLocaleString("pt-BR");
}

async function lerArquivoComoBytes(file: File): Promise<Uint8Array> {
  const buffer = await file.arrayBuffer();
  return new Uint8Array(buffer);
}

function atualizarStatus(item: ItemConferencia): ItemConferencia {
  if (item.quantidadeRecebida <= 0) {
    return { ...item, status: "AUSENTE" };
  }

  if (item.quantidadeRecebida !== item.quantidadeSolicitada) {
    return { ...item, status: "DIVERGE" };
  }

  return { ...item, status: "OK" };
}

function aplicarExtracaoContrato(atual: ContratoInput, extracao: ExtracaoNf): ContratoInput {
  return {
    numero: extracao.contrato?.valor || atual.numero,
    fornecedor: extracao.fornecedor?.valor || atual.fornecedor,
    cnpj: extracao.cnpj?.valor || atual.cnpj,
    objeto: atual.objeto
  };
}

function aplicarExtracaoTermo(atual: TermoRecebimentoData, extracao: ExtracaoNf): TermoRecebimentoData {
  return {
    ...atual,
    pregaoNumero: extracao.pregaoEletronico?.valor || atual.pregaoNumero
  };
}

function resumirExtracao(extracao: ExtracaoNf): string {
  const partes = [
    extracao.contrato ? `contrato: ${extracao.contrato.valor}` : "",
    extracao.fornecedor ? `empresa: ${extracao.fornecedor.valor}` : "",
    extracao.cnpj ? `cnpj: ${extracao.cnpj.valor}` : "",
    extracao.pregaoEletronico ? `pregao: ${extracao.pregaoEletronico.valor}` : ""
  ].filter(Boolean);

  if (partes.length === 0) {
    return "Nenhum campo principal foi detectado automaticamente.";
  }

  return `Campos detectados: ${partes.join(" | ")}`;
}

function resumirValidacao(camposInvalidos: string[], itensDescartados: number): string {
  const partes: string[] = [];
  if (camposInvalidos.length > 0) {
    partes.push(`campos ignorados por validacao: ${camposInvalidos.join(", ")}`);
  }
  if (itensDescartados > 0) {
    partes.push(`itens descartados por validacao: ${itensDescartados}`);
  }
  return partes.length > 0 ? ` | ${partes.join(" | ")}` : "";
}

function estaVazio(valor: string): boolean {
  return !valor.trim();
}

function listarPendenciasObrigatorias(contrato: ContratoInput, termo: TermoRecebimentoData, itens: ItemConferencia[]): string[] {
  const pendencias: string[] = [];
  if (estaVazio(contrato.numero)) {
    pendencias.push("Dados do contrato > Numero");
  }
  if (estaVazio(contrato.fornecedor)) {
    pendencias.push("Dados do contrato > Fornecedor");
  }
  if (estaVazio(contrato.cnpj)) {
    pendencias.push("Dados do contrato > CNPJ");
  }
  if (estaVazio(contrato.objeto)) {
    pendencias.push("Dados do contrato > Objeto");
  }
  if (estaVazio(termo.nomeResponsavel)) {
    pendencias.push("Modelo do termo > Nome do responsavel");
  }
  if (estaVazio(termo.cpfResponsavel)) {
    pendencias.push("Modelo do termo > CPF do responsavel");
  }
  if (estaVazio(termo.pregaoNumero)) {
    pendencias.push("Modelo do termo > Pregao eletronico");
  }
  if (estaVazio(termo.municipioUf)) {
    pendencias.push("Modelo do termo > Municipio-UF");
  }
  if (estaVazio(termo.dataRecebimentoIso)) {
    pendencias.push("Modelo do termo > Data do recebimento");
  }
  if (itens.length === 0) {
    pendencias.push("Conferencia de itens > ao menos 1 item valido");
  }
  return pendencias;
}

function mergeExtracao(base: ExtracaoNf, incoming: ExtracaoNf): ExtracaoNf {
  return {
    contrato: incoming.contrato ?? base.contrato,
    fornecedor: incoming.fornecedor ?? base.fornecedor,
    cnpj: incoming.cnpj ?? base.cnpj,
    pregaoEletronico: incoming.pregaoEletronico ?? base.pregaoEletronico
  };
}

function mergeItensPorChave(base: ItemConferencia[], incoming: ItemConferencia[]): ItemConferencia[] {
  const byKey = new Map<string, ItemConferencia>();
  for (const item of base) {
    const chave = `${item.codigo}|${item.descricao}|${item.unidade}`;
    byKey.set(chave, item);
  }
  for (const item of incoming) {
    const chave = `${item.codigo}|${item.descricao}|${item.unidade}`;
    if (!byKey.has(chave)) {
      byKey.set(chave, item);
    }
  }
  return Array.from(byKey.values());
}

export default function App() {
  const [moduloAtivo, setModuloAtivo] = useState<Modulo>("DASHBOARD");
  const [buscaGlobal, setBuscaGlobal] = useState("");

  const [contrato, setContrato] = useState<ContratoInput>(contratoInicial);
  const [termo, setTermo] = useState<TermoRecebimentoData>(termoInicial);
  const [numeroOficio, setNumeroOficio] = useState("012");
  const [observacoes, setObservacoes] = useState("");
  const [documentos, setDocumentos] = useState<DocumentoImportado[]>([]);
  const [itens, setItens] = useState<ItemConferencia[]>([]);
  const [extracaoNf, setExtracaoNf] = useState<ExtracaoNf>(extracaoInicial);
  const [textoExtraidoPreview, setTextoExtraidoPreview] = useState("");

  const [recebimentos, setRecebimentos] = useState<RecebimentoRegistro[]>(() =>
    loadJson<RecebimentoRegistro[]>(STORAGE_KEYS.recebimentos, [])
  );
  const [ocorrencias, setOcorrencias] = useState<Ocorrencia[]>(() => loadJson<Ocorrencia[]>(STORAGE_KEYS.ocorrencias, []));
  const [diario, setDiario] = useState<DiarioRegistro[]>(() => loadJson<DiarioRegistro[]>(STORAGE_KEYS.diario, []));

  const [novaOcorrencia, setNovaOcorrencia] = useState(ocorrenciaInicial);
  const [novoEvento, setNovoEvento] = useState<Record<string, string>>({});
  const [novoDiario, setNovoDiario] = useState(diarioInicial);

  const [processando, setProcessando] = useState(false);
  const [statusExecucao, setStatusExecucao] = useState("Pronto para uso.");
  const [mostrarErrosObrigatorios, setMostrarErrosObrigatorios] = useState(false);

  useEffect(() => saveJson(STORAGE_KEYS.recebimentos, recebimentos), [recebimentos]);
  useEffect(() => saveJson(STORAGE_KEYS.ocorrencias, ocorrencias), [ocorrencias]);
  useEffect(() => saveJson(STORAGE_KEYS.diario, diario), [diario]);

  const totaisConferencia = useMemo(
    () => ({
      ok: itens.filter((i) => i.status === "OK").length,
      diverge: itens.filter((i) => i.status === "DIVERGE").length,
      ausente: itens.filter((i) => i.status === "AUSENTE").length
    }),
    [itens]
  );

  const contratosAtivos = useMemo(() => {
    const numeros = new Set(recebimentos.map((r) => r.contrato.numero));
    if (contrato.numero.trim()) {
      numeros.add(contrato.numero.trim());
    }
    return numeros.size;
  }, [recebimentos, contrato.numero]);

  const ocorrenciasAbertas = useMemo(
    () => ocorrencias.filter((o) => o.status !== "RESOLVIDA").length,
    [ocorrencias]
  );

  const vencimentosProximos = useMemo(() => {
    const hoje = new Date();
    const limite = new Date();
    limite.setDate(hoje.getDate() + 10);
    return ocorrencias.filter((o) => {
      const prazo = new Date(o.prazoRespostaIso);
      return prazo >= hoje && prazo <= limite && o.status !== "RESOLVIDA";
    }).length;
  }, [ocorrencias]);

  const docsSemTag = useMemo(
    () => documentos.filter((d) => !d.nomeArquivo.toLowerCase().includes("nf") && !d.nomeArquivo.toLowerCase().includes("solicit")).length,
    [documentos]
  );

  const resultadosBusca = useMemo(() => {
    const termo = buscaGlobal.trim().toLowerCase();
    if (!termo) {
      return { docs: [] as string[], ocorrencias: [] as string[], diario: [] as string[] };
    }

    const docs = recebimentos
      .flatMap((r) => r.documentos.map((d) => `${d.nomeArquivo} (${r.contrato.numero})`))
      .filter((x) => x.toLowerCase().includes(termo))
      .slice(0, 6);

    const ocorrenciasFiltradas = ocorrencias
      .filter((o) => `${o.titulo} ${o.descricao} ${o.contratoNumero}`.toLowerCase().includes(termo))
      .map((o) => `${o.titulo} [${o.status}]`)
      .slice(0, 6);

    const diarioFiltrado = diario
      .filter((d) => `${d.descricao} ${d.contratoNumero}`.toLowerCase().includes(termo))
      .map((d) => `${d.tipo} - ${d.contratoNumero}`)
      .slice(0, 6);

    return { docs, ocorrencias: ocorrenciasFiltradas, diario: diarioFiltrado };
  }, [buscaGlobal, recebimentos, ocorrencias, diario]);

  const obrigatoriosInvalidos = {
    contratoNumero: estaVazio(contrato.numero),
    contratoFornecedor: estaVazio(contrato.fornecedor),
    contratoCnpj: estaVazio(contrato.cnpj),
    contratoObjeto: estaVazio(contrato.objeto),
    termoNome: estaVazio(termo.nomeResponsavel),
    termoCpf: estaVazio(termo.cpfResponsavel),
    termoPregao: estaVazio(termo.pregaoNumero),
    termoMunicipio: estaVazio(termo.municipioUf),
    termoData: estaVazio(termo.dataRecebimentoIso),
    itens: itens.length === 0
  };

  async function onSelecionarArquivos(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const files = event.target.files;
    if (!files || files.length === 0) {
      return;
    }

    setProcessando(true);
    setStatusExecucao("Importando documentos...");

    try {
      const novos: DocumentoImportado[] = [];
      let textoAcumulado = "";
      let extracaoCombinada: ExtracaoNf = {};
      let itensDetectados: ItemConferencia[] = [];
      let camposInvalidosAcumulados: string[] = [];
      let itensDescartadosAcumulados = 0;

      for (const file of Array.from(files)) {
        const bytes = await lerArquivoComoBytes(file);
        let textoExtraido = "";
        let ocrAplicado = false;
        let extracaoArquivo: ExtracaoNf = {};
        let itensArquivo: ItemConferencia[] = [];

        if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
          if (estaEmTauri()) {
            try {
              const analise = await analisarNfLocal(file.name, bytes);
              textoExtraido = analise.texto;
              const extracaoFormatada = formatarExtracaoNf(analise.extracao);
              const extracaoValidada = filtrarExtracaoValida(extracaoFormatada);
              extracaoArquivo = extracaoValidada.extracao;
              camposInvalidosAcumulados = [...camposInvalidosAcumulados, ...extracaoValidada.camposInvalidos];
              const itensFormatados = analise.itens.map(formatarItemExtraido);
              const itensValidados = filtrarItensValidos(itensFormatados);
              itensArquivo = itensValidados.itens;
              itensDescartadosAcumulados += itensValidados.itensDescartados;
            } catch (error) {
              throw new Error(`Falha no extrator local de PDF: ${String(error)}`);
            }
          } else {
            textoExtraido = await extrairTextoPdf(bytes);
            const extracaoFormatada = formatarExtracaoNf(extrairCamposNf(textoExtraido, "pdf"));
            const extracaoValidada = filtrarExtracaoValida(extracaoFormatada);
            extracaoArquivo = extracaoValidada.extracao;
            camposInvalidosAcumulados = [...camposInvalidosAcumulados, ...extracaoValidada.camposInvalidos];
            if (textoPareceFraco(textoExtraido)) {
              try {
                const imagens = await renderizarPaginasPdfComoImagens(bytes, 2);
                if (imagens.length > 0) {
                  const paginasOcr = await Promise.all(imagens.map((imagem) => extrairTextoLocal(imagem)));
                  textoExtraido = paginasOcr.join("\n\n");
                  const extracaoOcr = filtrarExtracaoValida(formatarExtracaoNf(extrairCamposNf(textoExtraido, "ocr")));
                  extracaoArquivo = extracaoOcr.extracao;
                  camposInvalidosAcumulados = [...camposInvalidosAcumulados, ...extracaoOcr.camposInvalidos];
                  ocrAplicado = true;
                }
              } catch {
                // Mantem o texto nativo quando o OCR nao consegue processar PDF diretamente.
              }
            }
          }
        } else if (file.type.startsWith("text/")) {
          textoExtraido = await file.text();
          const extracaoManual = filtrarExtracaoValida(formatarExtracaoNf(extrairCamposNf(textoExtraido, "manual")));
          extracaoArquivo = extracaoManual.extracao;
          camposInvalidosAcumulados = [...camposInvalidosAcumulados, ...extracaoManual.camposInvalidos];
        } else if (file.type.startsWith("image/")) {
          textoExtraido = await extrairTextoLocal(bytes);
          const extracaoImagem = filtrarExtracaoValida(formatarExtracaoNf(extrairCamposNf(textoExtraido, "ocr")));
          extracaoArquivo = extracaoImagem.extracao;
          camposInvalidosAcumulados = [...camposInvalidosAcumulados, ...extracaoImagem.camposInvalidos];
          ocrAplicado = true;
        }

        textoAcumulado += `\n${textoExtraido}`;
        novos.push(montarDocumentoImportado({ nomeArquivo: file.name, mimeType: file.type, bytes, textoExtraido }));
        if (itensArquivo.length > 0) {
          itensDetectados = mergeItensPorChave(itensDetectados, itensArquivo);
        }
        extracaoCombinada = mergeExtracao(extracaoCombinada, extracaoArquivo);

        if (ocrAplicado) {
          setStatusExecucao(`Importando documentos... OCR aplicado em ${file.name}`);
        }
      }

      setDocumentos((prev) => {
        const combinados = [...prev, ...novos];
        if (itensDetectados.length > 0) {
          setItens(itensDetectados);
        } else {
          const sugeridos = sugerirItens(combinados).map(formatarItemExtraido);
          const itensValidados = filtrarItensValidos(sugeridos);
          itensDescartadosAcumulados += itensValidados.itensDescartados;
          setItens(itensValidados.itens);
        }
        return combinados;
      });
      const extracaoTextoCombinado = filtrarExtracaoValida(formatarExtracaoNf(extrairCamposNf(textoAcumulado, "pdf")));
      camposInvalidosAcumulados = [...camposInvalidosAcumulados, ...extracaoTextoCombinado.camposInvalidos];
      const extracao = mergeExtracao(extracaoTextoCombinado.extracao, extracaoCombinada);
      setTextoExtraidoPreview(textoAcumulado.trim());
      setExtracaoNf((prev) => mergeExtracao(prev, extracao));
      setContrato((prev) => aplicarExtracaoContrato(prev, extracao));
      setTermo((prev) => aplicarExtracaoTermo(prev, extracao));

      const camposInvalidos = Array.from(new Set(camposInvalidosAcumulados));
      setStatusExecucao(
        `Documentos importados e classificados. ${resumirExtracao(extracao)}${resumirValidacao(camposInvalidos, itensDescartadosAcumulados)}`
      );
    } catch (error) {
      setStatusExecucao(`Falha ao importar: ${String(error)}`);
    } finally {
      setProcessando(false);
      event.target.value = "";
    }
  }

  async function onRodarOcr(): Promise<void> {
    if (documentos.length === 0) {
      setStatusExecucao("Importe ao menos um documento para rodar OCR.");
      return;
    }

    setProcessando(true);
    setStatusExecucao("Executando OCR local...");

    try {
      const atualizados: DocumentoImportado[] = [];
      for (const doc of documentos) {
        const texto = await extrairTextoLocal(doc.bytes);
        atualizados.push({ ...doc, textoExtraido: texto });
      }

      setDocumentos(atualizados);
      const itensOcr = filtrarItensValidos(sugerirItens(atualizados).map(formatarItemExtraido));
      setItens(itensOcr.itens);
      setTextoExtraidoPreview(atualizados.map((doc) => doc.textoExtraido).join("\n\n").trim());
      const extracaoOcr = filtrarExtracaoValida(formatarExtracaoNf(extrairCamposNf(atualizados.map((doc) => doc.textoExtraido).join("\n"), "ocr")));
      const extracao = extracaoOcr.extracao;
      setExtracaoNf(extracao);
      setContrato((prev) => aplicarExtracaoContrato(prev, extracao));
      setTermo((prev) => aplicarExtracaoTermo(prev, extracao));
      setStatusExecucao(`OCR concluido e itens atualizados. ${resumirExtracao(extracao)}${resumirValidacao(extracaoOcr.camposInvalidos, itensOcr.itensDescartados)}`);
    } catch (error) {
      setStatusExecucao(`Falha no OCR: ${String(error)}`);
    } finally {
      setProcessando(false);
    }
  }

  function atualizarQuantidade(index: number, valor: number): void {
    setItens((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) {
          return item;
        }
        return atualizarStatus({ ...item, quantidadeRecebida: Number.isNaN(valor) ? 0 : valor });
      })
    );
  }

  function atualizarValorUnitario(index: number, valor: number): void {
    setItens((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) {
          return item;
        }
        return { ...item, valorUnitario: Number.isNaN(valor) ? 0 : valor };
      })
    );
  }

  function atualizarTextoItem(index: number, campo: "codigo" | "descricao" | "unidade", valor: string): void {
    setItens((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) {
          return item;
        }
        return { ...item, [campo]: valor };
      })
    );
  }

  async function onConcluirRecebimento(): Promise<void> {
    if (documentos.length === 0) {
      setStatusExecucao("Importe NF/Solicitacao antes de concluir.");
      return;
    }

    setMostrarErrosObrigatorios(true);
    const pendencias = listarPendenciasObrigatorias(contrato, termo, itens);
    if (pendencias.length > 0) {
      setStatusExecucao(`Campos obrigatorios pendentes: ${pendencias.join(" | ")}`);
      return;
    }

    setProcessando(true);
    setStatusExecucao("Gerando oficio e salvando recebimento...");

    try {
      const resultado = await concluirRecebimento({ contrato, termo, numeroOficio, observacoes, documentos, itens });

      const registro: RecebimentoRegistro = {
        id: gerarId(),
        dataIso: new Date().toISOString(),
        contrato,
        termo,
        numeroOficio,
        observacoes,
        destino: resultado.destino,
        itens,
        documentos: documentos.map((d) => ({ nomeArquivo: d.nomeArquivo, tipo: d.tipo }))
      };

      setRecebimentos((prev) => [registro, ...prev].slice(0, 50));
      setStatusExecucao(`Recebimento concluido. Destino: ${resultado.destino}`);
    } catch (error) {
      setStatusExecucao(`Erro ao concluir recebimento: ${String(error)}`);
    } finally {
      setProcessando(false);
    }
  }

  function criarOcorrencia(): void {
    if (!novaOcorrencia.titulo.trim() || !novaOcorrencia.descricao.trim()) {
      setStatusExecucao("Informe titulo e descricao da ocorrencia.");
      return;
    }

    const registro: Ocorrencia = {
      id: gerarId(),
      contratoNumero: novaOcorrencia.contratoNumero,
      titulo: novaOcorrencia.titulo,
      tipo: novaOcorrencia.tipo,
      criticidade: novaOcorrencia.criticidade,
      prazoRespostaIso: novaOcorrencia.prazoRespostaIso,
      status: "ABERTA",
      descricao: novaOcorrencia.descricao,
      documentoRelacionado: novaOcorrencia.documentoRelacionado,
      eventos: [
        {
          id: gerarId(),
          dataIso: new Date().toISOString(),
          descricao: "Ocorrencia aberta"
        }
      ]
    };

    setOcorrencias((prev) => [registro, ...prev]);
    setNovaOcorrencia(ocorrenciaInicial);
    setStatusExecucao("Ocorrencia registrada.");
  }

  function atualizarStatusOcorrencia(id: string, status: StatusOcorrencia): void {
    setOcorrencias((prev) =>
      prev.map((oc) => {
        if (oc.id !== id) {
          return oc;
        }

        return {
          ...oc,
          status,
          eventos: [...oc.eventos, { id: gerarId(), dataIso: new Date().toISOString(), descricao: `Status alterado para ${status}` }]
        };
      })
    );
  }

  function adicionarEventoOcorrencia(id: string): void {
    const valor = (novoEvento[id] || "").trim();
    if (!valor) {
      return;
    }

    setOcorrencias((prev) =>
      prev.map((oc) => {
        if (oc.id !== id) {
          return oc;
        }

        return {
          ...oc,
          eventos: [...oc.eventos, { id: gerarId(), dataIso: new Date().toISOString(), descricao: valor }]
        };
      })
    );

    setNovoEvento((prev) => ({ ...prev, [id]: "" }));
  }

  function adicionarDiario(): void {
    if (!novoDiario.descricao.trim()) {
      setStatusExecucao("Descricao do diario obrigatoria.");
      return;
    }

    const reg: DiarioRegistro = {
      id: gerarId(),
      dataIso: new Date().toISOString(),
      contratoNumero: novoDiario.contratoNumero,
      tipo: novoDiario.tipo,
      descricao: novoDiario.descricao
    };

    setDiario((prev) => [reg, ...prev]);
    setNovoDiario(diarioInicial);
    setStatusExecucao("Registro de diario salvo.");
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <div>
          <h1>FiscalApp</h1>
          <p>Local-first para fiscal de contratos</p>
        </div>

        <nav>
          <button className={moduloAtivo === "DASHBOARD" ? "nav active" : "nav"} onClick={() => setModuloAtivo("DASHBOARD")}>
            Dashboard
          </button>
          <button className={moduloAtivo === "RECEBIMENTOS" ? "nav active" : "nav"} onClick={() => setModuloAtivo("RECEBIMENTOS")}>
            Recebimentos
          </button>
          <button className={moduloAtivo === "OCORRENCIAS" ? "nav active" : "nav"} onClick={() => setModuloAtivo("OCORRENCIAS")}>
            Ocorrencias
          </button>
          <button className={moduloAtivo === "DIARIO" ? "nav active" : "nav"} onClick={() => setModuloAtivo("DIARIO")}>
            Diario
          </button>
        </nav>
      </aside>

      <main className="main">
        <header className="topbar">
          <input
            value={buscaGlobal}
            onChange={(e) => setBuscaGlobal(e.target.value)}
            placeholder="Busca global por documento, ocorrencia, contrato ou diario"
          />
          <span>{estaEmTauri() ? "Tauri" : "Web"}</span>
        </header>

        {buscaGlobal.trim() ? (
          <section className="card">
            <h2>Busca em crise</h2>
            <div className="search-grid">
              <div>
                <h3>Documentos</h3>
                <ul>{resultadosBusca.docs.map((r) => <li key={r}>{r}</li>)}</ul>
              </div>
              <div>
                <h3>Ocorrencias</h3>
                <ul>{resultadosBusca.ocorrencias.map((r) => <li key={r}>{r}</li>)}</ul>
              </div>
              <div>
                <h3>Diario</h3>
                <ul>{resultadosBusca.diario.map((r) => <li key={r}>{r}</li>)}</ul>
              </div>
            </div>
          </section>
        ) : null}

        {moduloAtivo === "DASHBOARD" ? (
          <section className="content-grid">
            <div className="kpi-card">
              <span>Contratos ativos</span>
              <strong>{contratosAtivos}</strong>
            </div>
            <div className="kpi-card">
              <span>Ocorrencias abertas</span>
              <strong>{ocorrenciasAbertas}</strong>
            </div>
            <div className="kpi-card">
              <span>Prazos proximos (10 dias)</span>
              <strong>{vencimentosProximos}</strong>
            </div>
            <div className="kpi-card">
              <span>Documentos sem tag</span>
              <strong>{docsSemTag}</strong>
            </div>

            <div className="card wide">
              <h2>Documentos recentes</h2>
              <table>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Contrato</th>
                    <th>Documentos</th>
                    <th>Oficio</th>
                  </tr>
                </thead>
                <tbody>
                  {recebimentos.slice(0, 6).map((r) => (
                    <tr key={r.id}>
                      <td>{formatarData(r.dataIso)}</td>
                      <td>{r.contrato.numero}</td>
                      <td>{r.documentos.map((d) => d.nomeArquivo).join(", ")}</td>
                      <td>{r.numeroOficio}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card wide">
              <h2>Ocorrencias recentes</h2>
              <div className="cards-list">
                {ocorrencias.slice(0, 5).map((oc) => (
                  <article key={oc.id} className="occ-card">
                    <div>
                      <strong>{oc.titulo}</strong>
                      <p>{oc.contratoNumero}</p>
                    </div>
                    <span className={`pill ${oc.criticidade.toLowerCase()}`}>{oc.criticidade}</span>
                    <span>{oc.status}</span>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {moduloAtivo === "RECEBIMENTOS" ? (
          <section className="content-grid single">
            <div className="card">
              <h2>Dados do contrato</h2>
              <div className="form-grid">
                <label>
                  Numero (obrigatorio)
                  <input
                    className={mostrarErrosObrigatorios && obrigatoriosInvalidos.contratoNumero ? "field-required-invalid" : ""}
                    value={contrato.numero}
                    onChange={(e) => setContrato({ ...contrato, numero: e.target.value })}
                  />
                  {mostrarErrosObrigatorios && obrigatoriosInvalidos.contratoNumero ? <small className="required-help">Campo obrigatorio.</small> : null}
                </label>
                <label>
                  Fornecedor (obrigatorio)
                  <input
                    className={mostrarErrosObrigatorios && obrigatoriosInvalidos.contratoFornecedor ? "field-required-invalid" : ""}
                    value={contrato.fornecedor}
                    onChange={(e) => setContrato({ ...contrato, fornecedor: e.target.value })}
                  />
                  {mostrarErrosObrigatorios && obrigatoriosInvalidos.contratoFornecedor ? <small className="required-help">Campo obrigatorio.</small> : null}
                </label>
                <label>
                  CNPJ (obrigatorio)
                  <input
                    className={mostrarErrosObrigatorios && obrigatoriosInvalidos.contratoCnpj ? "field-required-invalid" : ""}
                    value={contrato.cnpj}
                    onChange={(e) => setContrato({ ...contrato, cnpj: e.target.value })}
                  />
                  {mostrarErrosObrigatorios && obrigatoriosInvalidos.contratoCnpj ? <small className="required-help">Campo obrigatorio.</small> : null}
                </label>
                <label>
                  Objeto (obrigatorio)
                  <input
                    className={mostrarErrosObrigatorios && obrigatoriosInvalidos.contratoObjeto ? "field-required-invalid" : ""}
                    value={contrato.objeto}
                    onChange={(e) => setContrato({ ...contrato, objeto: e.target.value })}
                  />
                  {mostrarErrosObrigatorios && obrigatoriosInvalidos.contratoObjeto ? <small className="required-help">Campo obrigatorio.</small> : null}
                </label>
              </div>
            </div>

            <div className="card">
              <h2>Modelo do termo (split.pdf)</h2>
              <div className="form-grid">
                <label>
                  Nome do responsavel (obrigatorio)
                  <input
                    className={mostrarErrosObrigatorios && obrigatoriosInvalidos.termoNome ? "field-required-invalid" : ""}
                    value={termo.nomeResponsavel}
                    onChange={(e) => setTermo({ ...termo, nomeResponsavel: e.target.value })}
                  />
                  {mostrarErrosObrigatorios && obrigatoriosInvalidos.termoNome ? <small className="required-help">Campo obrigatorio.</small> : null}
                </label>
                <label>
                  CPF do responsavel (obrigatorio)
                  <input
                    className={mostrarErrosObrigatorios && obrigatoriosInvalidos.termoCpf ? "field-required-invalid" : ""}
                    value={termo.cpfResponsavel}
                    onChange={(e) => setTermo({ ...termo, cpfResponsavel: e.target.value })}
                  />
                  {mostrarErrosObrigatorios && obrigatoriosInvalidos.termoCpf ? <small className="required-help">Campo obrigatorio.</small> : null}
                </label>
                <label>
                  Cargo (obrigatorio)
                  <select value={termo.cargoResponsavel} onChange={(e) => setTermo({ ...termo, cargoResponsavel: e.target.value as CargoResponsavel })}>
                    <option value="FISCAL_DE_CONTRATOS">Fiscal de Contratos</option>
                    <option value="GESTOR_DE_CONTRATOS">Gestor de Contratos</option>
                  </select>
                </label>
                <label>
                  Pregao eletronico (obrigatorio)
                  <input
                    className={mostrarErrosObrigatorios && obrigatoriosInvalidos.termoPregao ? "field-required-invalid" : ""}
                    value={termo.pregaoNumero}
                    onChange={(e) => setTermo({ ...termo, pregaoNumero: e.target.value })}
                  />
                  {mostrarErrosObrigatorios && obrigatoriosInvalidos.termoPregao ? <small className="required-help">Campo obrigatorio.</small> : null}
                </label>
                <label>
                  Municipio-UF (obrigatorio)
                  <input
                    className={mostrarErrosObrigatorios && obrigatoriosInvalidos.termoMunicipio ? "field-required-invalid" : ""}
                    value={termo.municipioUf}
                    onChange={(e) => setTermo({ ...termo, municipioUf: e.target.value })}
                  />
                  {mostrarErrosObrigatorios && obrigatoriosInvalidos.termoMunicipio ? <small className="required-help">Campo obrigatorio.</small> : null}
                </label>
                <label>
                  Data do recebimento (obrigatorio)
                  <input
                    className={mostrarErrosObrigatorios && obrigatoriosInvalidos.termoData ? "field-required-invalid" : ""}
                    type="date"
                    value={termo.dataRecebimentoIso}
                    onChange={(e) => setTermo({ ...termo, dataRecebimentoIso: e.target.value })}
                  />
                  {mostrarErrosObrigatorios && obrigatoriosInvalidos.termoData ? <small className="required-help">Campo obrigatorio.</small> : null}
                </label>
              </div>
            </div>

            <div className="card">
              <h2>Importar e processar</h2>
              <div className="row">
                <input type="file" multiple onChange={onSelecionarArquivos} disabled={processando} />
                <button onClick={onRodarOcr} disabled={processando || documentos.length === 0}>
                  Rodar OCR Local
                </button>
              </div>
              <div className="auto-grid">
                <div className="detected-card">
                  <strong>Contrato</strong>
                  <span>{extracaoNf.contrato?.valor || "Nao detectado"}</span>
                  <small>{extracaoNf.contrato ? `${extracaoNf.contrato.confianca} / ${extracaoNf.contrato.fonte}` : ""}</small>
                </div>
                <div className="detected-card">
                  <strong>Empresa</strong>
                  <span>{extracaoNf.fornecedor?.valor || "Nao detectado"}</span>
                  <small>{extracaoNf.fornecedor ? `${extracaoNf.fornecedor.confianca} / ${extracaoNf.fornecedor.fonte}` : ""}</small>
                </div>
                <div className="detected-card">
                  <strong>CNPJ</strong>
                  <span>{extracaoNf.cnpj?.valor || "Nao detectado"}</span>
                  <small>{extracaoNf.cnpj ? `${extracaoNf.cnpj.confianca} / ${extracaoNf.cnpj.fonte}` : ""}</small>
                </div>
                <div className="detected-card">
                  <strong>Pregao</strong>
                  <span>{extracaoNf.pregaoEletronico?.valor || "Nao detectado"}</span>
                  <small>{extracaoNf.pregaoEletronico ? `${extracaoNf.pregaoEletronico.confianca} / ${extracaoNf.pregaoEletronico.fonte}` : ""}</small>
                </div>
              </div>
              <ul className="list">
                {documentos.map((d) => (
                  <li key={d.nomeArquivo}>
                    {d.nomeArquivo} | {d.tipo}
                  </li>
                ))}
              </ul>
              <label>
                Texto extraido
                <textarea
                  rows={10}
                  value={textoExtraidoPreview}
                  readOnly
                  placeholder="O texto reconhecido da NF aparecera aqui para diagnostico do parser."
                />
              </label>
            </div>

            <div className="card">
              <h2>Conferencia de itens</h2>
              {mostrarErrosObrigatorios && obrigatoriosInvalidos.itens ? (
                <p className="required-help">Ao menos 1 item valido e obrigatorio para concluir o recebimento.</p>
              ) : null}
              <div className="row chips">
                <span className="pill ok">OK {totaisConferencia.ok}</span>
                <span className="pill diverge">DIVERGE {totaisConferencia.diverge}</span>
                <span className="pill ausente">AUSENTE {totaisConferencia.ausente}</span>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Codigo</th>
                    <th>Descricao</th>
                    <th>Unidade</th>
                    <th>Solicitado</th>
                    <th>Recebido</th>
                    <th>V.Unit</th>
                    <th>P.Total</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map((item, idx) => (
                    <tr key={`${item.descricao}-${idx}`}>
                      <td>
                        <input value={item.codigo} onChange={(e) => atualizarTextoItem(idx, "codigo", e.target.value)} />
                      </td>
                      <td>
                        <input value={item.descricao} onChange={(e) => atualizarTextoItem(idx, "descricao", e.target.value)} />
                      </td>
                      <td>
                        <input value={item.unidade} onChange={(e) => atualizarTextoItem(idx, "unidade", e.target.value)} />
                      </td>
                      <td>{item.quantidadeSolicitada}</td>
                      <td>
                        <input type="number" min={0} value={item.quantidadeRecebida} onChange={(e) => atualizarQuantidade(idx, Number(e.target.value))} />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={item.valorUnitario}
                          onChange={(e) => atualizarValorUnitario(idx, Number(e.target.value))}
                        />
                      </td>
                      <td>{(item.quantidadeRecebida * item.valorUnitario).toFixed(2)}</td>
                      <td>{item.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card">
              <h2>Gerar oficio e armazenar</h2>
              <div className="form-grid">
                <label>
                  Numero do oficio (opcional)
                  <input value={numeroOficio} onChange={(e) => setNumeroOficio(e.target.value)} />
                </label>
                <label>
                  Observacoes (opcional)
                  <textarea rows={3} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} />
                </label>
              </div>
              <button className="primary" onClick={onConcluirRecebimento} disabled={processando}>
                Concluir recebimento
              </button>
            </div>
          </section>
        ) : null}

        {moduloAtivo === "OCORRENCIAS" ? (
          <section className="content-grid single">
            <div className="card">
              <h2>Abrir ocorrencia</h2>
              <div className="form-grid">
                <label>
                  Titulo
                  <input value={novaOcorrencia.titulo} onChange={(e) => setNovaOcorrencia({ ...novaOcorrencia, titulo: e.target.value })} />
                </label>
                <label>
                  Contrato
                  <input
                    value={novaOcorrencia.contratoNumero}
                    onChange={(e) => setNovaOcorrencia({ ...novaOcorrencia, contratoNumero: e.target.value })}
                  />
                </label>
                <label>
                  Tipo
                  <input value={novaOcorrencia.tipo} onChange={(e) => setNovaOcorrencia({ ...novaOcorrencia, tipo: e.target.value })} />
                </label>
                <label>
                  Documento relacionado
                  <input
                    value={novaOcorrencia.documentoRelacionado}
                    onChange={(e) => setNovaOcorrencia({ ...novaOcorrencia, documentoRelacionado: e.target.value })}
                  />
                </label>
                <label>
                  Criticidade
                  <select
                    value={novaOcorrencia.criticidade}
                    onChange={(e) => setNovaOcorrencia({ ...novaOcorrencia, criticidade: e.target.value as Criticidade })}
                  >
                    <option value="BAIXA">BAIXA</option>
                    <option value="MEDIA">MEDIA</option>
                    <option value="ALTA">ALTA</option>
                    <option value="URGENTE">URGENTE</option>
                  </select>
                </label>
                <label>
                  Prazo resposta
                  <input
                    type="date"
                    value={novaOcorrencia.prazoRespostaIso}
                    onChange={(e) => setNovaOcorrencia({ ...novaOcorrencia, prazoRespostaIso: e.target.value })}
                  />
                </label>
                <label>
                  Descricao
                  <textarea
                    rows={3}
                    value={novaOcorrencia.descricao}
                    onChange={(e) => setNovaOcorrencia({ ...novaOcorrencia, descricao: e.target.value })}
                  />
                </label>
              </div>
              <button className="primary" onClick={criarOcorrencia}>
                Registrar ocorrencia
              </button>
            </div>

            <div className="card">
              <h2>Timeline de ocorrencias</h2>
              <div className="cards-list">
                {ocorrencias.map((oc) => (
                  <article className="occ-box" key={oc.id}>
                    <header>
                      <div>
                        <strong>{oc.titulo}</strong>
                        <p>{oc.contratoNumero}</p>
                      </div>
                      <span className={`pill ${oc.criticidade.toLowerCase()}`}>{oc.criticidade}</span>
                    </header>

                    <p>{oc.descricao}</p>

                    <div className="row">
                      <select value={oc.status} onChange={(e) => atualizarStatusOcorrencia(oc.id, e.target.value as StatusOcorrencia)}>
                        <option value="ABERTA">ABERTA</option>
                        <option value="EM_ANALISE">EM_ANALISE</option>
                        <option value="AGUARDANDO_CONTRATADA">AGUARDANDO_CONTRATADA</option>
                        <option value="RESOLVIDA">RESOLVIDA</option>
                      </select>
                      <input
                        placeholder="Adicionar evento"
                        value={novoEvento[oc.id] || ""}
                        onChange={(e) => setNovoEvento((prev) => ({ ...prev, [oc.id]: e.target.value }))}
                      />
                      <button onClick={() => adicionarEventoOcorrencia(oc.id)}>Adicionar</button>
                    </div>

                    <ul className="timeline">
                      {oc.eventos.map((ev) => (
                        <li key={ev.id}>
                          <span>{formatarData(ev.dataIso)}</span>
                          <p>{ev.descricao}</p>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {moduloAtivo === "DIARIO" ? (
          <section className="content-grid single">
            <div className="card">
              <h2>Novo registro de diario</h2>
              <div className="form-grid">
                <label>
                  Contrato
                  <input value={novoDiario.contratoNumero} onChange={(e) => setNovoDiario({ ...novoDiario, contratoNumero: e.target.value })} />
                </label>
                <label>
                  Tipo
                  <select value={novoDiario.tipo} onChange={(e) => setNovoDiario({ ...novoDiario, tipo: e.target.value as DiarioTipo })}>
                    <option value="VISTORIA">VISTORIA</option>
                    <option value="REUNIAO">REUNIAO</option>
                    <option value="MEDICAO">MEDICAO</option>
                    <option value="COMUNICACAO">COMUNICACAO</option>
                  </select>
                </label>
                <label>
                  Descricao
                  <textarea rows={4} value={novoDiario.descricao} onChange={(e) => setNovoDiario({ ...novoDiario, descricao: e.target.value })} />
                </label>
              </div>
              <button className="primary" onClick={adicionarDiario}>
                Salvar no diario
              </button>
            </div>

            <div className="card">
              <h2>Historico do diario</h2>
              <ul className="timeline">
                {diario.map((reg) => (
                  <li key={reg.id}>
                    <span>{formatarData(reg.dataIso)}</span>
                    <p>
                      [{reg.tipo}] {reg.contratoNumero} - {reg.descricao}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ) : null}

        <footer className="statusbar">{statusExecucao}</footer>
      </main>
    </div>
  );
}
