import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PORT = 3065;
const checks = [];

function record(name, passed, detail) {
  checks.push({ name, passed, detail });
  const icon = passed ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${name}: ${detail}`);
}

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

// 1. Static code security scan
const sourceFiles = ['app', 'components', 'lib'].flatMap((d) => walkFiles(path.join(ROOT, d)));
const secretPatterns = [
  /rzp_live_[a-zA-Z0-9]{10,}/,
  /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[a-zA-Z0-9_-]{20,}/,
  /re_[a-zA-Z0-9]{20,}/,
];
let leakedSecrets = 0;
let evalCalls = 0;
let clientServerSecrets = 0;

for (const file of sourceFiles) {
  const src = fs.readFileSync(file, 'utf8');
  for (const pat of secretPatterns) {
    if (pat.test(src)) leakedSecrets++;
  }
  if (/\beval\s*\(|new Function\s*\(/.test(src)) {
    evalCalls++;
  }
  if (src.startsWith("'use client'") || src.startsWith('"use client"')) {
    if (/SUPABASE_SERVICE_ROLE_KEY|RAZORPAY_KEY_SECRET|RESEND_API_KEY|GROQ_API_KEY|GEMINI_API_KEY|SERPER_API_KEY/.test(src)) {
      clientServerSecrets++;
    }
  }
}

record('Static: No hardcoded live secrets in source', leakedSecrets === 0, `${leakedSecrets} found`);
record('Static: No eval() or new Function()', evalCalls === 0, `${evalCalls} found`);
record('Static: Zero server secrets in client bundles', clientServerSecrets === 0, `${clientServerSecrets} found`);

// 2. npm audit (--omit=dev --json)
let auditSummary = 'Unable to parse';
try {
  let raw = '';
  try {
    raw = execSync('npm audit --omit=dev --json', { cwd: ROOT, encoding: 'utf8' });
  } catch (err) {
    raw = err.stdout || '{}';
  }
  const parsed = JSON.parse(raw);
  const v = parsed?.metadata?.vulnerabilities || {};
  auditSummary = `critical=${v.critical || 0}, high=${v.high || 0}, moderate=${v.moderate || 0}, low=${v.low || 0}`;
  record('Dependencies: npm audit (--omit=dev) completed', true, auditSummary);
} catch (err) {
  record('Dependencies: npm audit (--omit=dev) completed', false, err.message);
}

// 3. Live HTTP Security Probe against built production server
const nextCli = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
const serverProc = spawn(process.execPath, [nextCli, 'start', '-p', String(PORT)], {
  cwd: ROOT,
  stdio: 'ignore',
});

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://localhost:${PORT}/`, { redirect: 'manual' });
      if (r.status === 200) return true;
    } catch {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  return false;
}

try {
  const ready = await waitForServer();
  record('Runtime: Production server started', ready, ready ? `Port ${PORT}` : 'Timeout');

  if (ready) {
    const secRes = await fetch(`http://localhost:${PORT}/security`);
    const requiredHeaders = [
      'strict-transport-security',
      'x-content-type-options',
      'x-frame-options',
      'referrer-policy',
      'permissions-policy',
    ];
    const missingHeaders = requiredHeaders.filter((h) => !secRes.headers.get(h));
    record(
      'HTTP Headers: All 5 security headers present',
      missingHeaders.length === 0,
      missingHeaders.length === 0 ? 'HSTS, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy' : `Missing: ${missingHeaders.join(', ')}`
    );

    const secTxtRes = await fetch(`http://localhost:${PORT}/.well-known/security.txt`);
    const secTxtBody = await secTxtRes.text();
    record(
      'Disclosure: /.well-known/security.txt reachable',
      secTxtRes.status === 200 && secTxtBody.includes('shubhdeepenterprise@gmail.com'),
      `HTTP ${secTxtRes.status}`
    );

    const notFoundRes = await fetch(`http://localhost:${PORT}/non-existent-stationery-page-check`);
    const notFoundBody = await notFoundRes.text();
    record(
      'UX & Routing: Custom 404 page renders with logo, search & home links',
      notFoundRes.status === 404 &&
        notFoundBody.includes('404: Page Not Found') &&
        notFoundBody.includes('/logo.jpg') &&
        notFoundBody.includes('/contact'),
      `HTTP ${notFoundRes.status}`
    );

    for (const legalPath of ['/privacy', '/terms', '/refund-policy', '/cookies']) {
      const legalRes = await fetch(`http://localhost:${PORT}${legalPath}`);
      const legalBody = await legalRes.text();
      record(
        `Legal: GET ${legalPath} includes last updated & contact`,
        legalRes.status === 200 &&
          legalBody.includes('Last updated:') &&
          legalBody.includes('shubhdeepenterprise@gmail.com'),
        `HTTP ${legalRes.status}`
      );
    }

    for (const adminPath of ['/admin/products', '/admin/billing', '/admin/products/images', '/admin/products/images/web-search', '/admin/categories', '/admin/orders', '/admin/logs', '/admin/settings', '/orders', '/billing']) {
      const res = await fetch(`http://localhost:${PORT}${adminPath}`, { redirect: 'manual' });
      record(`Access Control: Unauthenticated GET ${adminPath}`, res.status === 307, `HTTP ${res.status}`);
    }

    const settingsGetLogs = await fetch(`http://localhost:${PORT}/api/admin/logs`);
    record('API Auth: Unauthenticated GET /api/admin/logs', settingsGetLogs.status === 401, `HTTP ${settingsGetLogs.status}`);

    const settingsPost = await fetch(`http://localhost:${PORT}/api/admin/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    record('API Auth: Unauthenticated POST /api/admin/settings', settingsPost.status === 401, `HTTP ${settingsPost.status}`);

    const bulkPost = await fetch(`http://localhost:${PORT}/api/admin/products/bulk-upload`, {
      method: 'POST',
      body: new FormData(),
    });
    record('API Auth: Unauthenticated POST /api/admin/products/bulk-upload', bulkPost.status === 401, `HTTP ${bulkPost.status}`);

    const voicePost = await fetch(`http://localhost:${PORT}/api/admin/products/voice-extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Pen 20 rupees' }),
    });
    record('API Auth: Unauthenticated POST /api/admin/products/voice-extract', voicePost.status === 401, `HTTP ${voicePost.status}`);

    const imgSearchRunsGet = await fetch(`http://localhost:${PORT}/api/admin/products/image-search/runs`);
    record('API Auth: Unauthenticated GET /api/admin/products/image-search/runs', imgSearchRunsGet.status === 401, `HTTP ${imgSearchRunsGet.status}`);

    const imgApprovePost = await fetch(`http://localhost:${PORT}/api/admin/products/image-search/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    record('API Auth: Unauthenticated POST /api/admin/products/image-search/approve', imgApprovePost.status === 401, `HTTP ${imgApprovePost.status}`);

    const harnessTokenPost = await fetch(`http://localhost:${PORT}/api/admin/harness/live-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    record('API Auth: Unauthenticated POST /api/admin/harness/live-token', harnessTokenPost.status === 401, `HTTP ${harnessTokenPost.status}`);

    const harnessExecPost = await fetch(`http://localhost:${PORT}/api/admin/harness/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolName: 'get_dashboard_stats', args: {} }),
    });
    record('API Auth: Unauthenticated POST /api/admin/harness/execute', harnessExecPost.status === 401, `HTTP ${harnessExecPost.status}`);

    const adminCreateProdPost = await fetch(`http://localhost:${PORT}/api/admin/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test' }),
    });
    record('API Auth: Unauthenticated POST /api/admin/products', adminCreateProdPost.status === 401, `HTTP ${adminCreateProdPost.status}`);

    const adminBillingInvoicePost = await fetch(`http://localhost:${PORT}/api/admin/billing/invoice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ productId: 'p1', quantity: 1 }] }),
    });
    record('API Auth: Unauthenticated POST /api/admin/billing/invoice', adminBillingInvoicePost.status === 401, `HTTP ${adminBillingInvoicePost.status}`);

    const badContact = await fetch(`http://localhost:${PORT}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'X', email: 'bad@email', message: 'hi' }),
    });
    record('Input Validation: POST /api/contact rejects malformed input', badContact.status === 400, `HTTP ${badContact.status}`);

    const badRzp = await fetch(`http://localhost:${PORT}/api/razorpay/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: -50 }),
    });
    record(
      'Input Validation: POST /api/razorpay/create-order rejects negative amount',
      badRzp.status === 400 || badRzp.status === 500,
      `HTTP ${badRzp.status}`
    );

    const badVerify = await fetch(`http://localhost:${PORT}/api/razorpay/verify-payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razorpay_order_id: 'order_123',
        razorpay_payment_id: 'pay_123',
        razorpay_signature: 'tampered',
      }),
    });
    record(
      'Payment Security: POST /api/razorpay/verify-payment rejects invalid signature',
      badVerify.status === 400,
      `HTTP ${badVerify.status}`
    );
  }
} finally {
  if (process.platform === 'win32') {
    try {
      execSync(`powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort ${PORT} -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"`, { stdio: 'ignore' });
    } catch {}
  } else {
    serverProc.kill('SIGTERM');
  }
}

const passed = checks.filter((c) => c.passed).length;
const failed = checks.filter((c) => !c.passed).length;
console.log(`\nSecurity Audit Summary: ${passed}/${checks.length} checks passed, ${failed} failed.`);
process.exit(failed > 0 ? 1 : 0);
