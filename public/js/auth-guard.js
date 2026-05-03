// Role-based auth guard. Used by dashboards/map pages.
// Usage: <script src="/js/auth-guard.js" data-roles="student,driver,admin"></script>
(function () {
    const script = document.currentScript;
    const rolesAttr = (script && script.dataset.roles) || '';
    const allowed = rolesAttr.split(',').map((s) => s.trim()).filter(Boolean);
    const redirect = (script && script.dataset.redirect) || '/login.html';

    const user = window.API && window.API.session.getUser();
    const token = window.API && window.API.session.getToken();

    if (!token || !user) {
        location.href = `${redirect}?from=${encodeURIComponent(location.pathname)}`;
        return;
    }
    if (allowed.length && !allowed.includes(user.role)) {
        const home = user.role === 'admin' ? '/admin.html'
                   : user.role === 'driver' ? '/driver.html'
                   : '/dashboard.html';
        location.href = home;
    }
})();
