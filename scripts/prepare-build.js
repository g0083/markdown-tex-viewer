import fs from 'fs';
import path from 'path';

const templatePath = 'd:\\angra\\md-viewer\\index.template.html';
const targetPath = 'd:\\angra\\md-viewer\\index.html';

console.log('[Prepare Build] Restoring clean index.html from index.template.html...');

if (fs.existsSync(templatePath)) {
  fs.copyFileSync(templatePath, targetPath);
  console.log('[Prepare Build] Successfully restored index.html!');
} else {
  console.error('[Prepare Build] Error: index.template.html not found!');
}
