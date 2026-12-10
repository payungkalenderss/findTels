/* dark-mode.js - menyimpan preferensi tema di localStorage.
   Semua elemen bertanda [data-theme-toggle] (tombol apung maupun sakelar
   di menu profil) memakai mekanisme yang sama. */
(function () {
  'use strict';

  var KEY = 'findTels_theme';
  var TRANSITION_MS = 420;
  var transitionTimer = null;

  function readTheme() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }

  function writeTheme(value) {
    try { localStorage.setItem(KEY, value); } catch (e) {}
  }

  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function syncButton() {
    var isDark = currentTheme() === 'dark';
    var label = isDark ? 'Gunakan tema terang' : 'Gunakan tema gelap';
    var icon = isDark ? '☀' : '☾';
    var buttons = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      b.setAttribute('aria-label', label);
      b.setAttribute('title', label);
      var span = b.querySelector('.theme-icon');
      if (span) span.textContent = icon;
      if (b.getAttribute('role') === 'switch') {
        b.setAttribute('aria-checked', isDark ? 'true' : 'false');
      }
      b.classList.toggle('is-dark', isDark);
    }
  }

  function apply(theme, persist, animate) {
    var value = theme === 'dark' ? 'dark' : 'light';
    var root = document.documentElement;
    if (root.getAttribute('data-theme') === value) {
      syncButton();
      return;
    }
    if (animate) {
      // Aktifkan transisi hanya selama pergantian tema. Dipaksa reflow dulu
      // agar browser mencatat warna lama sebelum data-theme berubah.
      root.classList.add('theme-transition');
      void root.offsetWidth;
    }
    root.setAttribute('data-theme', value);
    if (persist) writeTheme(value);
    syncButton();
    if (animate) {
      clearTimeout(transitionTimer);
      transitionTimer = setTimeout(function () {
        root.classList.remove('theme-transition');
      }, TRANSITION_MS);
    }
  }

  function toggle() {
    apply(currentTheme() === 'dark' ? 'light' : 'dark', true, true);
  }

  function bindToggles() {
    var buttons = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < buttons.length; i++) {
      if (buttons[i].__telsThemeBound) continue;
      buttons[i].__telsThemeBound = true;
      buttons[i].addEventListener('click', toggle);
    }
  }

  function createButton() {
    if (!document.querySelector('.theme-toggle')) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-toggle';
      btn.setAttribute('data-theme-toggle', '');
      btn.innerHTML = '<span class="theme-icon" aria-hidden="true">☾</span>';
      (document.body || document.documentElement).appendChild(btn);
    }
    bindToggles();
    syncButton();
  }

  apply(readTheme() || 'light', false, false);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', createButton);
  } else {
    createButton();
  }

  window.addEventListener('storage', function (e) {
    if (e && e.key === KEY) apply(e.newValue || 'light', false, true);
  });

  window.TelsTheme = {
    key: KEY,
    get: currentTheme,
    set: function (theme) { apply(theme, true, true); },
    toggle: toggle
  };
})();