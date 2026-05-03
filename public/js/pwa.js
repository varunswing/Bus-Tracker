// Registers the service worker and wires up the "Install app" prompt.
(function () {
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', async () => {
            try {
                const reg = await navigator.serviceWorker.register('/service-worker.js');

                // Whenever a new worker takes over, reload the current page ONCE so
                // the user immediately sees the freshest HTML/CSS/JS that the new
                // cache is serving. This stops users from being stuck on stale
                // assets for a second reload after a deploy.
                let reloaded = false;
                navigator.serviceWorker.addEventListener('controllerchange', () => {
                    if (reloaded) return;
                    reloaded = true;
                    window.location.reload();
                });

                // Periodically ask the browser to check for a newer service worker
                // (every 5 min while the tab is open) so long-lived sessions pick
                // up deploys without requiring a tab close.
                setInterval(() => reg.update().catch(() => {}), 5 * 60 * 1000);
            } catch (err) {
                console.warn('SW registration failed', err);
            }
        });
    }

    let deferredPrompt = null;
    function renderBanner() {
        if (document.getElementById('install-banner')) return;
        const b = document.createElement('div');
        b.id = 'install-banner';
        b.className = 'install-banner';
        b.innerHTML = `
            <span>Install LNCT Bus Tracker as an app?</span>
            <button id="install-yes"><i class="fa-solid fa-download"></i> Install</button>
            <button class="close-btn" id="install-no"><i class="fa-solid fa-xmark"></i></button>
        `;
        document.body.appendChild(b);
        requestAnimationFrame(() => b.classList.add('visible'));

        b.querySelector('#install-no').addEventListener('click', () => {
            b.remove();
            sessionStorage.setItem('lnct_install_dismissed', '1');
        });
        b.querySelector('#install-yes').addEventListener('click', async () => {
            if (!deferredPrompt) return;
            deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            deferredPrompt = null;
            if (outcome === 'accepted') {
                sessionStorage.setItem('lnct_installed', '1');
            }
            b.remove();
        });
    }

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        if (sessionStorage.getItem('lnct_install_dismissed')) return;
        setTimeout(renderBanner, 1500);
    });
})();
