#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::{
  fs,
  path::PathBuf,
  process::Command,
  time::{SystemTime, UNIX_EPOCH},
};

#[derive(Serialize, Deserialize)]
struct CampoDetectado {
  valor: String,
  confianca: String,
  fonte: String,
}

#[derive(Serialize, Deserialize)]
struct ExtracaoNf {
  contrato: Option<CampoDetectado>,
  fornecedor: Option<CampoDetectado>,
  cnpj: Option<CampoDetectado>,
  #[serde(rename = "pregaoEletronico")]
  pregao_eletronico: Option<CampoDetectado>,
}

#[derive(Serialize, Deserialize)]
struct ItemConferencia {
  codigo: String,
  descricao: String,
  unidade: String,
  #[serde(rename = "quantidadeSolicitada")]
  quantidade_solicitada: f64,
  #[serde(rename = "quantidadeRecebida")]
  quantidade_recebida: f64,
  #[serde(rename = "valorUnitario")]
  valor_unitario: f64,
  status: String,
}

#[derive(Serialize, Deserialize)]
struct AnaliseNfLocal {
  texto: String,
  extracao: ExtracaoNf,
  itens: Vec<ItemConferencia>,
}

#[derive(Serialize, Deserialize)]
struct AnaliseNfPython {
  ok: bool,
  texto: String,
  extracao: ExtracaoNf,
  itens: Vec<ItemConferencia>,
  error: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct ContratoInput {
  numero: String,
  fornecedor: String,
  cnpj: String,
  objeto: String,
}

#[derive(Serialize, Deserialize)]
struct TermoRecebimentoData {
  #[serde(rename = "nomeResponsavel")]
  nome_responsavel: String,
  #[serde(rename = "cpfResponsavel")]
  cpf_responsavel: String,
  #[serde(rename = "cargoResponsavel")]
  cargo_responsavel: String,
  #[serde(rename = "municipioUf")]
  municipio_uf: String,
  #[serde(rename = "pregaoNumero")]
  pregao_numero: String,
  #[serde(rename = "dataRecebimentoIso")]
  data_recebimento_iso: String,
}

#[derive(Serialize, Deserialize)]
struct OficioPayload {
  #[serde(rename = "numeroOficio")]
  numero_oficio: String,
  contrato: ContratoInput,
  termo: TermoRecebimentoData,
  itens: Vec<ItemConferencia>,
  observacoes: String,
}

#[derive(Serialize, Deserialize)]
struct GeracaoOficioPython {
  ok: bool,
  output: Option<String>,
  error: Option<String>,
}

fn raiz_projeto() -> PathBuf {
  PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn python_path() -> Result<PathBuf, String> {
  let venv_python = raiz_projeto().join(".venv/bin/python");
  if venv_python.exists() {
    return Ok(venv_python);
  }

  for cmd in ["python3", "python"] {
    if Command::new(cmd).arg("--version").output().is_ok() {
      return Ok(PathBuf::from(cmd));
    }
  }

  Err("Python nao encontrado (.venv/bin/python, python3 ou python).".into())
}

fn script_path() -> PathBuf {
  raiz_projeto().join("scripts/analyze_nf.py")
}

fn oficio_script_path() -> PathBuf {
  raiz_projeto().join("scripts/generate_oficio.py")
}

fn arquivo_temporario(nome: &str, bytes: &[u8]) -> Result<PathBuf, String> {
  let millis = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map_err(|e| e.to_string())?
    .as_millis();
  let safe_name = nome.replace(['/', '\\', ' '], "_");
  let path = std::env::temp_dir().join(format!("fiscalapp_{}_{}", millis, safe_name));
  fs::write(&path, bytes).map_err(|e| e.to_string())?;
  Ok(path)
}

fn arquivo_temporario_json(prefixo: &str, conteudo: &str, extensao: &str) -> Result<PathBuf, String> {
  let millis = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map_err(|e| e.to_string())?
    .as_millis();
  let path = std::env::temp_dir().join(format!("fiscalapp_{}_{}.{}", prefixo, millis, extensao));
  fs::write(&path, conteudo).map_err(|e| e.to_string())?;
  Ok(path)
}

#[tauri::command]
fn analisar_nf_local(file_name: String, bytes: Vec<u8>) -> Result<AnaliseNfLocal, String> {
  let py = python_path()?;
  let script = script_path();

  if !script.exists() {
    return Err("Script de analise da NF nao encontrado".into());
  }

  let temp_path = arquivo_temporario(&file_name, &bytes)?;
  let output = Command::new(py)
    .arg(script)
    .arg(&temp_path)
    .output()
    .map_err(|e| format!("Falha ao executar analisador Python: {e}"))?;

  let _ = fs::remove_file(&temp_path);

  if !output.status.success() {
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    return Err(format!("Analisador Python retornou erro: {stderr}"));
  }

  let stdout = String::from_utf8_lossy(&output.stdout).to_string();
  let parsed: AnaliseNfPython =
    serde_json::from_str(&stdout).map_err(|e| format!("JSON invalido do analisador Python: {e}"))?;

  if !parsed.ok {
    return Err(parsed.error.unwrap_or_else(|| "Falha desconhecida no analisador Python".into()));
  }

  Ok(AnaliseNfLocal {
    texto: parsed.texto,
    extracao: parsed.extracao,
    itens: parsed.itens,
  })
}

#[tauri::command]
fn gerar_oficio_local(payload: OficioPayload) -> Result<Vec<u8>, String> {
  let py = python_path()?;
  let script = oficio_script_path();

  if !script.exists() {
    return Err("Script de geracao do oficio nao encontrado".into());
  }

  let payload_json = serde_json::to_string(&payload).map_err(|e| e.to_string())?;
  let payload_path = arquivo_temporario_json("oficio_payload", &payload_json, "json")?;
  let output_path = arquivo_temporario_json("oficio_output", "", "pdf")?;

  let output = Command::new(py)
    .arg(script)
    .arg(&payload_path)
    .arg(&output_path)
    .output()
    .map_err(|e| format!("Falha ao executar gerador Python: {e}"))?;

  let _ = fs::remove_file(&payload_path);

  if !output.status.success() {
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    let _ = fs::remove_file(&output_path);
    return Err(format!("Gerador Python retornou erro: {stderr}"));
  }

  let stdout = String::from_utf8_lossy(&output.stdout).to_string();
  let parsed: GeracaoOficioPython =
    serde_json::from_str(&stdout).map_err(|e| format!("JSON invalido do gerador Python: {e}"))?;

  if !parsed.ok {
    let _ = fs::remove_file(&output_path);
    return Err(parsed.error.unwrap_or_else(|| "Falha desconhecida no gerador Python".into()));
  }

  let bytes = fs::read(&output_path).map_err(|e| format!("Falha ao ler PDF gerado: {e}"))?;
  let _ = fs::remove_file(&output_path);
  Ok(bytes)
}

fn main() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .invoke_handler(tauri::generate_handler![analisar_nf_local, gerar_oficio_local])
    .run(tauri::generate_context!())
    .expect("erro ao executar app tauri");
}
