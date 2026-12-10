/* auth.js - kompatibilitas auth berbasis backend API (TelsApi) */
(function (global) {
  'use strict';

  function getSession() {
    if (!global.TelsApi) return null;
    const token = TelsApi.auth.getToken();
    const user = TelsApi.auth.getCachedUser();
    if (!token || !user) return null;
    return { email: user.email, name: user.name, role: user.role, id: user.id, photo: user.photo || null, loginAt: user.loginAt || null };
  }

  function getCurrentUser() {
    if (!global.TelsApi) return null;
    return TelsApi.auth.getCachedUser();
  }

  async function login(email, password) {
    try {
      const data = await TelsApi.auth.login(email, password);
      return { ok: true, user: data.user, token: data.token };
    } catch (e) {
      return { ok: false, message: e.message || 'Login gagal.' };
    }
  }

  async function register(payload) {
    try {
      const data = await TelsApi.auth.register(payload);
      return { ok: true, user: data.user };
    } catch (e) {
      return { ok: false, message: e.message || 'Pendaftaran gagal.' };
    }
  }

  async function googleConfig() {
    try {
      return await TelsApi.auth.googleConfig();
    } catch (e) {
      return { ok: false, enabled: false, message: e.message || 'Konfigurasi Google tidak tersedia.' };
    }
  }

  async function loginWithGoogle(credential, consent) {
    try {
      const data = await TelsApi.auth.googleLogin(credential, consent);
      return { ok: true, user: data.user, token: data.token };
    } catch (e) {
      return { ok: false, message: e.message || 'Login Google gagal.' };
    }
  }

  async function logout() {
    try { await TelsApi.auth.logout(); } catch (e) {}
    localStorage.removeItem('findTels_session');
    localStorage.removeItem('userName');
    localStorage.removeItem('userRole');
    localStorage.removeItem('userPhoto');
  }

  async function updateCurrentUser(updates) {
    try {
      const data = await TelsApi.auth.updateMe(updates || {});
      return { ok: true, user: data.user };
    } catch (e) {
      return { ok: false, message: e.message || 'Gagal memperbarui profil.' };
    }
  }

  async function refreshSession() {
    try {
      const data = await TelsApi.auth.me();
      return { ok: true, user: data.user };
    } catch (e) {
      return { ok: false, message: e.message };
    }
  }

  function initPasswordToggle(buttonOrId) {
    const btn = typeof buttonOrId === 'string' ? document.getElementById(buttonOrId) : buttonOrId;
    if (!btn) return;
    btn.addEventListener('click', function () {
      const targetId = btn.getAttribute('data-target');
      const input = targetId ? document.getElementById(targetId) : null;
      if (!input) return;
      const isPass = input.type === 'password';
      input.type = isPass ? 'text' : 'password';
      const icon = btn.querySelector('i');
      if (icon) {
        icon.className = isPass ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye';
      }
    });
  }

  function initDatabase() { /* no-op, backend handles */ }

  // Akun demo beserta haknya. Selaras dengan DEMO_ACCOUNTS di backend/server.js.
  const DEMO_ACCOUNTS = [
    { roleKey: 'admin', label: 'Admin', username: 'admin@findtels.id', password: 'admin123' },
    { roleKey: 'user', label: 'User', username: 'user@findtels.id', password: 'user123' }
  ];

  // Hak akses pengguna yang sedang login: "admin" atau "user".
  function getRoleKey() {
    const user = getCurrentUser();
    if (!user) return 'user';
    if (user.roleKey === 'admin' || user.isAdmin === true ||
        String(user.email || '').toLowerCase() === 'admin@findtels.id') return 'admin';
    return 'user';
  }

  function isAdmin() {
    return getRoleKey() === 'admin';
  }

  global.TelsAuth = {
    initDatabase,
    login,
    loginWithGoogle,
    googleConfig,
    register,
    logout,
    getSession,
    getCurrentUser,
    updateCurrentUser,
    refreshSession,
    initPasswordToggle,
    DEMO_ACCOUNTS,
    DEMO_ACCOUNT: { email: DEMO_ACCOUNTS[0].username, password: DEMO_ACCOUNTS[0].password },
    getRoleKey,
    isAdmin
  };
})(window);
