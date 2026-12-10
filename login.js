/* login.js - masuk dengan akun Google asli (akun muncul otomatis) + login manual/admin */
document.addEventListener("DOMContentLoaded", function () {
  const form = document.getElementById("loginForm");
  const emailInput = document.getElementById("loginEmail");
  const passwordInput = document.getElementById("loginPassword");
  const loginMessage = document.getElementById("loginMessage");
  const googleMessage = document.getElementById("googleMessage");
  const submitBtn = document.querySelector("#loginForm .btn-masuk");
  const fillDemoBtn = document.getElementById("fillDemoBtn");

  const consentCheck = document.getElementById("consentCheck");
  const consentCard = document.querySelector(".consent-card");
  const consentError = document.getElementById("consentError");
  const googleSlot = document.getElementById("googleButton");
  const googleGate = document.getElementById("googleGate");
  const googleRetry = document.getElementById("googleRetry");
  const stepHint = document.getElementById("stepHint");
  const manualLogin = document.getElementById("manualLogin");

  const privacyBtn = document.getElementById("privacyBtn");
  const privacyModal = document.getElementById("privacyModal");
  const privacyClose = document.getElementById("privacyClose");

  if (!window.TelsApi || !window.TelsAuth) {
    console.error("api.js/auth.js tidak termuat.");
    return;
  }

  // Jika sudah punya token + cache user, langsung ke beranda.
  if (TelsAuth.getSession()) {
    window.location.replace("home.html");
    return;
  }

  let googleClientId = "";
  let googleReady = false;
  let googleInitialized = false;
  let googleSubmitting = false;
  let manualSubmitting = false;

  document.querySelectorAll(".toggle-password").forEach(function (button) {
    TelsAuth.initPasswordToggle(button);
  });

  function showMessage(el, message, type) {
    if (!el) return;
    el.textContent = message;
    el.className = "form-message show " + (type || "error");
  }
  function hideMessage(el) {
    if (!el) return;
    el.textContent = "";
    el.className = "form-message";
  }
  function showConsentError(message) {
    if (!consentError) return;
    consentError.textContent = message;
    consentError.classList.add("show");
    if (consentCard) {
      consentCard.classList.remove("shake");
      void consentCard.offsetWidth;
      consentCard.classList.add("shake");
    }
  }
  function clearConsentError() {
    if (!consentError) return;
    consentError.textContent = "";
    consentError.classList.remove("show");
    if (consentCard) consentCard.classList.remove("shake");
  }

  function hasConsent() {
    return !!(consentCheck && consentCheck.checked);
  }

  function syncConsentGate() {
    const allowed = hasConsent();
    if (googleSlot) {
      googleSlot.classList.toggle("is-locked", !allowed);
      if (allowed) googleSlot.removeAttribute("inert");
      else googleSlot.setAttribute("inert", "");
    }
    if (googleGate) googleGate.hidden = allowed;
    if (stepHint) stepHint.hidden = allowed;
    if (allowed) clearConsentError();
  }

  function askConsent() {
    showConsentError("Centang pernyataan persetujuan terlebih dahulu. Tanpa persetujuan, kamu tidak bisa masuk ke beranda.");
    if (consentCheck) consentCheck.focus();
  }

  /* ---------- Google Identity ---------- */
  function waitForGoogle(timeoutMs) {
    return new Promise(function (resolve) {
      if (window.google && google.accounts && google.accounts.id) return resolve(true);
      const started = Date.now();
      const timer = setInterval(function () {
        if (window.google && google.accounts && google.accounts.id) {
          clearInterval(timer);
          resolve(true);
        } else if (Date.now() - started > timeoutMs) {
          clearInterval(timer);
          resolve(false);
        }
      }, 120);
    });
  }

  async function handleGoogleCredential(response) {
    hideMessage(googleMessage);
    if (!hasConsent()) {
      askConsent();
      return;
    }
    if (!response || !response.credential) {
      showMessage(googleMessage, "Login Google dibatalkan. Kamu belum masuk ke beranda.", "error");
      return;
    }
    if (googleSubmitting) return;
    googleSubmitting = true;
    if (googleRetry) googleRetry.hidden = true;
    showMessage(googleMessage, "Memverifikasi akun Google kamu...", "info");

    const result = await TelsAuth.loginWithGoogle(response.credential, true);
    if (!result.ok) {
      googleSubmitting = false;
      showMessage(googleMessage, result.message || "Login Google gagal. Coba lagi.", "error");
      return;
    }

    showMessage(googleMessage, "Berhasil! Mengalihkan ke beranda...", "success");
    setTimeout(function () { window.location.replace("home.html"); }, 450);
  }

  // Menampilkan daftar akun Google milik pengguna (Google One Tap / akun chooser).
  // Pengguna cukup mengetuk akunnya sendiri, tanpa mengetik email atau password.
  function showAccountChooser() {
    if (!googleReady || !googleClientId) return;
    if (!hasConsent()) {
      askConsent();
      return;
    }
    try {
      google.accounts.id.prompt(function (notification) {
        if (!notification) return;
        const notDisplayed = notification.isNotDisplayed && notification.isNotDisplayed();
        const skipped = notification.isSkippedMoment && notification.isSkippedMoment();
        if (notDisplayed || skipped) {
          if (googleRetry) googleRetry.hidden = false;
          showMessage(
            googleMessage,
            'Jendela akun Google tertutup. Ketuk tombol "Tampilkan akun Google lagi".',
            "info"
          );
        }
      });
    } catch (e) {
      if (googleRetry) googleRetry.hidden = false;
    }
  }

  function renderGoogleButton() {
    if (!googleClientId || !googleSlot) return;
    if (!(window.google && google.accounts && google.accounts.id)) return;

    if (!googleInitialized) {
      google.accounts.id.initialize({
        client_id: googleClientId,
        callback: handleGoogleCredential,
        auto_select: false,
        cancel_on_tap_outside: true,
        ux_mode: "popup",
        use_fedcm_for_prompt: true,
        hl: "id"
      });
      googleInitialized = true;
    }

    googleSlot.innerHTML = "";
    const width = Math.min(360, Math.max(240, googleSlot.clientWidth || 320));
    google.accounts.id.renderButton(googleSlot, {
      type: "standard",
      theme: "outline",
      size: "large",
      text: "continue_with",
      shape: "pill",
      logo_alignment: "center",
      width: width
    });
    googleReady = true;
    syncConsentGate();
  }

  async function setupGoogle() {
    if (!googleSlot) return;
    const config = await TelsAuth.googleConfig();
    if (!config || !config.enabled || !config.clientId) {
      googleSlot.classList.remove("is-locked");
      googleSlot.removeAttribute("inert");
      googleSlot.innerHTML = '<div class="google-fallback">Login Google belum aktif di server ini. Isi <b>GOOGLE_CLIENT_ID</b> pada <b>backend/.env</b>, lalu muat ulang halaman. Sementara itu gunakan login manual / admin di bawah.</div>';
      if (googleGate) googleGate.hidden = true;
      if (stepHint) stepHint.hidden = true;
      if (manualLogin) manualLogin.open = true;
      return;
    }

    googleClientId = config.clientId;
    const loaded = await waitForGoogle(9000);
    if (!loaded) {
      googleSlot.classList.remove("is-locked");
      googleSlot.removeAttribute("inert");
      googleSlot.innerHTML = '<div class="google-fallback">Layanan Google belum bisa dimuat. Periksa koneksi internet lalu muat ulang halaman.</div>';
      if (googleGate) googleGate.hidden = true;
      if (stepHint) stepHint.hidden = true;
      if (manualLogin) manualLogin.open = true;
      return;
    }
    renderGoogleButton();
    // Kalau pengguna sudah mencentang lebih dulu (mis. auto-isi), tampilkan akunnya.
    if (hasConsent()) setTimeout(showAccountChooser, 300);
  }

  setupGoogle();

  /* ---------- Persetujuan ---------- */
  if (consentCheck) {
    consentCheck.addEventListener("change", function () {
      syncConsentGate();
      hideMessage(googleMessage);
      if (consentCheck.checked) {
        if (googleRetry) googleRetry.hidden = true;
        // Tunggu sebentar supaya kartu persetujuan selesai beranimasi,
        // lalu langsung tampilkan akun Google pengguna.
        setTimeout(showAccountChooser, 320);
      }
    });
  }

  if (googleGate) {
    googleGate.addEventListener("click", function () {
      if (!hasConsent()) askConsent();
    });
  }

  if (googleRetry) {
    googleRetry.addEventListener("click", function () {
      hideMessage(googleMessage);
      if (!hasConsent()) {
        askConsent();
        return;
      }
      showAccountChooser();
    });
  }

  syncConsentGate();

  /* ---------- Privasi ---------- */
  function openPrivacy() {
    if (!privacyModal) return;
    privacyModal.hidden = false;
    document.body.style.overflow = "hidden";
    if (privacyClose) privacyClose.focus();
  }
  function closePrivacy() {
    if (!privacyModal) return;
    privacyModal.hidden = true;
    document.body.style.overflow = "";
    if (privacyBtn) privacyBtn.focus();
  }
  if (privacyBtn) privacyBtn.addEventListener("click", openPrivacy);
  if (privacyClose) privacyClose.addEventListener("click", closePrivacy);
  document.querySelectorAll("[data-close-privacy]").forEach(function (el) {
    el.addEventListener("click", closePrivacy);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && privacyModal && !privacyModal.hidden) closePrivacy();
  });

  /* ---------- Login manual / admin ---------- */
  if (form) {
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      hideMessage(loginMessage);

      if (!hasConsent()) {
        askConsent();
        return;
      }

      const email = emailInput ? emailInput.value.trim() : "";
      const password = passwordInput ? passwordInput.value : "";
      if (!email || !password) {
        showMessage(loginMessage, "Email dan password wajib diisi.", "error");
        return;
      }

      if (manualSubmitting) return;
      manualSubmitting = true;
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Memproses..."; }

      const result = await TelsAuth.login(email, password);
      if (!result.ok) {
        manualSubmitting = false;
        showMessage(loginMessage, result.message || "Login gagal.", "error");
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = "Masuk"; }
        if (passwordInput) passwordInput.focus();
        return;
      }

      showMessage(loginMessage, "Login berhasil! Mengalihkan ke beranda...", "success");
      setTimeout(function () { window.location.replace("home.html"); }, 400);
    });
  }

  // Tombol "Isi otomatis" untuk akun admin / user.
  function fillAccount(key) {
    const list = TelsAuth.DEMO_ACCOUNTS || [];
    const account = list.find(function (a) { return a.roleKey === key; }) || TelsAuth.DEMO_ACCOUNT;
    if (emailInput) emailInput.value = account.username || account.email || "";
    if (passwordInput) passwordInput.value = account.password || "";
    hideMessage(loginMessage);
    if (passwordInput) passwordInput.focus();
  }

  document.querySelectorAll("[data-fill-account]").forEach(function (button) {
    button.addEventListener("click", function () {
      fillAccount(button.getAttribute("data-fill-account") || "admin");
    });
  });
  if (fillDemoBtn) {
    fillDemoBtn.addEventListener("click", function () { fillAccount("admin"); });
  }
});
