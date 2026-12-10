/* browser-notify.js - pop-up Notification API saat web sedang dibuka */
(function () {
  'use strict';

  var ENABLED_KEY = 'findTels_browser_notify_enabled';
  var SEEN_KEY = 'findTels_browser_notify_seen';
  var MAX_SEEN = 200;

  function supported() { return 'Notification' in window; }

  function isEnabled() {
    try { return localStorage.getItem(ENABLED_KEY) === '1'; } catch (e) { return false; }
  }

  function setEnabled(value) {
    try { localStorage.setItem(ENABLED_KEY, value ? '1' : '0'); } catch (e) {}
    syncUi();
  }

  function readSeen() {
    try {
      var data = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
      return Array.isArray(data) ? data : [];
    } catch (e) { return []; }
  }

  function markSeen(id) {
    var key = String(id);
    var seen = readSeen();
    if (seen.indexOf(key) !== -1) return false;
    seen.push(key);
    if (seen.length > MAX_SEEN) seen = seen.slice(seen.length - MAX_SEEN);
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch (e) {}
    return true;
  }

  function toast(message, type) {
    if (window.TelsUI && typeof TelsUI.toast === 'function') TelsUI.toast(message, type || 'info');
  }

  function targetFor(notification) {
    if (notification.claimId) return 'chat.html?claim=' + encodeURIComponent(notification.claimId);
    if (notification.itemId) {
      try { localStorage.setItem('selectedBarangId', notification.itemId); } catch (e) {}
      return 'detail.html';
    }
    return 'notifikasi.html';
  }

  function showPopup(notification) {
    if (!notification || !isEnabled() || !supported()) return;
    if (Notification.permission !== 'granted') return;

    var id = String(notification.id || ('auto-' + Date.now()));
    if (!markSeen(id)) return;

    var options = {
      body: notification.message || '',
      tag: 'findtels-' + id,
      icon: 'img/logo-telesandi.png',
      data: {
        id: id,
        itemId: notification.itemId || null,
        claimId: notification.claimId || null
      }
    };

    var popup;
    try { popup = new Notification(notification.title || 'Notifikasi findTels', options); }
    catch (e) { return; }

    popup.onclick = function () {
      popup.close();
      window.focus();
      window.location.href = targetFor(notification);
    };
  }

  function showSample() {
    if (!supported()) { toast('Browser ini tidak mendukung notifikasi.', 'error'); return; }
    if (Notification.permission !== 'granted') { toast('Izin notifikasi belum diberikan.', 'error'); return; }
    showPopup({ id: 'test-' + Date.now(), title: 'findTels', message: 'Ini contoh pop-up notifikasi browser.' });
  }

  function syncUi() {
    var toggle = document.getElementById('browserNotifyToggle');
    var hint = document.getElementById('browserNotifyHint');
    var test = document.getElementById('browserNotifyTest');
    var enabled = isEnabled();
    var permission = supported() ? Notification.permission : 'unsupported';

    if (toggle) {
      toggle.classList.toggle('on', enabled);
      toggle.setAttribute('aria-checked', enabled ? 'true' : 'false');
      toggle.setAttribute('aria-label', enabled ? 'Nonaktifkan notifikasi browser' : 'Aktifkan notifikasi browser');
    }
    if (test) test.disabled = !enabled || permission !== 'granted';

    if (hint) {
      if (!supported()) hint.textContent = 'Browser ini tidak mendukung notifikasi.';
      else if (permission === 'denied') hint.textContent = 'Izin diblokir. Aktifkan notifikasi di pengaturan browser terlebih dahulu.';
      else if (enabled) hint.textContent = 'Aktif. Pop-up muncul saat notifikasi baru masuk dan web sedang dibuka.';
      else hint.textContent = 'Nonaktif. Aktifkan untuk melihat pop-up notifikasi di browser.';
    }
  }

  async function enable() {
    if (!supported()) { toast('Browser ini tidak mendukung notifikasi.', 'error'); return false; }

    var permission = Notification.permission;
    if (permission !== 'granted') {
      if (permission === 'denied') {
        syncUi();
        toast('Izin notifikasi diblokir. Ubah di pengaturan browser.', 'error');
        return false;
      }
      try { permission = await Notification.requestPermission(); }
      catch (e) { permission = Notification.permission; }
    }

    if (permission !== 'granted') {
      setEnabled(false);
      toast('Izin notifikasi tidak diberikan.', 'error');
      return false;
    }

    setEnabled(true);
    toast('Notifikasi browser diaktifkan.', 'success');
    return true;
  }

  function bindUi() {
    var toggle = document.getElementById('browserNotifyToggle');
    if (toggle) {
      toggle.addEventListener('click', async function () {
        if (isEnabled()) {
          setEnabled(false);
          toast('Notifikasi browser dinonaktifkan.', 'info');
        } else {
          await enable();
        }
      });
    }

    var test = document.getElementById('browserNotifyTest');
    if (test) test.addEventListener('click', showSample);

    syncUi();
  }

  document.addEventListener('notifbadge:notification', function (event) {
    var detail = event && event.detail;
    showPopup(detail && detail.notification);
  });

  window.addEventListener('storage', function (event) {
    if (event && event.key === ENABLED_KEY) syncUi();
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindUi);
  else bindUi();

  window.TelsBrowserNotify = {
    isEnabled: isEnabled,
    enable: enable,
    disable: function () { setEnabled(false); },
    test: showSample
  };
})();
