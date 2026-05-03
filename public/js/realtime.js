// Unified realtime subscription for the frontend.
// Tries Socket.IO first (sub-second updates when self-hosted); falls back
// to HTTP polling (default on Vercel, where websockets aren't supported).
//
// Usage:
//   const sub = Realtime.subscribe({
//       onBuses:   (buses) => { ... render ... },
//       onNotice:  (notice) => { ... },
//       onTrip:    (evt) => { ... },
//       pollMs:    3500,           // default
//   });
//   sub.stop();
//
// The callback always receives the full live list (from /api/buses/live),
// not a single delta. That keeps the rendering code simple and identical
// for both transports.

(function () {
    const DEFAULT_POLL_MS = 3500;

    function subscribe(opts = {}) {
        const pollMs = opts.pollMs || DEFAULT_POLL_MS;
        let running = true;
        let socket = null;
        let pollTimer = null;
        let lastBuses = [];

        async function refresh() {
            if (!running) return;
            try {
                const { buses } = await window.API.buses.live();
                lastBuses = buses;
                opts.onBuses && opts.onBuses(buses);
            } catch (err) {
                console.warn('[realtime] live fetch failed:', err.message);
            }
        }

        function startPolling() {
            refresh();
            pollTimer = setInterval(refresh, pollMs);
        }

        function trySocket() {
            if (typeof io !== 'function') return false;
            try {
                socket = io({
                    auth: { token: window.API.session.getToken() },
                    transports: ['websocket', 'polling'],
                    reconnection: true,
                    reconnectionAttempts: 3,
                    timeout: 4000,
                });
                socket.on('connect', () => {
                    console.log('[realtime] socket connected — sub-second updates active');
                });
                socket.on('bus:location', (p) => {
                    // Merge the single delta into the cached list and re-emit the full list
                    // so consumers never have to handle partial updates.
                    const idx = lastBuses.findIndex((b) => b.id === p.bus_id || b.bus_id === p.bus_id);
                    if (idx >= 0) {
                        lastBuses[idx] = { ...lastBuses[idx], ...p, id: p.bus_id };
                    } else {
                        lastBuses.push({ ...p, id: p.bus_id });
                    }
                    opts.onBuses && opts.onBuses(lastBuses);
                });
                socket.on('trip:started', (e) => { opts.onTrip && opts.onTrip({ ...e, kind: 'started' }); refresh(); });
                socket.on('trip:ended',   (e) => { opts.onTrip && opts.onTrip({ ...e, kind: 'ended'   }); refresh(); });
                socket.on('notice:new',   (n) => opts.onNotice && opts.onNotice(n));
                socket.on('connect_error', (err) => {
                    console.warn('[realtime] socket unavailable:', err.message || err, '— polling only');
                });
                return true;
            } catch (err) {
                console.warn('[realtime] could not init socket:', err.message);
                return false;
            }
        }

        // Always start polling — cheap, and guarantees the map stays fresh
        // on Vercel where websockets don't work. Socket is a bonus layer.
        startPolling();
        trySocket();

        return {
            stop() {
                running = false;
                if (pollTimer) clearInterval(pollTimer);
                if (socket) { try { socket.disconnect(); } catch {} }
            },
            refresh,
            getBuses: () => lastBuses.slice(),
        };
    }

    window.Realtime = { subscribe };
})();
