import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const frontendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(frontendRoot, '..');
const backendSrc = path.join(repoRoot, 'backend', 'src');
const apiBackendRoot = path.join(frontendRoot, 'api', '_backend');
const apiBackendSrc = path.join(apiBackendRoot, 'src');

if (!fs.existsSync(backendSrc)) {
  throw new Error(`Backend source folder not found: ${backendSrc}`);
}

try {
  fs.rmSync(apiBackendRoot, { recursive: true, force: true, maxRetries: 3 });
} catch (_) {}
fs.mkdirSync(apiBackendRoot, { recursive: true });
fs.cpSync(backendSrc, apiBackendSrc, { recursive: true, force: true });

console.log(`[sync-backend-for-vercel] Copied ${backendSrc} -> ${apiBackendSrc}`);

// Sur le déploiement isolé ControlAdmin (plan Hobby limité à 12 fonctions serverless),
// toutes les routes /api/* passent par api/app.js : on retire les wrappers redondants du build dist/deploy.
if (process.env.NEWKET_APP_TARGET === 'admin') {
  const apiDir = path.join(frontendRoot, 'api');
  for (const entry of fs.readdirSync(apiDir)) {
    if (entry === 'app.js' || entry === '_backend') continue;
    fs.rmSync(path.join(apiDir, entry), { recursive: true, force: true });
  }
  console.log('[sync-backend-for-vercel] ControlAdmin mode: kept only api/app.js + api/_backend.');
}
