// Small fetch wrapper + auth store. Browser-only.
(function () {
    const TOKEN_KEY = 'lnct_bus_token';
    const USER_KEY  = 'lnct_bus_user';

    const listeners = new Set();
    function notify() {
        const u = getUser();
        listeners.forEach((fn) => { try { fn(u); } catch {} });
    }

    function getToken() { return localStorage.getItem(TOKEN_KEY); }
    function getUser()  { try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; } }
    function setSession(token, user) {
        if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY);
        if (user)  localStorage.setItem(USER_KEY, JSON.stringify(user)); else localStorage.removeItem(USER_KEY);
        notify();
    }
    function clearSession() { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); notify(); }

    async function request(path, { method = 'GET', body, auth = true, raw = false } = {}) {
        const headers = { 'Content-Type': 'application/json' };
        const token = getToken();
        if (auth && token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch(path, {
            method,
            headers,
            body: body ? JSON.stringify(body) : undefined,
        });
        const isJson = (res.headers.get('content-type') || '').includes('application/json');
        const data = isJson ? await res.json() : await res.text();
        if (!res.ok) {
            if (res.status === 401 && auth) { clearSession(); }
            const message = (data && data.error) || res.statusText || 'Request failed';
            const err = new Error(message);
            err.status = res.status;
            err.data = data;
            throw err;
        }
        return raw ? res : data;
    }

    const api = {
        auth: {
            config:         ()       => request('/api/auth/config', { auth: false }),
            signup:         (body)   => request('/api/auth/signup', { method: 'POST', body, auth: false }),
            login:          (body)   => request('/api/auth/login',  { method: 'POST', body, auth: false }),
            me:             ()       => request('/api/auth/me'),
            updateProfile:  (body)   => request('/api/auth/me',     { method: 'PATCH', body }),
            changePassword: (body)   => request('/api/auth/change-password', { method: 'POST', body }),
        },
        buses: {
            list:        ()      => request('/api/buses'),
            live:        ()      => request('/api/buses/live'),
            get:         (id)    => request(`/api/buses/${id}`),
            create:      (body)  => request('/api/buses', { method: 'POST', body }),
            update:      (id, b) => request(`/api/buses/${id}`, { method: 'PATCH', body: b }),
            remove:      (id)    => request(`/api/buses/${id}`, { method: 'DELETE' }),
            myAssigned:  ()      => request('/api/buses/me/assigned'),
        },
        routes: {
            list:   ()      => request('/api/routes'),
            get:    (id)    => request(`/api/routes/${id}`),
            create: (b)     => request('/api/routes', { method: 'POST', body: b }),
            update: (id, b) => request(`/api/routes/${id}`, { method: 'PATCH', body: b }),
            remove: (id)    => request(`/api/routes/${id}`, { method: 'DELETE' }),
        },
        locations: {
            ping:     (b) => request('/api/locations/ping', { method: 'POST', body: b }),
            history:  (busId, limit = 100) => request(`/api/locations/bus/${busId}?limit=${limit}`),
        },
        trips: {
            start:  (b)  => request('/api/trips/start', { method: 'POST', body: b }),
            end:    (id, b) => request(`/api/trips/${id}/end`, { method: 'POST', body: b }),
            active: ()   => request('/api/trips/active'),
            byBus:  (id) => request(`/api/trips/bus/${id}`),
        },
        notices: {
            list:   ()  => request('/api/notices'),
            create: (b) => request('/api/notices', { method: 'POST', body: b }),
            remove: (id)=> request(`/api/notices/${id}`, { method: 'DELETE' }),
        },
        subscriptions: {
            list:   ()   => request('/api/subscriptions'),
            follow: (b)  => request('/api/subscriptions', { method: 'POST', body: b }),
            unfollow:(id)=> request(`/api/subscriptions/${id}`, { method: 'DELETE' }),
        },
        admin: {
            stats:      ()      => request('/api/admin/stats'),
            users:      (role)  => request(`/api/admin/users${role ? `?role=${role}` : ''}`),
            createUser: (b)     => request('/api/admin/users', { method: 'POST', body: b }),
            updateUser: (id, b) => request(`/api/admin/users/${id}`, { method: 'PATCH', body: b }),
            removeUser: (id)    => request(`/api/admin/users/${id}`, { method: 'DELETE' }),
        },
        session: {
            getToken,
            getUser,
            setSession,
            clearSession,
            onChange: (fn) => { listeners.add(fn); fn(getUser()); return () => listeners.delete(fn); },
        },
    };

    window.API = api;
})();
