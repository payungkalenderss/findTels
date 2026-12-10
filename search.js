document.addEventListener("DOMContentLoaded", () => {
  const searchInput = document.getElementById("searchInput");
  const clearBtn = document.getElementById("clearBtn");
  const statusFilters = Array.from(document.querySelectorAll(".filter"));
  const categoryWrap = document.getElementById("categoryFilters");
  const sortSelect = document.getElementById("sortSelect");
  const resultCount = document.getElementById("resultCount");
  const resultTitle = document.getElementById("resultTitle");
  const resultSubtitle = document.getElementById("resultSubtitle");
  const emptyState = document.getElementById("emptyState");
  const emptyTitle = document.getElementById("emptyTitle");
  const emptyDesc = document.getElementById("emptyDesc");
  const emptyReset = document.getElementById("emptyReset");
  const itemList = document.getElementById("itemList");

  let activeFilter = "all";
  let keyword = "";
  let sortMode = "newest";
  let allItems = [];
  let categories = [];

  function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, function (m) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m];
    });
  }

  function getStatus(item) {
    if (item && item.status === "returned") return "returned";
    if (item && item.type === "found") return "found";
    return "lost";
  }
  function getTimeValue(item) {
    if (item && item.createdAt) return Number(item.createdAt) || 0;
    if (item && item.id) return Number(item.id) || 0;
    if (item && item.tanggal) { const t = Date.parse(item.tanggal); return isNaN(t) ? 0 : t; }
    return 0;
  }
  function formatTime(item) {
    const ts = getTimeValue(item);
    if (ts > 0) {
      const diff = Date.now() - ts;
      const sec = Math.floor(diff / 1000);
      if (sec < 60) return "Baru saja";
      const min = Math.floor(sec / 60);
      if (min < 60) return min + " menit lalu";
      const hr = Math.floor(min / 60);
      if (hr < 24) return hr + " jam lalu";
      const day = Math.floor(hr / 24);
      if (day < 7) return day + " hari lalu";
      try { return new Date(ts).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }); }
      catch (e) { return ""; }
    }
    if (item && item.tanggal) return item.tanggal;
    return "Waktu tidak diketahui";
  }
  function normalizeCategory(cat) { return String(cat || "").trim().toLowerCase(); }
  function categoryLabel(value) { return String(value || "").trim() || "Umum"; }

  function matchesFilter(item) {
    const status = getStatus(item);
    if (activeFilter === "all") return true;
    if (activeFilter === "lost") return status === "lost";
    if (activeFilter === "found") return status === "found";
    if (activeFilter === "returned") return status === "returned";
    if (activeFilter.startsWith("cat:")) {
      const want = normalizeCategory(activeFilter.slice(4));
      return normalizeCategory(item.kategori) === want;
    }
    return true;
  }
  function matchesKeyword(item) {
    const q = keyword.trim().toLowerCase();
    if (!q) return true;
    const statusText = getStatus(item) === "returned" ? "dikembalikan selesai"
      : (getStatus(item) === "found" ? "ditemukan temuan" : "hilang");
    const text = [item.nama, item.lokasi, item.kategori, item.deskripsi, statusText]
      .join(" ").toLowerCase();
    return text.includes(q);
  }

  /* ---- Filter kategori dinamis dari data nyata ---- */
  function knownCategories() {
    const set = new Set();
    (allItems || []).forEach(item => {
      if (!item || item.deleted) return;
      const label = categoryLabel(item.kategori);
      if (label) set.add(label);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }

  function renderCategoryFilters() {
    if (!categoryWrap) return;
    categories = knownCategories();
    const activeCat = activeFilter.startsWith("cat:") ? normalizeCategory(activeFilter.slice(4)) : "";

    categoryWrap.innerHTML = categories.map(label => {
      const isActive = activeCat && normalizeCategory(label) === activeCat;
      return '<button type="button" class="cat-filter' + (isActive ? " active" : "") +
        '" data-filter="cat:' + escapeHtml(label) + '"><i class="fa-solid fa-tag"></i> ' +
        escapeHtml(label) + '</button>';
    }).join("");

    categoryWrap.querySelectorAll(".cat-filter").forEach(btn => {
      btn.addEventListener("click", () => setFilter(btn.dataset.filter || "all"));
    });

    // Jika kategori yang sedang dipilih sudah tidak ada di data, kembalikan ke "Semua".
    if (activeFilter.startsWith("cat:")) {
      const stillExists = categories.some(label => normalizeCategory(label) === activeCat);
      if (!stillExists) {
        activeFilter = "all";
        syncUrl();
      }
    }
  }

  function updateFilterUI() {
    statusFilters.forEach(btn => {
      btn.classList.toggle("active", btn.dataset.filter === activeFilter);
    });
    if (categoryWrap) {
      const activeCat = activeFilter.startsWith("cat:") ? normalizeCategory(activeFilter.slice(4)) : "";
      categoryWrap.querySelectorAll(".cat-filter").forEach(btn => {
        const val = normalizeCategory(String(btn.dataset.filter || "").replace(/^cat:/, ""));
        btn.classList.toggle("active", !!activeCat && val === activeCat);
      });
    }

    if (activeFilter === "lost") {
      resultTitle.textContent = "Barang Hilang";
      resultSubtitle.textContent = "Laporan barang yang masih hilang";
    } else if (activeFilter === "found") {
      resultTitle.textContent = "Barang Ditemukan";
      resultSubtitle.textContent = "Temuan yang menunggu diambil pemiliknya";
    } else if (activeFilter === "returned") {
      resultTitle.textContent = "Sudah Dikembalikan";
      resultSubtitle.textContent = "Barang yang sudah diterima kembali pemiliknya";
    } else if (activeFilter.startsWith("cat:")) {
      resultTitle.textContent = categoryLabel(activeFilter.slice(4));
      resultSubtitle.textContent = "Laporan dengan kategori ini";
    } else {
      resultTitle.textContent = "Semua Barang";
      resultSubtitle.textContent = "Semua laporan barang terbaru";
    }
  }

  function sortItems(items) {
    const arr = items.slice();
    if (sortMode === "oldest") arr.sort((a, b) => getTimeValue(a) - getTimeValue(b));
    else if (sortMode === "name") arr.sort((a, b) => String(a.nama || "").localeCompare(String(b.nama || ""), "id"));
    else arr.sort((a, b) => getTimeValue(b) - getTimeValue(a));
    return arr;
  }

  function showEmpty(title, desc, allowReset) {
    itemList.innerHTML = "";
    itemList.style.display = "none";
    emptyState.style.display = "block";
    emptyTitle.textContent = title;
    emptyDesc.textContent = desc;
    if (emptyReset) emptyReset.hidden = !allowReset;
  }

  function render() {
    if (!allItems) allItems = [];
    const sorted = allItems.filter(item => item && !item.deleted);
    const filtered = sortItems(sorted.filter(item => matchesFilter(item) && matchesKeyword(item)));

    resultCount.textContent = filtered.length + " barang";
    updateFilterUI();

    if (filtered.length === 0) {
      if (keyword.trim()) {
        showEmpty("Barang tidak ditemukan", "Coba kata pencarian lain atau ubah filter.", true);
      } else if (activeFilter === "lost") {
        showEmpty("Belum ada barang hilang", "Saat ini belum ada laporan barang yang masih hilang.", true);
      } else if (activeFilter === "found") {
        showEmpty("Belum ada barang ditemukan", "Belum ada temuan yang dilaporkan warga sekolah.", true);
      } else if (activeFilter === "returned") {
        showEmpty("Belum ada barang dikembalikan", "Belum ada barang yang ditandai sudah diterima pemiliknya.", true);
      } else if (activeFilter.startsWith("cat:")) {
        showEmpty("Belum ada barang di kategori ini", "Coba pilih kategori lain atau lihat semua laporan.", true);
      } else {
        showEmpty("Belum ada data barang", "Laporan barang akan muncul di sini setelah dikirim.", false);
      }
      return;
    }

    emptyState.style.display = "none";
    itemList.style.display = "";
    itemList.innerHTML = filtered.map(item => {
      const status = getStatus(item);
      const statusLabel = status === "returned" ? "Selesai" : (status === "found" ? "Ditemukan" : "Hilang");
      const img = escapeHtml(item.gambar || "img-placeholder.svg");
      const nama = escapeHtml(item.nama || "Tanpa nama");
      const lokasi = escapeHtml(item.lokasi || "Lokasi belum diisi");
      const waktu = escapeHtml(formatTime(item));
      const kategori = escapeHtml(categoryLabel(item.kategori));
      return `
        <a href="detail.html?id=${encodeURIComponent(item.id)}" class="search-item" data-id="${escapeHtml(item.id)}">
          <div class="item-photo">
            <img src="${img}" alt="${nama}" loading="lazy" onerror="this.src='img-placeholder.svg'">
          </div>
          <div class="item-data">
            <span class="status ${status}">${statusLabel}</span>
            <h3>${nama}</h3>
            <p><i class="fa-solid fa-location-dot"></i> ${lokasi}</p>
            <span class="time"><i class="fa-regular fa-clock"></i> ${waktu} <span class="dot">·</span> <i class="fa-solid fa-tag"></i> ${kategori}</span>
          </div>
          <i class="fa-solid fa-chevron-right arrow"></i>
        </a>
      `;
    }).join("");

    itemList.querySelectorAll(".search-item").forEach(el => {
      el.addEventListener("click", () => {
        const id = el.getAttribute("data-id");
        if (id) localStorage.setItem("selectedBarangId", id);
      });
    });
  }

  async function load() {
    try {
      const res = await TelsApi.items.list();
      allItems = (res && res.items) ? res.items : [];
    } catch (e) {
      allItems = [];
      showEmpty("Gagal memuat data", e.message || "Pastikan server findTels berjalan.", false);
      resultCount.textContent = "0 barang";
      updateFilterUI();
      return;
    }
    renderCategoryFilters();
    render();
  }

  function syncUrl() {
    const url = new URL(window.location.href);
    if (activeFilter === "all") url.searchParams.delete("filter");
    else url.searchParams.set("filter", activeFilter);
    if (keyword.trim()) url.searchParams.set("q", keyword.trim());
    else url.searchParams.delete("q");
    history.replaceState({}, "", url);
  }

  function setFilter(filter) {
    activeFilter = filter || "all";
    syncUrl();
    render();
  }

  function resetAll() {
    activeFilter = "all";
    keyword = "";
    if (searchInput) searchInput.value = "";
    if (clearBtn) clearBtn.style.display = "none";
    syncUrl();
    render();
  }

  const params = new URLSearchParams(window.location.search);
  const initialFilter = params.get("filter") || params.get("view") || "all";
  if (["all", "lost", "found", "returned"].includes(initialFilter) || initialFilter.startsWith("cat:")) {
    activeFilter = initialFilter;
  }
  const initialQ = params.get("q");
  if (initialQ) { keyword = initialQ; searchInput.value = initialQ; clearBtn.style.display = "flex"; }

  let debounce = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(debounce);
    const val = searchInput.value || "";
    clearBtn.style.display = val.length > 0 ? "flex" : "none";
    debounce = setTimeout(() => {
      keyword = val;
      syncUrl();
      render();
    }, 120);
  });
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); searchInput.blur(); }
  });
  clearBtn.addEventListener("click", () => {
    searchInput.value = ""; keyword = ""; clearBtn.style.display = "none"; searchInput.focus();
    syncUrl(); render();
  });
  statusFilters.forEach(btn => btn.addEventListener("click", () => setFilter(btn.dataset.filter || "all")));
  if (sortSelect) sortSelect.addEventListener("change", () => { sortMode = sortSelect.value; render(); });
  if (emptyReset) emptyReset.addEventListener("click", resetAll);

  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
  window.addEventListener("focus", load);
  document.addEventListener("tels:items-changed", load);

  load();
});
