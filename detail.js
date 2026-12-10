document.addEventListener("DOMContentLoaded", () => {

    const claimBtn = document.getElementById("claimBtn");
    const claimModal = document.getElementById("claimModal");
    const closeModal = document.getElementById("closeModal");
    const confirmClaim = document.getElementById("confirmClaim");
    const claimDescription = document.getElementById("claimDescription");
    const shareBtn = document.getElementById("shareBtn");


    /* ===============================
       BUKA MODAL KLAIM
    =============================== */

    claimBtn.addEventListener("click", () => {

        claimModal.classList.add("show");

    });


    /* ===============================
       TUTUP MODAL
    =============================== */

    closeModal.addEventListener("click", () => {

        claimModal.classList.remove("show");

    });


    /* ===============================
       KLIK LUAR MODAL
    =============================== */

    claimModal.addEventListener("click", (event) => {

        if (event.target === claimModal) {

            claimModal.classList.remove("show");

        }

    });


    /* ===============================
       AJUKAN KLAIM
    =============================== */

    confirmClaim.addEventListener("click", () => {

        const description =
            claimDescription.value.trim();


        if (description === "") {

            alert(
                "Tuliskan ciri khusus barang terlebih dahulu."
            );

            claimDescription.focus();

            return;

        }


        alert(
            "Pengajuan klaim berhasil dikirim."
        );


        claimDescription.value = "";

        claimModal.classList.remove("show");

    });


    /* ===============================
       SHARE
    =============================== */

    shareBtn.addEventListener("click", async () => {

        const shareData = {

            title: "Dompet Hitam - findTels",

            text:
                "Ada barang yang ditemukan di findTels. " +
                "Mungkin ini barang yang kamu cari."

        };


        if (navigator.share) {

            try {

                await navigator.share(shareData);

            }

            catch (error) {

                console.log(
                    "Share dibatalkan."
                );

            }

        }

        else {

            alert(
                "Fitur bagikan belum tersedia di browser ini."
            );

        }

    });

});