export async function extrairTextoLocal(input: Uint8Array | string): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("por");

  try {
    const {
      data: { text }
    } = await worker.recognize(input);

    return text;
  } finally {
    await worker.terminate();
  }
}
