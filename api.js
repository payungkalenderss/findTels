/* api.js - client helper untuk backend findTels */
(function (global) {
  'use strict';

  const TOKEN_KEY = 'findTels_token';
  const USER_CACHE_KEY = 'findTels_user_cache';

  function getBaseUrl() {
    // Saat dilayani oleh backend (localhost:3000), gunakan origin yang sama.
    // Saat dibuka sebagai file:// atau origin lain, fallback ke localhost:3000.
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      return location.origin;
    }
    return 'http://localhost:3000';
  }

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }
  function setToken(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }
  function getCachedUser() {
    try { return JSON.parse(localStorage.getItem(USER_CACHE_KEY) || 'null'); } catch (e) { return null; }
  }
  function setCachedUser(user) {
    if (user) localStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_CACHE_KEY);
  }

  async function apiFetch(path, options = {}) {
    const url = getBaseUrl() + path;
    const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
    const token = getToken();
    if (token && !headers.Authorization) headers.Authorization = 'Bearer ' + token;
    let res;
    try {
      res = await fetch(url, Object.assign({}, options, { headers }));
    } catch (e) {
      throw new Error('Tidak dapat terhubung ke server backend. Pastikan server berjalan (npm start di folder backend).');
    }
    let data = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      try { data = await res.json(); } catch (e) { data = null; }
    } else {
      try { data = await res.text(); } catch (e) { data = null; }
    }
    if (!res.ok) {
      const msg = (data && data.message) ? data.message : ('Request gagal (' + res.status + ')');
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function applySession(data) {
    if (data && data.token) setToken(data.token);
    if (data && data.user) setCachedUser(data.user);
    return data;
  }

  const auth = {
    async register(payload) {
      const data = await apiFetch('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) });
      return data;
    },
    async login(email, password) {
      const data = await apiFetch('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      return applySession(data);
    },
    async googleConfig() {
      return apiFetch('/api/auth/google/config');
    },
    async googleLogin(credential, consent) {
      const data = await apiFetch('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({ credential, consent: consent === true })
      });
      return applySession(data);
    },
    async logout() {
      try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch (e) {}
      setToken('');
      setCachedUser(null);
      // bersihkan cache lama
      localStorage.removeItem('findTels_session');
    },
    async me() {
      const data = await apiFetch('/api/auth/me');
      if (data && data.user) setCachedUser(data.user);
      return data;
    },
    async updateMe(payload) {
      const data = await apiFetch('/api/auth/me', { method: 'PUT', body: JSON.stringify(payload) });
      if (data && data.user) setCachedUser(data.user);
      return data;
    },
    getToken,
    setToken,
    getCachedUser
  };

  const items = {
    async list(params = {}) {
      const qs = new URLSearchParams();
      Object.keys(params).forEach(k => { if (params[k] !== undefined && params[k] !== null && params[k] !== '') qs.set(k, params[k]); });
      const q = qs.toString() ? ('?' + qs.toString()) : '';
      return apiFetch('/api/items' + q);
    },
    async create(payload) {
      return apiFetch('/api/items', { method: 'POST', body: JSON.stringify(payload) });
    },
    async get(id) {
      return apiFetch('/api/items/' + encodeURIComponent(id));
    },
    async update(id, payload) {
      return apiFetch('/api/items/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(payload) });
    },
    async remove(id) {
      return apiFetch('/api/items/' + encodeURIComponent(id), { method: 'DELETE' });
    },
    async claim(id, payload) {
      return apiFetch('/api/items/' + encodeURIComponent(id) + '/claim', { method: 'POST', body: JSON.stringify(payload) });
    }
  };

  const notifications = {
    async list() { return apiFetch('/api/notifications'); },
    async unreadCount() { return apiFetch('/api/notifications/unread-count'); },
    async read(id) { return apiFetch('/api/notifications/' + encodeURIComponent(id) + '/read', { method: 'PUT' }); },
    async readAll() { return apiFetch('/api/notifications/read-all', { method: 'PUT' }); }
  };

  // CSV bukan JSON, jadi diunduh sebagai Blob dengan header Authorization manual.
  async function downloadCsv(scope) {
    const url = getBaseUrl() + '/api/admin/export?scope=' + encodeURIComponent(scope || 'all');
    const headers = {};
    const token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    let res;
    try {
      res = await fetch(url, { headers });
    } catch (e) {
      throw new Error('Tidak dapat terhubung ke server backend. Pastikan server berjalan.');
    }
    if (!res.ok) {
      let message = 'Gagal mengunduh CSV (' + res.status + ')';
      try {
        const data = await res.json();
        if (data && data.message) message = data.message;
      } catch (e) {}
      throw new Error(message);
    }
    return await res.blob();
  }

  const bookmarks = {
    async list() { return apiFetch('/api/bookmarks'); },
    async add(id) { return apiFetch('/api/bookmarks/' + encodeURIComponent(id), { method: 'POST' }); },
    async remove(id) { return apiFetch('/api/bookmarks/' + encodeURIComponent(id), { method: 'DELETE' }); }
  };

  const claims = {
    async list() { return apiFetch('/api/claims'); },
    async get(id) { return apiFetch('/api/claims/' + encodeURIComponent(id)); },
    async sendMessage(id, text) {
      return apiFetch('/api/claims/' + encodeURIComponent(id) + '/messages', {
        method: 'POST', body: JSON.stringify({ text })
      });
    },
    async markRead(id) {
      return apiFetch('/api/claims/' + encodeURIComponent(id) + '/read', { method: 'PUT' });
    },
    async updateStatus(id, payload) {
      return apiFetch('/api/claims/' + encodeURIComponent(id) + '/status', {
        method: 'PUT', body: JSON.stringify(payload)
      });
    }
  };

  const admin = {
    async stats() { return apiFetch('/api/admin/stats'); },
    async users(q) {
      const qs = q ? ('?q=' + encodeURIComponent(q)) : '';
      return apiFetch('/api/admin/users' + qs);
    },
    async updateUser(id, payload) {
      return apiFetch('/api/admin/users/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(payload) });
    },
    async removeUser(id) {
      return apiFetch('/api/admin/users/' + encodeURIComponent(id), { method: 'DELETE' });
    },
    async items(params = {}) {
      const qs = new URLSearchParams();
      Object.keys(params).forEach(k => { if (params[k] !== undefined && params[k] !== null && params[k] !== '') qs.set(k, params[k]); });
      const q = qs.toString() ? ('?' + qs.toString()) : '';
      return apiFetch('/api/admin/items' + q);
    },
    async removeItem(id) {
      return apiFetch('/api/admin/items/' + encodeURIComponent(id), { method: 'DELETE' });
    },
    async claims() { return apiFetch('/api/admin/claims'); },
    async reviewClaim(id, payload) {
      return apiFetch('/api/admin/claims/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(payload) });
    },
    async broadcast(payload) {
      return apiFetch('/api/admin/broadcast', { method: 'POST', body: JSON.stringify(payload) });
    },
    exportCsv: downloadCsv
  };

  global.TelsApi = { apiFetch, auth, items, bookmarks, notifications, claims, admin, getBaseUrl };
})(window);
