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

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Next.js 14：serverComponentsExternalPackages
  experimental: {
    serverComponentsExternalPackages: externalPackages,
    // 只把 pdfjs 运行时真正需要的子目录纳入 tracing。
    // 不能写成 "./node_modules/pdfjs-dist/**/*"：它会把 CODE_OF_CONDUCT.md 等
    // 文档文件也纳入 trace，EdgeOne 的 onBuild 去重钩子会 unlink 这些文件，
    // 文件不存在时抛 ENOENT，导致构建退化成纯静态并失败。
    outputFileTracingIncludes: {
      "/api/courseware": [
        "./node_modules/pdfjs-dist/legacy/**/*",
        "./node_modules/pdfjs-dist/cmaps/**/*",
        "./node_modules/pdfjs-dist/standard_fonts/**/*",
        "./node_modules/pdfjs-dist/wasm/**/*",
        "./node_modules/pdfjs-dist/image_decoders/**/*",
      ],
      "/api/parse": [
        "./node_modules/pdfjs-dist/legacy/**/*",
        "./node_modules/pdfjs-dist/cmaps/**/*",
        "./node_modules/pdfjs-dist/standard_fonts/**/*",
        "./node_modules/pdfjs-dist/wasm/**/*",
        "./node_modules/pdfjs-dist/image_decoders/**/*",
      ],
    },
  },
  // Next.js 15+：serverExternalPackages（旧版 Next 不认这个顶层字段）
  ...(nextMajor >= 15
    ? { serverExternalPackages: externalPackages }
    : {}),
};

export default nextConfig;
