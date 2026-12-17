import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const src = path.join(root, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.min.mjs');
const dest = path.join(root, 'public', 'pdf.worker.min.mjs');

if (!fs.existsSync(src)) {
  console.warn('[sync-pdf-worker] Skipping: pdfjs-dist legacy worker not found at', src);
  process.exit(0);
}

fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.copyFileSync(src, dest);
const pkg = JSON.parse(
  fs.readFileSync(path.join(root, 'node_modules', 'pdfjs-dist', 'package.json'), 'utf8')
);
console.log(`[sync-pdf-worker] Synced public/pdf.worker.min.mjs to pdfjs-dist@${pkg.version} (legacy build)`);
