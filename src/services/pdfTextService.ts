interface TextItemLike {
  str?: string;
  transform?: number[];
}

async function carregarPdfjs() {
  const [pdfjs, workerSrcModule] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url")
  ]);

  pdfjs.GlobalWorkerOptions.workerSrc = workerSrcModule.default;
  return pdfjs;
}

function agruparLinhas(items: TextItemLike[]): string[] {
  const grupos: Array<{ y: number; partes: Array<{ x: number; texto: string }> }> = [];

  for (const item of items) {
    const texto = (item.str || "").trim();
    const x = item.transform?.[4];
    const y = item.transform?.[5];

    if (!texto || typeof x !== "number" || typeof y !== "number") {
      continue;
    }

    const grupoExistente = grupos.find((grupo) => Math.abs(grupo.y - y) < 3);
    if (grupoExistente) {
      grupoExistente.partes.push({ x, texto });
    } else {
      grupos.push({ y, partes: [{ x, texto }] });
    }
  }

  return grupos
    .sort((a, b) => b.y - a.y)
    .map((grupo) =>
      grupo.partes
        .sort((a, b) => a.x - b.x)
        .map((parte) => parte.texto)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter(Boolean);
}

export async function extrairTextoPdf(bytes: Uint8Array): Promise<string> {
  const pdfjs = await carregarPdfjs();

  const loadingTask = pdfjs.getDocument({
    data: bytes.slice().buffer,
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: true
  });
  const pdf = await loadingTask.promise;
  const paginas: string[] = [];

  for (let i = 1; i <= pdf.numPages; i += 1) {
    const pagina = await pdf.getPage(i);
    const content = await pagina.getTextContent();
    const linhas = agruparLinhas(content.items as TextItemLike[]);
    paginas.push(linhas.join("\n"));
  }

  return paginas.join("\n\n");
}

export async function renderizarPaginasPdfComoImagens(bytes: Uint8Array, limitePaginas = 2): Promise<string[]> {
  const pdfjs = await carregarPdfjs();
  const loadingTask = pdfjs.getDocument({
    data: bytes.slice().buffer,
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: true
  });
  const pdf = await loadingTask.promise;
  const imagens: string[] = [];

  for (let i = 1; i <= Math.min(pdf.numPages, limitePaginas); i += 1) {
    const pagina = await pdf.getPage(i);
    const viewport = pagina.getViewport({ scale: 2 });
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    if (!context) {
      continue;
    }

    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    await pagina.render({
      canvas,
      canvasContext: context,
      viewport
    }).promise;

    imagens.push(canvas.toDataURL("image/png"));
  }

  return imagens;
}
