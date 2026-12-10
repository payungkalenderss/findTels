/* ui.js — helper UI bersama: toast, alert, konfirmasi.
   Dipakai oleh semua halaman supaya tidak ada lagi alert()/confirm() bawaan browser. */
(function (global) {
  "use strict";

  var stack = null;

  function ensureStack() {
    if (stack && document.body.contains(stack)) return stack;
    stack = document.createElement("div");
    stack.className = "tels-toast-stack";
    stack.setAttribute("role", "status");
    stack.setAttribute("aria-live", "polite");
    document.body.appendChild(stack);
    return stack;
  }

  function iconFor(type) {
    switch (type) {
      case "success": return "fa-solid fa-circle-check";
      case "error": return "fa-solid fa-circle-exclamation";
      case "warn": return "fa-solid fa-triangle-exclamation";
      default: return "fa-solid fa-circle-info";
    }
  }

  function toast(message, type, timeout) {
    var text = String(message == null ? "" : message).trim();
    if (!text) return null;
    var host = ensureStack();
    var el = document.createElement("div");
    el.className = "tels-toast " + (type || "info");
    el.innerHTML = '<i class="' + iconFor(type) + '" aria-hidden="true"></i><span></span>';
    el.querySelector("span").textContent = text;
    host.appendChild(el);

    var life = typeof timeout === "number" ? timeout : (type === "error" ? 5200 : 3400);
    var timer = setTimeout(function () { remove(el); }, life);
    el.addEventListener("click", function () { clearTimeout(timer); remove(el); });

    while (host.children.length > 4) host.removeChild(host.firstElementChild);
    return el;
  }

  function remove(el) {
    if (!el || !el.parentNode) return;
    el.classList.add("is-out");
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 200);
  }

  /* Dialog konfirmasi berbasis Promise. Mengembalikan true bila disetujui. */
  function confirmDialog(options) {
    var opts = options || {};
    var title = opts.title || "Konfirmasi";
    var message = opts.message || "";
    var confirmText = opts.confirmText || "Ya, lanjutkan";
    var cancelText = opts.cancelText || "Batal";
    var tone = opts.tone === "danger" ? "danger" : (opts.tone === "warn" ? "warn" : "primary");
    var icon = opts.icon || (tone === "danger" ? "fa-solid fa-trash-can"
      : tone === "warn" ? "fa-solid fa-triangle-exclamation"
      : "fa-solid fa-circle-question");

    return new Promise(function (resolve) {
      var overlay = document.createElement("div");
      overlay.className = "tels-dialog";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.innerHTML =
        '<div class="tels-dialog-card">' +
          '<div class="tels-dialog-icon' + (tone === "danger" ? " danger" : tone === "warn" ? " warn" : "") + '">' +
            '<i class="' + icon + '" aria-hidden="true"></i>' +
          '</div>' +
          '<h3></h3>' +
          '<p></p>' +
          '<div class="tels-dialog-actions">' +
            '<button type="button" data-cancel></button>' +
            '<button type="button" data-ok class="' + (tone === "danger" ? "is-danger" : "is-primary") + '"></button>' +
          '</div>' +
        '</div>';

      overlay.querySelector("h3").textContent = title;
      var p = overlay.querySelector("p");
      if (message) p.textContent = message; else p.remove();
      overlay.querySelector("[data-cancel]").textContent = cancelText;
      overlay.querySelector("[data-ok]").textContent = confirmText;

      var lastFocus = document.activeElement;
      function close(result) {
        document.removeEventListener("keydown", onKey);
        overlay.remove();
        if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
        resolve(result);
      }
      function onKey(e) {
        if (e.key === "Escape") { e.preventDefault(); close(false); }
        else if (e.key === "Enter") { e.preventDefault(); close(true); }
      }

      overlay.addEventListener("click", function (e) {
        if (e.target === overlay) close(false);
      });
      overlay.querySelector("[data-cancel]").addEventListener("click", function () { close(false); });
      overlay.querySelector("[data-ok]").addEventListener("click", function () { close(true); });
      document.addEventListener("keydown", onKey);
      document.body.appendChild(overlay);
      overlay.querySelector("[data-ok]").focus();
    });
  }

  /* alert pengganti: hanya toast, tapi tetap mengembalikan Promise agar kompatibel. */
  function alertDialog(message, title) {
    if (title) toast(title + " — " + message, "info");
    else toast(message, "info");
    return Promise.resolve(true);
  }

  /* Dialog input teks (pengganti prompt bawaan browser). */
  function promptDialog(options) {
    var opts = options || {};
    var title = opts.title || "Masukkan teks";
    var message = opts.message || "";
    var placeholder = opts.placeholder || "";
    var confirmText = opts.confirmText || "Simpan";
    var cancelText = opts.cancelText || "Batal";
    var multiline = !!opts.multiline;

    return new Promise(function (resolve) {
      var overlay = document.createElement("div");
      overlay.className = "tels-dialog";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.innerHTML =
        '<div class="tels-dialog-card">' +
          '<div class="tels-dialog-icon"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i></div>' +
          '<h3></h3>' +
          '<p></p>' +
          '<div class="tels-dialog-input"></div>' +
          '<div class="tels-dialog-actions">' +
            '<button type="button" data-cancel></button>' +
            '<button type="button" data-ok class="is-primary"></button>' +
          '</div>' +
        '</div>';

      overlay.querySelector("h3").textContent = title;
      var p = overlay.querySelector("p");
      if (message) p.textContent = message; else p.remove();
      overlay.querySelector("[data-cancel]").textContent = cancelText;
      overlay.querySelector("[data-ok]").textContent = confirmText;

      var field = document.createElement(multiline ? "textarea" : "input");
      field.className = "tels-dialog-field";
      if (!multiline) field.type = "text";
      else field.rows = 3;
      field.placeholder = placeholder;
      field.value = opts.value || "";
      overlay.querySelector(".tels-dialog-input").appendChild(field);

      var lastFocus = document.activeElement;
      function close(result) {
        document.removeEventListener("keydown", onKey);
        overlay.remove();
        if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
        resolve(result);
      }
      function onKey(e) {
        if (e.key === "Escape") { e.preventDefault(); close(null); }
        else if (e.key === "Enter" && !multiline) { e.preventDefault(); close(field.value); }
      }
      overlay.addEventListener("click", function (e) { if (e.target === overlay) close(null); });
      overlay.querySelector("[data-cancel]").addEventListener("click", function () { close(null); });
      overlay.querySelector("[data-ok]").addEventListener("click", function () { close(field.value); });
      document.addEventListener("keydown", onKey);
      document.body.appendChild(overlay);
      field.focus();
      if (field.select) field.select();
    });
  }

  /* Dialog informasi sederhana (satu tombol). */
  function infoDialog(options) {
    var opts = options || {};
    var title = opts.title || "Informasi";
    var message = opts.message || "";
    var buttonText = opts.buttonText || "Mengerti";

    return new Promise(function (resolve) {
      var overlay = document.createElement("div");
      overlay.className = "tels-dialog";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.innerHTML =
        '<div class="tels-dialog-card">' +
          '<div class="tels-dialog-icon"><i class="' + (opts.icon || "fa-solid fa-circle-info") + '" aria-hidden="true"></i></div>' +
          '<h3></h3>' +
          '<p class="tels-dialog-multiline"></p>' +
          '<div class="tels-dialog-actions">' +
            '<button type="button" data-ok class="is-primary"></button>' +
          '</div>' +
        '</div>';
      overlay.querySelector("h3").textContent = title;
      var p = overlay.querySelector("p");
      p.textContent = message;
      overlay.querySelector("[data-ok]").textContent = buttonText;

      var lastFocus = document.activeElement;
      function close() {
        document.removeEventListener("keydown", onKey);
        overlay.remove();
        if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
        resolve(true);
      }
      function onKey(e) {
        if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); close(); }
      }
      overlay.addEventListener("click", function (e) { if (e.target === overlay) close(); });
      overlay.querySelector("[data-ok]").addEventListener("click", close);
      document.addEventListener("keydown", onKey);
      document.body.appendChild(overlay);
      overlay.querySelector("[data-ok]").focus();
    });
  }

  global.TelsUI = {
    toast: toast,
    alert: alertDialog,
    confirm: confirmDialog,
    prompt: promptDialog,
    info: infoDialog
  };
})(window);
