import fs from 'fs';
import path from 'path';

const distDir = 'd:\\angra\\md-viewer\\dist';
const rootDir = 'd:\\angra\\md-viewer';

console.log('[Sync Build] Copying compiled dist output to repository root...');

function copyRecursiveSync(src, dest) {
  const exists = fs.existsSync(src);
  const stats = exists && fs.statSync(src);
  const isDirectory = exists && stats.isDirectory();

  if (isDirectory) {
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(dest, { recursive: true });
    }
    fs.readdirSync(src).forEach((childItemName) => {
      copyRecursiveSync(path.join(src, childItemName), path.join(dest, childItemName));
    });
  } else {
    fs.copyFileSync(src, dest);
  }
}

// Copy dist contents (index.html, assets, manifest, etc.) to root
if (fs.existsSync(distDir)) {
  const items = fs.readdirSync(distDir);
  for (const item of items) {
    if (item === 'index.html') continue;
    const srcPath = path.join(distDir, item);
    const destPath = path.join(rootDir, item);
    copyRecursiveSync(srcPath, destPath);
    console.log(` -> Copied ${item} to root`);
  }
  console.log('[Sync Build] Successfully synced dist output to root directory!');
}
