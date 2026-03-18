function baixarArquivo(nome: string, bytes: Uint8Array): void {
  const blob = new Blob([bytes as unknown as BlobPart], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

export function estaEmTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function salvarRecebimento(params: {
  ano: string;
  pastaContrato: string;
  nomeOficio: string;
  oficioBytes: Uint8Array;
  anexos: Array<{ nome: string; bytes: Uint8Array }>;
}): Promise<{ destino: string }> {
  if (!estaEmTauri()) {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file(params.nomeOficio, params.oficioBytes);
    for (const anexo of params.anexos) {
      zip.file(anexo.nome, anexo.bytes);
    }
    const zipBytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    const zipName = `${params.pastaContrato}_${params.ano}.zip`;
    baixarArquivo(zipName, zipBytes);

    return { destino: `Downloads do navegador (${zipName})` };
  }

  const fs = await import("@tauri-apps/plugin-fs");

  const caminhoBase = `FiscalDoc/Recebimentos/${params.ano}/${params.pastaContrato}`;

  await fs.mkdir(caminhoBase, {
    baseDir: fs.BaseDirectory.Download,
    recursive: true
  });

  await fs.writeFile(`${caminhoBase}/${params.nomeOficio}`, params.oficioBytes, {
    baseDir: fs.BaseDirectory.Download
  });

  for (const anexo of params.anexos) {
    await fs.writeFile(`${caminhoBase}/${anexo.nome}`, anexo.bytes, {
      baseDir: fs.BaseDirectory.Download
    });
  }

  return { destino: `~/Downloads/${caminhoBase}` };
}
