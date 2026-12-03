/**
 * Draggable Splitter Component
 * Handles mouse & touch drag events to resize Editor and Preview panes,
 * and automatically switches view modes if dragged all the way to an edge (<8% or >92%).
 */
export class Splitter {
  constructor(dividerEl, editorPaneEl, previewPaneEl, appContainerEl, onModeChange) {
    this.divider = dividerEl;
    this.editorPane = editorPaneEl;
    this.previewPane = previewPaneEl;
    this.appContainer = appContainerEl;
    this.onModeChange = onModeChange;

    this.isDragging = false;
    this.currentRatio = 0.5;

    this.initListeners();
  }

  initListeners() {
    if (!this.divider) return;

    this.divider.addEventListener('pointerdown', (e) => this.onPointerDown(e));
  }

  onPointerDown(e) {
    e.preventDefault();
    this.isDragging = true;
    this.divider.classList.add('active');
    this.divider.setPointerCapture(e.pointerId);

    const onPointerMove = (moveEvt) => {
      if (!this.isDragging) return;
      this.handleDrag(moveEvt);
    };

    const onPointerUp = (upEvt) => {
      this.isDragging = false;
      this.divider.classList.remove('active');
      try {
        this.divider.releasePointerCapture(upEvt.pointerId);
      } catch (err) {
        // Ignore if pointer capture already lost
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }

  handleDrag(e) {
    const container = this.appContainer || (typeof document !== 'undefined' ? document.getElementById('app-container') : null);
    if (!container || !this.editorPane || !this.previewPane) return;

    const rect = container.getBoundingClientRect();
    const isColumn = window.getComputedStyle(container).flexDirection === 'column';

    let ratio = 0.5;
    if (isColumn) {
      const offsetY = e.clientY - rect.top;
      ratio = rect.height > 0 ? offsetY / rect.height : 0.5;
    } else {
      const offsetX = e.clientX - rect.left;
      ratio = rect.width > 0 ? offsetX / rect.width : 0.5;
    }

    ratio = Math.max(0, Math.min(1, ratio));
    this.currentRatio = ratio;

    // Threshold logic: Dragged to edges switches mode automatically
    if (ratio < 0.08) {
      this.resetStyles();
      if (this.onModeChange) this.onModeChange('preview');
      return;
    }

    if (ratio > 0.92) {
      this.resetStyles();
      if (this.onModeChange) this.onModeChange('editor');
      return;
    }

    // Dragged in middle -> Split mode with dynamic proportions (subtract divider size to prevent overflow)
    if (this.onModeChange) this.onModeChange('split', false);

    const dividerSize = this.divider
      ? (isColumn ? this.divider.offsetHeight : this.divider.offsetWidth)
      : (isColumn ? 12 : 10);
    const halfDivider = (dividerSize / 2).toFixed(1);
    const editorPct = (ratio * 100).toFixed(1);

    if (isColumn) {
      this.editorPane.style.flex = `0 0 calc(${editorPct}% - ${halfDivider}px)`;
      this.previewPane.style.flex = '1 1 0';
      this.editorPane.style.width = '100%';
      this.previewPane.style.width = '100%';
    } else {
      this.editorPane.style.flex = `0 0 calc(${editorPct}% - ${halfDivider}px)`;
      this.previewPane.style.flex = '1 1 0';
      this.editorPane.style.height = '100%';
      this.previewPane.style.height = '100%';
    }
  }

  resetStyles() {
    if (this.editorPane) {
      this.editorPane.style.flex = '';
      this.editorPane.style.width = '';
      this.editorPane.style.height = '';
    }
    if (this.previewPane) {
      this.previewPane.style.flex = '';
      this.previewPane.style.width = '';
      this.previewPane.style.height = '';
    }
  }

  resetSplit() {
    this.currentRatio = 0.5;
    this.resetStyles();
  }
}
