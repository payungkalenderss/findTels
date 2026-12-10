/* notif-badge.js - jumlah notifikasi real time pada ikon lonceng */
(function () {
  'use strict';

  let badges = [];
  let chatBadges = [];
  let source = null;
  let pollTimer = null;
  let hasLiveData = false;
  let initialized = false;

  function baseUrl() {
    if (window.TelsApi && typeof TelsApi.getBaseUrl === 'function') return TelsApi.getBaseUrl();
    return (location.protocol === 'http:' || location.protocol === 'https:')
      ? location.origin
      : 'http://localhost:3000';
  }

  function getToken() {
    try { return localStorage.getItem('findTels_token') || ''; }
    catch (e) { return ''; }
  }

  function applyCount(value) {
    const count = Math.max(0, Number(value) || 0);
    const text = count > 99 ? '99+' : String(count);
    const label = count > 0
      ? count + ' notifikasi belum dibaca'
      : 'Tidak ada notifikasi baru';

    badges.forEach(badge => {
      badge.textContent = text;
      badge.hidden = count === 0;
      badge.setAttribute('aria-label', label);
      const link = badge.closest('a');
      if (link) link.setAttribute('aria-label', 'Notifikasi, ' + label);
    });

    document.dispatchEvent(new CustomEvent('notifbadge:update', { detail: { count: count } }));
  }

  function applyChatCount(value) {
    const count = Math.max(0, Number(value) || 0);
    const text = count > 9 ? '9+' : String(count);
    const label = count > 0
      ? count + ' percakapan klaim belum dibaca'
      : 'Tidak ada percakapan baru';
    chatBadges.forEach(badge => {
      badge.textContent = text;
      badge.hidden = count === 0;
      badge.setAttribute('aria-label', label);
      const link = badge.closest('a');
      if (link) link.setAttribute('aria-label', 'Pesan & Klaim, ' + label);
    });
  }

  async function refreshChat() {
    if (!chatBadges.length || !window.TelsApi || !TelsApi.claims) return;
    try {
      const data = await TelsApi.claims.list();
      const unread = ((data && data.claims) || []).reduce((n, c) => n + (Number(c.unread) || 0), 0);
      applyChatCount(unread);
    } catch (e) {
      // Pengunjung tanpa login tidak punya percakapan.
    }
  }

  async function refresh() {
    try {
      if (!window.TelsApi || !TelsApi.notifications || !TelsApi.notifications.unreadCount) return;
      const data = await TelsApi.notifications.unreadCount();
      applyCount(data && typeof data.count === 'number' ? data.count : 0);
    } catch (e) {
      // Biarkan angka terakhir tetap tampil bila server sedang tidak tersedia.
    }
  }

  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(refresh, 15000);
  }

  function stopPolling() {
    if (!pollTimer) return;
    clearInterval(pollTimer);
    pollTimer = null;
  }

  function connect() {
    if (source) {
      source.close();
      source = null;
    }
    hasLiveData = false;

    if (typeof EventSource === 'undefined') {
      startPolling();
      refresh();
      return;
    }

    const token = getToken();
    const query = token ? ('?token=' + encodeURIComponent(token)) : '';

    try {
      source = new EventSource(baseUrl() + '/api/notifications/stream' + query);
      source.onmessage = (event) => {
        let payload;
        try { payload = JSON.parse(event.data || '{}'); }
        catch (e) { return; }
        if (!hasLiveData) {
          hasLiveData = true;
          document.dispatchEvent(new CustomEvent('notifbadge:ready'));
        }
        stopPolling();
        if (typeof payload.count === 'number') applyCount(payload.count);
        if (payload.type === 'notification' && payload.notification) {
          document.dispatchEvent(new CustomEvent('notifbadge:notification', {
            detail: { notification: payload.notification, count: payload.count }
          }));
        }
        if (payload.event) {
          document.dispatchEvent(new CustomEvent('tels:' + payload.event + '-changed', {
            detail: { item: payload.item, claim: payload.claim, action: payload.action }
          }));
        }
      };
      source.onerror = () => {
        // EventSource akan mencoba ulang otomatis setelah pernah terhubung.
        // Sebelum itu, pakai polling agar badge tetap akurat.
        if (!hasLiveData) {
          source.close();
          source = null;
          startPolling();
          refresh();
        }
      };
    } catch (e) {
      startPolling();
      refresh();
    }
  }

  function init() {
    if (initialized) return;
    badges = Array.prototype.slice.call(document.querySelectorAll('[data-notif-badge]'));
    chatBadges = Array.prototype.slice.call(document.querySelectorAll('[data-chat-badge]'));
    if (!badges.length && !chatBadges.length) return;
    initialized = true;
    refresh();
    refreshChat();
    connect();
  }

  document.addEventListener('notifbadge:refresh', () => { refresh(); refreshChat(); });
  document.addEventListener('tels:claims-changed', refreshChat);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { refresh(); refreshChat(); }
  });
  window.addEventListener('focus', () => { refresh(); refreshChat(); });
  window.addEventListener('storage', (event) => {
    if (event.key === 'findTels_token') { connect(); refreshChat(); }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.TelsNotifBadge = {
    refresh: refresh,
    refreshChat: refreshChat,
    connect: connect,
    isLive: () => hasLiveData
  };
})();
