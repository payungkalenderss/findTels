/* register.js - daftar akun via backend API */
document.addEventListener("DOMContentLoaded", function () {
  const form = document.getElementById("registerForm");
  const nameInput = document.getElementById("registerName");
  const emailInput = document.getElementById("registerEmail");
  const roleInput = document.getElementById("registerRole");
  const statusInput = document.getElementById("registerStatus");
  const siswaFields = document.getElementById("siswaFields");
  const tingkatInput = document.getElementById("registerTingkat");
  const jurusanInput = document.getElementById("registerJurusan");
  const kelasNoGroup = document.getElementById("kelasNumberGroup");
  const kelasNoInput = document.getElementById("registerKelasNo");
  const passwordInput = document.getElementById("registerPassword");
  const confirmInput = document.getElementById("registerConfirm");
  const messageBox = document.getElementById("registerMessage");
  const submitBtn = document.querySelector("#registerForm .btn-masuk");
  const consentInput = document.getElementById("registerConsent");
  const consentError = document.getElementById("registerConsentError");
  const consentCard = consentInput ? consentInput.closest(".consent-card") : null;

  function clearConsentError() {
    if (consentError) { consentError.textContent = ""; consentError.classList.remove("show"); }
    if (consentCard) consentCard.classList.remove("shake");
  }
  function showConsentError(message) {
    if (consentError) {
      consentError.textContent = message;
      consentError.classList.add("show");
    }
    if (consentCard) {
      consentCard.classList.remove("shake");
      void consentCard.offsetWidth;
      consentCard.classList.add("shake");
    }
    if (consentInput) consentInput.focus();
  }
  if (consentInput) consentInput.addEventListener("change", clearConsentError);

  if (!window.TelsApi || !window.TelsAuth) {
    console.error("api.js/auth.js tidak termuat.");
    return;
  }

  if (TelsAuth.getSession()) {
    window.location.replace("home.html");
    return;
  }

  document.querySelectorAll(".toggle-password").forEach(function (button) {
    TelsAuth.initPasswordToggle(button);
  });

  function showMessage(message, type) {
    if (!messageBox) return;
    messageBox.textContent = message;
    messageBox.className = "form-message show " + (type || "error");
  }
  function hideMessage() {
    if (!messageBox) return;
    messageBox.textContent = "";
    messageBox.className = "form-message";
  }

  function updateKelasOptions() {
    if (!jurusanInput || !kelasNoInput || !kelasNoGroup) return;
    const jurusan = jurusanInput.value;
    let options = [];
    if (jurusan === "RPL") options = ["1", "2", "3", "4"];
    else if (jurusan === "TKJ" || jurusan === "DKV") options = ["1", "2"];
    else options = []; // Transmisi atau kosong

    kelasNoInput.innerHTML = '<option value="">Pilih Nomor Kelas</option>';
    if (options.length) {
      options.forEach(function (n) {
        const opt = document.createElement("option");
        opt.value = n;
        opt.textContent = jurusan + " " + n;
        kelasNoInput.appendChild(opt);
      });
      kelasNoGroup.style.display = "block";
      kelasNoInput.required = true;
    } else {
      kelasNoGroup.style.display = "none";
      kelasNoInput.required = false;
      kelasNoInput.value = "";
    }
    syncRole();
  }

  function syncRole() {
    if (!roleInput) return;
    const status = statusInput ? statusInput.value : "";
    if (status !== "Siswa") {
      roleInput.value = status || "";
      return;
    }
    const tingkat = tingkatInput ? tingkatInput.value : "";
    const jurusan = jurusanInput ? jurusanInput.value : "";
    const kelasNo = kelasNoInput ? kelasNoInput.value : "";
    if (!tingkat || !jurusan) { roleInput.value = ""; return; }
    if (jurusan === "Transmisi") {
      roleInput.value = "Siswa - " + tingkat + " Transmisi";
      return;
    }
    if (!kelasNo) { roleInput.value = ""; return; }
    roleInput.value = "Siswa - " + tingkat + " " + jurusan + " " + kelasNo;
  }

  if (statusInput) {
    statusInput.addEventListener("change", function () {
      const isSiswa = statusInput.value === "Siswa";
      if (siswaFields) siswaFields.style.display = isSiswa ? "block" : "none";
      if (!isSiswa) {
        if (tingkatInput) tingkatInput.value = "";
        if (jurusanInput) jurusanInput.value = "";
        if (kelasNoInput) { kelasNoInput.value = ""; kelasNoInput.innerHTML = '<option value="">Pilih Nomor Kelas</option>'; }
        if (kelasNoGroup) kelasNoGroup.style.display = "none";
      }
      syncRole();
    });
  }
  if (tingkatInput) tingkatInput.addEventListener("change", syncRole);
  if (jurusanInput) jurusanInput.addEventListener("change", function () { updateKelasOptions(); });
  if (kelasNoInput) kelasNoInput.addEventListener("change", syncRole);

  if (!form) return;

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    hideMessage();
    syncRole();

    if (!consentInput || !consentInput.checked) {
      showConsentError("Centang persetujuan privasi dulu sebelum membuat akun.");
      return;
    }
    clearConsentError();

    const name = nameInput ? nameInput.value.trim() : "";
    const email = emailInput ? emailInput.value.trim() : "";
    const role = roleInput ? roleInput.value : "";
    const password = passwordInput ? passwordInput.value : "";
    const confirm = confirmInput ? confirmInput.value : "";
    const status = statusInput ? statusInput.value : "";

    if (!name || !email || !status || !password || !confirm) {
      showMessage("Semua kolom wajib diisi.");
      return;
    }
    if (status === "Siswa") {
      if (!tingkatInput || !tingkatInput.value) { showMessage("Pilih tingkat kelas."); return; }
      if (!jurusanInput || !jurusanInput.value) { showMessage("Pilih jurusan."); return; }
      if (jurusanInput.value !== "Transmisi" && (!kelasNoInput || !kelasNoInput.value)) { showMessage("Pilih nomor kelas."); return; }
    }
    if (!role) {
      showMessage("Lengkapi pilihan kelas/status.");
      return;
    }
    if (password !== confirm) {
      showMessage("Konfirmasi password tidak cocok.");
      if (confirmInput) confirmInput.focus();
      return;
    }

    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Memproses..."; }
    const result = await TelsAuth.register({ name, email, role, password });
    if (!result.ok) {
      showMessage(result.message || "Pendaftaran gagal.");
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = "Buat Akun"; }
      return;
    }

    // login otomatis setelah daftar
    const loginResult = await TelsAuth.login(email, password);
    if (!loginResult.ok) {
      showMessage("Akun berhasil dibuat, tetapi gagal login otomatis. Silakan login manual.", "success");
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = "Buat Akun"; }
      return;
    }

    showMessage("Pendaftaran berhasil! Mengalihkan ke beranda...", "success");
    setTimeout(function () { window.location.replace("home.html"); }, 600);
  });
});
