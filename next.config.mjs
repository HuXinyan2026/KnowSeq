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
    // 让 standalone / EdgeOne 的 tracing 也带上 worker 与字体资源
    outputFileTracingIncludes: {
      "/api/courseware": ["./node_modules/pdfjs-dist/**/*"],
      "/api/parse": ["./node_modules/pdfjs-dist/**/*"],
    },
  },
  // Next.js 15+：serverExternalPackages（旧版 Next 不认这个顶层字段）
  ...(nextMajor >= 15
    ? { serverExternalPackages: externalPackages }
    : {}),
};

export default nextConfig;
