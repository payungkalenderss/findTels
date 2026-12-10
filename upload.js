/* upload.js - form laporan barang hilang + verifikasi foto real-time */
(function () {
  'use strict';

  const state = {
    type: 'lost',
    analyzing: false,
    photo: null,
    honesty: false,
    warnAcknowledged: false,
    submitLocked: false
  };

  let els = {};
  let warnProceed = null;
  let objectUrl = '';

  const GUARD_COPY = {
    idle: {
      title: 'Verifikasi Foto Otomatis',
      desc: 'Pilih foto barang. Sistem memeriksa ketajaman, pencahayaan, resolusi, dan kejanggalan foto.'
    },
    loading: {
      title: 'Menganalisis foto...',
      desc: 'Memeriksa ketajaman, pencahayaan, resolusi, dan pola gambar mencurigakan.'
    },
    ok: {
      title: 'Foto lolos verifikasi',
      desc: 'Kualitas foto baik dan tidak terdeteksi kejanggalan.'
    },
    warn: {
      title: 'Foto perlu diperiksa ulang',
      desc: 'Sistem menemukan hal yang perlu kamu perhatikan sebelum mengirim laporan.'
    },
    block: {
      title: 'Foto ditolak sistem',
      desc: 'Foto ini tidak memenuhi syarat. Kamu tidak dapat mengirim laporan dengan foto ini.'
    }
  };

  document.addEventListener('DOMContentLoaded', function () {
    els = {
      photoInput: document.getElementById('photoInput'),
      previewContainer: document.getElementById('previewContainer'),
      previewImage: document.getElementById('previewImage'),
      removePhotoBtn: document.getElementById('removePhotoBtn'),
      guard: document.getElementById('photoGuard'),
      guardIcon: document.getElementById('pgIcon'),
      guardTitle: document.getElementById('pgTitle'),
      guardDesc: document.getElementById('pgDesc'),
      guardScan: document.getElementById('pgScan'),
      guardMeters: document.getElementById('pgMeters'),
      guardIssues: document.getElementById('pgIssues'),
      barSharp: document.getElementById('pgBarSharp'),
      valSharp: document.getElementById('pgValSharp'),
      barLight: document.getElementById('pgBarLight'),
      valLight: document.getElementById('pgValLight'),
      barRes: document.getElementById('pgBarRes'),
      valRes: document.getElementById('pgValRes'),
      barDetail: document.getElementById('pgBarDetail'),
      valDetail: document.getElementById('pgValDetail'),
      honestyCheck: document.getElementById('honestyCheck'),
      fraudWarning: document.getElementById('fraudWarning'),
      submitBtn: document.getElementById('submitBtn'),
      modal: document.getElementById('guardModal'),
      modalTitle: document.getElementById('gmTitle'),
      modalText: document.getElementById('gmText'),
      modalReasons: document.getElementById('gmReasons'),
      modalClose: document.getElementById('gmClose'),
      modalProceed: document.getElementById('gmProceed')
    };

    if (!els.photoInput || !els.guard) return;

    els.photoInput.addEventListener('change', function () {
      const file = this.files && this.files[0];
      if (!file) return;
      handleFile(file);
    });

    if (els.removePhotoBtn) {
      els.removePhotoBtn.addEventListener('click', function () {
        resetPhoto();
      });
    }

    if (els.honestyCheck) {
      els.honestyCheck.addEventListener('change', function () {
        state.honesty = !!this.checked;
        if (state.honesty && els.fraudWarning) els.fraudWarning.classList.remove('shake');
      });
    }

    if (els.submitBtn) els.submitBtn.addEventListener('click', handleSubmit);

    if (els.modalClose) {
      els.modalClose.addEventListener('click', function () {
        warnProceed = null;
        closeModal();
        if (els.photoInput) els.photoInput.click();
      });
    }
    if (els.modalProceed) {
      els.modalProceed.addEventListener('click', function () {
        const fn = warnProceed;
        warnProceed = null;
        closeModal();
        if (typeof fn === 'function') fn();
      });
    }
    if (els.modal) {
      els.modal.addEventListener('click', function (e) {
        if (e.target === els.modal) {
          warnProceed = null;
          closeModal();
        }
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && els.modal && els.modal.classList.contains('show')) {
        warnProceed = null;
        closeModal();
      }
    });

    initReportType();
    initDraft();
    setGuardState('idle');
    updateSubmitState();
  });

  /* ---------- Jenis laporan: hilang / ditemukan ---------- */

  function initReportType() {
    const radios = Array.prototype.slice.call(document.querySelectorAll('input[name="reportType"]'));
    if (!radios.length) return;
    const params = new URLSearchParams(window.location.search);
    const initial = params.get('type') === 'found' ? 'found' : 'lost';

    function apply(type) {
      state.type = type === 'found' ? 'found' : 'lost';
      radios.forEach(function (radio) {
        radio.checked = radio.value === state.type;
        const option = radio.closest('.report-type-option');
        if (option) option.classList.toggle('is-selected', radio.value === state.type);
      });

      const found = state.type === 'found';
      const title = document.getElementById('pageTitle');
      if (title) title.textContent = found ? 'Laporkan Barang Ditemukan' : 'Laporkan Barang Hilang';
      const dateLabel = document.getElementById('dateLabel');
      if (dateLabel) dateLabel.textContent = found ? 'Tanggal Ditemukan' : 'Tanggal Hilang';
      const locationLabel = document.getElementById('locationLabel');
      if (locationLabel) locationLabel.textContent = found ? 'Lokasi Barang Ditemukan' : 'Lokasi Terakhir Dilihat';
      const submitBtn = document.getElementById('submitBtn');
      if (submitBtn && !state.analyzing && !state.submitLocked) {
        submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> ' +
          (found ? 'Kirim Laporan Temuan' : 'Kirim Laporan');
      }
      const contactLabel = document.querySelector('label[for="contact"]');
      if (contactLabel) {
        contactLabel.innerHTML = '<i class="fa-solid fa-phone"></i> ' +
          (found ? 'Kontak Penemu (opsional)' : 'Kontak Pelapor (opsional)');
      }
    }

    radios.forEach(function (radio) {
      radio.addEventListener('change', function () { if (radio.checked) apply(radio.value); });
    });
    apply(initial);
  }

  /* ---------- Status panel ---------- */

  function setGuardState(kind) {
    if (!els.guard) return;
    els.guard.classList.remove('is-ok', 'is-warn', 'is-block', 'is-loading');
    if (kind !== 'idle') els.guard.classList.add('is-' + kind);

    const copy = GUARD_COPY[kind] || GUARD_COPY.idle;
    if (els.guardTitle) els.guardTitle.textContent = copy.title;
    if (els.guardDesc) els.guardDesc.textContent = copy.desc;

    if (els.guardIcon) {
      const icon = kind === 'ok' ? 'fa-circle-check'
        : kind === 'warn' ? 'fa-triangle-exclamation'
          : kind === 'block' ? 'fa-ban'
            : kind === 'loading' ? 'fa-spinner fa-spin'
              : 'fa-shield-halved';
      els.guardIcon.className = 'fa-solid ' + icon;
    }

    if (els.guardScan) els.guardScan.hidden = kind !== 'loading';
    if (els.guardMeters) els.guardMeters.hidden = !(kind === 'ok' || kind === 'warn' || kind === 'block');
    if (kind === 'idle' || kind === 'loading') {
      if (els.guardIssues) els.guardIssues.innerHTML = '';
    }
  }

  function setMeters(q) {
    const pairs = [
      [els.barSharp, els.valSharp, q.sharpness],
      [els.barLight, els.valLight, q.brightness],
      [els.barRes, els.valRes, q.resolution],
      [els.barDetail, els.valDetail, q.detail]
    ];
    pairs.forEach(function (pair) {
      if (pair[0]) pair[0].style.width = Math.max(4, pair[2]) + '%';
      if (pair[1]) pair[1].textContent = pair[2] + '%';
    });
  }

  function renderIssues(issues) {
    if (!els.guardIssues) return;
    if (!issues.length) {
      els.guardIssues.innerHTML = '';
      return;
    }
    els.guardIssues.innerHTML = issues.map(function (issue) {
      const icon = issue.level === 'block' ? 'fa-circle-xmark' : 'fa-triangle-exclamation';
      const cls = issue.level === 'block' ? 'block' : 'warn';
      return '<li class="' + cls + '"><i class="fa-solid ' + icon + '"></i><span>' +
        escapeHtml(issue.text) + '</span></li>';
    }).join('');
  }

  /* ---------- Analisis foto ---------- */

  async function handleFile(file) {
    if (!window.PhotoGuard || typeof window.PhotoGuard.analyzeFile !== 'function') {
      state.photo = null;
      state.analyzing = false;
      state.submitLocked = true;
      TelsUI.toast('Verifikasi foto tidak tersedia. Muat ulang halaman sebelum mengirim laporan.', 'error');
      updateSubmitState();
      return;
    }
    state.photo = null;
    state.warnAcknowledged = false;
    state.analyzing = true;
    state.submitLocked = false;

    if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = ''; }
    objectUrl = URL.createObjectURL(file);
    if (els.previewImage) els.previewImage.src = objectUrl;
    if (els.previewContainer) els.previewContainer.classList.add('show');
    if (els.removePhotoBtn) els.removePhotoBtn.hidden = false;

    setGuardState('loading');
    updateSubmitState();

    try {
      const result = await PhotoGuard.analyzeFile(file);
      state.photo = result;
      if (els.previewImage) els.previewImage.src = result.dataUrl;
      setMeters(result.quality);
      renderIssues(result.issues);
      setGuardState(result.verdict);
      if (result.verdict === 'block') {
        openGuardModal('block', result);
      }
    } catch (err) {
      state.photo = {
        verdict: 'block',
        issues: [{ level: 'block', text: err && err.message ? err.message : 'Foto gagal dianalisis.' }],
        dataUrl: '',
        quality: { sharpness: 0, brightness: 0, resolution: 0, detail: 0 }
      };
      setMeters(state.photo.quality);
      renderIssues(state.photo.issues);
      setGuardState('block');
      openGuardModal('block', state.photo);
    } finally {
      state.analyzing = false;
      updateSubmitState();
    }
  }

  function resetPhoto() {
    state.photo = null;
    state.analyzing = false;
    state.warnAcknowledged = false;
    state.submitLocked = false;
    if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = ''; }
    if (els.photoInput) els.photoInput.value = '';
    if (els.previewImage) els.previewImage.removeAttribute('src');
    if (els.previewContainer) els.previewContainer.classList.remove('show');
    if (els.removePhotoBtn) els.removePhotoBtn.hidden = true;
    setGuardState('idle');
    updateSubmitState();
  }

  /* ---------- Submit state ---------- */

  function updateSubmitState() {
    if (!els.submitBtn) return;
    if (state.analyzing) {
      els.submitBtn.disabled = true;
      els.submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Memeriksa foto...';
      return;
    }
    if (state.submitLocked || (state.photo && state.photo.verdict === 'block')) {
      els.submitBtn.disabled = true;
      els.submitBtn.innerHTML = '<i class="fa-solid fa-ban"></i> Foto ditolak — ganti foto';
      return;
    }
    els.submitBtn.disabled = false;
    els.submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> ' +
      (state.type === 'found' ? 'Kirim Laporan Temuan' : 'Kirim Laporan');
  }

  /* ---------- Modal peringatan ---------- */

  function openGuardModal(kind, result, onProceed) {
    if (!els.modal) return;
    const isWarn = kind === 'warn';
    els.modal.classList.toggle('warn', isWarn);
    els.modal.classList.toggle('block', !isWarn);
    if (els.modalTitle) {
      els.modalTitle.textContent = isWarn ? 'Foto perlu diperiksa ulang' : 'PERINGATAN KERAS';
    }
    if (els.modalText) {
      els.modalText.innerHTML = isWarn
        ? 'Foto yang kamu pilih terdeteksi <b>kurang jelas atau mencurigakan</b> oleh sistem. Laporan dengan foto palsu, hasil tangkapan layar, atau foto dari internet adalah <b>tindakan penipuan</b> dan dapat ditindaklanjuti admin.'
        : 'Sistem <b>menolak foto ini</b> karena terdeteksi janggal. Mengirim laporan palsu, memakai foto dari internet, atau bermain-main dengan laporan barang hilang adalah <b>pelanggaran serius</b>. Laporan seperti ini dapat dihapus dan akun kamu dapat diblokir oleh admin.';
    }
    if (els.modalReasons) {
      const issues = (result && result.issues) || [];
      els.modalReasons.innerHTML = issues.length
        ? issues.map(function (i) { return '<li><i class="fa-solid fa-circle-exclamation"></i><span>' + escapeHtml(i.text) + '</span></li>'; }).join('')
        : '';
      els.modalReasons.hidden = !issues.length;
    }
    if (els.modalClose) {
      els.modalClose.innerHTML = '<i class="fa-solid fa-camera"></i> Ganti Foto';
    }
    if (els.modalProceed) {
      els.modalProceed.hidden = !isWarn;
      els.modalProceed.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Tetap Kirim';
    }
    warnProceed = isWarn ? (onProceed || null) : null;
    els.modal.classList.add('show');
    els.modal.setAttribute('aria-hidden', 'false');
  }

  function closeModal() {
    if (!els.modal) return;
    els.modal.classList.remove('show');
    els.modal.setAttribute('aria-hidden', 'true');
  }

  /* ---------- Kirim laporan ---------- */

  function handleSubmit() {
    if (state.analyzing) return;

    const name = value('itemName');
    const category = value('category');
    const location = value('location');
    const date = value('date');
    const contact = value('contact');
    const description = value('description');

    if (!name || !category || !location) {
      TelsUI.toast('Lengkapi Nama Barang, Kategori, dan Lokasi terlebih dahulu.', 'warn');
      return;
    }

    if (state.photo && state.photo.verdict === 'block') {
      openGuardModal('block', state.photo);
      return;
    }

    if (!state.honesty) {
      shakeHonesty();
      return;
    }

    if (state.photo && state.photo.verdict === 'warn' && !state.warnAcknowledged) {
      openGuardModal('warn', state.photo, function () {
        state.warnAcknowledged = true;
        doSubmit({ nama: name, kategori: category, lokasi: location, tanggal: date, kontak: contact, deskripsi: description });
      });
      return;
    }

    doSubmit({ nama: name, kategori: category, lokasi: location, tanggal: date, kontak: contact, deskripsi: description });
  }

  async function doSubmit(data) {
    const submittedType = state.type;
    const payload = Object.assign({}, data, {
      type: submittedType,
      gambar: state.photo && state.photo.dataUrl ? state.photo.dataUrl : ''
    });

    if (els.submitBtn) {
      els.submitBtn.disabled = true;
      els.submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Mengirim...';
    }

    try {
      await TelsApi.items.create(payload);
      clearDraft();
      TelsUI.toast(submittedType === 'found'
        ? 'Laporan barang ditemukan berhasil dikirim!'
        : 'Laporan barang hilang berhasil dikirim!', 'success');
      setTimeout(function () {
        window.location.href = 'home.html?view=' + (submittedType === 'found' ? 'found' : 'lost');
      }, 700);
    } catch (e) {
      const msg = (e && e.message) ? e.message : 'Gagal mengirim laporan. Pastikan backend berjalan.';
      if (/foto|gambar|resolusi|ukuran/i.test(msg)) {
        state.photo = {
          verdict: 'block',
          issues: [{ level: 'block', text: msg }],
          dataUrl: '',
          quality: { sharpness: 0, brightness: 0, resolution: 0, detail: 0 }
        };
        setMeters(state.photo.quality);
        renderIssues(state.photo.issues);
        setGuardState('block');
        openGuardModal('block', state.photo);
      } else {
        TelsUI.toast(msg, 'error');
      }
      updateSubmitState();
    } finally {
      if (els.submitBtn && !els.submitBtn.disabled) {
        els.submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Kirim Laporan';
      }
    }
  }

  function shakeHonesty() {
    if (!els.fraudWarning) return;
    els.fraudWarning.classList.remove('shake');
    // paksa reflow agar animasi bisa diputar ulang
    void els.fraudWarning.offsetWidth;
    els.fraudWarning.classList.add('shake');
    if (els.fraudWarning.scrollIntoView) {
      els.fraudWarning.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (els.honestyCheck) {
      setTimeout(function () { els.honestyCheck.focus(); }, 320);
    }
  }

  /* ---------- Draft otomatis ---------- */

  const DRAFT_KEY = 'findTels_upload_draft_v1';
  const DRAFT_FIELDS = ['itemName', 'category', 'location', 'date', 'contact', 'description'];
  let draftTimer = null;

  function readDraft() {
    try {
      const value = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
      return value && typeof value === 'object' ? value : null;
    } catch (e) { return null; }
  }

  function saveDraft() {
    const fields = {};
    let filled = false;
    DRAFT_FIELDS.forEach(function (id) {
      const el = document.getElementById(id);
      const val = el ? String(el.value || '') : '';
      fields[id] = val;
      if (val.trim()) filled = true;
    });
    try {
      if (filled) localStorage.setItem(DRAFT_KEY, JSON.stringify({ type: state.type, fields: fields, savedAt: Date.now() }));
      else localStorage.removeItem(DRAFT_KEY);
    } catch (e) {}
  }

  function scheduleDraftSave() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraft, 400);
  }

  function clearDraft() {
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}
  }

  function initDraft() {
    DRAFT_FIELDS.forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', scheduleDraftSave);
    });
    document.querySelectorAll('input[name="reportType"]').forEach(function (radio) {
      radio.addEventListener('change', scheduleDraftSave);
    });

    const saved = readDraft();
    if (!saved || !saved.fields) return;
    const hasText = DRAFT_FIELDS.some(function (id) { return String(saved.fields[id] || '').trim(); });
    if (!hasText) return;

    const params = new URLSearchParams(window.location.search);
    if (saved.type && !params.get('type')) {
      const radio = document.querySelector('input[name="reportType"][value="' + saved.type + '"]');
      if (radio) {
        radio.checked = true;
        radio.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    DRAFT_FIELDS.forEach(function (id) {
      const el = document.getElementById(id);
      if (el && saved.fields[id] != null) el.value = saved.fields[id];
    });
    TelsUI.toast('Draft laporan dipulihkan.', 'info');
  }

  function value(id) {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }
})();
