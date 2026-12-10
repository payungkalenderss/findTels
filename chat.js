/* chat.js - percakapan klaim barang (dua arah) */
(function () {
  'use strict';

  const STATUS = {
    pending: { label: 'Menunggu', cls: 'pending' },
    approved: { label: 'Disetujui', cls: 'approved' },
    rejected: { label: 'Ditolak', cls: 'rejected' }
  };

  const state = {
    me: null,
    claims: [],
    activeId: null,
    active: null,
    query: '',
    lastKey: '',
    sending: false
  };

  const $ = (id) => document.getElementById(id);
  const appEl = () => document.querySelector('.chat-app');

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    document.body.classList.add('chat-page');
    state.me = (window.TelsAuth && TelsAuth.getCurrentUser) ? TelsAuth.getCurrentUser() : null;
    if (!state.me || !state.me.id) {
      window.location.replace('login.html');
      return;
    }

    const search = $('claimSearch');
    if (search) {
      search.addEventListener('input', function () {
        state.query = this.value || '';
        renderList();
      });
    }

    if ($('threadBack')) $('threadBack').addEventListener('click', closeThread);
    if ($('composer')) $('composer').addEventListener('submit', sendMessage);
    if ($('btnApproveClaim')) $('btnApproveClaim').addEventListener('click', () => decide('approved'));
    if ($('btnRejectClaim')) $('btnRejectClaim').addEventListener('click', () => decide('rejected'));

    const input = $('messageInput');
    if (input) {
      input.addEventListener('input', autosize);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          if ($('composer')) $('composer').dispatchEvent(new Event('submit', { cancelable: true }));
        }
      });
    }

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        refreshList();
        if (state.activeId) refreshActive(false);
      }
    });

    // Klaim baru / pesan / keputusan langsung masuk ke daftar Percakapan.
    document.addEventListener('tels:claims-changed', function (e) {
      if (document.hidden) return;
      refreshList();
      const id = e.detail && e.detail.claimId;
      if (id && id === state.activeId) refreshActive(false);
    });

    const params = new URLSearchParams(window.location.search);
    const deepId = params.get('claim');

    loadList().then(function () {
      if (deepId) {
        openClaim(deepId);
      } else if (state.claims.length && window.matchMedia('(min-width: 900px)').matches) {
        openClaim(state.claims[0].id);
      }
    });

    setInterval(function () {
      if (document.hidden) return;
      if (state.activeId && state.active && state.active.status === 'pending') {
        refreshActive(true).then(refreshList);
      } else {
        refreshList();
      }
    }, 4500);
  }

  /* ---------- Data ---------- */

  async function loadList() {
    try {
      const res = await TelsApi.claims.list();
      state.claims = (res && res.claims) ? res.claims : [];
      renderList();
    } catch (e) {
      state.claims = [];
      const list = $('claimList');
      if (list) list.innerHTML = '<p class="cl-none">' + escapeHtml(e.message || 'Gagal memuat percakapan.') + '</p>';
      const empty = $('claimListEmpty');
      if (empty) empty.hidden = true;
    }
  }

  async function refreshList() {
    try {
      const res = await TelsApi.claims.list();
      state.claims = (res && res.claims) ? res.claims : [];
      renderList();
    } catch (e) { /* diamkan saat polling */ }
  }

  async function refreshActive(force) {
    if (!state.activeId) return;
    try {
      const res = await TelsApi.claims.get(state.activeId);
      const claim = res && res.claim;
      if (!claim) return;
      const key = messageKey(claim);
      if (force || key !== state.lastKey) {
        state.active = claim;
        state.lastKey = key;
        renderThread(false);
        markRead();
      }
    } catch (e) {
      if (!force) return;
      // percakapan bisa saja dihapus / akses dicabut
      if (e.status === 403 || e.status === 404) {
        state.active = null;
        state.activeId = null;
        const app = appEl();
        if (app) app.classList.remove('thread-open');
        renderList();
      }
    }
  }

  function messageKey(claim) {
    const msgs = claim.messages || [];
    const last = msgs[msgs.length - 1];
    return [claim.id, claim.status, msgs.length, last ? last.id + ':' + last.createdAt : ''].join('|');
  }

  /* ---------- Daftar ---------- */

  function renderList() {
    const list = $('claimList');
    const empty = $('claimListEmpty');
    if (!list || !empty) return;

    const total = state.claims.length;
    const countEl = $('claimCount');
    if (countEl) countEl.textContent = total + ' percakapan';

    const q = state.query.trim().toLowerCase();
    const claims = q
      ? state.claims.filter(c => {
          const itemName = c.item ? c.item.nama : '';
          return [itemName, otherParty(c), c.claimerName].join(' ').toLowerCase().includes(q);
        })
      : state.claims;

    if (!total) {
      list.innerHTML = '';
      empty.hidden = false;
      updateBadgeTitle();
      return;
    }
    empty.hidden = true;

    if (!claims.length) {
      list.innerHTML = '<p class="cl-none">Tidak ada percakapan yang cocok.</p>';
      updateBadgeTitle();
      return;
    }

    list.innerHTML = claims.map(function (c) {
      const st = STATUS[c.status] || STATUS.pending;
      const other = otherParty(c);
      const itemName = c.item ? (c.item.nama || 'Barang') : 'Barang dihapus';
      const msgs = c.messages || [];
      const last = msgs[msgs.length - 1];
      const preview = last ? (last.senderRole === 'system' ? last.text : (last.senderId === state.me.id ? 'Kamu: ' : '') + last.text) : (c.message || '');
      const initial = (other || '?').trim().charAt(0).toUpperCase() || '?';
      return '<button type="button" class="claim-item' + (String(c.id) === String(state.activeId) ? ' active' : '') + '" data-claim-id="' + escapeAttr(c.id) + '">' +
        '<div class="ci-avatar">' + escapeHtml(initial) + '</div>' +
        '<div class="ci-body">' +
          '<div class="ci-top"><strong>' + escapeHtml(itemName) + '</strong><span class="ci-time">' + escapeHtml(fmtListTime(c.updatedAt || c.createdAt)) + '</span></div>' +
          '<div class="ci-sub">' + escapeHtml(other) + ' <span class="ci-status ' + st.cls + '">' + st.label + '</span></div>' +
          '<div class="ci-preview">' + escapeHtml(trim(preview, 80)) + '</div>' +
        '</div>' +
        (c.unread ? '<span class="ci-unread">' + (c.unread > 9 ? '9+' : c.unread) + '</span>' : '') +
      '</button>';
    }).join('');

    list.querySelectorAll('.claim-item').forEach(function (el) {
      el.addEventListener('click', function () {
        openClaim(el.getAttribute('data-claim-id'));
      });
    });

    updateBadgeTitle();
  }

  function updateBadgeTitle() {
    const unread = state.claims.reduce((n, c) => n + (Number(c.unread) || 0), 0);
    document.title = (unread ? '(' + unread + ') ' : '') + 'Pesan & Klaim - findTels';
  }

  /* ---------- Ruang percakapan ---------- */

  async function openClaim(id) {
    state.activeId = String(id);
    const app = appEl();
    if (app) app.classList.add('thread-open');
    if (history.replaceState) {
      history.replaceState(null, '', 'chat.html?claim=' + encodeURIComponent(id));
    }
    renderList();

    const empty = $('threadEmpty');
    const view = $('threadView');
    if (empty) empty.hidden = true;
    if (view) view.hidden = false;

    try {
      const res = await TelsApi.claims.get(id);
      state.active = res.claim;
      state.lastKey = messageKey(res.claim);
      renderThread(true);
      markRead();
    } catch (e) {
      TelsUI.toast(e.message || 'Gagal membuka percakapan.', 'error');
      closeThread();
    }
  }

  function closeThread() {
    state.activeId = null;
    state.active = null;
    state.lastKey = '';
    const app = appEl();
    if (app) app.classList.remove('thread-open');
    if (history.replaceState) history.replaceState(null, '', 'chat.html');
    const empty = $('threadEmpty');
    const view = $('threadView');
    if (empty) empty.hidden = false;
    if (view) view.hidden = true;
    renderList();
  }

  function renderThread(scrollToBottom) {
    const claim = state.active;
    if (!claim) return;

    const st = STATUS[claim.status] || STATUS.pending;
    const other = otherParty(claim);
    const item = claim.item;
    const isOwner = claim.ownerUserId && claim.ownerUserId === state.me.id;
    const canReview = (isOwner || isAdminUser(state.me)) && claim.status === 'pending';

    setText('threadName', other || 'Percakapan');
    setText('threadSub', item ? 'Tentang: ' + (item.nama || 'Barang') : 'Barang sudah dihapus');
    const avatar = $('threadAvatar');
    if (avatar) avatar.textContent = (other || '?').trim().charAt(0).toUpperCase() || '?';

    const statusEl = $('threadStatus');
    if (statusEl) {
      statusEl.className = 'claim-status ' + st.cls;
      statusEl.textContent = st.label;
    }

    setText('threadItemName', item ? (item.nama || 'Barang') : 'Barang dihapus');
    const metaParts = [];
    if (item) {
      if (item.lokasi) metaParts.push(item.lokasi);
      metaParts.push(item.status === 'returned' ? 'Sudah dikembalikan' : 'Masih hilang');
      if (item.kategori) metaParts.push(item.kategori);
    }
    setText('threadItemMeta', metaParts.join(' • ') || '-');

    const link = $('threadItemLink');
    if (link) {
      if (item) {
        link.href = 'detail.html?id=' + encodeURIComponent(item.id);
        link.style.display = '';
      } else {
        link.style.display = 'none';
      }
    }

    const approve = $('btnApproveClaim');
    const reject = $('btnRejectClaim');
    if (approve) approve.hidden = !canReview;
    if (reject) reject.hidden = !canReview;

    renderMessages(claim, scrollToBottom === true);
    updateComposer(claim);
  }

  function renderMessages(claim, scrollToBottom) {
    const list = $('messageList');
    if (!list) return;
    const box = list;
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 90;

    const msgs = claim.messages || [];
    list.innerHTML = msgs.map(function (m) {
      const mine = m.senderId && m.senderId === state.me.id;
      if (m.senderRole === 'system' || (!m.senderId && m.senderRole === 'system')) {
        return '<div class="msg system"><i class="fa-solid fa-circle-info"></i>' + escapeHtml(m.text || '') + '</div>';
      }
      const who = m.senderId === state.me.id ? 'Kamu' : (m.senderName || roleLabel(m.senderRole));
      return '<div class="msg ' + (mine ? 'me' : 'them') + '">' +
        (!mine ? '<span class="msg-sender">' + escapeHtml(who + ' • ' + roleLabel(m.senderRole)) + '</span>' : '') +
        escapeHtml(m.text || '') +
        '<span class="msg-meta">' + escapeHtml(fmtMsgTime(m.createdAt)) + '</span>' +
      '</div>';
    }).join('') || '<p class="msg system">Belum ada pesan.</p>';

    if (scrollToBottom || atBottom) {
      box.scrollTop = box.scrollHeight;
    }
  }

  function updateComposer(claim) {
    const form = $('composer');
    const input = $('messageInput');
    const btn = $('sendBtn');
    const note = $('composerNote');
    const open = claim.status === 'pending';
    if (form) form.classList.toggle('closed', !open);
    if (input) {
      input.disabled = !open;
      input.placeholder = open
        ? 'Tulis pesan untuk memastikan ciri-ciri barang...'
        : 'Percakapan ditutup karena klaim sudah diputuskan.';
    }
    if (btn) btn.disabled = !open || state.sending;
    if (note) {
      note.innerHTML = open
        ? '<i class="fa-solid fa-shield-halved"></i> Jangan kirim uang atau data pribadi sensitif. Verifikasi barang secara langsung di sekolah.'
        : '<i class="fa-solid fa-lock"></i> Klaim sudah ' + (claim.status === 'approved' ? 'disetujui' : 'ditolak') + '. Percakapan ditutup.';
    }
  }

  async function markRead() {
    const claim = state.active;
    if (!claim || !claim.unread) return;
    try {
      await TelsApi.claims.markRead(claim.id);
      claim.unread = 0;
      const inList = state.claims.find(c => String(c.id) === String(claim.id));
      if (inList) inList.unread = 0;
      renderList();
    } catch (e) { /* abaikan */ }
  }

  /* ---------- Aksi ---------- */

  async function sendMessage(e) {
    if (e) e.preventDefault();
    if (state.sending) return;
    const input = $('messageInput');
    const text = input ? input.value.trim() : '';
    if (!text || !state.activeId) return;

    state.sending = true;
    const btn = $('sendBtn');
    if (btn) btn.disabled = true;

    try {
      const res = await TelsApi.claims.sendMessage(state.activeId, text);
      if (input) { input.value = ''; autosize(); }
      if (res && res.claim) {
        state.active = res.claim;
        state.lastKey = messageKey(res.claim);
        renderThread(true);
        markRead();
      }
      refreshList();
    } catch (err) {
      TelsUI.toast(err.message || 'Gagal mengirim pesan.', 'error');
    } finally {
      state.sending = false;
      if (state.active) updateComposer(state.active);
      if (input && !input.disabled) input.focus();
    }
  }

  async function decide(status) {
    const claim = state.active;
    if (!claim || claim.status !== 'pending') return;

    let note = '';
    if (status === 'rejected') {
      const answer = await TelsUI.prompt({
        title: 'Tolak klaim',
        message: 'Tulis alasan penolakan (opsional). Kosongkan jika tidak ingin memberi alasan.',
        placeholder: 'Alasan penolakan...',
        confirmText: 'Tolak klaim',
        multiline: true
      });
      if (answer === null) return;
      note = answer;
    } else {
      const ok = await TelsUI.confirm({
        title: 'Setujui klaim?',
        message: 'Barang akan ditandai sudah dikembalikan kepada pengklaim.',
        confirmText: 'Setujui klaim',
        tone: 'primary'
      });
      if (!ok) return;
    }

    try {
      const res = await TelsApi.claims.updateStatus(claim.id, { status, note });
      state.active = res.claim;
      state.lastKey = messageKey(res.claim);
      renderThread(true);
      markRead();
      refreshList();
      TelsUI.toast(status === 'rejected' ? 'Klaim ditolak.' : 'Klaim disetujui.', 'success');
    } catch (e) {
      TelsUI.toast(e.message || 'Gagal memperbarui status klaim.', 'error');
    }
  }

  /* ---------- Util ---------- */

  function otherParty(claim) {
    if (!claim) return 'Pengguna';
    const meId = state.me ? state.me.id : null;
    if (claim.claimerUserId && claim.claimerUserId === meId) {
      return (claim.owner && claim.owner.name) || (claim.ownerUserId ? 'Pelapor' : 'Admin findTels');
    }
    const name = (claim.claimer && claim.claimer.name) || claim.claimerName;
    return name || 'Pengklaim';
  }

  function roleLabel(role) {
    if (role === 'owner') return 'Pelapor';
    if (role === 'claimer') return 'Pengklaim';
    if (role === 'admin') return 'Admin';
    return 'Pengguna';
  }

  function isAdminUser(user) {
    if (!user) return false;
    if (user.isAdmin === true) return true;
    return String(user.email || '').toLowerCase() === 'admin@findtels.id';
  }

  function autosize() {
    const input = $('messageInput');
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 110) + 'px';
  }

  function setText(id, value) {
    const el = $(id);
    if (el) el.textContent = value;
  }

  function trim(text, n) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  function fmtListTime(ts) {
    const n = Number(ts) || 0;
    if (!n) return '';
    const d = new Date(n);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) {
      try { return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
    }
    const yesterday = new Date(now.getTime() - 86400000);
    if (d.toDateString() === yesterday.toDateString()) return 'Kemarin';
    try { return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }); } catch (e) { return ''; }
  }

  function fmtMsgTime(ts) {
    const n = Number(ts) || 0;
    if (!n) return '';
    const d = new Date(n);
    const now = new Date();
    const time = (function () {
      try { return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
    })();
    if (d.toDateString() === now.toDateString()) return time;
    try { return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }) + ' ' + time; } catch (e) { return time; }
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }

  function escapeAttr(str) {
    return escapeHtml(str);
  }
})();
