let tempBase64Image = null;
let allItems = [];
let savedItems = [];
let currentTab = 'aktif';
let searchQuery = '';
let currentIsAdmin = false;

document.addEventListener('DOMContentLoaded', async function () {
  if (window.TelsAuth && !TelsAuth.getSession()) {
    window.location.replace('login.html');
    return;
  }
  bindUI();
  await initProfile();
  setupFileInputListener();
});

function bindUI() {
  document.querySelectorAll('#postTabs .tab').forEach(btn => {
    btn.addEventListener('click', () => {
      currentTab = btn.dataset.tab || 'aktif';
      document.querySelectorAll('#postTabs .tab').forEach(b => b.classList.toggle('active', b === btn));
      renderPosts();
    });
  });
  const search = document.getElementById('postSearch');
  if (search) search.addEventListener('input', (e) => { searchQuery = e.target.value || ''; renderPosts(); });

  const moreBtn = document.getElementById('moreMenuBtn');
  const moreMenu = document.getElementById('moreMenu');
  if (moreBtn && moreMenu) {
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      moreMenu.classList.toggle('show');
    });
    moreMenu.querySelectorAll('button.more-item').forEach(b => b.addEventListener('click', () => moreMenu.classList.remove('show')));
    document.addEventListener('click', (e) => {
      if (!moreMenu.contains(e.target) && e.target !== moreBtn) moreMenu.classList.remove('show');
    });
  }
}

async function initProfile() {
  await loadUserData();
  await Promise.allSettled([loadItemsAndRender(), loadSavedItems()]);
  if (currentIsAdmin) await loadAdminStats();
}

async function loadSavedItems() {
  try {
    const res = await TelsApi.bookmarks.list();
    savedItems = (res && res.items) ? res.items : [];
  } catch (e) {
    savedItems = [];
  }
  updateStats();
  renderPosts();
}

async function loadAdminStats() {
  const panel = document.getElementById('adminPanel');
  const menuLink = document.getElementById('adminMenuLink');
  if (panel) panel.style.display = 'block';
  if (menuLink) menuLink.style.display = 'flex';
  const nav = document.querySelector('.desktop-sidebar .sb-nav');
  if (nav && !nav.querySelector('a[href="admin.html"]')) {
    const link = document.createElement('a');
    link.href = 'admin.html';
    link.className = 'sb-link';
    link.innerHTML = '<i class="fa-solid fa-shield-halved"></i> Admin';
    const sampahLink = nav.querySelector('a[href="sampah.html"]');
    if (sampahLink) nav.insertBefore(link, sampahLink.nextSibling);
    else nav.appendChild(link);
  }
  try {
    const res = await TelsApi.admin.stats();
    const s = (res && res.stats) || {};
    setText('adminStatUsers', s.users != null ? s.users : '-');
    setText('adminStatClaims', s.pendingClaims != null ? s.pendingClaims : '-');
    setText('adminStatActive', s.active != null ? s.active : '-');
    setText('adminStatItems', s.items != null ? s.items : '-');
  } catch (e) { /* tidak menghalangi halaman profil */ }
}

function fmtDate(v) {
  if (!v) return '-';
  try {
    const d = new Date(Number(v));
    if (!isNaN(d.getTime())) return d.toLocaleDateString('id-ID', { day:'2-digit', month:'short', year:'numeric' });
  } catch(e){}
  return String(v);
}

async function loadUserData() {
  let user = (window.TelsAuth && TelsAuth.getCurrentUser()) || null;
  currentIsAdmin = !!(window.TelsAuth && TelsAuth.isAdmin());
  try {
    if (window.TelsApi) {
      const res = await TelsApi.auth.me();
      if (res && res.user) user = res.user;
      if (res && res.isAdmin) currentIsAdmin = true;
      if (res && res.roleKey) currentIsAdmin = res.roleKey === 'admin';
    }
  } catch (e) { /* cache */ }
  if (user && (user.isAdmin || user.roleKey === 'admin')) currentIsAdmin = true;

  const name = (user && user.name) || 'Pengguna Tels';
  const role = (user && user.role) || 'Pengguna';
  const email = (user && user.email) || '-';
  const photo = (user && user.photo) || '';
  const id = (user && user.id) || '-';
  const joined = user && user.createdAt ? fmtDate(user.createdAt) : '-';

  setText('profileName', name);
  setText('profileRole', role);
  const adminBadge = document.getElementById('adminBadge');
  if (adminBadge) adminBadge.style.display = currentIsAdmin ? 'inline-flex' : 'none';
  const userBadge = document.getElementById('userBadge');
  if (userBadge) userBadge.style.display = currentIsAdmin ? 'none' : 'inline-flex';
  setText('profileEmail', email ? ` ${email}` : ' -', true);
  setText('profileJoined', ` Bergabung: ${joined}`, true);
  setText('menuInfoName', name);
  setText('menuInfoEmail', email);
  setText('menuInfoRole', role);
  setText('menuInfoId', id);
  setText('menuInfoJoined', joined);
  const cap = document.getElementById('lightboxCaption'); if (cap) cap.innerText = name;

  const profileInitialText = document.getElementById('profileInitialText');
  const profilePhoto = document.getElementById('profilePhoto');
  if (photo) {
    profilePhoto.src = photo; profilePhoto.style.display = 'block'; profileInitialText.style.display = 'none';
  } else {
    profileInitialText.innerText = name.charAt(0).toUpperCase();
    profileInitialText.style.display = 'block'; profilePhoto.style.display = 'none'; profilePhoto.src = '';
  }
}

function setText(id, value, appendIconHtml) {
  const el = document.getElementById(id);
  if (!el) return;
  if (appendIconHtml) {
    const icon = el.querySelector('i');
    if (icon) { el.innerHTML = icon.outerHTML + value; return; }
  }
  el.textContent = value;
}

async function loadItemsAndRender() {
  try {
    const user = (window.TelsAuth && TelsAuth.getCurrentUser) ? TelsAuth.getCurrentUser() : null;
    const userId = user && user.id;
    if (!userId) {
      allItems = [];
      updateStats();
      renderPosts();
      return;
    }
    const res = await TelsApi.items.list({ includeDeleted: 'true' });
    const items = (res && res.items) ? res.items : [];
    allItems = items.filter(i => String(i.userId) === String(userId));
  } catch (e) {
    allItems = [];
    const c = document.getElementById('postsContainer');
    if (c) c.innerHTML = `<div class="empty-state"><i class="fa-solid fa-triangle-exclamation"></i><p>${escapeHtml(e.message || 'Gagal memuat data laporan.')}</p></div>`;
    updateStats();
    return;
  }
  updateStats();
  renderPosts();
}

function getGroups() {
  const aktif = allItems.filter(i => !i.deleted && i.status !== 'returned');
  const selesai = allItems.filter(i => !i.deleted && i.status === 'returned');
  const sampah = allItems.filter(i => i.deleted);
  const semua = allItems.slice();
  const tersimpan = (savedItems || []).filter(i => !i.deleted).slice()
    .sort((a, b) => (Number(b.bookmarkedAt) || 0) - (Number(a.bookmarkedAt) || 0));
  return { aktif, tersimpan, selesai, sampah, semua };
}

function updateStats() {
  const g = getGroups();
  setText('statAktif', g.aktif.length);
  setText('statSelesai', g.selesai.length);
  setText('statSampah', g.sampah.length);
  setText('statTotal', g.semua.length);
  setText('tabCountAktif', g.aktif.length);
  setText('tabCountTersimpan', g.tersimpan.length);
  setText('tabCountSelesai', g.selesai.length);
  setText('tabCountSampah', g.sampah.length);
  setText('tabCountSemua', g.semua.length);
}

function escapeHtml(str){ return String(str==null?'':str).replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[m])); }

function renderPosts() {
  const g = getGroups();
  let list = g[currentTab] || g.aktif;
  const q = searchQuery.trim().toLowerCase();
  if (q) {
    list = list.filter(i => [i.nama,i.lokasi,i.kategori,i.deskripsi,i.status].join(' ').toLowerCase().includes(q));
  }
  list = list.slice().sort((a,b)=> (Number(b.createdAt||b.id||0) - Number(a.createdAt||a.id||0)));
  const container = document.getElementById('postsContainer');
  if (!container) return;

  const subtitles = {
    aktif: 'Laporan barang hilang atau ditemukan yang masih aktif.',
    tersimpan: 'Laporan yang kamu simpan dari beranda atau detail barang.',
    selesai: 'Barang yang sudah ditandai selesai.',
    sampah: 'Laporan yang dipindahkan ke sampah (bisa dipulihkan).',
    semua: 'Semua laporan yang tersedia di sistem.'
  };
  setText('panelSubtitle', subtitles[currentTab] || subtitles.aktif);

  if (list.length === 0) {
    container.innerHTML = `<div class="empty-state"><i class="fa-regular fa-folder-open"></i><h4>Tidak ada data</h4><p>${q ? 'Tidak ada laporan yang cocok dengan pencarian.' : 'Belum ada laporan pada kategori ini.'}</p></div>`;
    return;
  }

  container.innerHTML = list.map(item => {
    const isReturned = item.status === 'returned';
    const isDeleted = !!item.deleted;
    const isFound = item.type === 'found';
    const statusLabel = isDeleted ? 'Di Sampah' : (isReturned ? 'Selesai' : (isFound ? 'Ditemukan' : 'Aktif/Hilang'));
    const statusClass = isDeleted ? 'badge-gray' : (isReturned ? 'badge-green' : (isFound ? 'badge-teal' : 'badge-blue'));
    const img = escapeHtml(item.gambar || 'img-placeholder.svg');
    const date = item.tanggal || fmtDate(item.createdAt);
    const actions = currentTab === 'tersimpan'
      ? `<button class="mini-btn" onclick="openDetail('${item.id}')"><i class='fa-solid fa-eye'></i> Detail</button>
         <button class="mini-btn warn" onclick="removeSaved('${item.id}')"><i class='fa-regular fa-bookmark'></i> Hapus Simpan</button>`
      : isDeleted
      ? `<button class="mini-btn" onclick="restoreItem('${item.id}')"><i class='fa-solid fa-rotate-left'></i> Pulihkan</button>
         <button class="mini-btn danger" onclick="deletePermanent('${item.id}')"><i class='fa-solid fa-trash'></i> Hapus Permanen</button>`
      : `<button class="mini-btn" onclick="openDetail('${item.id}')"><i class='fa-solid fa-eye'></i> Detail</button>
         ${!isReturned ? `<button class="mini-btn success" onclick="markAsDone('${item.id}')"><i class='fa-solid fa-check'></i> Selesai</button>` : ''}
         <button class="mini-btn warn" onclick="moveToTrash('${item.id}')"><i class='fa-solid fa-trash-can'></i> Sampah</button>`;
    return `
      <div class="post-item-card">
        <img src="${img}" alt="${escapeHtml(item.nama||'Barang')}">
        <div class="post-item-body">
          <div class="post-item-top">
            <h4>${escapeHtml(item.nama || 'Tanpa nama')}</h4>
            <span class="status-badge ${statusClass}">${statusLabel}</span>
          </div>
          <p class="post-item-meta"><i class="fa-solid fa-location-dot"></i> ${escapeHtml(item.lokasi || '-')} &nbsp;•&nbsp; <i class="fa-regular fa-calendar"></i> ${escapeHtml(date || '-')}</p>
          <p class="post-item-desc">${escapeHtml(item.deskripsi || 'Tidak ada deskripsi.')}</p>
          <div class="post-item-actions">${actions}</div>
        </div>
      </div>`;
  }).join('');
}

function openDetail(id){ localStorage.setItem('selectedBarangId', id); window.location.href = 'detail.html'; }

async function moveToTrash(id) {
  const ok = await TelsUI.confirm({ title: 'Pindahkan ke sampah?', message: 'Laporan bisa dipulihkan lagi dari tab Sampah.', confirmText: 'Pindahkan', tone: 'warn' });
  if (!ok) return;
  try { await TelsApi.items.update(id, { deleted: true }); TelsUI.toast('Laporan dipindahkan ke sampah.', 'success'); await loadItemsAndRender(); }
  catch(e){ TelsUI.toast(e.message || 'Gagal memindahkan ke sampah.', 'error'); }
}
async function restoreItem(id) {
  try { await TelsApi.items.update(id, { deleted: false }); TelsUI.toast('Laporan dipulihkan.', 'success'); await loadItemsAndRender(); }
  catch(e){ TelsUI.toast(e.message || 'Gagal memulihkan laporan.', 'error'); }
}
async function markAsDone(id) {
  const ok = await TelsUI.confirm({ title: 'Tandai selesai?', message: 'Laporan akan ditandai sudah dikembalikan ke pemiliknya.', confirmText: 'Ya, selesai', tone: 'primary' });
  if (!ok) return;
  try { await TelsApi.items.update(id, { status: 'returned' }); TelsUI.toast('Laporan ditandai selesai.', 'success'); await loadItemsAndRender(); }
  catch(e){ TelsUI.toast(e.message || 'Gagal memperbarui status.', 'error'); }
}
async function deletePermanent(id) {
  const ok = await TelsUI.confirm({ title: 'Hapus permanen?', message: 'Tindakan ini tidak dapat dibatalkan.', confirmText: 'Hapus permanen', tone: 'danger' });
  if (!ok) return;
  try { await TelsApi.items.remove(id); TelsUI.toast('Laporan dihapus permanen.', 'success'); await loadItemsAndRender(); }
  catch(e){ TelsUI.toast(e.message || 'Gagal menghapus permanen.', 'error'); }
}
async function removeSaved(id) {
  const ok = await TelsUI.confirm({ title: 'Hapus dari tersimpan?', message: 'Laporan ini akan dihapus dari daftar Tersimpan Anda.', confirmText: 'Hapus', tone: 'warn' });
  if (!ok) return;
  try {
    await TelsApi.bookmarks.remove(id);
    savedItems = savedItems.filter(x => String(x.id) !== String(id));
    updateStats();
    renderPosts();
    TelsUI.toast('Laporan dihapus dari tersimpan.', 'success');
  } catch (e) { TelsUI.toast(e.message || 'Gagal menghapus dari tersimpan.', 'error'); }
}

function openEditModal() {
  const user = (window.TelsAuth && TelsAuth.getCurrentUser()) || {};
  const savedName = document.getElementById('profileName').innerText || user.name || '';
  const savedRole = document.getElementById('profileRole').innerText || user.role || '';
  const savedPhoto = user.photo || '';
  document.getElementById('inputName').value = savedName;
  const roleSelect = document.getElementById('inputRole');
  if (roleSelect) roleSelect.value = savedRole;
  const previewInitialModal = document.getElementById('previewInitialModal');
  const previewPhotoModal = document.getElementById('previewPhotoModal');
  tempBase64Image = savedPhoto || null;
  if (savedPhoto) { previewPhotoModal.src = savedPhoto; previewPhotoModal.style.display = 'block'; previewInitialModal.style.display = 'none'; }
  else { previewInitialModal.innerText = (savedName || 'S').charAt(0).toUpperCase(); previewInitialModal.style.display = 'block'; previewPhotoModal.style.display = 'none'; previewPhotoModal.src = ''; }
  document.getElementById('editModal').style.display = 'flex';
}
function closeEditModal() { document.getElementById('editModal').style.display = 'none'; const f = document.getElementById('inputPhotoFile'); if (f) f.value = ''; tempBase64Image = null; }

function setupFileInputListener() {
  const fileInput = document.getElementById('inputPhotoFile');
  if (!fileInput) return;
  fileInput.addEventListener('change', function (event) {
    const file = event.target.files[0]; if (!file) return;
    if (!file.type.startsWith('image/')) { TelsUI.toast('Pilih file berupa gambar (JPG/PNG).', 'error'); fileInput.value = ''; return; }
    const reader = new FileReader();
    reader.onload = function (e) {
      tempBase64Image = e.target.result;
      document.getElementById('previewPhotoModal').src = tempBase64Image;
      document.getElementById('previewPhotoModal').style.display = 'block';
      document.getElementById('previewInitialModal').style.display = 'none';
    };
    reader.readAsDataURL(file);
  });
}

async function saveProfile() {
  const newName = document.getElementById('inputName').value.trim();
  const newRole = document.getElementById('inputRole').value;
  const payload = {};
  if (newName) payload.name = newName;
  if (newRole) payload.role = newRole;
  if (tempBase64Image) payload.photo = tempBase64Image;
  try {
    if (window.TelsAuth) {
      const res = await TelsAuth.updateCurrentUser(payload);
      if (res && res.ok === false) {
        TelsUI.toast(res.message || 'Gagal menyimpan profil.', 'error');
        return;
      }
    }
  } catch (e) { TelsUI.toast(e.message || 'Gagal menyimpan profil.', 'error'); return; }
  closeEditModal();
  await loadUserData();
}

function openPhotoLightbox() {
  const user = (window.TelsAuth && TelsAuth.getCurrentUser()) || {};
  const savedPhoto = user.photo || '';
  const savedName = document.getElementById('profileName').innerText || 'Pengguna Tels';
  const fullSizePhoto = document.getElementById('fullSizePhoto');
  const fullSizeInitial = document.getElementById('fullSizeInitial');
  document.getElementById('lightboxCaption').innerText = savedName;
  if (savedPhoto) { fullSizePhoto.src = savedPhoto; fullSizePhoto.style.display = 'block'; fullSizeInitial.style.display = 'none'; }
  else { fullSizeInitial.innerText = savedName.charAt(0).toUpperCase(); fullSizeInitial.style.display = 'flex'; fullSizePhoto.style.display = 'none'; }
  document.getElementById('lightboxModal').style.display = 'flex';
}
function closePhotoLightbox(event) {
  if (!event || event.target.id === 'lightboxModal' || event.target.classList.contains('btn-close-lightbox')) {
    document.getElementById('lightboxModal').style.display = 'none';
  }
}

function showHelp() {
  const msg = [
    'Bantuan & Tips findTels',
    '',
    '• Buat laporan: buka Upload, isi nama barang, lokasi, tanggal, deskripsi, dan kontak.',
    '• Cari barang: gunakan halaman Cari untuk filter/status dan kata kunci.',
    '• Klaim barang: buka Detail barang lalu ajukan klaim jika itu milikmu.',
    '• Tandai selesai: jika barang sudah kembali, tandai "Selesai/Dikembalikan".',
    '• Kelola laporan: dari Profil kamu bisa melihat tab Aktif, Selesai, Sampah, dan Semua.',
    '• Sampah: laporan yang dipindahkan ke sampah bisa dipulihkan atau dihapus permanen.',
    '',
    'Tips: gunakan foto yang jelas dan deskripsi detail agar barang lebih mudah dikenali.'
  ].join('\n');
  TelsUI.info({ title: 'Bantuan & Tips', message: msg, icon: 'fa-solid fa-circle-question' });
}

function showAppInfo() {
  const user = (window.TelsAuth && TelsAuth.getCurrentUser()) || {};
  const g = getGroups();
  const info = [
    'Informasi Akun & Aplikasi',
    '',
    'Nama: ' + (user.name || '-'),
    'Email: ' + (user.email || '-'),
    'Peran/Kelas: ' + (user.role || '-'),
    'ID Pengguna: ' + (user.id || '-'),
    'Bergabung: ' + fmtDate(user.createdAt),
    '',
    'Ringkasan Laporan',
    '- Aktif: ' + g.aktif.length,
    '- Dikembalikan: ' + g.selesai.length,
    '- Di Sampah: ' + g.sampah.length,
    '- Total: ' + g.semua.length,
    '',
    'Aplikasi: findTels (Lost & Found)',
    'Catatan: Data tersimpan melalui backend saat server berjalan.'
  ].join('\n');
  TelsUI.info({ title: 'Informasi Akun & Aplikasi', message: info });
}

async function logout() {
  const ok = await TelsUI.confirm({ title: 'Keluar dari akun?', message: 'Kamu perlu masuk lagi untuk mengakses findTels.', confirmText: 'Keluar', tone: 'warn' });
  if (ok) {
    try { if (window.TelsAuth) await TelsAuth.logout(); } catch (e) {}
    window.location.href = 'login.html';
  }
}
