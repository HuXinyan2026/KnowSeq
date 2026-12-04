import pdf from "pdf-parse";
import {
  createCanvas,
  DOMMatrix,
  ImageData,
  Path2D,
} from "@napi-rs/canvas";

export interface PdfTextResult {
  text: string;
  pages: number;
}

export interface PdfPagesResult {
  pages: string[];
  totalPages: number;
  truncated: boolean;
}

export async function extractPdfText(buffer: Buffer): Promise<PdfTextResult> {
  const data = await pdf(buffer);
  return {
    text: typeof data.text === "string" ? data.text : "",
    pages: typeof data.numpages === "number" ? data.numpages : 0,
  };
}

export async function extractPdfTextPages(
  buffer: Buffer,
): Promise<{ pages: string[]; totalPages: number }> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  const document = await loadingTask.promise;
  const totalPages = document.numPages;
  const pages: string[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = (content.items as Array<{ str?: string }>)
        .map((item) => item.str ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      pages.push(text);
      page.cleanup();
    }
  } finally {
    await document.destroy();
  }

  return { pages, totalPages };
}

export async function renderPdfPages(
  buffer: Buffer,
  maxPages = 6,
  onPage?: (
    pageNumber: number,
    totalPages: number,
    dataUrl: string,
  ) => void | Promise<void>,
  startPage = 1,
): Promise<PdfPagesResult> {
  const globalScope = globalThis as unknown as Record<string, unknown>;
  if (!globalScope.DOMMatrix) globalScope.DOMMatrix = DOMMatrix;
  if (!globalScope.Path2D) globalScope.Path2D = Path2D;
  if (!globalScope.ImageData) globalScope.ImageData = ImageData;

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });

  const document = await loadingTask.promise;
  const totalPages = document.numPages;
  const firstPage = Math.max(1, Math.min(startPage, totalPages));
  const lastPage = Math.min(totalPages, firstPage + maxPages - 1);
  const pages: string[] = [];

  try {
    for (let pageNumber = firstPage; pageNumber <= lastPage; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.min(
        2,
        Math.max(
          1,
          1500 / Math.max(baseViewport.width, baseViewport.height),
        ),
      );
      const viewport = page.getViewport({ scale });
      const canvas = createCanvas(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height),
      );
      const context = canvas.getContext("2d");

      await page.render({
        canvasContext: context as unknown as CanvasRenderingContext2D,
        viewport,
        background: "#ffffff",
      }).promise;

      const dataUrl = `data:image/png;base64,${canvas
        .toBuffer("image/png")
        .toString("base64")}`;
      pages.push(dataUrl);
      page.cleanup();
      await onPage?.(pageNumber, totalPages, dataUrl);
    }
  } finally {
    await document.destroy();
  }

  return {
    pages,
    totalPages,
    truncated: lastPage < totalPages,
  };
}

export function normalizeExtractedText(text: string): string {
  return text
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
