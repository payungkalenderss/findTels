document.addEventListener("DOMContentLoaded", function () {
    muatRiwayatSampah();
});

function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, function (m) {
        return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m];
    });
}

function setTrashCount(n) {
    const el = document.getElementById("trashCount");
    if (el) el.textContent = String(n);
}

async function muatRiwayatSampah() {
    const container = document.getElementById("trashContainer");
    if (!container) return;
    container.innerHTML = '<p class="empty-state">Memuat...</p>';
    setTrashCount(0);

    let barangSampah = [];
    try {
        const res = await TelsApi.items.list({ includeDeleted: 'true' });
        const items = (res && res.items) ? res.items : [];
        barangSampah = items.filter(i => i.deleted);
    } catch (e) {
        container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-triangle-exclamation"></i><p>${escapeHtml(e.message || 'Gagal memuat data.')}</p></div>`;
        return;
    }

    container.innerHTML = "";
    setTrashCount(barangSampah.length);

    if (barangSampah.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon"><i class="fa-solid fa-trash-can-arrow-up"></i></div>
                <h3>Riwayat sampah kosong</h3>
                <p>Laporan yang kamu pindahkan ke sampah akan muncul di sini dan bisa dipulihkan kapan saja.</p>
                <a class="empty-action" href="home.html"><i class="fa-solid fa-house"></i> Kembali ke Beranda</a>
            </div>
        `;
        return;
    }

    barangSampah
        .sort((a, b) => (Number(b.createdAt || b.id || 0) - Number(a.createdAt || a.id || 0)))
        .forEach((item) => {
            const card = document.createElement("div");
            card.className = "trash-card";
            const nama = escapeHtml(item.nama || 'Tanpa Nama');
            const lokasi = escapeHtml(item.lokasi || item.deskripsi || 'Tidak ada lokasi');
            card.innerHTML = `
                <img src="${escapeHtml(item.gambar || 'img-placeholder.svg')}" alt="${nama}" class="trash-img" onerror="this.src='img-placeholder.svg'">
                <div class="trash-info">
                    <h4>${nama}</h4>
                    <p><i class="fa-solid fa-location-dot"></i> ${lokasi}</p>
                </div>
                <div class="trash-actions">
                    <button class="btn-restore" data-action="restore" data-id="${escapeHtml(item.id)}">
                        <i class="fa-solid fa-rotate-left"></i> Pulihkan
                    </button>
                    <button class="btn-delete-perm" data-action="delete" data-id="${escapeHtml(item.id)}" title="Hapus Permanen" aria-label="Hapus permanen">
                        <i class="fa-solid fa-trash-can"></i>
                    </button>
                </div>
            `;
            container.appendChild(card);
        });

    container.querySelectorAll("[data-action]").forEach(btn => {
        btn.addEventListener("click", () => {
            const id = btn.getAttribute("data-id");
            if (btn.getAttribute("data-action") === "restore") pulihkanKeBeranda(id);
            else hapusPermanen(id);
        });
    });
}

async function pulihkanKeBeranda(id) {
    try {
        await TelsApi.items.update(id, { deleted: false });
        TelsUI.toast("Barang berhasil dipulihkan ke Beranda.", "success");
        await muatRiwayatSampah();
    } catch (e) { TelsUI.toast(e.message || "Gagal memulihkan barang.", "error"); }
}

async function hapusPermanen(id) {
    const ok = await TelsUI.confirm({
        title: "Hapus permanen?",
        message: "Postingan ini akan dihapus selamanya dan tidak dapat dikembalikan.",
        confirmText: "Hapus permanen",
        tone: "danger"
    });
    if (!ok) return;
    try {
        await TelsApi.items.remove(id);
        TelsUI.toast("Barang dihapus permanen.", "success");
        await muatRiwayatSampah();
    } catch (e) { TelsUI.toast(e.message || "Gagal menghapus permanen.", "error"); }
}
