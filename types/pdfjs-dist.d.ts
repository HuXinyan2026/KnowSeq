declare module "pdfjs-dist/legacy/build/pdf.mjs" {
  export function getDocument(source: unknown): {
    promise: Promise<{
      numPages: number;
      getPage(pageNumber: number): Promise<{
        getViewport(options: { scale: number }): {
          width: number;
          height: number;
        };
        getTextContent(): Promise<{ items: unknown[] }>;
        render(options: {
          canvasContext: unknown;
          viewport: unknown;
          background?: string;
        }): { promise: Promise<void> };
        cleanup(): void;
      }>;
      destroy(): Promise<void>;
    }>;
  };
}
