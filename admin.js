/* admin.js - dashboard admin findTels */
let adminTab = 'laporan';
let adminSearchQuery = '';
let adminInitialized = false;
let allClaims = [];

document.addEventListener('DOMContentLoaded', async function () {
  if (window.TelsAuth && !TelsAuth.getSession()) {
    window.location.replace('login.html');
    return;
  }

  const refresh = document.getElementById('adminRefresh');
  if (refresh) refresh.addEventListener('click', async () => {
    refresh.classList.add('spinning');
    await initAdmin();
    setTimeout(() => refresh.classList.remove('spinning'), 400);
  });

  document.querySelectorAll('#adminTabs .admin-tab').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab || 'laporan'));
  });

  const search = document.getElementById('adminSearch');
  if (search) {
    search.addEventListener('input', (e) => {
      adminSearchQuery = (e.target.value || '').trim();
      if (adminTab === 'laporan') loadItems();
      else if (adminTab === 'pengguna') loadUsers();
      else {
        renderClaims();
      }
    });
  }

  const broadcastBtn = document.getElementById('broadcastBtn');
  if (broadcastBtn) broadcastBtn.addEventListener('click', sendBroadcast);

  [['exportItemsBtn', 'items', 'laporan'], ['exportClaimsBtn', 'claims', 'klaim'], ['exportAllBtn', 'all', 'semua data']].forEach(([id, scope, label]) => {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', () => exportCsv(scope, label, btn));
  });

  // Laporan & klaim baru langsung muncul di dashboard & notifikasi.
  document.addEventListener('tels:items-changed', () => {
    if (!adminInitialized) return;
    loadStats();
    if (adminTab === 'laporan') loadItems();
  });

  document.addEventListener('tels:claims-changed', () => {
    if (!adminInitialized) return;
    loadStats();
    if (adminTab === 'klaim') loadClaims();
    if (adminTab === 'laporan') loadItems();
  });

  await guardAdmin();
});

async function guardAdmin() {
  const denied = document.getElementById('adminDenied');
  const body = document.getElementById('adminBody');
  let isAdmin = false;
  try {
    const res = await TelsApi.auth.me();
    isAdmin = !!(res && res.isAdmin) || !!(res && res.user && res.user.isAdmin) ||
      !!(res && (res.roleKey === 'admin' || (res.user && res.user.roleKey === 'admin')));
  } catch (e) {
    if (e && e.status === 401) {
      window.location.replace('login.html');
      return;
    }
    if (denied) {
      denied.style.display = 'block';
      denied.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i><h2>Tidak dapat memuat data</h2><p>${escapeHtml(e.message || 'Pastikan backend berjalan.')}</p><a href="profile.html" class="admin-cta">Kembali ke Profil</a>`;
    }
    return;
  }
  if (!isAdmin) {
    if (denied) denied.style.display = 'block';
    if (body) body.style.display = 'none';
    return;
  }
  if (denied) denied.style.display = 'none';
  if (body) body.style.display = 'block';
  await initAdmin();
}

async function initAdmin() {
  adminInitialized = true;
  await Promise.allSettled([loadStats(), loadItems(), loadUsers(), loadClaims()]);
}

function switchTab(tab) {
  adminTab = tab;
  document.querySelectorAll('#adminTabs .admin-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  const views = { laporan: 'viewLaporan', pengguna: 'viewPengguna', klaim: 'viewKlaim', pengumuman: 'viewPengumuman' };
  Object.keys(views).forEach(k => {
    const el = document.getElementById(views[k]);
    if (el) el.style.display = (k === tab) ? 'block' : 'none';
  });
  const searchWrap = document.getElementById('adminSearchWrap');
  if (searchWrap) searchWrap.style.display = (tab === 'pengumuman') ? 'none' : 'flex';
  const search = document.getElementById('adminSearch');
  if (search) {
    search.placeholder = tab === 'pengguna' ? 'Cari pengguna...' : (tab === 'klaim' ? 'Cari klaim...' : 'Cari laporan...');
    search.value = adminSearchQuery;
  }
  if (tab === 'laporan') loadItems();
  else if (tab === 'pengguna') loadUsers();
  else if (tab === 'klaim') loadClaims();
}

function escapeHtml(str) {
  return String(str == null ? '' : str).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
function fmtDate(v) {
  if (!v) return '-';
  try {
    const d = new Date(Number(v));
    if (!isNaN(d.getTime())) return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch (e) {}
  return String(v);
}
function setText(id, v) { const el = document.getElementById(id); if (el) el.textContent = v; }

async function loadStats() {
  try {
    const res = await TelsApi.admin.stats();
    const s = (res && res.stats) || {};
    setText('statUsers', s.users != null ? s.users : 0);
    setText('statReturned', s.returned != null ? s.returned : 0);
    setText('statPendingClaims', s.pendingClaims != null ? s.pendingClaims : 0);
    setText('statItems', s.items != null ? s.items : 0);
    const badge = document.getElementById('claimBadge');
    if (badge) {
      if (s.pendingClaims > 0) { badge.textContent = s.pendingClaims; badge.style.display = 'inline-block'; }
      else badge.style.display = 'none';
    }
  } catch (e) { /* diam */ }
}

/* ---------- Laporan ---------- */
async function loadItems() {
  const container = document.getElementById('adminItemList');
  if (!container) return;
  container.innerHTML = loadingHtml('Memuat laporan...');
  try {
    const res = await TelsApi.admin.items({ q: adminSearchQuery });
    renderItems((res && res.items) || []);
  } catch (e) {
    container.innerHTML = emptyHtml('fa-triangle-exclamation', e.message || 'Gagal memuat laporan.');
  }
}

function renderItems(items) {
  const container = document.getElementById('adminItemList');
  if (!container) return;
  if (!items.length) {
    container.innerHTML = emptyHtml('fa-folder-open', 'Tidak ada laporan yang cocok.');
    return;
  }
  container.innerHTML = items.map(item => {
    const deleted = !!item.deleted;
    const returned = item.status === 'returned';
    const tag = deleted ? '<span class="admin-tag tag-deleted">Di Sampah</span>' : (returned ? '<span class="admin-tag tag-returned">Dikembalikan</span>' : '<span class="admin-tag tag-open">Aktif</span>');
    const owner = item.owner ? item.owner.name + ' (' + item.owner.email + ')' : (item.reporterName || 'Tanpa pemilik');
    const actions = [];
    actions.push(`<button class="admin-btn ghost" onclick="openDetail('${item.id}')"><i class="fa-solid fa-eye"></i> Detail</button>`);
    if (!deleted && !returned) actions.push(`<button class="admin-btn success" onclick="adminMarkReturned('${item.id}')"><i class="fa-solid fa-check"></i> Tandai Selesai</button>`);
    actions.push(`<button class="admin-btn danger" onclick="adminDeleteItem('${item.id}')"><i class="fa-solid fa-trash"></i> Hapus</button>`);
    return `
      <article class="admin-card">
        <div class="admin-card-head">
          <div>
            <h4>${escapeHtml(item.nama || 'Tanpa nama')}</h4>
            <p class="admin-card-sub"><i class="fa-solid fa-location-dot"></i> ${escapeHtml(item.lokasi || '-')} &middot; ${escapeHtml(item.kategori || 'Umum')} &middot; ${escapeHtml(item.tanggal || fmtDate(item.createdAt))}</p>
          </div>
          ${tag}
        </div>
        <div class="admin-card-body">
          <div><i class="fa-solid fa-user"></i> ${escapeHtml(owner)}</div>
          <div>${escapeHtml(item.deskripsi || 'Tanpa deskripsi.')}</div>
        </div>
        <div class="admin-card-actions">${actions.join('')}</div>
      </article>`;
  }).join('');
}

function openDetail(id) {
  localStorage.setItem('selectedBarangId', id);
  window.location.href = 'detail.html';
}

async function adminMarkReturned(id) {
  const ok = await TelsUI.confirm({
    title: 'Tandai dikembalikan?',
    message: 'Laporan ini akan ditandai selesai dan barang dianggap sudah kembali ke pemiliknya.',
    confirmText: 'Ya, tandai',
    tone: 'primary'
  });
  if (!ok) return;
  try {
    await TelsApi.items.update(id, { status: 'returned' });
    TelsUI.toast('Laporan ditandai sudah dikembalikan.', 'success');
    await loadItems();
    await loadStats();
  } catch (e) { TelsUI.toast(e.message || 'Gagal memperbarui status.', 'error'); }
}

async function adminDeleteItem(id) {
  const ok = await TelsUI.confirm({
    title: 'Hapus laporan permanen?',
    message: 'Tindakan ini tidak bisa dibatalkan.',
    confirmText: 'Hapus permanen',
    tone: 'danger'
  });
  if (!ok) return;
  try {
    await TelsApi.admin.removeItem(id);
    TelsUI.toast('Laporan dihapus permanen.', 'success');
    await loadItems();
    await loadStats();
  } catch (e) { TelsUI.toast(e.message || 'Gagal menghapus laporan.', 'error'); }
}

/* ---------- Pengguna ---------- */
async function loadUsers() {
  const container = document.getElementById('adminUserList');
  if (!container) return;
  container.innerHTML = loadingHtml('Memuat pengguna...');
  try {
    const res = await TelsApi.admin.users(adminSearchQuery);
    renderUsers((res && res.users) || []);
  } catch (e) {
    container.innerHTML = emptyHtml('fa-triangle-exclamation', e.message || 'Gagal memuat pengguna.');
  }
}

function renderUsers(users) {
  const container = document.getElementById('adminUserList');
  if (!container) return;
  if (!users.length) {
    container.innerHTML = emptyHtml('fa-users', 'Tidak ada pengguna yang cocok.');
    return;
  }
  container.innerHTML = users.map(u => {
    const adminTag = u.isAdmin ? '<span class="admin-tag tag-admin">Admin</span>' : '';
    const toggleLabel = u.isAdmin ? 'Cabut Admin' : 'Jadikan Admin';
    const toggleClass = u.isAdmin ? 'warn' : 'success';
    return `
      <article class="admin-card">
        <div class="admin-card-head">
          <div>
            <h4>${escapeHtml(u.name || 'Tanpa nama')} ${adminTag}</h4>
            <p class="admin-card-sub">${escapeHtml(u.email || '-')}</p>
          </div>
          <span class="admin-tag tag-open">${escapeHtml(u.role || 'Pengguna')}</span>
        </div>
        <div class="admin-card-body">
          <div><i class="fa-regular fa-calendar"></i> Bergabung ${escapeHtml(fmtDate(u.createdAt))}</div>
          <div><i class="fa-solid fa-user-shield"></i> Hak akses: ${u.isAdmin || u.roleKey === 'admin' ? 'Admin' : 'User'}</div>
          <div><i class="fa-solid fa-layer-group"></i> ${Number(u.totalItems || 0)} laporan &middot; ${Number(u.activeItems || 0)} aktif &middot; ${Number(u.returnedItems || 0)} selesai</div>
        </div>
        <div class="admin-card-actions">
          <button class="admin-btn ${toggleClass}" onclick="toggleAdmin('${u.id}', ${u.isAdmin ? 'false' : 'true'})"><i class="fa-solid fa-shield-halved"></i> ${toggleLabel}</button>
          <button class="admin-btn danger" onclick="deleteUser('${u.id}', '${escapeAttr(u.name || u.email || '')}')"><i class="fa-solid fa-user-slash"></i> Hapus</button>
        </div>
      </article>`;
  }).join('');
}

async function exportCsv(scope, label, btn) {
  if (!btn || btn.disabled) return;
  const original = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyiapkan...';
  try {
    const blob = await TelsApi.admin.exportCsv(scope);
    const url = URL.createObjectURL(blob);
    const names = { items: 'laporan', claims: 'klaim', all: 'semua-data' };
    const stamp = new Date().toISOString().slice(0, 10);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'findtels-' + (names[scope] || scope) + '-' + stamp + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    TelsUI.toast('CSV ' + label + ' berhasil diunduh.', 'success');
  } catch (e) {
    TelsUI.toast(e.message || 'Gagal mengunduh CSV.', 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = original;
  }
}

function escapeAttr(str) { return String(str == null ? '' : str).replace(/'/g, "\\'").replace(/"/g, '&quot;'); }

async function toggleAdmin(id, makeAdmin) {
  const ok = await TelsUI.confirm({
    title: makeAdmin ? 'Jadikan admin?' : 'Cabut status admin?',
    message: makeAdmin ? 'Pengguna ini akan mendapat akses penuh ke panel admin.' : 'Pengguna ini tidak lagi bisa membuka panel admin.',
    confirmText: makeAdmin ? 'Jadikan admin' : 'Cabut admin',
    tone: 'warn'
  });
  if (!ok) return;
  try {
    await TelsApi.admin.updateUser(id, { isAdmin: !!makeAdmin, roleKey: makeAdmin ? 'admin' : 'user' });
    TelsUI.toast(makeAdmin ? 'Status admin diberikan.' : 'Status admin dicabut.', 'success');
    await loadUsers();
    await loadStats();
  } catch (e) { TelsUI.toast(e.message || 'Gagal memperbarui pengguna.', 'error'); }
}

async function deleteUser(id, name) {
  const ok = await TelsUI.confirm({
    title: 'Hapus akun?',
    message: 'Akun ' + name + ' akan dihapus. Laporan miliknya dipindahkan ke sampah.',
    confirmText: 'Hapus akun',
    tone: 'danger'
  });
  if (!ok) return;
  try {
    await TelsApi.admin.removeUser(id);
    TelsUI.toast('Akun dihapus.', 'success');
    await loadUsers();
    await loadStats();
  } catch (e) { TelsUI.toast(e.message || 'Gagal menghapus pengguna.', 'error'); }
}

/* ---------- Klaim ---------- */
async function loadClaims() {
  const container = document.getElementById('adminClaimList');
  if (!container) return;
  container.innerHTML = loadingHtml('Memuat klaim...');
  try {
    const res = await TelsApi.admin.claims();
    allClaims = (res && res.claims) || [];
    renderClaims();
  } catch (e) {
    container.innerHTML = emptyHtml('fa-triangle-exclamation', e.message || 'Gagal memuat klaim.');
  }
}

function renderClaims() {
  const container = document.getElementById('adminClaimList');
  if (!container) return;
  const q = adminSearchQuery.toLowerCase();
  let claims = allClaims;
  if (q) {
    claims = claims.filter(c => [c.claimerName, c.message, c.item && c.item.nama, c.claimer && c.claimer.email].join(' ').toLowerCase().includes(q));
  }
  if (!claims.length) {
    container.innerHTML = emptyHtml('fa-hand-holding-heart', 'Belum ada klaim yang cocok.');
    return;
  }
  container.innerHTML = claims.map(c => {
    const status = c.status || 'pending';
    const tagClass = status === 'approved' ? 'tag-approved' : (status === 'rejected' ? 'tag-rejected' : 'tag-pending');
    const statusLabel = status === 'approved' ? 'Disetujui' : (status === 'rejected' ? 'Ditolak' : 'Menunggu');
    const actions = [];
    if (c.id != null) actions.push(`<a class="admin-btn ghost" style="text-decoration:none" href="chat.html?claim=${encodeURIComponent(c.id)}"><i class="fa-solid fa-comments"></i> Buka Percakapan</a>`);
    if (c.item && c.item.id != null) actions.push(`<button class="admin-btn ghost" onclick="openDetail('${c.item.id}')"><i class="fa-solid fa-eye"></i> Lihat Barang</button>`);
    if (status === 'pending') {
      actions.push(`<button class="admin-btn success" onclick="reviewClaim('${c.id}', 'approved')"><i class="fa-solid fa-check"></i> Setujui</button>`);
      actions.push(`<button class="admin-btn danger" onclick="reviewClaim('${c.id}', 'rejected')"><i class="fa-solid fa-xmark"></i> Tolak</button>`);
    }
    return `
      <article class="admin-card">
        <div class="admin-card-head">
          <div>
            <h4>${escapeHtml(c.item ? c.item.nama : 'Barang dihapus')}</h4>
            <p class="admin-card-sub">${escapeHtml(c.claimerName || 'Pengguna')} &middot; ${escapeHtml(fmtDate(c.createdAt))}</p>
          </div>
          <span class="admin-tag ${tagClass}">${statusLabel}</span>
        </div>
        <div class="admin-card-body">
          <div><i class="fa-solid fa-comment-dots"></i> ${escapeHtml(c.message || '-')}</div>
          ${c.claimerContact ? `<div><i class="fa-solid fa-phone"></i> ${escapeHtml(c.claimerContact)}</div>` : ''}
          ${c.claimer ? `<div><i class="fa-regular fa-envelope"></i> ${escapeHtml(c.claimer.email || '-')}</div>` : ''}
          ${c.note ? `<div><i class="fa-solid fa-note-sticky"></i> Catatan: ${escapeHtml(c.note)}</div>` : ''}
        </div>
        <div class="admin-card-actions">${actions.join('')}</div>
      </article>`;
  }).join('');
}

async function reviewClaim(id, status) {
  let note = '';
  if (status === 'rejected') {
    const val = await TelsUI.prompt({
      title: 'Tolak klaim',
      message: 'Tulis alasan penolakan (opsional) agar pengklaim paham.',
      placeholder: 'Contoh: ciri-ciri barang tidak cocok',
      confirmText: 'Tolak klaim',
      multiline: true
    });
    if (val === null) return;
    note = val;
  } else {
    const val = await TelsUI.prompt({
      title: 'Setujui klaim',
      message: 'Tambahkan catatan untuk pengklaim (opsional).',
      placeholder: 'Contoh: silakan ambil di ruang guru',
      confirmText: 'Setujui',
      multiline: true
    });
    if (val === null) return;
    note = val;
  }
  try {
    await TelsApi.admin.reviewClaim(id, { status, note });
    TelsUI.toast(status === 'rejected' ? 'Klaim ditolak.' : 'Klaim disetujui.', 'success');
    await loadClaims();
    await loadStats();
  } catch (e) { TelsUI.toast(e.message || 'Gagal memproses klaim.', 'error'); }
}

/* ---------- Pengumuman ---------- */
async function sendBroadcast() {
  const titleEl = document.getElementById('broadcastTitle');
  const msgEl = document.getElementById('broadcastMessage');
  const out = document.getElementById('broadcastMsg');
  const btn = document.getElementById('broadcastBtn');
  const title = titleEl ? titleEl.value.trim() : '';
  const message = msgEl ? msgEl.value.trim() : '';
  if (out) { out.className = 'broadcast-msg'; out.textContent = ''; }
  if (!title || !message) {
    if (out) { out.className = 'broadcast-msg err'; out.textContent = 'Judul dan pesan wajib diisi.'; }
    return;
  }
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Mengirim...'; }
  try {
    await TelsApi.admin.broadcast({ title, message });
    if (titleEl) titleEl.value = '';
    if (msgEl) msgEl.value = '';
    if (out) { out.className = 'broadcast-msg ok'; out.textContent = 'Pengumuman berhasil dikirim ke notifikasi pengguna.'; }
    await loadStats();
  } catch (e) {
    if (out) { out.className = 'broadcast-msg err'; out.textContent = e.message || 'Gagal mengirim pengumuman.'; }
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Kirim Pengumuman'; }
  }
}

/* ---------- Helpers ---------- */
function loadingHtml(text) {
  return `<div class="admin-empty"><i class="fa-solid fa-spinner fa-spin"></i><p>${escapeHtml(text)}</p></div>`;
}
function emptyHtml(icon, text) {
  return `<div class="admin-empty"><i class="fa-solid ${icon}"></i><p>${escapeHtml(text)}</p></div>`;
}
