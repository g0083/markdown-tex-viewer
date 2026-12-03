import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const templatePath = path.join(rootDir, 'index.template.html');
const targetPath = path.join(rootDir, 'index.html');

console.log('[Prepare Build] Restoring clean index.html from index.template.html...');

try {
  if (!fs.existsSync(templatePath)) {
    console.error(`[Prepare Build] Error: index.template.html not found at ${templatePath}`);
    process.exit(1);
  }
  fs.copyFileSync(templatePath, targetPath);
  console.log('[Prepare Build] Successfully restored index.html.');
} catch (err) {
  console.error('[Prepare Build] Failed to restore index.html:', err);
  process.exit(1);
}
