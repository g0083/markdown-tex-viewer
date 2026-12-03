/**
 * Table of Contents (TOC) Generator & Drawer Controller
 * Extracts H1-H6 headings from Markdown and synchronizes smooth scroll in both Editor and Preview.
 */
export class TocManager {
  constructor(drawerEl, listContainerEl, editor, getPreviewContainer) {
    this.drawerEl = drawerEl;
    this.listContainerEl = listContainerEl;
    this.editor = editor;
    this.getPreviewContainer = getPreviewContainer;
    this.headings = [];
    this.totalLines = 1;
    this.activeSlug = null;

    this.initListeners();
  }

  initListeners() {
    if (this.listContainerEl) {
      this.listContainerEl.addEventListener('click', (e) => {
        const item = e.target.closest('.toc-item');
        if (item) {
          const lineIndex = parseInt(item.getAttribute('data-line') || '0', 10);
          const slug = item.getAttribute('data-slug');
          this.jumpToHeading(lineIndex, slug);
        }
      });
    }
  }

  /**
   * Parses Markdown fullText for headings outside code blocks
   */
  updateToc(markdownText) {
    if (!this.listContainerEl) return;
    this.headings = [];

    if (!markdownText) {
      this.totalLines = 1;
      this.renderEmpty();
      return;
    }

    const lines = markdownText.split('\n');
    this.totalLines = Math.max(1, lines.length);
    let inCodeBlock = false;

    lines.forEach((line, index) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('```')) {
        inCodeBlock = !inCodeBlock;
        return;
      }

      if (!inCodeBlock) {
        const match = /^#{1,6}\s+(.+)$/.exec(trimmed);
        if (match) {
          const hashes = trimmed.match(/^#+/)[0];
          const level = hashes.length;
          const rawTitle = match[1].trim();
          // Remove Markdown links/formatting inside heading for TOC display
          const cleanTitle = rawTitle.replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1').replace(/[*_`$]/g, '');
          const slug = this.slugify(cleanTitle) + `-${index}`;

          this.headings.push({
            level,
            title: cleanTitle,
            lineIndex: index,
            slug
          });
        }
      }
    });

    this.render();
  }

  slugify(text) {
    return text.toLowerCase().replace(/[^\w\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]+/g, '-').replace(/^-+|-+$/g, '');
  }

  renderEmpty() {
    this.listContainerEl.innerHTML = '<div class="toc-empty">見出し (# H1〜H6) が含まれていません</div>';
  }

  render() {
    if (this.headings.length === 0) {
      this.renderEmpty();
      return;
    }

    const html = this.headings.map(h => {
      const activeClass = this.activeSlug === h.slug ? 'active' : '';
      return `
        <button type="button" class="toc-item toc-level-${h.level} ${activeClass}" data-line="${h.lineIndex}" data-slug="${this.escapeHtml(h.slug)}">
          <span class="toc-bullet" aria-hidden="true"></span>
          <span class="toc-title">${this.escapeHtml(h.title)}</span>
        </button>
      `;
    }).join('');

    this.listContainerEl.innerHTML = html;
  }

  escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Smoothly jumps both Editor and Preview to the target heading
   */
  jumpToHeading(lineIndex, slug) {
    this.activeSlug = slug;
    this.render();

    const displayText = this.editor && this.editor.textarea ? (this.editor.textarea.value || '') : '';
    const displayLines = displayText.split('\n');
    const totalLines = Math.max(1, displayLines.length);

    // 1. Scroll Editor Textarea to targeted line (using displayed text to stay safe with folded Base64 images)
    if (this.editor && this.editor.textarea) {
      const textarea = this.editor.textarea;
      const ratio = Math.min(1, Math.max(0, lineIndex / totalLines));
      const targetScrollTop = ratio * textarea.scrollHeight;
      textarea.scrollTo({ top: targetScrollTop, behavior: 'smooth' });

      let charOffset = 0;
      for (let i = 0; i < lineIndex && i < displayLines.length; i++) {
        charOffset += displayLines[i].length + 1;
      }
      textarea.setSelectionRange(charOffset, charOffset);
      textarea.focus();
    }

    // 2. Scroll Preview Pane to targeted heading element (with ratio fallback for Typst SVG mode)
    const previewContainer = this.getPreviewContainer ? this.getPreviewContainer() : null;
    if (previewContainer) {
      const headings = previewContainer.querySelectorAll('h1, h2, h3, h4, h5, h6');
      let targetHeadingEl = null;

      if (headings.length > 0) {
        const headingObj = this.headings.find(h => h.slug === slug);
        if (headingObj) {
          const headingIdx = this.headings.indexOf(headingObj);
          if (headings[headingIdx]) {
            targetHeadingEl = headings[headingIdx];
          }
        }
      }

      if (targetHeadingEl) {
        targetHeadingEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        // Fallback for Typst SVG preview (no HTML heading elements): scroll proportionally by line ratio
        const ratio = Math.min(1, Math.max(0, lineIndex / Math.max(1, this.totalLines)));
        const maxScroll = Math.max(0, previewContainer.scrollHeight - previewContainer.clientHeight);
        previewContainer.scrollTo({ top: ratio * maxScroll, behavior: 'smooth' });
      }
    }
  }

  toggleDrawer(forceState) {
    if (!this.drawerEl) return;
    const isVisible = forceState !== undefined ? forceState : !this.drawerEl.classList.contains('open');
    if (isVisible) {
      this.drawerEl.classList.add('open', 'visible');
    } else {
      this.drawerEl.classList.remove('open', 'visible');
    }
  }
}
