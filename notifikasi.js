document.addEventListener("DOMContentLoaded", () => {
  const readAllBtn = document.getElementById("readAll");
  const countEl = document.getElementById("notificationCount");
  const terbaruEl = document.getElementById("notifTerbaru");
  const sebelumnyaEl = document.getElementById("notifSebelumnya");
  const prevHeader = document.getElementById("prevHeader");
  const emptyEl = document.getElementById("notifEmpty");

  let notifs = [];

  function refreshBadge() {
    document.dispatchEvent(new CustomEvent('notifbadge:refresh'));
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, function (m) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m];
    });
  }

  function formatTime(ts) {
    const n = Number(ts) || 0;
    if (!n) return "";
    const diff = Date.now() - n;
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return "Baru saja";
    const min = Math.floor(sec / 60);
    if (min < 60) return min + " menit lalu";
    const hr = Math.floor(min / 60);
    if (hr < 24) return hr + " jam lalu";
    const day = Math.floor(hr / 24);
    if (day < 7) return day + " hari lalu";
    try { return new Date(n).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }); }
    catch (e) { return ""; }
  }

  function iconFor(type) {
    if (type === "returned") return { cls: "green", icon: "fa-circle-check" };
    if (type === "lost_report") return { cls: "blue", icon: "fa-box-archive" };
    if (type === "claim_approved") return { cls: "green", icon: "fa-hand-holding-heart" };
    if (type === "claim_rejected") return { cls: "gray", icon: "fa-circle-xmark" };
    if (type === "claim_message") return { cls: "blue", icon: "fa-comment-dots" };
    if (type === "claim" || type === "claim_sent" || type === "claim_status") return { cls: "orange", icon: "fa-hand-holding-heart" };
    return { cls: "gray", icon: "fa-bell" };
  }

  function render() {
    const list = (notifs || []).slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    const unread = list.filter(n => !n.read);
    const read = list.filter(n => n.read);

    countEl.textContent = unread.length > 0 ? (unread.length + " baru") : "Semua sudah dibaca";
    countEl.style.color = unread.length > 0 ? "" : "#8490a0";

    if (list.length === 0) {
      terbaruEl.innerHTML = "";
      sebelumnyaEl.innerHTML = "";
      prevHeader.style.display = "none";
      emptyEl.style.display = "block";
      return;
    }
    emptyEl.style.display = "none";

    function card(n) {
      const ic = iconFor(n.type);
      const unreadCls = n.read ? "" : " unread";
      const dot = n.read ? "" : '<span class="dot"></span>';
      const itemAttr = n.itemId ? ` data-item-id="${n.itemId}"` : "";
      const claimAttr = n.claimId ? ` data-claim-id="${n.claimId}"` : "";
      const clickable = (n.itemId || n.claimId) ? " clickable" : "";
      const canOpen = !!(n.itemId || n.claimId);
      const title = escapeHtml(n.title || "Notifikasi");
      const message = escapeHtml(n.message || "");
      const time = escapeHtml(formatTime(n.createdAt));
      return `
        <div class="notification-item${unreadCls}${clickable}" data-id="${n.id}"${itemAttr}${claimAttr} role="${canOpen ? 'button' : 'article'}" tabindex="${canOpen ? '0' : '-1'}">
          <div class="notification-icon ${ic.cls}">
            <i class="fa-solid ${ic.icon}"></i>
          </div>
          <div class="notification-info">
            <h3>${title}</h3>
            <p>${message}</p>
            <span><i class="fa-regular fa-clock"></i> ${time}</span>
          </div>
          ${dot}
        </div>
      `;
    }

    terbaruEl.innerHTML = unread.map(card).join("") || '<p class="notif-hint">Tidak ada notifikasi baru.</p>';
    sebelumnyaEl.innerHTML = read.map(card).join("");
    prevHeader.style.display = read.length > 0 ? "flex" : "none";

    document.querySelectorAll(".notification-item").forEach(el => {
      const id = el.getAttribute("data-id");
      const itemId = el.getAttribute("data-item-id");
      const claimId = el.getAttribute("data-claim-id");
      el.addEventListener("click", async () => {
        try {
          if (id) await TelsApi.notifications.read(id);
          refreshBadge();
        } catch (e) {}
        if (claimId) {
          window.location.href = "chat.html?claim=" + encodeURIComponent(claimId);
        } else if (itemId) {
          localStorage.setItem("selectedBarangId", itemId);
          window.location.href = "detail.html?id=" + encodeURIComponent(itemId);
        } else {
          await load();
        }
      });
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el.click(); }
      });
    });
  }

  async function load() {
    try {
      const res = await TelsApi.notifications.list();
      notifs = (res && res.notifications) ? res.notifications : [];
    } catch (e) {
      notifs = [];
      emptyEl.style.display = "block";
      emptyEl.innerHTML = '<i class="fa-regular fa-bell"></i><h3>Gagal memuat notifikasi</h3><p>' + escapeHtml(e.message || 'Pastikan backend berjalan.') + '</p>';
      terbaruEl.innerHTML = ""; sebelumnyaEl.innerHTML = ""; prevHeader.style.display = "none";
      countEl.textContent = "-";
      return;
    }
    render();
  }

  readAllBtn.addEventListener("click", async () => {
    try { await TelsApi.notifications.readAll(); } catch (e) {}
    refreshBadge();
    await load();
  });

  // Saat ada notifikasi baru dari client lain, daftar & badge ikut terbarui.
  document.addEventListener("notifbadge:notification", () => load());

  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
  window.addEventListener("focus", load);

  load();
});
