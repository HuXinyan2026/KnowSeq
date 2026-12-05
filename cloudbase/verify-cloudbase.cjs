/**
 * CloudBase 部署后自检：
 *   node cloudbase/verify-cloudbase.cjs https://你的域名/knowledge
 *
 * 只做只读/低风险测试：GET 健康检查，可选 POST ping。
 */
const arg = process.argv.slice(2).find((item) => !item.startsWith("--"));
const base =
  arg ||
  process.env.KNOWSEQ_CLOUD_URL ||
  "https://late-gecko-d7g95fuete4927ecb-1550867781.ap-shanghai.app.tcloudbase.com/knowledge";

const expected = [
  "POST /knowledge (workspace)",
  "POST /knowledge (grade)",
  "POST /knowledge (solve)",
  "POST /knowledge (diagnose)",
  "POST /knowledge (question)",
  "POST /knowledge (explain)",
  "POST /knowledge (report)",
  "POST /knowledge (ping)",
  "GET /knowledge?taskId=...",
];

(async () => {
  console.log("checking", base);
  const response = await fetch(base);
  const text = await response.text();
  console.log("status", response.status);
  console.log(text);

  let routes = [];
  try {
    routes = JSON.parse(text).routes || [];
  } catch {}
  const missing = expected.filter((item) => !routes.includes(item));
  if (response.status !== 200 || missing.length > 0) {
    console.log("NOT READY");
    if (missing.length) console.log("missing:", missing.join(", "));
    process.exitCode = 1;
    return;
  }
  console.log("READY: all actions are registered");

  if (process.argv.includes("--ping")) {
    const ping = await fetch(base, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ping" }),
    });
    const pingText = await ping.text();
    console.log("ping", ping.status, pingText);
    let pingOk = false;
    try {
      pingOk = JSON.parse(pingText).data?.ok === true;
    } catch {}
    if (!pingOk) {
      console.log("NOT READY: POST /knowledge did not reach action dispatch");
      process.exitCode = 1;
    }
  }
})().catch((error) => {
  console.error("FAIL", error);
  process.exit(1);
});
