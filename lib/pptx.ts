import JSZip from "jszip";

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number(code)),
    )
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) =>
      String.fromCodePoint(parseInt(code, 16)),
    );
}

export async function extractPptxText(
  buffer: Buffer,
): Promise<{ text: string; slides: number; slideTexts: string[] }> {
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = Number(a.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      const numB = Number(b.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      return numA - numB;
    });

  const slideTexts: string[] = [];
  const parts: string[] = [];
  for (let index = 0; index < slideFiles.length; index += 1) {
    const file = zip.file(slideFiles[index]);
    if (!file) {
      slideTexts.push("");
      continue;
    }
    const xml = await file.async("string");
    const matches = [...xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)];
    const lines = matches
      .map((match) => decodeXmlEntities(match[1]).trim())
      .filter(Boolean);
    const slideText = lines.join("\n");
    slideTexts.push(slideText);
    if (lines.length > 0) {
      parts.push(`【第 ${index + 1} 页】\n${slideText}`);
    }
  }

  return {
    text: parts.join("\n\n"),
    slides: slideFiles.length,
    slideTexts,
  };
}
