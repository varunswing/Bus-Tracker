// Shared UI helpers: navbar render, toast, modal, formatters.
(function () {
    const INST = { name: 'LNCT Bhopal', short: 'LNCT' };

    function initials(name) {
        if (!name) return '?';
        const parts = name.trim().split(/\s+/);
        return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase();
    }

    // Role-aware nav definition — keep per-role sets deliberately small so every
    // role sees only the pages that make sense for them.
    const ROLE_NAV = {
        student: [
            { href: '/dashboard.html', label: 'My Dashboard', icon: 'fa-gauge' },
            { href: '/map.html',       label: 'Live Map',     icon: 'fa-map-location-dot' },
            { href: '/routes.html',    label: 'Routes',       icon: 'fa-route' },
            { href: '/notices.html',   label: 'Notices',      icon: 'fa-bullhorn' },
        ],
        driver: [
            { href: '/driver.html',    label: 'My Bus',       icon: 'fa-user-tie' },
            { href: '/map.html',       label: 'Live Map',     icon: 'fa-map-location-dot' },
            { href: '/notices.html',   label: 'Notices',      icon: 'fa-bullhorn' },
        ],
        admin: [
            { href: '/admin.html',     label: 'Admin',        icon: 'fa-shield-halved' },
            { href: '/map.html',       label: 'Live Map',     icon: 'fa-map-location-dot' },
            { href: '/routes.html',    label: 'Routes',       icon: 'fa-route' },
            { href: '/notices.html',   label: 'Notices',      icon: 'fa-bullhorn' },
        ],
    };

    function renderNavbar(activePath = '') {
        const el = document.getElementById('navbar');
        if (!el) return;
        const user = window.API.session.getUser();
        const token = window.API.session.getToken();
        const isAuthed = !!(user && token);

        const links = isAuthed ? (ROLE_NAV[user.role] || []) : [];

        el.innerHTML = `
            <nav class="navbar${isAuthed ? ` navbar-${user.role}` : ''}">
              <div class="nav-inner">
                <a href="/" class="brand" style="text-decoration:none">
                  <span class="brand-logo"><i class="fa-solid fa-bus"></i></span>
                  <span>
                    ${INST.short} Bus Tracker
                    <span class="brand-sub">${INST.name}</span>
                  </span>
                </a>
                <div class="nav-links">
                  ${links.map((l) => `
                    <a href="${l.href}" class="${activePath === l.href ? 'active' : ''}">
                      <i class="fa-solid ${l.icon}"></i>
                      <span class="hide-on-mobile">${l.label}</span>
                    </a>
                  `).join('')}
                  ${isAuthed ? `
                    <a href="/profile.html" class="nav-user ${activePath === '/profile.html' ? 'active' : ''}" title="View profile">
                      <span class="nav-avatar">${initials(user.name)}</span>
                      <span class="hide-on-mobile">
                        <strong>${escapeHtml(user.name || '')}</strong>
                        <span class="role-pill ${user.role}">${user.role}</span>
                      </span>
                    </a>
                    <a href="#" id="logout-link" class="btn btn-ghost btn-sm" title="Log out">
                      <i class="fa-solid fa-right-from-bracket"></i><span class="hide-on-mobile"> Log out</span>
                    </a>
                  ` : `
                    <a href="/login.html" class="btn btn-ghost btn-sm"><i class="fa-solid fa-right-to-bracket"></i> Sign in</a>
                    <a href="/signup.html" class="btn btn-primary btn-sm"><i class="fa-solid fa-user-plus"></i> Sign up</a>
                  `}
                </div>
              </div>
            </nav>
        `;

        const logout = el.querySelector('#logout-link');
        if (logout) logout.addEventListener('click', (e) => {
            e.preventDefault();
            window.API.session.clearSession();
            location.href = '/';
        });
    }

    function escapeHtml(s) {
        return String(s ?? '').replace(/[&<>"']/g, (c) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        })[c]);
    }

    let toastTimer = null;
    function showToast(message, { variant = 'dark', duration = 2400 } = {}) {
        let t = document.getElementById('app-toast');
        if (!t) {
            t = document.createElement('div');
            t.id = 'app-toast';
            t.className = 'toast';
            document.body.appendChild(t);
        }
        t.textContent = message;
        t.classList.add('visible');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('visible'), duration);
    }

    function openModal(id) {
        const m = document.getElementById(id);
        if (m) m.classList.add('open');
    }
    function closeModal(id) {
        const m = document.getElementById(id);
        if (m) m.classList.remove('open');
    }
    function wireModalDismiss() {
        document.addEventListener('click', (e) => {
            if (e.target.classList && e.target.classList.contains('modal-overlay')) {
                e.target.classList.remove('open');
            }
            if (e.target.closest && e.target.closest('[data-close-modal]')) {
                const host = e.target.closest('.modal-overlay');
                if (host) host.classList.remove('open');
            }
        });
    }

    function timeAgo(iso) {
        if (!iso) return '—';
        const now = Date.now();
        const then = new Date(iso + (iso.endsWith('Z') ? '' : 'Z')).getTime();
        const s = Math.max(0, Math.floor((now - then) / 1000));
        if (s < 5)   return 'just now';
        if (s < 60)  return `${s}s ago`;
        const m = Math.floor(s / 60);
        if (m < 60)  return `${m} min ago`;
        const h = Math.floor(m / 60);
        if (h < 24)  return `${h}h ago`;
        const d = Math.floor(h / 24);
        return `${d}d ago`;
    }

    function formatKmh(v) {
        if (v == null) return '—';
        return `${Math.round(v)} km/h`;
    }

    function statusPill(status) {
        return `<span class="status-pill status-${status}"><span class="dot"></span>${status.replace('_',' ')}</span>`;
    }

    function rolePill(role) {
        return `<span class="role-pill ${role}">${role}</span>`;
    }

    window.UI = {
        renderNavbar,
        escapeHtml,
        showToast,
        openModal,
        closeModal,
        wireModalDismiss,
        initials,
        timeAgo,
        formatKmh,
        statusPill,
        rolePill,
        INSTITUTION: INST,
    };

    // Load institution name from backend on startup (best-effort).
    if (window.API) {
        window.API.auth.config().then((cfg) => {
            if (cfg?.institution) {
                INST.name  = cfg.institution.name  || INST.name;
                INST.short = cfg.institution.short || INST.short;
            }
        }).catch(() => {});
    }
})();
