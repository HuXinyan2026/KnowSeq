// 把 pdfjs-dist 和 @napi-rs/canvas 的运行时资源补进 Next.js standalone 产物。
//
// 背景：EdgeOne 的 onBuild 去重钩子会 unlink outputFileTracingIncludes
// 中的文件，pdfjs 的 cmaps / 字体 / worker 会触发 ENOENT，导致整个构建
// 退化为纯静态并失败。改为在 next build 之后直接复制进 .next/standalone，
// 这些文件不进入 NFT trace，因此不会再被 onBuild 处理；同时它们会随
// standalone 一起被 EdgeOne 打包进 server handler。
import { cp, mkdir, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

const root = process.cwd();
const standaloneModules = join(root, ".next", "standalone", "node_modules");

// ---------- pdfjs-dist ----------
const pdfjsSrc = join(root, "node_modules", "pdfjs-dist");
const pdfjsDest = join(standaloneModules, "pdfjs-dist");

// 只复制运行时真正需要的资源；legacy/web 是 PDF 阅读器 UI，不复制。
const pdfjsEntries = [
  "cmaps",
  "standard_fonts",
  "wasm",
  "legacy/build",
  "legacy/image_decoders",
];

await mkdir(pdfjsDest, { recursive: true });

for (const entry of pdfjsEntries) {
  const source = join(pdfjsSrc, entry);
  const target = join(pdfjsDest, entry);

  try {
    await stat(source);
  } catch {
    console.warn(`[copy-assets] pdfjs: skip missing ${entry}`);
    continue;
  }

  await mkdir(join(target, ".."), { recursive: true });
  await cp(source, target, {
    recursive: true,
    force: true,
    // 不复制 source map，减小函数包体积
    filter: (path) => !path.endsWith(".map"),
  });
}

await cp(join(pdfjsSrc, "package.json"), join(pdfjsDest, "package.json"), {
  force: true,
});

// ---------- @napi-rs/canvas ----------
// nft 只会带上 .node，像 icudtl.dat 这类运行时数据文件会漏掉，
// 这里把主包和平台子包整体同步过去。
const napiSrc = join(root, "node_modules", "@napi-rs");
const napiDest = join(standaloneModules, "@napi-rs");

try {
  const entries = await readdir(napiSrc);
  for (const entry of entries) {
    if (entry !== "canvas" && !entry.startsWith("canvas-")) continue;
    await cp(join(napiSrc, entry), join(napiDest, entry), {
      recursive: true,
      force: true,
    });
  }
} catch {
  console.warn("[copy-assets] @napi-rs/canvas not found, skipped");
}

console.log(`[copy-assets] runtime assets copied to ${standaloneModules}`);
