import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const nextVersion = require("next/package.json").version;
const nextMajor = Number(nextVersion.split(".")[0]);

// 这些包必须由 Node 在运行时从 node_modules 加载，不能被打进 server chunk。
// 否则 pdfjs-dist 的 pdf.worker.mjs 在 EdgeOne / serverless 中会找不到。
const externalPackages = [
  "pdfjs-dist",
  "pdf-parse",
  "@napi-rs/canvas",
];

const staticExport = process.env.STATIC_EXPORT === "1";

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(staticExport
    ? {
        output: "export",
        images: { unoptimized: true },
      }
    : {
        output: "standalone",
        // Next.js 14：serverComponentsExternalPackages
        experimental: {
          serverComponentsExternalPackages: externalPackages,
          // 不要使用 outputFileTracingIncludes 打包 pdfjs-dist：
          // EdgeOne 的 onBuild 去重钩子会对 NFT trace 中的 pdfjs 文件执行 unlink，
          // 文件不存在时抛 ENOENT，导致构建退化为纯静态并失败。
          // pdfjs 的 cmaps / 字体 / worker 由 scripts/copy-pdfjs-assets.mjs
          // 在 next build 之后直接补进 .next/standalone。
        },
        // Next.js 15+：serverExternalPackages（旧版 Next 不认这个顶层字段）
        ...(nextMajor >= 15
          ? { serverExternalPackages: externalPackages }
          : {}),
      }),
};

export default nextConfig;
