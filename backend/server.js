const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'data', 'db.json');
// Folder frontend ada di root repo (satu level di atas backend/).
const STATIC_DIR = process.env.STATIC_DIR || path.join(__dirname, '..');

// Muat backend/.env secara sederhana tanpa dependency tambahan.
(function loadBackendEnv() {
  try {
    const envPath = path.join(__dirname, '.env');
    if (!fs.existsSync(envPath)) return;
    fs.readFileSync(envPath, 'utf8').split(/\r?\n/).forEach(line => {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (!m) return;
      let value = m[2].trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (process.env[m[1]] === undefined) process.env[m[1]] = value;
    });
  } catch (e) {}
})();

const GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || '').trim();

// Akun demo bawaan dengan hak akses berbeda. Dibuat otomatis saat server
// pertama kali berjalan, dan tidak menimpa password akun yang sudah ada.
const DEMO_ACCOUNTS = [
  {
    id: 'usr_demo_admin',
    name: 'Admin',
    email: 'admin@findtels.id',
    password: 'admin123',
    role: 'Admin',
    roleKey: 'admin',
    isAdmin: true
  },
  {
    id: 'usr_demo_user',
    name: 'User',
    email: 'user@findtels.id',
    password: 'user123',
    role: 'User',
    roleKey: 'user',
    isAdmin: false
  }
];

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ---------- DB helpers ----------
function readDb() {
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const db = JSON.parse(raw);
    db.users = db.users || [];
    db.sessions = db.sessions || [];
    db.items = db.items || [];
    db.notifications = db.notifications || [];
    db.bookmarks = db.bookmarks || [];
    db.claims = (db.claims || []).map(normalizeClaim);
    return db;
  } catch (e) {
    if (e instanceof SyntaxError) {
      // Jangan timpa DB yang rusak: simpan salinan ber-timestamp dulu.
      try {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const backupPath = path.join(
          path.dirname(DB_PATH),
          path.basename(DB_PATH, path.extname(DB_PATH)) + '.corrupt-' + stamp + '.json'
        );
        fs.copyFileSync(DB_PATH, backupPath);
      } catch (backupErr) {}
    }
    return { users: [], sessions: [], items: [], notifications: [], claims: [], bookmarks: [] };
  }
}
function writeDb(db) {
  const dir = path.dirname(DB_PATH);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, '.db-' + process.pid + '-' + crypto.randomBytes(6).toString('hex') + '.tmp');
  try {
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
    try {
      fs.renameSync(tmp, DB_PATH);
    } catch (renameErr) {
      // Windows kadang menolak rename ke file yang sudah ada.
      try {
        if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
        fs.renameSync(tmp, DB_PATH);
      } catch (fallbackErr) {
        fs.copyFileSync(tmp, DB_PATH);
      }
    }
  } finally {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (cleanupErr) {}
  }
}

// ---------- Real-time notification (SSE) ----------
// Setiap client tersimpan per userId (atau "anon" untuk pengunjung tanpa login).
// Tiap client menyimpan token sesi yang dipakai agar sesi yang logout di tab lain bisa ditutup.
const sseClients = new Map();

function notificationKey(userKey) {
  return userKey == null || userKey === '' ? 'anon' : String(userKey);
}

function notificationReads(n) {
  return (n && n.reads && typeof n.reads === 'object' && !Array.isArray(n.reads)) ? n.reads : {};
}

function isNotificationForUserKey(n, userKey) {
  if (!n) return false;
  const ownerId = (n.userId == null || n.userId === '') ? null : String(n.userId);
  if (!ownerId) return true; // pengumuman global
  const key = notificationKey(userKey);
  return key !== 'anon' && ownerId === key;
}

function isNotificationReadByKey(n, userKey) {
  const key = notificationKey(userKey);
  const reads = notificationReads(n);
  if (Object.prototype.hasOwnProperty.call(reads, key)) return !!reads[key];
  // Kompatibilitas dengan data lama yang memakai boolean `read` global.
  return !!(n && n.read === true);
}

function markNotificationRead(n, userKey) {
  const key = notificationKey(userKey);
  const reads = Object.assign({}, notificationReads(n));
  reads[key] = now();
  return { ...n, reads };
}

function unreadNotificationCount(db, userKey) {
  const key = notificationKey(userKey);
  return (db.notifications || []).filter(n =>
    isNotificationForUserKey(n, key) && !isNotificationReadByKey(n, key)
  ).length;
}

function sendSse(res, payload) {
  try { res.write('data: ' + JSON.stringify(payload) + '\n\n'); } catch (e) {}
}

function removeSseClient(key, client, endResponse) {
  const clients = sseClients.get(key);
  if (clients) {
    clients.delete(client);
    if (clients.size === 0) sseClients.delete(key);
  }
  if (endResponse) {
    try { if (client.res && typeof client.res.end === 'function') client.res.end(); } catch (e) {}
  }
}

function eachSseClient(db, key, fn) {
  const clients = sseClients.get(key);
  if (!clients) return;
  Array.from(clients).forEach(client => {
    if (!client || !client.res) return;
    // Token yang sudah tidak terdaftar berarti sesi telah logout (misal di tab lain).
    if (client.token && !(db.sessions || []).some(s => s.token === client.token)) {
      removeSseClient(key, client, true);
      return;
    }
    fn(client.res);
  });
}

function broadcastCounts(db) {
  Array.from(sseClients.keys()).forEach(key => {
    const count = unreadNotificationCount(db, key);
    eachSseClient(db, key, res => sendSse(res, { type: 'count', count }));
  });
}

function broadcastNotification(db, notification) {
  Array.from(sseClients.keys()).forEach(key => {
    const count = unreadNotificationCount(db, key);
    const relevant = isNotificationForUserKey(notification, key);
    eachSseClient(db, key, res => {
      sendSse(res, relevant
        ? {
            type: 'notification',
            notification: { ...notification, read: isNotificationReadByKey(notification, key) },
            count
          }
        : { type: 'count', count });
    });
  });
}

// Event perubahan data (laporan baru, klaim baru, dll.) untuk update daftar
// tanpa perlu reload/fetch manual.
function broadcastEvent(event, data) {
  if (sseClients.size === 0) return;
  const db = readDb();
  Array.from(sseClients.keys()).forEach(key => {
    eachSseClient(db, key, res => sendSse(res, Object.assign({ type: 'event', event: event }, data || {})));
  });
}

function now() { return Date.now(); }
function uid(prefix) { return prefix + '_' + now().toString(36) + '_' + crypto.randomBytes(3).toString('hex'); }
function token() { return crypto.randomBytes(24).toString('hex'); }

function hashPassword(password) {
  const salt = crypto.randomBytes(8).toString('hex');
  const hash = crypto.createHash('sha256').update(salt + ':' + String(password)).digest('hex');
  return `sha256:${salt}:${hash}`;
}
function simpleLegacyHash(password, salt) {
  // mirror of frontend simpleHash (djb2-like) for compatibility
  let h = 5381;
  const str = String(salt) + '::' + String(password) + '::findTels';
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h) + str.charCodeAt(i);
  return (h >>> 0).toString(16);
}
function verifyPassword(password, stored) {
  if (!stored) return false;
  if (stored.startsWith('sha256:')) {
    const parts = stored.split(':');
    const salt = parts[1] || '';
    const hash = parts[2] || '';
    const calc = crypto.createHash('sha256').update(salt + ':' + String(password)).digest('hex');
    return calc === hash;
  }
  if (stored.startsWith('s:')) {
    const parts = stored.split(':');
    const salt = parts[1] || '';
    const hash = parts[2] || '';
    return simpleLegacyHash(password, salt) === hash;
  }
  // fallback plain (should not happen)
  return stored === password;
}

// Siapkan akun demo (admin & user) beserta haknya bila belum ada di database.
function ensureDemoAccounts() {
  const db = readDb();
  let changed = false;
  DEMO_ACCOUNTS.forEach(function (demo) {
    let user = (db.users || []).find(u => String(u.email || '').toLowerCase() === demo.email.toLowerCase()) ||
               (db.users || []).find(u => String(u.id) === demo.id);
    if (!user) {
      db.users.push({
        id: demo.id,
        name: demo.name,
        email: demo.email,
        role: demo.role,
        roleKey: demo.roleKey,
        isAdmin: demo.isAdmin,
        passwordHash: hashPassword(demo.password),
        photo: null,
        createdAt: now()
      });
      changed = true;
      return;
    }
    // Akun sudah ada: cukup lengkapi haknya, jangan pernah menimpa password pengguna.
    if (!user.roleKey) { user.roleKey = demo.roleKey; changed = true; }
    if (demo.isAdmin && user.isAdmin !== true) { user.isAdmin = true; changed = true; }
  });
  if (changed) writeDb(db);
}

// ---------- Image validation helpers ----------
function parseImageSize(buf) {
  if (!buf || buf.length < 16) return null;

  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf.length >= 24) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), mime: 'image/png' };
  }

  // GIF
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf.length >= 10) {
    return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8), mime: 'image/gif' };
  }

  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let off = 2;
    while (off < buf.length - 9) {
      if (buf[off] !== 0xff) { off++; continue; }
      const marker = buf[off + 1];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        off += 2;
        continue;
      }
      const len = buf.readUInt16BE(off + 2);
      if (len < 2) break;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: buf.readUInt16BE(off + 7), height: buf.readUInt16BE(off + 5), mime: 'image/jpeg' };
      }
      off += 2 + len;
    }
    return { width: 0, height: 0, mime: 'image/jpeg' };
  }

  // WEBP
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') {
    const fmt = buf.slice(12, 16).toString('ascii');
    if (fmt === 'VP8X' && buf.length >= 30) {
      return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3), mime: 'image/webp' };
    }
    if (fmt === 'VP8 ' && buf.length >= 30) {
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff, mime: 'image/webp' };
    }
    if (fmt === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, mime: 'image/webp' };
    }
  }

  return null;
}

function decodeDataImage(gambar) {
  const str = String(gambar || '');
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(str);
  if (!m) return null;
  try {
    return { mime: m[1].toLowerCase(), buf: Buffer.from(m[2], 'base64') };
  } catch (e) {
    return null;
  }
}

// Hanya terima referensi gambar yang tidak bisa dipakai untuk menyisipkan skrip.
function isSafeImageReference(gambar) {
  const str = String(gambar || '');
  if (str === '') return true;
  if (/["'<>\\\s\u0000-\u001f\u007f]/.test(str)) return false;
  if (/javascript\s*:/i.test(str)) return false;

  const lower = str.toLowerCase();
  if (lower.indexOf('data:') === 0) {
    return /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(str);
  }
  if (lower.indexOf('//') === 0) return false; // URL protokol-relatif bukan path lokal
  if (str.indexOf('/') === 0 || str.indexOf('./') === 0 || str.indexOf('img/') === 0) {
    return !/(^|\/)\.\.(\/|$)/.test(str);
  }
  return /^https?:\/\//i.test(str);
}

// Validasi foto: format, ukuran, resolusi minimum, dan foto duplikat.
function validateItemImage(gambar, db, ignoreId) {
  if (gambar === undefined || gambar === null || gambar === '') return { ok: true };
  if (typeof gambar !== 'string' || !isSafeImageReference(gambar)) {
    return { ok: false, status: 400, message: 'Format foto tidak valid. Gunakan URL gambar yang aman.' };
  }
  if (!/^data:/i.test(gambar)) return { ok: true }; // URL / path lama yang sudah tervalidasi

  const decoded = decodeDataImage(gambar);
  if (!decoded) {
    return { ok: false, status: 400, message: 'Format foto tidak valid. Gunakan file gambar JPG/PNG.' };
  }
  if (decoded.buf.length > 5 * 1024 * 1024) {
    return { ok: false, message: 'Ukuran foto terlalu besar (maksimal 5 MB).' };
  }
  if (decoded.buf.length < 3000) {
    return { ok: false, message: 'File foto terlalu kecil — kemungkinan bukan foto asli.' };
  }

  const size = parseImageSize(decoded.buf);
  if (!size) {
    return { ok: false, message: 'Foto tidak dapat diverifikasi. Gunakan gambar JPG/PNG asli.' };
  }
  if (size.width && size.height && (size.width < 200 || size.height < 200)) {
    return { ok: false, message: `Resolusi foto terlalu kecil (${size.width}x${size.height}). Gunakan foto minimal 200x200 piksel.` };
  }

  const imageHash = crypto.createHash('sha256').update(decoded.buf).digest('hex');
  const duplicate = (db.items || []).find(i =>
    i.imageHash === imageHash &&
    !i.deleted &&
    String(i.id) !== String(ignoreId)
  );
  if (duplicate) {
    return { ok: false, status: 409, message: 'Foto ini sudah dipakai pada laporan lain. Gunakan foto asli barang yang kamu laporkan.' };
  }

  return {
    ok: true,
    imageHash,
    imageWidth: size.width || null,
    imageHeight: size.height || null,
    imageMime: size.mime || decoded.mime
  };
}

// Lengkapi hash & dimensi foto untuk laporan lama (sebelum fitur verifikasi ada).
function ensureImageHashes(db) {
  let changed = false;
  (db.items || []).forEach(item => {
    if (item.imageHash) return;
    if (!item.gambar || String(item.gambar).indexOf('data:') !== 0) return;
    const decoded = decodeDataImage(item.gambar);
    if (!decoded) return;
    item.imageHash = crypto.createHash('sha256').update(decoded.buf).digest('hex');
    const size = parseImageSize(decoded.buf);
    if (size) {
      if (item.imageWidth == null) item.imageWidth = size.width || null;
      if (item.imageHeight == null) item.imageHeight = size.height || null;
      if (item.imageMime == null) item.imageMime = size.mime || null;
    }
    changed = true;
  });
  return changed;
}

function safeUser(u) {
  if (!u) return null;
  const { passwordHash, ...rest } = u;
  return { ...rest, roleKey: getRoleKey(u) };
}

function getAuthUser(req, db) {
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const t = m[1];
  const session = (db.sessions || []).find(s => s.token === t);
  if (!session) return null;
  const user = (db.users || []).find(u => u.id === session.userId);
  if (!user) return null;
  return { user, session };
}

// EventSource tidak bisa mengirim header Authorization. Hanya endpoint
// streaming/count yang mengizinkan token lewat query ?token=.
function getAuthUserWithQuery(req, db) {
  const auth = getAuthUser(req, db);
  if (auth) return auth;
  const t = req.query && req.query.token ? String(req.query.token) : '';
  if (!t) return null;
  const session = (db.sessions || []).find(s => s.token === t);
  if (!session) return null;
  const user = (db.users || []).find(u => u.id === session.userId);
  if (!user) return null;
  return { user, session };
}

function requireAuth(req, res, db) {
  const auth = getAuthUser(req, db);
  if (!auth) {
    res.status(401).json({ ok: false, message: 'Unauthorized. Silakan login terlebih dahulu.' });
    return null;
  }
  return auth;
}

// ---------- Admin helpers ----------
function isAdmin(user) {
  if (!user) return false;
  if (user.isAdmin === true) return true;
  if (user.roleKey === 'admin') return true;
  // akun admin bawaan (demo) dianggap admin
  return String(user.email || '').toLowerCase() === 'admin@findtels.id';
}

// Hak akses ringkas yang dikirim ke frontend: "admin" atau "user".
function getRoleKey(user) {
  return isAdmin(user) ? 'admin' : 'user';
}

function requireAdmin(req, res, db) {
  const auth = requireAuth(req, res, db);
  if (!auth) return null;
  if (!isAdmin(auth.user)) {
    res.status(403).json({ ok: false, message: 'Akses ditolak. Fitur ini khusus admin.' });
    return null;
  }
  return auth;
}

// ---------- Claim conversation helpers ----------
// Normalisasi klaim lama: pastikan selalu punya daftar pesan & status baca.
function normalizeClaim(raw) {
  const claim = raw || {};
  claim.messages = Array.isArray(claim.messages) ? claim.messages : [];
  claim.reads = (claim.reads && typeof claim.reads === 'object' && !Array.isArray(claim.reads)) ? claim.reads : {};
  if (!claim.messages.length && claim.message) {
    claim.messages.push({
      id: 'msg_' + String(claim.createdAt || Date.now()).toString(36) + '_init',
      senderId: claim.claimerUserId || null,
      senderRole: 'claimer',
      senderName: claim.claimerName || 'Pengklaim',
      text: String(claim.message),
      createdAt: Number(claim.createdAt) || Date.now()
    });
  }
  return claim;
}

function claimItem(db, claim) {
  return (db.items || []).find(i => i.id == claim.itemId) || null;
}

function claimOwnerId(db, claim) {
  const item = claimItem(db, claim);
  return (item && item.userId) || claim.ownerUserId || null;
}

function isClaimParticipant(db, claim, user) {
  if (!user) return false;
  if (isAdmin(user)) return true;
  if (claim.claimerUserId && claim.claimerUserId === user.id) return true;
  const ownerId = claimOwnerId(db, claim);
  return !!ownerId && ownerId === user.id;
}

// Pihak yang harus mendapat notifikasi (selain pengirim).
function claimRecipients(db, claim, excludeUserId) {
  const ids = [];
  if (claim.claimerUserId) ids.push(claim.claimerUserId);
  const ownerId = claimOwnerId(db, claim);
  if (ownerId) {
    ids.push(ownerId);
  } else {
    // Laporan lama tanpa pemilik: admin yang mengambil alih percakapan.
    (db.users || []).filter(isAdmin).forEach(u => ids.push(u.id));
  }
  return Array.from(new Set(ids)).filter(id => id && id !== excludeUserId);
}

function claimUnread(claim, userId) {
  if (!userId) return 0;
  const seen = Number(claim.reads && claim.reads[userId]) || 0;
  return (claim.messages || []).filter(m => m.senderId !== userId && Number(m.createdAt) > seen).length;
}

function serializeClaim(db, claim, viewer) {
  const item = claimItem(db, claim);
  const usersById = {};
  (db.users || []).forEach(u => { usersById[u.id] = u; });
  const claimer = claim.claimerUserId ? usersById[claim.claimerUserId] : null;
  const ownerId = claimOwnerId(db, claim);
  const owner = ownerId ? usersById[ownerId] : null;
  return {
    id: claim.id,
    itemId: claim.itemId,
    status: claim.status || 'pending',
    message: claim.message || (claim.messages[0] && claim.messages[0].text) || '',
    claimerName: claim.claimerName || (claimer && claimer.name) || 'Pengklaim',
    claimerContact: claim.claimerContact || '',
    claimerUserId: claim.claimerUserId || null,
    ownerUserId: ownerId || null,
    createdAt: claim.createdAt || 0,
    updatedAt: claim.updatedAt || claim.createdAt || 0,
    note: claim.note || '',
    item: item ? {
      id: item.id, nama: item.nama, lokasi: item.lokasi, kategori: item.kategori,
      tanggal: item.tanggal, status: item.status, deleted: !!item.deleted, userId: item.userId || null
    } : null,
    claimer: claimer ? { id: claimer.id, name: claimer.name, email: claimer.email, photo: claimer.photo || null } : null,
    owner: owner ? { id: owner.id, name: owner.name, email: owner.email, photo: owner.photo || null } : null,
    messages: (claim.messages || []).map(m => ({ ...m })),
    unread: claimUnread(claim, viewer && viewer.id)
  };
}

// Dipakai bersama oleh pemilik laporan dan admin.
function applyClaimStatus(db, claim, status, note, actor) {
  claim.status = status;
  if (note !== undefined) claim.note = String(note || '').trim();
  claim.updatedAt = now();
  if (actor && actor.id) claim.reviewedBy = actor.id;

  const item = claimItem(db, claim);
  const itemName = item ? (item.nama || 'barang') : 'barang';
  const statusLabel = status === 'approved' ? 'disetujui' : (status === 'rejected' ? 'ditolak' : 'diperbarui');
  const noteText = claim.note ? ' Catatan: ' + claim.note : '';

  if (status === 'approved' && item && item.status !== 'returned') {
    item.status = 'returned';
    item.returnedAt = now();
    item.updatedAt = now();
  }

  claim.messages.push({
    id: uid('msg'),
    senderId: null,
    senderRole: 'system',
    senderName: 'Sistem',
    text: status === 'approved'
      ? 'Klaim disetujui. Barang ditandai sudah dikembalikan kepada pemilik.' + noteText
      : status === 'rejected'
        ? 'Klaim ditolak.' + noteText
        : 'Status klaim diperbarui menjadi ' + statusLabel + '.' + noteText,
    createdAt: now()
  });

  // Jangan beri notifikasi ke pihak yang baru saja memutuskan klaim.
  const recipients = claimRecipients(db, claim, actor && actor.id);
  recipients.forEach(targetId => {
    const isClaimer = targetId === claim.claimerUserId;
    pushNotification(db, {
      userId: targetId,
      type: status === 'approved' ? 'claim_approved' : (status === 'rejected' ? 'claim_rejected' : 'claim_status'),
      title: status === 'approved' ? 'Klaim disetujui' : (status === 'rejected' ? 'Klaim ditolak' : 'Status klaim diperbarui'),
      message: (isClaimer ? 'Klaimmu' : 'Klaim') + ' untuk "' + itemName + '" ' + statusLabel + '.' + noteText,
      itemId: claim.itemId,
      claimId: claim.id
    });
  });

  if (actor && actor.id) claim.reads[actor.id] = now();
  return claim;
}

function pushNotification(db, { userId, type, title, message, itemId, claimId }) {
  const n = {
    id: uid('ntf'),
    userId: userId || null,
    type: type || 'info',
    title: title || 'Notifikasi',
    message: message || '',
    itemId: itemId || null,
    claimId: claimId || null,
    createdAt: now(),
    reads: {}
  };
  db.notifications.unshift(n);
  db.notifications = db.notifications.slice(0, 200);
  // Kirim ke client yang sedang online agar badge & daftar notifikasi langsung berubah.
  broadcastNotification(db, n);
  return n;
}

// ---------- Google Identity ----------
async function verifyGoogleCredential(credential) {
  let response;
  try {
    response = await fetch(
      'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential),
      { signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined }
    );
  } catch (e) {
    return { ok: false, status: 502, message: 'Tidak dapat menghubungi Google. Coba lagi.' };
  }
  if (!response.ok) {
    return { ok: false, status: 401, message: 'Token Google tidak valid atau sudah kedaluwarsa.' };
  }
  let payload;
  try { payload = await response.json(); }
  catch (e) { return { ok: false, status: 401, message: 'Respons Google tidak valid.' }; }

  const audience = String(payload.aud || '');
  const issuer = String(payload.iss || '');
  const expires = Number(payload.exp || 0);
  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';

  if (!GOOGLE_CLIENT_ID || audience !== GOOGLE_CLIENT_ID) {
    return { ok: false, status: 401, message: 'Token Google bukan milik aplikasi findTels ini.' };
  }
  if (issuer !== 'accounts.google.com' && issuer !== 'https://accounts.google.com') {
    return { ok: false, status: 401, message: 'Penerbit token Google tidak valid.' };
  }
  if (!expires || expires * 1000 <= Date.now()) {
    return { ok: false, status: 401, message: 'Sesi Google sudah kedaluwarsa. Silakan masuk ulang.' };
  }
  if (!emailVerified || !payload.email || !payload.sub) {
    return { ok: false, status: 401, message: 'Akun Google belum terverifikasi.' };
  }
  return { ok: true, payload };
}

// ---------- Auth routes ----------
app.get('/api/auth/google/config', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, enabled: !!GOOGLE_CLIENT_ID, clientId: GOOGLE_CLIENT_ID || '' });
});

app.post('/api/auth/google', async (req, res) => {
  if (!GOOGLE_CLIENT_ID) {
    return res.status(503).json({
      ok: false,
      message: 'Login Google belum dikonfigurasi di server. Hubungi admin findTels.'
    });
  }
  const { credential, consent } = req.body || {};
  if (consent !== true) {
    return res.status(400).json({
      ok: false,
      message: 'Kamu harus mencentang pernyataan persetujuan sebelum masuk dengan Google.'
    });
  }
  if (!credential || typeof credential !== 'string') {
    return res.status(400).json({ ok: false, message: 'Kredensial Google tidak ditemukan.' });
  }

  const verified = await verifyGoogleCredential(credential);
  if (!verified.ok) {
    return res.status(verified.status || 401).json({ ok: false, message: verified.message });
  }

  const payload = verified.payload;
  const db = readDb();
  const email = String(payload.email).trim().toLowerCase();
  const googleId = String(payload.sub);

  let user = (db.users || []).find(u => u.googleId === googleId) ||
             (db.users || []).find(u => String(u.email || '').toLowerCase() === email);

  if (!user) {
    user = {
      id: uid('usr'),
      name: String(payload.name || email.split('@')[0] || 'Pengguna Google').trim(),
      email,
      role: 'Siswa - Belum diisi',
      passwordHash: null,
      photo: payload.picture || null,
      googleId,
      authProvider: 'google',
      emailVerified: true,
      createdAt: now(),
      consent: {
        given: true,
        at: now(),
        version: '2026-11',
        statement: 'Saya mempercayai findTels dan menyetujui data pribadi saya tidak disebar serta hanya saya yang mengetahui data tersebut.'
      }
    };
    db.users.push(user);
  } else {
    user.googleId = user.googleId || googleId;
    user.authProvider = 'google';
    user.emailVerified = true;
    if (!user.photo && payload.picture) user.photo = payload.picture;
    if (!user.name && payload.name) user.name = String(payload.name).trim();
    user.consent = {
      given: true,
      at: now(),
      version: '2026-11',
      statement: 'Saya mempercayai findTels dan menyetujui data pribadi saya tidak disebar serta hanya saya yang mengetahui data tersebut.'
    };
  }

  const session = { token: token(), userId: user.id, createdAt: now(), provider: 'google' };
  db.sessions = (db.sessions || []).filter(s => s.userId !== user.id).concat(session);
  writeDb(db);
  res.json({ ok: true, token: session.token, user: safeUser(user), isAdmin: isAdmin(user), roleKey: getRoleKey(user) });
});

app.post('/api/auth/register', (req, res) => {
  const db = readDb();
  const { name, email, role, password } = req.body || {};
  if (!name || !email || !role || !password) {
    return res.status(400).json({ ok: false, message: 'Semua kolom wajib diisi.' });
  }
  const emailNorm = String(email).trim().toLowerCase();
  if (db.users.find(u => String(u.email).toLowerCase() === emailNorm)) {
    return res.status(409).json({ ok: false, message: 'Email sudah terdaftar.' });
  }
  const user = {
    id: uid('usr'),
    name: String(name).trim(),
    email: emailNorm,
    role: String(role).trim(),
    passwordHash: hashPassword(password),
    photo: null,
    createdAt: now()
  };
  db.users.push(user);
  writeDb(db);
  res.json({ ok: true, user: safeUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const db = readDb();
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ ok: false, message: 'Email dan password wajib diisi.' });
  const emailNorm = String(email).trim().toLowerCase();
  const user = db.users.find(u => String(u.email).toLowerCase() === emailNorm);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ ok: false, message: 'Email atau password salah.' });
  }
  // upgrade legacy hash if needed
  if (user.passwordHash && user.passwordHash.startsWith('s:')) {
    user.passwordHash = hashPassword(password);
  }
  const session = { token: token(), userId: user.id, createdAt: now() };
  db.sessions = (db.sessions || []).filter(s => s.userId !== user.id).concat(session);
  writeDb(db);
  res.json({ ok: true, token: session.token, user: safeUser(user), isAdmin: isAdmin(user), roleKey: getRoleKey(user) });
});

app.post('/api/auth/logout', (req, res) => {
  const db = readDb();
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (m) db.sessions = (db.sessions || []).filter(s => s.token !== m[1]);
  writeDb(db);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  res.json({ ok: true, user: safeUser(auth.user), isAdmin: isAdmin(auth.user), roleKey: getRoleKey(auth.user) });
});

app.put('/api/auth/me', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  const { name, role, photo } = req.body || {};
  const user = db.users.find(u => u.id === auth.user.id);
  if (name !== undefined) user.name = String(name).trim() || user.name;
  if (role !== undefined) user.role = String(role).trim() || user.role;
  if (photo !== undefined) user.photo = photo;
  writeDb(db);
  res.json({ ok: true, user: safeUser(user) });
});

// ---------- Items routes ----------
function normalizeItemStatus(item) {
  if (!item) return item;
  if (!item.status) item.status = 'open';
  if (!item.type || !['lost', 'found'].includes(item.type)) item.type = 'lost';
  return item;
}

// Waktu laporan: pakai createdAt, fallback ke tanggal kejadian yang diisi pengguna.
function itemTime(item) {
  const created = Number(item && item.createdAt) || 0;
  if (created) return created;
  const idNum = Number(item && item.id) || 0;
  if (idNum) return idNum;
  if (item && item.tanggal) {
    const parsed = Date.parse(item.tanggal);
    if (!isNaN(parsed)) return parsed;
  }
  return 0;
}

function itemTypeLabel(item) {
  return (item && item.type === 'found') ? 'ditemukan' : 'hilang';
}

// Dipakai bersama /api/items, /api/admin/items, dan filter rentang waktu.
function filterItemsByQuery(items, query) {
  const { status, q, category, includeDeleted, type, lokasi, from, to } = query || {};
  let result = items.map(normalizeItemStatus);
  if (includeDeleted !== '1' && includeDeleted !== 'true') {
    result = result.filter(i => !i.deleted);
  }
  if (status === 'open') result = result.filter(i => i.status === 'open');
  // `lost`/`found` adalah filter jenis laporan, bukan status open/returned.
  if (status === 'lost' || status === 'found') result = result.filter(i => i.type === status);
  if (status === 'returned') result = result.filter(i => i.status === 'returned');
  if (type === 'lost' || type === 'found') result = result.filter(i => i.type === type);
  if (category) result = result.filter(i => String(i.kategori || '').toLowerCase() === String(category).toLowerCase());
  if (lokasi) {
    const locations = String(lokasi).toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
    if (locations.length) {
      result = result.filter(i => locations.some(loc => String(i.lokasi || '').toLowerCase().includes(loc)));
    }
  }
  // Tanggal tanpa jam dibatasi dengan cara yang sama (waktu lokal) di kedua sisi.
  function dayBoundary(value, suffix) {
    if (!value) return NaN;
    const str = String(value).trim();
    return Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(str) ? str + suffix : str);
  }
  const fromTs = dayBoundary(from, 'T00:00:00.000');
  const toTs = dayBoundary(to, 'T23:59:59.999');
  if (!isNaN(fromTs)) result = result.filter(i => { const t = itemTime(i); return t && t >= fromTs; });
  if (!isNaN(toTs)) result = result.filter(i => { const t = itemTime(i); return t && t <= toTs; });
  if (q) {
    const qq = String(q).toLowerCase();
    result = result.filter(i => [i.nama, i.lokasi, i.kategori, i.deskripsi].join(' ').toLowerCase().includes(qq));
  }
  result.sort((a, b) => (itemTime(b) - itemTime(a)));
  return result;
}

app.get('/api/items', (req, res) => {
  const db = readDb();
  const query = req.query || {};
  const includeDeleted = query.includeDeleted === '1' || query.includeDeleted === 'true';
  let auth = null;
  if (includeDeleted) {
    auth = requireAuth(req, res, db);
    if (!auth) return;
  }
  let items = filterItemsByQuery(db.items || [], query);
  if (includeDeleted && !isAdmin(auth.user)) {
    // Tempat sampah bersifat pribadi: hanya laporan milik sendiri yang boleh dilihat.
    items = items.filter(i => i.deleted && i.userId === auth.user.id);
  }
  res.json({ ok: true, items });
});

app.post('/api/items', (req, res) => {
  const db = readDb();
  if (ensureImageHashes(db)) writeDb(db);
  const auth = getAuthUser(req, db); // optional auth
  const { nama, kategori, lokasi, tanggal, deskripsi, gambar, kontak, type } = req.body || {};
  if (!nama || !lokasi) {
    return res.status(400).json({ ok: false, message: 'Nama barang dan lokasi wajib diisi.' });
  }
  const itemType = String(type || 'lost') === 'found' ? 'found' : 'lost';
  const typeLabel = itemTypeLabel({ type: itemType });

  const imageCheck = validateItemImage(gambar, db, null);
  if (!imageCheck.ok) {
    return res.status(imageCheck.status || 400).json({ ok: false, message: imageCheck.message });
  }

  const item = {
    id: uid('itm'),
    type: itemType,
    status: 'open',
    deleted: false,
    nama: String(nama).trim(),
    kategori: String(kategori || 'Umum').trim(),
    lokasi: String(lokasi).trim(),
    tanggal: String(tanggal || '').trim(),
    deskripsi: String(deskripsi || '').trim(),
    kontak: String(kontak || '').trim(),
    gambar: gambar || '',
    imageHash: imageCheck.imageHash || null,
    imageWidth: imageCheck.imageWidth || null,
    imageHeight: imageCheck.imageHeight || null,
    imageMime: imageCheck.imageMime || null,
    createdAt: now(),
    updatedAt: now(),
    userId: auth ? auth.user.id : null,
    reporterName: auth ? (auth.user.name || '') : ''
  };
  db.items.unshift(item);
  const reporterId = auth ? auth.user.id : null;
  const reporterName = item.reporterName || 'Seseorang';

  // Pelapor mendapat bukti laporan masuk.
  pushNotification(db, {
    userId: reporterId,
    type: 'lost_report',
    title: itemType === 'found' ? 'Laporan barang ditemukan dikirim' : 'Laporan barang hilang dikirim',
    message: `Barang "${item.nama}" berhasil dilaporkan ${typeLabel} di ${item.lokasi}.`,
    itemId: item.id
  });

  // Admin mendapat notifikasi laporan baru secara real time.
  (db.users || []).filter(isAdmin).forEach(admin => {
    if (admin.id === reporterId) return;
    pushNotification(db, {
      userId: admin.id,
      type: 'lost_report',
      title: 'Laporan barang baru masuk',
      message: `${reporterName} melaporkan "${item.nama}" ${typeLabel} di ${item.lokasi}.`,
      itemId: item.id
    });
  });

  writeDb(db);
  broadcastEvent('items', { item: item, action: 'created' });
  res.json({ ok: true, item });
});

app.get('/api/items/:id', (req, res) => {
  const db = readDb();
  const id = isNaN(Number(req.params.id)) ? req.params.id : Number(req.params.id);
  const item = (db.items || []).find(i => i.id == id);
  if (!item) return res.status(404).json({ ok: false, message: 'Barang tidak ditemukan.' });
  res.json({ ok: true, item: normalizeItemStatus(item) });
});

app.put('/api/items/:id', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  const id = isNaN(Number(req.params.id)) ? req.params.id : Number(req.params.id);
  const idx = (db.items || []).findIndex(i => i.id == id);
  if (idx === -1) return res.status(404).json({ ok: false, message: 'Barang tidak ditemukan.' });
  const item = normalizeItemStatus(db.items[idx]);
  if (!isAdmin(auth.user) && item.userId !== auth.user.id) {
    return res.status(403).json({ ok: false, message: 'Kamu tidak memiliki laporan ini.' });
  }
  if (ensureImageHashes(db)) writeDb(db);
  const body = req.body || {};
  let changedReturned = false;

  if (body.status === 'returned' && item.status !== 'returned') {
    item.status = 'returned';
    item.returnedAt = now();
    changedReturned = true;
  } else if (body.status === 'open') {
    item.status = 'open';
  }
  if (typeof body.deleted === 'boolean') item.deleted = body.deleted;

  // editable fields
  ['nama','kategori','lokasi','tanggal','deskripsi','kontak'].forEach(k => {
    if (body[k] !== undefined) item[k] = String(body[k] || '').trim();
  });
  if (body.type === 'lost' || body.type === 'found') item.type = body.type;

  if (body.gambar !== undefined) {
    const imageCheck = validateItemImage(body.gambar, db, item.id);
    if (!imageCheck.ok) {
      return res.status(imageCheck.status || 400).json({ ok: false, message: imageCheck.message });
    }
    item.gambar = body.gambar || item.gambar || '';
    item.imageHash = imageCheck.imageHash || null;
    item.imageWidth = imageCheck.imageWidth || null;
    item.imageHeight = imageCheck.imageHeight || null;
    item.imageMime = imageCheck.imageMime || null;
  }

  item.updatedAt = now();

  db.items[idx] = item;
  if (changedReturned) {
    pushNotification(db, {
      userId: auth ? auth.user.id : (item.userId || null),
      type: 'returned',
      title: 'Barang sudah dikembalikan',
      message: `Barang "${item.nama || 'Tanpa nama'}" ditandai sudah diterima kembali oleh pemiliknya.`,
      itemId: item.id
    });
  }
  writeDb(db);
  res.json({ ok: true, item });
});

app.post('/api/items/:id/claim', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  const id = isNaN(Number(req.params.id)) ? req.params.id : Number(req.params.id);
  const item = (db.items || []).find(i => i.id == id);
  if (!item || item.deleted) return res.status(404).json({ ok: false, message: 'Barang tidak ditemukan.' });
  if (item.userId && item.userId === auth.user.id) {
    return res.status(400).json({ ok: false, message: 'Ini laporanmu sendiri. Kamu tidak bisa mengajukan klaim.' });
  }
  normalizeItemStatus(item);
  if (item.status === 'returned') {
    return res.status(400).json({ ok: false, message: 'Barang ini sudah ditandai dikembalikan, klaim ditutup.' });
  }

  const { message, claimerContact } = req.body || {};
  const msg = String(message || '').trim();
  if (!msg) return res.status(400).json({ ok: false, message: 'Deskripsi/ciri-ciri klaim wajib diisi.' });
  if (msg.length > 2000) return res.status(400).json({ ok: false, message: 'Deskripsi klaim terlalu panjang (maksimal 2000 karakter).' });

  const existing = (db.claims || []).find(c =>
    c.itemId == item.id && c.claimerUserId === auth.user.id && (c.status || 'pending') === 'pending'
  );
  if (existing) {
    return res.status(409).json({
      ok: false,
      message: 'Kamu sudah punya klaim yang sedang berjalan untuk barang ini. Lanjutkan percakapan di menu Pesan & Klaim.',
      claim: serializeClaim(db, existing, auth.user)
    });
  }

  const claim = {
    id: uid('clm'),
    itemId: item.id,
    message: msg,
    claimerName: auth.user.name || 'Pengguna',
    claimerContact: String(claimerContact || '').trim(),
    claimerUserId: auth.user.id,
    ownerUserId: item.userId || null,
    createdAt: now(),
    updatedAt: now(),
    status: 'pending',
    messages: [],
    reads: {}
  };
  claim.messages.push({
    id: uid('msg'),
    senderId: auth.user.id,
    senderRole: 'claimer',
    senderName: auth.user.name || 'Pengguna',
    text: msg,
    createdAt: now()
  });
  claim.reads[auth.user.id] = now();
  db.claims.unshift(claim);

  // Notifikasi ke pemilik laporan (atau admin jika laporan lama tanpa pemilik).
  const recipients = claimRecipients(db, claim, auth.user.id);
  recipients.forEach(targetId => {
    pushNotification(db, {
      userId: targetId,
      type: 'claim',
      title: 'Ada klaim barang masuk',
      message: `${auth.user.name || 'Seseorang'} mengajukan klaim untuk "${item.nama || 'barang'}" dan ingin memverifikasi. Buka percakapan untuk membalas.`,
      itemId: item.id,
      claimId: claim.id
    });
  });

  pushNotification(db, {
    userId: auth.user.id,
    type: 'claim_sent',
    title: 'Klaim berhasil dikirim',
    message: `Klaim untuk "${item.nama || 'barang'}" sudah dikirim. Buka percakapan untuk memastikan ciri-ciri barang dengan pelapor.`,
    itemId: item.id,
    claimId: claim.id
  });

  writeDb(db);
  broadcastEvent('claims', { claimId: claim.id, action: 'created' });
  res.json({ ok: true, claim: serializeClaim(db, claim, auth.user) });
});

// ---------- Claim conversation routes ----------
app.get('/api/claims', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  let claims = (db.claims || []).map(normalizeClaim).filter(c => isClaimParticipant(db, c, auth.user));
  claims.sort((a, b) => (Number(b.updatedAt || b.createdAt) || 0) - (Number(a.updatedAt || a.createdAt) || 0));
  res.json({ ok: true, claims: claims.map(c => serializeClaim(db, c, auth.user)) });
});

app.get('/api/claims/:id', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  const claim = (db.claims || []).find(c => String(c.id) === String(req.params.id));
  if (!claim) return res.status(404).json({ ok: false, message: 'Percakapan klaim tidak ditemukan.' });
  if (!isClaimParticipant(db, claim, auth.user)) {
    return res.status(403).json({ ok: false, message: 'Kamu bukan bagian dari percakapan klaim ini.' });
  }
  res.json({ ok: true, claim: serializeClaim(db, claim, auth.user) });
});

app.post('/api/claims/:id/messages', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  const claim = (db.claims || []).find(c => String(c.id) === String(req.params.id));
  if (!claim) return res.status(404).json({ ok: false, message: 'Percakapan klaim tidak ditemukan.' });
  if (!isClaimParticipant(db, claim, auth.user)) {
    return res.status(403).json({ ok: false, message: 'Kamu bukan bagian dari percakapan klaim ini.' });
  }
  normalizeClaim(claim);
  if ((claim.status || 'pending') !== 'pending') {
    return res.status(400).json({
      ok: false,
      message: 'Percakapan sudah ditutup karena klaim ' + (claim.status === 'approved' ? 'disetujui' : 'ditolak') + '.'
    });
  }
  const text = String((req.body || {}).text || '').trim();
  if (!text) return res.status(400).json({ ok: false, message: 'Pesan tidak boleh kosong.' });
  if (text.length > 2000) return res.status(400).json({ ok: false, message: 'Pesan terlalu panjang (maksimal 2000 karakter).' });

  const ownerId = claimOwnerId(db, claim);
  const role = claim.claimerUserId === auth.user.id ? 'claimer' : (ownerId === auth.user.id ? 'owner' : 'admin');
  const msg = {
    id: uid('msg'),
    senderId: auth.user.id,
    senderRole: role,
    senderName: auth.user.name || 'Pengguna',
    text,
    createdAt: now()
  };
  claim.messages.push(msg);
  claim.updatedAt = now();
  claim.reads[auth.user.id] = now();

  const item = claimItem(db, claim);
  const preview = text.length > 90 ? text.slice(0, 90) + '...' : text;
  claimRecipients(db, claim, auth.user.id).forEach(targetId => {
    pushNotification(db, {
      userId: targetId,
      type: 'claim_message',
      title: 'Pesan baru tentang klaim',
      message: `${auth.user.name || 'Pengguna'} (${item ? (item.nama || 'barang') : 'barang'}): ${preview}`,
      itemId: claim.itemId,
      claimId: claim.id
    });
  });

  writeDb(db);
  broadcastEvent('claims', { claimId: claim.id, action: 'message' });
  res.json({ ok: true, message: msg, claim: serializeClaim(db, claim, auth.user) });
});

app.put('/api/claims/:id/read', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  const claim = (db.claims || []).find(c => String(c.id) === String(req.params.id));
  if (!claim) return res.status(404).json({ ok: false, message: 'Percakapan klaim tidak ditemukan.' });
  if (!isClaimParticipant(db, claim, auth.user)) {
    return res.status(403).json({ ok: false, message: 'Kamu bukan bagian dari percakapan klaim ini.' });
  }
  claim.reads = claim.reads || {};
  claim.reads[auth.user.id] = now();
  writeDb(db);
  broadcastEvent('claims', { claimId: claim.id, action: 'read' });
  res.json({ ok: true });
});

app.put('/api/claims/:id/status', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  const claim = (db.claims || []).find(c => String(c.id) === String(req.params.id));
  if (!claim) return res.status(404).json({ ok: false, message: 'Percakapan klaim tidak ditemukan.' });
  const ownerId = claimOwnerId(db, claim);
  const canReview = isAdmin(auth.user) || (ownerId && ownerId === auth.user.id);
  if (!canReview) {
    return res.status(403).json({ ok: false, message: 'Hanya pemilik laporan atau admin yang bisa memutuskan klaim.' });
  }
  const { status, note } = req.body || {};
  if (!['approved', 'rejected'].includes(String(status))) {
    return res.status(400).json({ ok: false, message: 'Status klaim tidak valid.' });
  }
  if ((claim.status || 'pending') === status) {
    return res.json({ ok: true, claim: serializeClaim(db, claim, auth.user) });
  }
  applyClaimStatus(db, claim, status, note, auth.user);
  writeDb(db);
  broadcastEvent('claims', { claimId: claim.id, action: 'status', status: claim.status });
  res.json({ ok: true, claim: serializeClaim(db, claim, auth.user) });
});

app.delete('/api/items/:id', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  const id = isNaN(Number(req.params.id)) ? req.params.id : Number(req.params.id);
  const idx = (db.items || []).findIndex(i => i.id == id);
  if (idx === -1) return res.status(404).json({ ok: false, message: 'Barang tidak ditemukan.' });
  if (!isAdmin(auth.user) && db.items[idx].userId !== auth.user.id) {
    return res.status(403).json({ ok: false, message: 'Kamu tidak memiliki laporan ini.' });
  }
  const [removed] = db.items.splice(idx, 1);
  writeDb(db);
  res.json({ ok: true, item: removed });
});

// ---------- Notifications routes ----------
app.get('/api/notifications/unread-count', (req, res) => {
  const db = readDb();
  const auth = getAuthUserWithQuery(req, db);
  res.json({ ok: true, count: unreadNotificationCount(db, auth ? auth.user.id : 'anon') });
});

// Server-Sent Events: notifikasi & jumlah badge dikirim secara real time.
app.get('/api/notifications/stream', (req, res) => {
  const db = readDb();
  const auth = getAuthUserWithQuery(req, db);
  const key = auth ? String(auth.user.id) : 'anon';
  const client = { res, token: auth && auth.session ? auth.session.token : null };

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  if (!sseClients.has(key)) sseClients.set(key, new Set());
  sseClients.get(key).add(client);

  sendSse(res, { type: 'count', count: unreadNotificationCount(db, key) });
  const ping = setInterval(() => {
    try { res.write(': ping\n\n'); } catch (e) {}
  }, 25000);

  req.on('close', () => {
    clearInterval(ping);
    removeSseClient(key, client, false);
  });
});

app.get('/api/notifications', (req, res) => {
  const db = readDb();
  const auth = getAuthUser(req, db);
  const key = auth ? String(auth.user.id) : 'anon';
  const notifs = (db.notifications || [])
    .filter(n => isNotificationForUserKey(n, key))
    .slice()
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
    // `read` di response hanya turunan dari state pembaca ini, tidak ditulis ke DB.
    .map(n => ({ ...n, read: isNotificationReadByKey(n, key) }));
  res.json({ ok: true, notifications: notifs });
});

app.put('/api/notifications/read-all', (req, res) => {
  const db = readDb();
  const auth = getAuthUser(req, db);
  const key = auth ? String(auth.user.id) : 'anon';
  db.notifications = (db.notifications || []).map(n =>
    isNotificationForUserKey(n, key) ? markNotificationRead(n, key) : n
  );
  writeDb(db);
  broadcastCounts(db);
  res.json({ ok: true });
});

app.put('/api/notifications/:id/read', (req, res) => {
  const db = readDb();
  const auth = getAuthUser(req, db);
  const key = auth ? String(auth.user.id) : 'anon';
  const id = req.params.id;
  const target = (db.notifications || []).find(n => String(n.id) === String(id));
  if (!target) return res.status(404).json({ ok: false, message: 'Notifikasi tidak ditemukan.' });
  if (!isNotificationForUserKey(target, key)) {
    return res.status(403).json({ ok: false, message: 'Notifikasi ini bukan milikmu.' });
  }
  db.notifications = (db.notifications || []).map(n =>
    String(n.id) === String(id) ? markNotificationRead(n, key) : n
  );
  writeDb(db);
  broadcastCounts(db);
  res.json({ ok: true });
});

// ---------- Admin routes ----------
function buildAdminStats(db) {
  const items = (db.items || []).map(normalizeItemStatus);
  const active = items.filter(i => !i.deleted && i.status !== 'returned').length;
  const returned = items.filter(i => !i.deleted && i.status === 'returned').length;
  const trashed = items.filter(i => i.deleted).length;
  const claims = db.claims || [];
  return {
    users: (db.users || []).length,
    admins: (db.users || []).filter(isAdmin).length,
    items: items.length,
    found: items.filter(i => i.type === 'found').length,
    active,
    returned,
    trashed,
    claims: claims.length,
    pendingClaims: claims.filter(c => c.status === 'pending').length,
    notifications: (db.notifications || []).length
  };
}

app.get('/api/admin/stats', (req, res) => {
  const db = readDb();
  if (!requireAdmin(req, res, db)) return;
  res.json({ ok: true, stats: buildAdminStats(db) });
});

app.get('/api/admin/users', (req, res) => {
  const db = readDb();
  if (!requireAdmin(req, res, db)) return;
  const q = String((req.query || {}).q || '').trim().toLowerCase();
  let users = (db.users || []).map(u => {
    const items = (db.items || []).filter(i => i.userId === u.id);
    return {
      ...safeUser(u),
      isAdmin: isAdmin(u),
      totalItems: items.length,
      activeItems: items.filter(i => !i.deleted && i.status !== 'returned').length,
      returnedItems: items.filter(i => !i.deleted && i.status === 'returned').length
    };
  });
  if (q) users = users.filter(u => [u.name, u.email, u.role, u.id].join(' ').toLowerCase().includes(q));
  users.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  res.json({ ok: true, users });
});

app.put('/api/admin/users/:id', (req, res) => {
  const db = readDb();
  const auth = requireAdmin(req, res, db);
  if (!auth) return;
  const user = (db.users || []).find(u => String(u.id) === String(req.params.id));
  if (!user) return res.status(404).json({ ok: false, message: 'Pengguna tidak ditemukan.' });
  const body = req.body || {};
  if (body.name !== undefined) user.name = String(body.name).trim() || user.name;
  if (body.role !== undefined) user.role = String(body.role).trim() || user.role;
  if (body.isAdmin !== undefined) {
    if (user.id === auth.user.id && body.isAdmin === false) {
      return res.status(400).json({ ok: false, message: 'Kamu tidak bisa mencabut status admin milikmu sendiri.' });
    }
    user.isAdmin = !!body.isAdmin;
  }
  // roleKey adalah cara baru untuk mengubah hak (admin/user); isAdmin tetap didukung.
  if (body.roleKey !== undefined) {
    user.roleKey = body.roleKey === 'admin' ? 'admin' : 'user';
    user.isAdmin = user.roleKey === 'admin';
  }
  writeDb(db);
  res.json({ ok: true, user: { ...safeUser(user), isAdmin: isAdmin(user), roleKey: getRoleKey(user) } });
});

app.delete('/api/admin/users/:id', (req, res) => {
  const db = readDb();
  const auth = requireAdmin(req, res, db);
  if (!auth) return;
  if (String(req.params.id) === String(auth.user.id)) {
    return res.status(400).json({ ok: false, message: 'Kamu tidak bisa menghapus akunmu sendiri.' });
  }
  const idx = (db.users || []).findIndex(u => String(u.id) === String(req.params.id));
  if (idx === -1) return res.status(404).json({ ok: false, message: 'Pengguna tidak ditemukan.' });
  const [removed] = db.users.splice(idx, 1);
  db.sessions = (db.sessions || []).filter(s => s.userId !== removed.id);
  db.notifications = (db.notifications || []).filter(n => n.userId !== removed.id);
  // laporan milik user dipindah ke sampah (soft) agar riwayat tetap ada
  db.items = (db.items || []).map(i => (i.userId === removed.id ? { ...i, deleted: true, updatedAt: now() } : i));
  writeDb(db);
  res.json({ ok: true, user: safeUser(removed) });
});

app.get('/api/admin/items', (req, res) => {
  const db = readDb();
  if (!requireAdmin(req, res, db)) return;
  const query = Object.assign({}, req.query || {});
  if (query.status === 'active') query.status = 'open';
  const statusDeleted = query.status === 'deleted';
  if (statusDeleted) {
    query.status = undefined;
    query.includeDeleted = '1';
  }
  let items = filterItemsByQuery(db.items || [], query);
  if (statusDeleted) items = items.filter(i => i.deleted);
  const adminQ = String((req.query || {}).q || '').toLowerCase();
  if (adminQ) {
    items = items.filter(i => String([i.reporterName, i.kontak].join(' ')).toLowerCase().includes(adminQ) ||
      String([i.nama, i.lokasi, i.kategori, i.deskripsi].join(' ')).toLowerCase().includes(adminQ));
  }
  const usersById = {};
  (db.users || []).forEach(u => { usersById[u.id] = { name: u.name, email: u.email }; });
  items = items.map(i => ({ ...i, owner: i.userId ? (usersById[i.userId] || null) : null }));
  res.json({ ok: true, items });
});

app.delete('/api/admin/items/:id', (req, res) => {
  const db = readDb();
  if (!requireAdmin(req, res, db)) return;
  const id = isNaN(Number(req.params.id)) ? req.params.id : Number(req.params.id);
  const idx = (db.items || []).findIndex(i => i.id == id);
  if (idx === -1) return res.status(404).json({ ok: false, message: 'Barang tidak ditemukan.' });
  const [removed] = db.items.splice(idx, 1);
  db.claims = (db.claims || []).filter(c => c.itemId != id);
  writeDb(db);
  res.json({ ok: true, item: removed });
});

app.get('/api/admin/claims', (req, res) => {
  const db = readDb();
  if (!requireAdmin(req, res, db)) return;
  const itemsById = {};
  (db.items || []).forEach(i => { itemsById[i.id] = i; });
  const usersById = {};
  (db.users || []).forEach(u => { usersById[u.id] = u; });
  let claims = (db.claims || []).slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  claims = claims.map(c => {
    const item = itemsById[c.itemId] || null;
    const claimer = c.claimerUserId ? usersById[c.claimerUserId] : null;
    return {
      ...c,
      item: item ? { id: item.id, nama: item.nama, lokasi: item.lokasi, status: item.status, deleted: !!item.deleted } : null,
      claimer: claimer ? { id: claimer.id, name: claimer.name, email: claimer.email } : null
    };
  });
  res.json({ ok: true, claims });
});

app.put('/api/admin/claims/:id', (req, res) => {
  const db = readDb();
  const auth = requireAdmin(req, res, db);
  if (!auth) return;
  const claim = (db.claims || []).find(c => String(c.id) === String(req.params.id));
  if (!claim) return res.status(404).json({ ok: false, message: 'Klaim tidak ditemukan.' });
  const { status, note } = req.body || {};
  if (!['pending', 'approved', 'rejected'].includes(String(status))) {
    return res.status(400).json({ ok: false, message: 'Status klaim tidak valid.' });
  }
  if (status === 'pending') {
    normalizeClaim(claim);
    const wasDecided = (claim.status || 'pending') !== 'pending';
    claim.status = 'pending';
    claim.note = String(note || '').trim();
    claim.updatedAt = now();
    claim.reviewedBy = auth.user.id;

    if (wasDecided) {
      const item = claimItem(db, claim);
      const itemName = (item || {}).nama || 'barang';
      const otherApproved = (db.claims || []).some(c =>
        c !== claim && c.itemId == claim.itemId && (c.status || 'pending') === 'approved'
      );
      if (item && !otherApproved) {
        item.status = 'open';
        delete item.returnedAt;
        item.updatedAt = now();
      }
      const noteText = claim.note ? ' Catatan: ' + claim.note : '';
      claim.messages.push({
        id: uid('msg'),
        senderId: null,
        senderRole: 'system',
        senderName: 'Sistem',
        text: 'Klaim dibuka kembali oleh admin, percakapan bisa dilanjutkan.' + noteText,
        createdAt: now()
      });
      claimRecipients(db, claim, auth.user.id).forEach(targetId => {
        pushNotification(db, {
          userId: targetId,
          type: 'claim_status',
          title: 'Klaim dibuka kembali',
          message: 'Klaim untuk "' + itemName + '" dibuka kembali oleh admin.' + noteText,
          itemId: claim.itemId,
          claimId: claim.id
        });
      });
    }
    claim.reads[auth.user.id] = now();
    writeDb(db);
    broadcastEvent('claims', { claimId: claim.id, action: 'status', status: 'pending' });
    return res.json({ ok: true, claim: serializeClaim(db, claim, auth.user) });
  }
  applyClaimStatus(db, claim, status, note, auth.user);
  claim.reviewedBy = auth.user.id;
  writeDb(db);
  broadcastEvent('claims', { claimId: claim.id, action: 'status', status: claim.status });
  res.json({ ok: true, claim: serializeClaim(db, claim, auth.user) });
});

app.post('/api/admin/broadcast', (req, res) => {
  const db = readDb();
  const auth = requireAdmin(req, res, db);
  if (!auth) return;
  const { title, message } = req.body || {};
  const t = String(title || '').trim();
  const m = String(message || '').trim();
  if (!t || !m) return res.status(400).json({ ok: false, message: 'Judul dan pesan wajib diisi.' });
  const n = pushNotification(db, { userId: null, type: 'broadcast', title: t, message: m });
  writeDb(db);
  res.json({ ok: true, notification: n });
});

// ---------- Bookmark laporan (tersimpan per akun) ----------
function findBookmarkedItem(db, userId, itemId) {
  return (db.bookmarks || []).find(b => b.userId === userId && String(b.itemId) === String(itemId)) || null;
}

app.get('/api/bookmarks', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  const marks = (db.bookmarks || []).filter(b => b.userId === auth.user.id)
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  const byId = {};
  (db.items || []).forEach(i => { byId[i.id] = i; });
  const items = marks.map(m => {
    const item = byId[m.itemId];
    if (!item || item.deleted) return null;
    return { ...normalizeItemStatus(item), bookmarkedAt: m.createdAt || 0 };
  }).filter(Boolean);
  res.json({ ok: true, items });
});

app.post('/api/bookmarks/:id', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  const id = isNaN(Number(req.params.id)) ? req.params.id : Number(req.params.id);
  const item = (db.items || []).find(i => i.id == id && !i.deleted);
  if (!item) return res.status(404).json({ ok: false, message: 'Laporan tidak ditemukan.' });
  let mark = findBookmarkedItem(db, auth.user.id, id);
  if (!mark) {
    mark = { userId: auth.user.id, itemId: item.id, createdAt: now() };
    db.bookmarks.unshift(mark);
    writeDb(db);
  }
  res.json({ ok: true, saved: true, bookmark: mark });
});

app.delete('/api/bookmarks/:id', (req, res) => {
  const db = readDb();
  const auth = requireAuth(req, res, db);
  if (!auth) return;
  const id = isNaN(Number(req.params.id)) ? req.params.id : Number(req.params.id);
  const before = (db.bookmarks || []).length;
  db.bookmarks = (db.bookmarks || []).filter(b => !(b.userId === auth.user.id && String(b.itemId) === String(id)));
  if (db.bookmarks.length !== before) writeDb(db);
  res.json({ ok: true, saved: false });
});

// ---------- Ekspor CSV admin ----------
function csvCell(value) {
  let str = String(value == null ? '' : value);
  // Cegah Excel/Sheets mengeksekusi rumus dari data yang diekspor.
  if (/^[=+\-@\t\r]/.test(str)) str = "'" + str;
  return '"' + str.replace(/"/g, '""') + '"';
}
function csvRow(values) {
  return values.map(csvCell).join(',') + '\r\n';
}
function csvDate(value) {
  const n = Number(value) || 0;
  if (!n) return '';
  try { return new Date(n).toISOString(); } catch (e) { return String(value); }
}

app.get('/api/admin/export', (req, res) => {
  const db = readDb();
  if (!requireAdmin(req, res, db)) return;
  const scope = String((req.query || {}).scope || 'all');
  if (!['items', 'claims', 'all'].includes(scope)) {
    return res.status(400).json({ ok: false, message: 'Jenis ekspor tidak valid.' });
  }

  const usersById = {};
  (db.users || []).forEach(u => { usersById[u.id] = u; });
  const itemsById = {};
  (db.items || []).forEach(i => { itemsById[i.id] = i; });

  let csv = '\uFEFF'; // BOM agar CSV terbaca rapi di Excel.
  if (scope === 'items' || scope === 'all') {
    if (scope === 'all') csv += csvRow(['LAPORAN BARANG']);
    csv += csvRow(['ID', 'Jenis', 'Nama Barang', 'Kategori', 'Lokasi', 'Tanggal Kejadian', 'Status',
      'Di Sampah', 'Pelapor', 'Kontak', 'Deskripsi', 'Dibuat', 'Diperbarui']);
    (db.items || []).map(normalizeItemStatus).forEach(item => {
      const owner = item.userId ? usersById[item.userId] : null;
      csv += csvRow([
        item.id,
        item.type === 'found' ? 'Ditemukan' : 'Hilang',
        item.nama, item.kategori, item.lokasi, item.tanggal, item.status,
        item.deleted ? 'Ya' : 'Tidak',
        owner ? owner.name : (item.reporterName || ''),
        item.kontak, item.deskripsi,
        csvDate(item.createdAt), csvDate(item.updatedAt)
      ]);
    });
    if (scope === 'all') csv += '\r\n';
  }

  if (scope === 'claims' || scope === 'all') {
    if (scope === 'all') csv += csvRow(['KLAIM BARANG']);
    csv += csvRow(['ID Klaim', 'ID Barang', 'Nama Barang', 'Status Klaim', 'Pengklaim', 'Email Pengklaim',
      'Kontak Pengklaim', 'Pesan Awal', 'Catatan Admin', 'Jumlah Pesan', 'Dibuat', 'Diperbarui']);
    (db.claims || []).map(normalizeClaim).forEach(claim => {
      const item = itemsById[claim.itemId] || {};
      const claimer = claim.claimerUserId ? usersById[claim.claimerUserId] : null;
      csv += csvRow([
        claim.id, claim.itemId, item.nama || '', claim.status || 'pending',
        claim.claimerName || (claimer && claimer.name) || '',
        claimer ? claimer.email : '', claim.claimerContact || '',
        claim.message || ((claim.messages[0] || {}).text || ''), claim.note || '',
        (claim.messages || []).length,
        csvDate(claim.createdAt), csvDate(claim.updatedAt || claim.createdAt)
      ]);
    });
  }

  const name = scope === 'all' ? 'semua' : scope;
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="findTels-${name}-${stamp}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(csv);
});

// ---------- Health & static ----------
app.get('/api/health', (req, res) => res.json({ ok: true, message: 'findTels backend running', time: now() }));

// Favicon: hindari 404 yang mengotori console browser.
app.get('/favicon.ico', (req, res) => res.status(204).end());

// Serve frontend
if (fs.existsSync(STATIC_DIR)) {
  app.use(express.static(STATIC_DIR));
  app.get('/', (req, res) => res.sendFile(path.join(STATIC_DIR, 'index.html')));
}

try {
  ensureDemoAccounts();
  console.log('Akun demo siap: admin@findtels.id (Admin) & user@findtels.id (User)');
} catch (e) {
  console.error('Gagal menyiapkan akun demo:', e.message);
}

app.listen(PORT, () => {
  console.log(`findTels backend running at http://localhost:${PORT}`);
  if (fs.existsSync(STATIC_DIR)) console.log(`Serving frontend from ${STATIC_DIR}`);
});
