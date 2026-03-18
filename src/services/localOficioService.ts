import { invoke } from "@tauri-apps/api/core";
import type { ContratoInput, ItemConferencia, TermoRecebimentoData } from "../types";

export async function gerarOficioLocal(payload: {
  numeroOficio: string;
  contrato: ContratoInput;
  termo: TermoRecebimentoData;
  itens: ItemConferencia[];
  observacoes: string;
}): Promise<Uint8Array> {
  const bytes = await invoke<number[]>("gerar_oficio_local", { payload });
  return Uint8Array.from(bytes);
}
