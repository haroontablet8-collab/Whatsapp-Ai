/* ================================================= */
/* CONSULTANTS CLINIC LAHORE - CLIENT PWA INSTALLER  */
/* ================================================= */

(function () {
  'use strict';

  let deferredPrompt = null;

  // 1. Register Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((reg) => {
          // Check for worker updates
          reg.onupdatefound = () => {
            const installing = reg.installing;
            if (installing) {
              installing.onstatechange = () => {
                if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                  console.log('Consultants Clinic PWA updated in background.');
                }
              };
            }
          };
        })
        .catch((err) => {
          console.warn('SW registration note:', err);
        });
    });
  }

  // 2. Capture Install Prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    // Prevent default mini-infobar on mobile Chrome
    e.preventDefault();
    deferredPrompt = e;

    // STRICT CHECK: ONLY show install banner on the doctor/PA dashboard, NEVER on public websites for patients/users!
    const path = window.location.pathname.toLowerCase();
    const isDashboard = path.includes('dashboard') || path.includes('/portal') || !!document.getElementById('dashboardSidebar');
    if (!isDashboard) {
      return;
    }

    // Show custom installation banner on dashboard if not dismissed previously
    if (!sessionStorage.getItem('cc_pwa_dismissed')) {
      showInstallBanner();
    }

    // Enable custom install buttons if present
    document.querySelectorAll('.pwa-install-btn').forEach((btn) => {
      btn.classList.remove('hidden');
    });
  });

  // 3. Handle App Installed
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    hideInstallBanner();
    console.log('Consultants Clinic PWA successfully installed.');
  });

  // 4. Global trigger function
  window.triggerPwaInstall = async function () {
    if (!deferredPrompt) {
      // If already installed or browser does not support beforeinstallprompt
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
      if (isStandalone) {
        alert('Consultants Clinic is already installed and running as an app.');
      } else {
        alert('To install: tap your browser menu (⋮ or Share icon) and select "Add to Home screen" or "Install App".');
      }
      return;
    }

    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      hideInstallBanner();
    }
    deferredPrompt = null;
  };

  // 5. Inject Self-Contained PWA Banner Styles
  function injectPwaStyles() {
    if (document.getElementById('pwa-install-banner-css')) return;
    const style = document.createElement('style');
    style.id = 'pwa-install-banner-css';
    style.textContent = `
      #pwaInstallBanner {
        position: fixed !important;
        bottom: 24px !important;
        right: 24px !important;
        top: auto !important;
        left: auto !important;
        max-width: 380px !important;
        width: calc(100% - 48px) !important;
        background: #0f172a !important;
        background: rgba(15, 23, 42, 0.96) !important;
        color: #ffffff !important;
        padding: 12px 16px !important;
        border-radius: 16px !important;
        box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.12) !important;
        z-index: 999999 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 12px !important;
        backdrop-filter: blur(12px) !important;
        -webkit-backdrop-filter: blur(12px) !important;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important;
        box-sizing: border-box !important;
        transform: translateY(0) !important;
        transition: transform 0.25s ease, opacity 0.25s ease !important;
        animation: pwaSlideUp 0.35s cubic-bezier(0.16, 1, 0.3, 1) !important;
      }
      @keyframes pwaSlideUp {
        from { opacity: 0; transform: translateY(24px); }
        to { opacity: 1; transform: translateY(0); }
      }
      @media (max-width: 640px) {
        #pwaInstallBanner {
          bottom: 16px !important;
          left: 16px !important;
          right: 16px !important;
          width: calc(100% - 32px) !important;
          max-width: 100% !important;
        }
      }
      #pwaInstallBanner .pwa-icon {
        width: 40px !important;
        height: 40px !important;
        border-radius: 10px !important;
        object-fit: contain !important;
        background: rgba(37, 99, 235, 0.25) !important;
        padding: 3px !important;
        border: 1px solid rgba(59, 130, 246, 0.4) !important;
        flex-shrink: 0 !important;
      }
      #pwaInstallBanner .pwa-title {
        font-size: 13px !important;
        font-weight: 700 !important;
        color: #ffffff !important;
        margin: 0 !important;
        line-height: 1.3 !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
      }
      #pwaInstallBanner .pwa-sub {
        font-size: 11px !important;
        color: #94a3b8 !important;
        margin: 2px 0 0 0 !important;
        line-height: 1.2 !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
      }
      #pwaInstallBanner .pwa-install-btn {
        background-color: #2563eb !important;
        color: #ffffff !important;
        font-size: 12px !important;
        font-weight: 700 !important;
        padding: 8px 16px !important;
        border-radius: 10px !important;
        border: none !important;
        cursor: pointer !important;
        transition: background-color 0.15s ease !important;
        white-space: nowrap !important;
        flex-shrink: 0 !important;
        box-shadow: 0 4px 6px -1px rgba(37, 99, 235, 0.4) !important;
      }
      #pwaInstallBanner .pwa-install-btn:hover {
        background-color: #1d4ed8 !important;
      }
      #pwaInstallBanner .pwa-close-btn {
        background: transparent !important;
        border: none !important;
        color: #94a3b8 !important;
        font-size: 18px !important;
        line-height: 1 !important;
        width: 28px !important;
        height: 28px !important;
        border-radius: 8px !important;
        cursor: pointer !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        padding: 0 !important;
        flex-shrink: 0 !important;
        transition: all 0.15s ease !important;
      }
      #pwaInstallBanner .pwa-close-btn:hover {
        color: #ffffff !important;
        background: rgba(255, 255, 255, 0.12) !important;
      }
    `;
    document.head.appendChild(style);
  }

  // 6. Render Floating Install Banner
  function showInstallBanner() {
    if (document.getElementById('pwaInstallBanner')) return;

    // Check if running already in standalone mode
    if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone) {
      return;
    }

    // Check if dismissed within last 7 days
    const dismissedUntil = localStorage.getItem('cc_pwa_dismissed_until');
    if (dismissedUntil && Date.now() < parseInt(dismissedUntil, 10)) {
      return;
    }

    injectPwaStyles();

    const banner = document.createElement('div');
    banner.id = 'pwaInstallBanner';

    banner.innerHTML = `
      <div style="display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1;">
        <div style="width: 38px; height: 38px; border-radius: 10px; background: rgba(37,99,235,0.25); border: 1px solid rgba(59,130,246,0.4); display: flex; align-items: center; justify-content: center; color: #60a5fa; flex-shrink: 0;">
          <svg style="width: 22px; height: 22px;" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
        </div>
        <div style="min-width: 0; overflow: hidden;">
          <p class="pwa-title">Doctor &amp; PA Portal</p>
          <p class="pwa-sub">1-Tap Schedule Access · Add to Home Screen</p>
        </div>
      </div>
      <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
        <button type="button" class="pwa-install-btn" onclick="window.triggerPwaInstall()">
          Install App
        </button>
        <button type="button" class="pwa-close-btn" onclick="window.dismissPwaBanner()" title="Dismiss">
          &times;
        </button>
      </div>
    `;

    document.body.appendChild(banner);
  }

  window.dismissPwaBanner = function () {
    // Dismiss for 7 days
    localStorage.setItem('cc_pwa_dismissed_until', (Date.now() + 7 * 24 * 3600 * 1000).toString());
    sessionStorage.setItem('cc_pwa_dismissed', 'true');
    hideInstallBanner();
  };

  function hideInstallBanner() {
    const banner = document.getElementById('pwaInstallBanner');
    if (banner) {
      banner.style.opacity = '0';
      banner.style.transform = 'translateY(16px)';
      setTimeout(() => banner.remove(), 250);
    }
  }
})();
