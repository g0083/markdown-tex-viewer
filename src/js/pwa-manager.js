// pwa-manager.js
// Progressive Web App Manager (Service Worker, Install Prompts, iOS Dialog, Update Detection)

let deferredInstallPrompt = null;
let newWorkerWaiting = null;

export function isIOS() {
  const ua = window.navigator.userAgent;
  const isIPhone = /iPhone|iPod/.test(ua);
  const isIPad = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return isIPhone || isIPad;
}

export function isNativeApp() {
  if (typeof window === 'undefined' || !window.Capacitor) return false;
  if (typeof window.Capacitor.isNativePlatform === 'function') {
    return window.Capacitor.isNativePlatform();
  }
  if (typeof window.Capacitor.getPlatform === 'function') {
    return window.Capacitor.getPlatform() !== 'web';
  }
  return false;
}

export function isStandalone() {
  return isNativeApp() ||
         (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
         window.navigator.standalone === true;
}

export class PwaManager {
  constructor(options = {}) {
    this.onUpdateAvailable = options.onUpdateAvailable || null;
    this.onOpenIosGuide = options.onOpenIosGuide || null;
    this.init();
  }

  init() {
    this.registerServiceWorker();
    this.listenInstallPrompt();
    // Show PWA install button by default in Web browser (non-native, non-standalone)
    this.toggleInstallButtons(true);
  }

  registerServiceWorker() {
    if (isNativeApp()) {
      console.log('[PWA] Running inside Capacitor native app. Skipping Service Worker.');
      return;
    }

    if (!('serviceWorker' in navigator)) {
      console.log('[PWA] Service Worker not supported in this browser.');
      return;
    }

    const doRegister = () => {
      navigator.serviceWorker.register('./sw.js').then((registration) => {
        console.log('[PWA] Service Worker registered with scope:', registration.scope);

        // Force SW to check for updates immediately
        registration.update();

        // Check if there is already a worker waiting
        if (registration.waiting) {
          this.handleUpdate(registration.waiting);
        }

        // Detect update found
        registration.addEventListener('updatefound', () => {
          const installingWorker = registration.installing;
          if (!installingWorker) return;

          installingWorker.addEventListener('statechange', () => {
            if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
              console.log('[PWA] New content is available and will be used when all tabs are closed or updated.');
              this.handleUpdate(installingWorker);
            }
          });
        });
      }).catch((error) => {
        console.error('[PWA] Service Worker registration failed:', error);
      });

      // Reload page when new Service Worker becomes active
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!refreshing) {
          refreshing = true;
          window.location.reload();
        }
      });
    };

    if (document.readyState === 'complete') {
      doRegister();
    } else {
      window.addEventListener('load', doRegister, { once: true });
    }
  }

  handleUpdate(worker) {
    newWorkerWaiting = worker;
    if (typeof this.onUpdateAvailable === 'function') {
      this.onUpdateAvailable(() => this.applyUpdate());
    } else {
      this.showUpdateToast();
    }
  }

  applyUpdate() {
    if (newWorkerWaiting) {
      newWorkerWaiting.postMessage({ type: 'SKIP_WAITING' });
    }
  }

  showUpdateToast() {
    let container = document.getElementById('pwa-update-toast');
    if (!container) {
      container = document.createElement('div');
      container.id = 'pwa-update-toast';
      container.className = 'pwa-update-toast';
      container.innerHTML = `
        <div class="pwa-toast-content">
          <span>新しいバージョンが利用可能です</span>
          <button id="btn-pwa-apply-update" class="pwa-toast-btn">今すぐ更新</button>
        </div>
      `;
      document.body.appendChild(container);

      document.getElementById('btn-pwa-apply-update')?.addEventListener('click', () => {
        this.applyUpdate();
      });
    }
    container.classList.add('show');
  }

  listenInstallPrompt() {
    window.addEventListener('beforeinstallprompt', (e) => {
      // Prevent browser's default mini-infobar
      e.preventDefault();
      deferredInstallPrompt = e;
      console.log('[PWA] beforeinstallprompt event captured');

      // Notify UI that install is ready
      this.toggleInstallButtons(true);
    });

    window.addEventListener('appinstalled', () => {
      console.log('[PWA] App installed successfully');
      deferredInstallPrompt = null;
      this.toggleInstallButtons(false);
    });
  }

  toggleInstallButtons(show) {
    const btns = document.querySelectorAll('.btn-pwa-install');
    btns.forEach((btn) => {
      if (isNativeApp() || isStandalone()) {
        btn.style.display = 'none';
      } else if (show) {
        btn.style.display = 'inline-flex';
      }
    });
  }

  promptInstall() {
    if (isStandalone()) {
      alert('すでにアプリ（PWA）としてインストールされています。');
      return;
    }

    if (isIOS()) {
      // Show iOS specific "Add to Home Screen" modal
      this.showIosGuideModal();
      return;
    }

    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.then((choiceResult) => {
        if (choiceResult.outcome === 'accepted') {
          console.log('[PWA] User accepted install prompt');
        } else {
          console.log('[PWA] User dismissed install prompt');
        }
        deferredInstallPrompt = null;
      });
    } else {
      // Fallback for browsers where beforeinstallprompt didn't fire or wasn't available
      alert('ブラウザの設定メニュー（その他 または 共有）から「アプリをインストール」または「ホーム画面に追加」を選択してください。');
    }
  }

  showIosGuideModal() {
    const modal = document.getElementById('ios-install-modal');
    if (typeof this.onOpenIosGuide === 'function' && modal) {
      this.onOpenIosGuide(modal);
      return;
    }
    if (modal) {
      modal.classList.add('open', 'visible');
      modal.setAttribute('aria-hidden', 'false');
    }
  }
}
