/* photo-guard.js - analisis foto barang secara real-time di browser.
   Dipakai oleh upload.html untuk menolak foto yang janggal (buram, polos,
   terlalu gelap/terang, terlalu kecil, atau mirip tangkapan layar). */
(function (global) {
  'use strict';

  const MAX_SIDE = 320;          // ukuran sampel analisis (px)
  const MAX_FILE_BYTES = 5 * 1024 * 1024;

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('File tidak dapat dibaca.')); };
      reader.readAsDataURL(file);
    });
  }

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      const img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () {
        reject(new Error('Gambar tidak dapat dibuka. Format mungkin tidak didukung — gunakan JPG atau PNG.'));
      };
      img.src = src;
    });
  }

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

  function measure(img) {
    const nw = img.naturalWidth || img.width;
    const nh = img.naturalHeight || img.height;
    const scale = Math.min(1, MAX_SIDE / Math.max(nw, nh));
    const w = Math.max(16, Math.round(nw * scale));
    const h = Math.max(16, Math.round(nh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);

    let data;
    try {
      data = ctx.getImageData(0, 0, w, h).data;
    } catch (e) {
      throw new Error('Foto tidak dapat dianalisis oleh browser ini.');
    }

    const total = w * h;
    const gray = new Float32Array(total);
    const colors = new Set();
    let sum = 0, satSum = 0, light = 0, dark = 0;

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      gray[p] = y;
      sum += y;
      if (y >= 240) light++;
      if (y <= 16) dark++;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      satSum += mx === 0 ? 0 : (mx - mn) / mx;
      // warna dikuantisasi 4-bit per kanal untuk menghitung variasi warna
      colors.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
    }

    const mean = sum / total;
    let variance = 0;
    for (let i = 0; i < total; i++) {
      const d = gray[i] - mean;
      variance += d * d;
    }
    variance /= total;

    // Laplacian variance untuk ketajaman + edge density untuk pola gambar
    let lapSum = 0, lapSq = 0, lapCount = 0;
    let strongEdges = 0, flatPixels = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
        lapSum += lap;
        lapSq += lap * lap;
        lapCount++;
        const mag = Math.abs(gray[i - 1] - gray[i + 1]) + Math.abs(gray[i - w] - gray[i + w]);
        if (mag > 60) strongEdges++;
        if (mag < 6) flatPixels++;
      }
    }
    const lapMean = lapCount ? lapSum / lapCount : 0;
    const lapVar = lapCount ? Math.max(0, (lapSq / lapCount) - lapMean * lapMean) : 0;

    return {
      width: nw,
      height: nh,
      aspect: nh ? nw / nh : 0,
      brightness: mean,
      contrast: Math.sqrt(variance),
      sharpness: lapVar,
      edgeDensity: lapCount ? strongEdges / lapCount : 0,
      flatRatio: lapCount ? flatPixels / lapCount : 1,
      saturation: satSum / total,
      lightRatio: light / total,
      darkRatio: dark / total,
      colorCount: colors.size
    };
  }

  function quality(m) {
    return {
      sharpness: clamp(Math.round(Math.sqrt(m.sharpness) * 4), 0, 100),
      brightness: clamp(Math.round(100 - Math.abs(m.brightness - 132) / 1.32), 0, 100),
      resolution: clamp(Math.round(Math.min(m.width, m.height) / 9), 0, 100),
      detail: clamp(Math.round(Math.sqrt(m.colorCount) * 2.5), 0, 100)
    };
  }

  function evaluate(m, file) {
    const issues = [];
    const addBlock = function (text) { issues.push({ level: 'block', text: text }); };
    const addWarn = function (text) { issues.push({ level: 'warn', text: text }); };

    if (!file.type || file.type.indexOf('image/') !== 0) {
      addBlock('File yang dipilih bukan file gambar.');
    }
    if (file.size > MAX_FILE_BYTES) {
      addBlock('Ukuran foto terlalu besar (maksimal 5 MB).');
    }
    if (file.size < 4000) {
      addBlock('File foto terlalu kecil — kemungkinan bukan foto asli.');
    }

    if (m.width < 200 || m.height < 200) {
      addBlock('Resolusi foto terlalu kecil (' + m.width + '×' + m.height + ' piksel).');
    } else if (m.width < 500 || m.height < 500) {
      addWarn('Resolusi agak rendah (' + m.width + '×' + m.height + ' piksel). Gunakan foto yang lebih besar.');
    }

    if (m.sharpness < 8 && m.edgeDensity < 0.008) {
      addBlock('Foto hampir tanpa detail — terlalu buram atau bukan foto barang.');
    } else if (m.sharpness < 40) {
      addWarn('Foto terlihat kurang fokus/buram. Pastikan kamera stabil dan objek tajam.');
    }

    if (m.darkRatio > 0.9 && m.brightness < 20) {
      addBlock('Foto hampir seluruhnya hitam / terlalu gelap.');
    } else if (m.brightness < 50) {
      addWarn('Pencahayaan sangat gelap. Ambil foto di tempat yang lebih terang.');
    }

    if (m.lightRatio > 0.95 && m.saturation < 0.05 && m.edgeDensity < 0.02) {
      addBlock('Foto hampir seluruhnya putih/polos — bukan foto barang yang jelas.');
    } else if (m.brightness > 228) {
      addWarn('Foto terlalu terang / overexposed.');
    }

    if (m.flatRatio > 0.985 && m.colorCount < 32) {
      addBlock('Gambar hanya berisi bidang warna seragam (bukan foto barang).');
    }
    if (m.colorCount < 90) {
      addWarn('Variasi warna sangat sedikit. Pastikan objek benar-benar terlihat.');
    }

    const screenshotLike = m.lightRatio > 0.7 && m.saturation < 0.16;
    const textHeavy = m.edgeDensity > 0.3;
    if (screenshotLike && textHeavy) {
      addWarn('Foto tampak seperti tangkapan layar / gambar dari internet. Gunakan foto asli barang.');
    } else if (textHeavy) {
      addWarn('Foto memiliki banyak garis/teks tajam. Hindari screenshot — gunakan foto asli.');
    } else if (screenshotLike) {
      addWarn('Gambar didominasi latar terang. Pastikan ini foto asli barang, bukan tangkapan layar.');
    }

    if (m.aspect > 3.2 || m.aspect < 0.31) {
      addWarn('Rasio foto tidak biasa (terlalu panjang/sempit). Pastikan seluruh barang terlihat.');
    }
    if (file.size < 25000) {
      addWarn('Kualitas file rendah. Foto asli biasanya berukuran lebih besar.');
    }

    const hasBlock = issues.some(function (i) { return i.level === 'block'; });
    const hasWarn = issues.some(function (i) { return i.level === 'warn'; });
    return {
      verdict: hasBlock ? 'block' : (hasWarn ? 'warn' : 'ok'),
      issues: issues
    };
  }

  async function analyzeFile(file) {
    if (!file) throw new Error('Tidak ada file yang dipilih.');
    const dataUrl = await readFileAsDataUrl(file);
    const img = await loadImage(dataUrl);

    // beri kesempatan UI menggambar status "menganalisis" sebelum kerja berat
    await new Promise(function (r) { requestAnimationFrame(function () { r(); }); });

    const metrics = measure(img);
    const result = evaluate(metrics, file);
    return {
      verdict: result.verdict,
      issues: result.issues,
      quality: quality(metrics),
      metrics: metrics,
      width: metrics.width,
      height: metrics.height,
      dataUrl: dataUrl,
      fileName: file.name || '',
      fileSize: file.size || 0
    };
  }

  global.PhotoGuard = {
    analyzeFile: analyzeFile,
    evaluate: evaluate,
    measure: measure,
    MAX_FILE_BYTES: MAX_FILE_BYTES
  };
})(window);
