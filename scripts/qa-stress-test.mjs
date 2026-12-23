import os from "node:os";

import fs from "node:fs";
const BASE = "http://localhost:3000";

async function login(email, password = (process.env.QA_SEED_PASSWORD || (() => { const m = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m) : null; return m ? m[1] : ""; })())) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const sc = res.headers.get("set-cookie") || "";
  const m = sc.match(/truelysell_session=[^;]+/);
  return m ? m[0] : "";
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function runStage(vus, requestsPerVu, targets) {
  const latencies = [];
  let errors = 0;
  const startAll = performance.now();

  await Promise.all(
    Array.from({ length: vus }, async (_, vuIdx) => {
      for (let i = 0; i < requestsPerVu; i++) {
        const target = targets[(vuIdx + i) % targets.length];
        const t0 = performance.now();
        try {
          const res = await fetch(`${BASE}${target.path}`, {
            headers: target.cookie ? { Cookie: target.cookie } : {},
          });
          await res.arrayBuffer();
          const dt = performance.now() - t0;
          latencies.push(dt);
          if (res.status >= 500) errors += 1;
        } catch {
          latencies.push(performance.now() - t0);
          errors += 1;
        }
      }
    })
  );

  const elapsedSec = (performance.now() - startAll) / 1000;
  latencies.sort((a, b) => a - b);
  const total = latencies.length;

  return {
    vus,
    totalRequests: total,
    errors,
    errorRatePct: Number(((errors / total) * 100).toFixed(2)),
    p50Ms: Math.round(percentile(latencies, 50)),
    p95Ms: Math.round(percentile(latencies, 95)),
    p99Ms: Math.round(percentile(latencies, 99)),
    maxMs: Math.round(latencies[latencies.length - 1] || 0),
    throughputRps: Number((total / elapsedSec).toFixed(1)),
    durationSec: Number(elapsedSec.toFixed(2)),
  };
}

async function main() {
  const custCookie = await login("qa-customer-1@crescent.local");
  const adminCookie = await login("qa-admin@crescent.local");

  const targets = [
    { path: "/" },
    { path: "/services" },
    { path: "/api/services?q=Cleaning" },
    { path: "/api/categories" },
    { path: "/api/bookings", cookie: custCookie },
    { path: "/api/notifications", cookie: custCookie },
    { path: "/api/admin/overview", cookie: adminCookie },
  ];

  const stages = [];
  for (const [vus, reqs] of [
    [10, 10],
    [25, 8],
    [50, 6],
    [100, 4],
  ]) {
    const res = await runStage(vus, reqs, targets);
    stages.push(res);
    console.log(JSON.stringify(res));
  }

  const mem = process.memoryUsage();
  const sys = {
    cpus: os.cpus().length,
    freeMemMb: Math.round(os.freemem() / 1024 / 1024),
    totalMemMb: Math.round(os.totalmem() / 1024 / 1024),
    runnerRssMb: Math.round(mem.rss / 1024 / 1024),
  };
  console.log("SYSTEM:", JSON.stringify(sys));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
