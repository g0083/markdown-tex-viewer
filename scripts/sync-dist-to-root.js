import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

console.log('[Sync Build] Copying compiled dist output to repository root...');

function copyRecursiveSync(src, dest) {
  const stats = fs.statSync(src);
  if (stats.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const childItemName of fs.readdirSync(src)) {
      copyRecursiveSync(path.join(src, childItemName), path.join(dest, childItemName));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

try {
  if (!fs.existsSync(distDir)) {
    console.error(`[Sync Build] Error: dist directory not found at ${distDir}`);
    process.exit(1);
  }

  // Clean stale hashed assets before syncing new build output
  const rootAssetsDir = path.join(rootDir, 'assets');
  const distAssetsDir = path.join(distDir, 'assets');
  if (fs.existsSync(distAssetsDir) && fs.existsSync(rootAssetsDir)) {
    fs.rmSync(rootAssetsDir, { recursive: true, force: true });
    console.log(' -> Cleaned old root assets/ directory');
  }

  const items = fs.readdirSync(distDir);
  for (const item of items) {
    const srcPath = path.join(distDir, item);
    const destPath = path.join(rootDir, item);
    copyRecursiveSync(srcPath, destPath);
    console.log(` -> Copied ${item} to root`);
  }

  console.log('[Sync Build] Successfully synced dist output to root directory.');
} catch (err) {
  console.error('[Sync Build] Failed to sync dist output:', err);
  process.exit(1);
}
