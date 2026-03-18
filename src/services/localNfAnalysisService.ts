import { invoke } from "@tauri-apps/api/core";
import type { AnaliseNfLocal } from "../types";

export async function analisarNfLocal(fileName: string, bytes: Uint8Array): Promise<AnaliseNfLocal> {
  return invoke<AnaliseNfLocal>("analisar_nf_local", {
    fileName,
    bytes: Array.from(bytes)
  });
}
