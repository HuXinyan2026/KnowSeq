const FENCED_CODE = /(```[\s\S]*?```|~~~[\s\S]*?~~~)/g;

function normalizeSegment(segment: string): string {
  return segment
    .replace(
      /\\\[([\s\S]*?)\\\]/g,
      (_match, body: string) => `\n\n$$\n${body.trim()}\n$$\n\n`,
    )
    .replace(
      /\\\(([\s\S]*?)\\\)/g,
      (_match, body: string) => `$${body.trim()}$`,
    );
}

/**
 * Models often emit \( ... \) and \[ ... \] even when asked for dollar signs.
 * KaTeX/remark-math only understand $ and $$, so normalize before rendering.
 * Fenced code blocks are left untouched.
 */
export function normalizeMathDelimiters(input: string): string {
  if (!input) return "";
  return input
    .split(FENCED_CODE)
    .map((segment, index) =>
      index % 2 === 1 ? segment : normalizeSegment(segment),
    )
    .join("");
}
