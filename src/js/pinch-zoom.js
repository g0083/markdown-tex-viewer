/**
 * GPU-Accelerated Pinch-to-Zoom Controller with Native Compositor Scrolling.
 *
 * - 拡大時 (s > 1.0): 視界中央または指の対角中心を焦点とし、スクロール位置を連動させて中央を中心に拡大
 * - 縮小時 (s < 1.0): `transform-origin: 50% 0` を使用し、画面中央に向かってスムーズに縮小。ネガティブマージン補正で余剰スクロールを完全遮断
 * - 親コンテナの `overflow: auto` が100%ネイティブスクロールを自動処理
 * - `touchstart` を `passive: true` に設定し、シングルタッチスクロールをコンポジタースレッドに即委譲
 * - ダブルタップリセットは30px以内の近接タップ・拡大縮小中・ボタン/リンク以外の要素に限定
 */
export class PinchZoomController {
  constructor(containerEl, targetEl) {
    this.container = containerEl;
    this.target = targetEl;

    this.scale = 1.0;
    this.minScale = 0.25;
    this.maxScale = 4.0;

    this.isPinching = false;
    this.startTouchDistance = 0;
    this.startScale = 1.0;

    this.lastTapTime = 0;
    this.lastTapX = 0;
    this.lastTapY = 0;
    this.hudBadge = null;

    this._onTouchStart = this.handleTouchStart.bind(this);
    this._onTouchMove = this.handleTouchMove.bind(this);
    this._onTouchEnd = this.handleTouchEnd.bind(this);
    this._onWheel = this.handleWheel.bind(this);

    this.init();
  }

  init() {
    if (!this.container) return;
    this.createHudBadge();

    // passive: true -> シングルタッチスクロールを即座にコンポジタースレッドへ委譲（60fps）
    this.container.addEventListener('touchstart', this._onTouchStart, { passive: true });
    // passive: false -> 2本指ピンチ時のみ preventDefault でブラウザデフォルト動作を抑止
    this.container.addEventListener('touchmove', this._onTouchMove, { passive: false });
    this.container.addEventListener('touchend', this._onTouchEnd, { passive: true });
    this.container.addEventListener('touchcancel', this._onTouchEnd, { passive: true });
    this.container.addEventListener('wheel', this._onWheel, { passive: false });
  }

  destroy() {
    if (this.container) {
      this.container.removeEventListener('touchstart', this._onTouchStart);
      this.container.removeEventListener('touchmove', this._onTouchMove);
      this.container.removeEventListener('touchend', this._onTouchEnd);
      this.container.removeEventListener('touchcancel', this._onTouchEnd);
      this.container.removeEventListener('wheel', this._onWheel);
    }
    if (this.hudBadge && this.hudBadge.parentNode) {
      this.hudBadge.parentNode.removeChild(this.hudBadge);
    }
    this.hudBadge = null;
  }

  createHudBadge() {
    const existing = document.querySelector('.zoom-hud-controls');
    if (existing) existing.remove();

    const badge = document.createElement('div');
    badge.className = 'zoom-hud-controls';
    badge.style.cssText = `
      position: absolute;
      bottom: 16px;
      right: 16px;
      z-index: 20;
      display: flex;
      align-items: center;
      gap: 6px;
      background: rgba(15, 23, 42, 0.85);
      border: 1px solid rgba(255, 255, 255, 0.15);
      backdrop-filter: blur(8px);
      padding: 4px 8px;
      border-radius: 20px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      color: #f8fafc;
      font-size: 12px;
      font-family: sans-serif;
      user-select: none;
    `;

    badge.innerHTML = `
      <button type="button" id="zoom-out-btn" aria-label="縮小" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-weight:bold;padding:2px 6px;">-</button>
      <span id="zoom-value-text" style="min-width:38px;text-align:center;font-weight:600;color:#38bdf8;">100%</span>
      <button type="button" id="zoom-in-btn" aria-label="拡大" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-weight:bold;padding:2px 6px;">+</button>
      <button type="button" id="zoom-reset-btn" aria-label="ズームリセット" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:11px;padding:2px 4px;margin-left:2px;">リセット</button>
    `;

    const parentPane = this.container.closest('.preview-container') || this.container;
    if (getComputedStyle(parentPane).position === 'static') {
      parentPane.style.position = 'relative';
    }
    parentPane.appendChild(badge);
    this.hudBadge = badge;

    badge.querySelector('#zoom-out-btn').onclick = (e) => { e.stopPropagation(); this.zoomBy(-0.25); };
    badge.querySelector('#zoom-in-btn').onclick = (e) => { e.stopPropagation(); this.zoomBy(0.25); };
    badge.querySelector('#zoom-reset-btn').onclick = (e) => { e.stopPropagation(); this.resetTransform(); };
  }

  setTarget(targetEl, preserveTransform = false) {
    if (this.target && !preserveTransform) {
      this.target.style.transform = 'none';
      this.target.style.transformOrigin = '';
      this.target.style.marginLeft = '';
      this.target.style.marginRight = '';
      this.target.style.marginBottom = '';
      this.scale = 1.0;
    }
    this.target = targetEl;
    this.applyTransform();
  }

  getDistance(t1, t2) {
    return Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
  }

  getMidpoint(t1, t2) {
    return {
      x: (t1.clientX + t2.clientX) / 2,
      y: (t1.clientY + t2.clientY) / 2,
    };
  }

  handleTouchStart(e) {
    if (e.touches.length === 2) {
      // 2本指タッチ開始 -> ピンチジェスチャー開始
      this.isPinching = true;
      this.startTouchDistance = this.getDistance(e.touches[0], e.touches[1]);
      this.startScale = this.scale;
      this.lastTapTime = 0;
    } else if (e.touches.length === 1) {
      if (this.isPinching) {
        this.lastTapTime = 0;
        return;
      }

      // ボタン・リンク等のインタラクティブ要素上ではダブルタップリセットを発火させない
      if (e.target && typeof e.target.closest === 'function' &&
          e.target.closest('button, a, input, textarea, select, label, .zoom-hud-controls')) {
        this.lastTapTime = 0;
        return;
      }

      const touch = e.touches[0];
      const now = Date.now();
      const tapDistance = Math.hypot(touch.clientX - this.lastTapX, touch.clientY - this.lastTapY);

      // 30px以内の近接ダブルタップかつ等倍以外(scale !== 1)のときのみリセット
      if (this.lastTapTime > 0 &&
          (now - this.lastTapTime < 250) &&
          tapDistance <= 30 &&
          Math.abs(this.scale - 1.0) >= 0.005) {
        this.resetTransform();
        this.lastTapTime = 0;
      } else {
        this.lastTapTime = now;
        this.lastTapX = touch.clientX;
        this.lastTapY = touch.clientY;
      }
    }
  }

  handleTouchMove(e) {
    if (e.touches.length === 2) {
      // ブラウザのデフォルトピンチを抑止
      e.preventDefault();

      const rect = this.container.getBoundingClientRect();
      const mid = this.getMidpoint(e.touches[0], e.touches[1]);
      const focusX = mid.x - rect.left;
      const focusY = mid.y - rect.top;

      if (!this.isPinching) {
        this.isPinching = true;
        this.startTouchDistance = this.getDistance(e.touches[0], e.touches[1]);
        this.startScale = this.scale;
        this.lastTapTime = 0;
      }

      const currentDistance = this.getDistance(e.touches[0], e.touches[1]);
      if (this.startTouchDistance > 0) {
        const factor = currentDistance / this.startTouchDistance;
        const newScale = Math.min(Math.max(this.startScale * factor, this.minScale), this.maxScale);

        if (Math.abs(newScale - this.scale) > 0.001) {
          const oldScale = this.scale;
          const ratio = newScale / oldScale;

          const currentScrollLeft = this.container.scrollLeft;
          const currentScrollTop = this.container.scrollTop;

          this.scale = newScale;
          this.applyTransform();

          if (newScale >= 1.0 && oldScale >= 1.0) {
            this.container.scrollLeft = (currentScrollLeft + focusX) * ratio - focusX;
            this.container.scrollTop  = (currentScrollTop  + focusY) * ratio - focusY;
          }
        }
      }
    }
  }

  handleTouchEnd(e) {
    if (e.touches.length < 2 && this.isPinching) {
      this.isPinching = false;
      this.lastTapTime = 0;

      // 1.0x 付近（0.95 〜 1.05）は 1.0x にスナップ
      if (this.scale > 0.95 && this.scale < 1.05) {
        this.resetTransform();
      }
    }
  }

  handleWheel(e) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      this.zoomBy(delta);
    }
  }

  zoomBy(delta) {
    const newScale = Math.min(Math.max(this.scale + delta, this.minScale), this.maxScale);
    if (Math.abs(newScale - this.scale) < 0.001) return;

    const oldScale = this.scale;
    const ratio = newScale / oldScale;

    const focusX = this.container.clientWidth / 2;
    const focusY = this.container.clientHeight / 2;

    const currentScrollLeft = this.container.scrollLeft;
    const currentScrollTop = this.container.scrollTop;

    this.scale = newScale;
    this.applyTransform();

    if (newScale >= 1.0 && oldScale >= 1.0) {
      this.container.scrollLeft = (currentScrollLeft + focusX) * ratio - focusX;
      this.container.scrollTop  = (currentScrollTop  + focusY) * ratio - focusY;
    }
  }

  resetTransform() {
    this.scale = 1.0;
    this.applyTransform();
    this.container.scrollLeft = 0;
    this.container.scrollTop = 0;
  }

  applyTransform() {
    if (!this.target) {
      this.target = this.container.querySelector('.typst-rendered-preview') ||
                    this.container.querySelector('.html-rendered-preview') ||
                    this.container.firstElementChild;
    }
    if (!this.target) return;

    const s = this.scale;

    if (Math.abs(s - 1.0) < 0.005) {
      this.target.style.transform = 'none';
      this.target.style.transformOrigin = '';
      this.target.style.marginLeft = '';
      this.target.style.marginRight = '';
      this.target.style.marginBottom = '';
    } else if (s > 1.0) {
      // 拡大時: (0 0) 基準 + スクロール焦点連動
      this.target.style.transformOrigin = '0 0';
      this.target.style.transform = `scale(${s})`;
      this.target.style.marginLeft = '';
      this.target.style.marginRight = `${(s - 1) * 100}%`;
      const baseHeight = this.target.offsetHeight || 500;
      this.target.style.marginBottom = `${(s - 1) * baseHeight}px`;
    } else {
      // 縮小時: (50% 0) 基準 + ネガティブマージンで縦スクロール領域を縮小領域に合わせる
      this.target.style.transformOrigin = '50% 0';
      this.target.style.transform = `scale(${s})`;
      this.target.style.marginLeft = '';
      this.target.style.marginRight = '';
      const baseHeight = this.target.offsetHeight || 500;
      this.target.style.marginBottom = `${(s - 1) * baseHeight}px`;
    }

    this.updateHud(s);
  }

  updateHud(s) {
    if (this.hudBadge) {
      const textEl = this.hudBadge.querySelector('#zoom-value-text');
      if (textEl) textEl.textContent = `${Math.round(s * 100)}%`;
    }
  }
}
