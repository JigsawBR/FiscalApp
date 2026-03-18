export type StatusConferencia = "OK" | "DIVERGE" | "AUSENTE";

export interface ContratoInput {
  numero: string;
  fornecedor: string;
  cnpj: string;
  objeto: string;
}

export interface DocumentoImportado {
  nomeArquivo: string;
  mimeType: string;
  bytes: Uint8Array;
  textoExtraido: string;
  tipo: "NF" | "SOLICITACAO";
}

export interface CampoDetectado {
  valor: string;
  confianca: "alta" | "media" | "baixa";
  fonte: "pdf" | "ocr" | "manual";
}

export interface ExtracaoNf {
  contrato?: CampoDetectado;
  fornecedor?: CampoDetectado;
  cnpj?: CampoDetectado;
  pregaoEletronico?: CampoDetectado;
}

export interface AnaliseNfLocal {
  texto: string;
  extracao: ExtracaoNf;
  itens: ItemConferencia[];
}

export interface ItemConferencia {
  codigo: string;
  descricao: string;
  unidade: string;
  quantidadeSolicitada: number;
  quantidadeRecebida: number;
  valorUnitario: number;
  status: StatusConferencia;
}

export type CargoResponsavel = "FISCAL_DE_CONTRATOS" | "GESTOR_DE_CONTRATOS";

export interface TermoRecebimentoData {
  nomeResponsavel: string;
  cpfResponsavel: string;
  cargoResponsavel: CargoResponsavel;
  municipioUf: string;
  pregaoNumero: string;
  dataRecebimentoIso: string;
}

export interface RecebimentoPayload {
  contrato: ContratoInput;
  termo: TermoRecebimentoData;
  numeroOficio: string;
  observacoes: string;
  documentos: DocumentoImportado[];
  itens: ItemConferencia[];
}

export interface RecebimentoRegistro {
  id: string;
  dataIso: string;
  contrato: ContratoInput;
  termo: TermoRecebimentoData;
  numeroOficio: string;
  observacoes: string;
  destino: string;
  itens: ItemConferencia[];
  documentos: Array<Pick<DocumentoImportado, "nomeArquivo" | "tipo">>;
}

export type Criticidade = "BAIXA" | "MEDIA" | "ALTA" | "URGENTE";
export type StatusOcorrencia = "ABERTA" | "EM_ANALISE" | "AGUARDANDO_CONTRATADA" | "RESOLVIDA";

export interface OcorrenciaEvento {
  id: string;
  dataIso: string;
  descricao: string;
}

export interface Ocorrencia {
  id: string;
  contratoNumero: string;
  titulo: string;
  tipo: string;
  criticidade: Criticidade;
  prazoRespostaIso: string;
  status: StatusOcorrencia;
  descricao: string;
  documentoRelacionado: string;
  eventos: OcorrenciaEvento[];
}

export type DiarioTipo = "VISTORIA" | "REUNIAO" | "MEDICAO" | "COMUNICACAO";

export interface DiarioRegistro {
  id: string;
  dataIso: string;
  contratoNumero: string;
  tipo: DiarioTipo;
  descricao: string;
}
