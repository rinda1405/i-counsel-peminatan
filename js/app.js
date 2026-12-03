/* ==========================================================================
   i-counsel — Aplikasi Interaktif Dashboard Publik & Ruang Admin BK
   ========================================================================== */

(function () {
  "use strict";

  const LOCAL_STORAGE_KEY = "icounsel_local_override_v2";
  const LOCAL_PIN_KEY = "icounsel_local_pin_v1";

  const state = {
    meta: {},
    students: [],
    adminStudents: null,
    kelasFilter: "ALL",
    polaFilter: "ALL",
    ortuFilter: "ALL",
    pilihanFilter: "ALL", // 'ALL' | 'DONE' | 'IPA' | 'IPS' | 'BELUM'
    bingungFilter: "ALL", // 'ALL' | 'arah' | 'prioritas' | 'kemampuan' | 'mantap'
    onlyCounseling: false,
    searchQuery: "",
    scatterHighlight: "all",
    filteredList: [],
    activeStudentId: null,
    isAdminUnlocked: false,
    adminToken: sessionStorage.getItem("icounsel_admin_token") || "",
    activeView: "public", // 'public' | 'admin'
    serverAvailable: false,
  };

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2800);
  }

  // ==========================================================================
  // SISTEM TOOLTIP SEMENTARA (MUNCUL SAAT HOVER, HILANG SAAT MOUSE MENJAUH)
  // ==========================================================================
  const tooltipEl = document.getElementById("hoverTooltip");
  const tipTitleEl = document.getElementById("tipTitle");
  const tipBodyEl = document.getElementById("tipBody");
  let activeTipTarget = null;

  function positionTooltip(clientX, clientY) {
    const pad = 14;
    const rect = tooltipEl.getBoundingClientRect();
    let left = clientX + pad;
    let top = clientY + pad;
    if (left + rect.width > window.innerWidth - 12) {
      left = clientX - rect.width - pad;
    }
    if (top + rect.height > window.innerHeight - 12) {
      top = clientY - rect.height - pad;
    }
    tooltipEl.style.left = Math.max(8, left) + "px";
    tooltipEl.style.top = Math.max(8, top) + "px";
  }

  function hideTooltip() {
    activeTipTarget = null;
    tooltipEl.classList.remove("visible");
  }

  document.addEventListener("mouseover", (e) => {
    const target = e.target.closest("[data-tip-body], [data-tip-title]");
    if (!target) {
      if (activeTipTarget) hideTooltip();
      return;
    }
    activeTipTarget = target;
    const title = target.getAttribute("data-tip-title") || "";
    const body = target.getAttribute("data-tip-body") || "";
    tipTitleEl.textContent = title;
    tipTitleEl.style.display = title ? "block" : "none";
    tipBodyEl.textContent = body;
    tooltipEl.classList.add("visible");
    positionTooltip(e.clientX, e.clientY);
  });

  document.addEventListener("mousemove", (e) => {
    if (activeTipTarget) {
      positionTooltip(e.clientX, e.clientY);
    }
  });

  document.addEventListener("mouseout", (e) => {
    if (!activeTipTarget) return;
    const related = e.relatedTarget;
    if (!related || !activeTipTarget.contains(related)) {
      hideTooltip();
    }
  });

  window.addEventListener("scroll", hideTooltip, { passive: true });

  // ==========================================================================
  // PEMUATAN DATA (SERVER API + FALLBACK EMBEDDED OFFLINE)
  // ==========================================================================
  async function loadPublicData() {
    try {
      const res = await fetch("/api/public/data", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        state.serverAvailable = true;
        state.meta = data.meta || {};
        state.students = data.students || [];
        renderAll();
        return;
      }
    } catch (_) {
      state.serverAvailable = false;
    }

    const embeddedInit = window.__ICOUNSEL_INITIAL_PUBLIC__;
    const embeddedVer = embeddedInit && embeddedInit.meta ? embeddedInit.meta.data_version : null;
    const savedLocal = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (savedLocal) {
      try {
        const parsed = JSON.parse(savedLocal);
        const localVer = parsed && parsed.meta ? parsed.meta.data_version : null;
        if (!embeddedVer || localVer === embeddedVer) {
          state.meta = parsed.meta || {};
          state.students = parsed.students || [];
          renderAll();
          return;
        }
      } catch (_) {}
    }

    if (embeddedInit) {
      state.meta = embeddedInit.meta || {};
      state.students = JSON.parse(JSON.stringify(embeddedInit.students || []));
    }
    renderAll();
  }

  async function checkExistingAdminSession() { return;
    if (!state.adminToken) return;
    try {
      const res = await fetch("/api/admin/session", {
        headers: { Authorization: "Bearer " + state.adminToken },
      });
      if (res.ok) {
        const j = await res.json();
        if (j.authenticated) {
          state.isAdminUnlocked = true;
          await fetchAdminDataset();
          updateAdminHeaderState();
        } else {
          state.adminToken = "";
          sessionStorage.removeItem("icounsel_admin_token");
        }
      }
    } catch (_) {}
  }

  async function fetchAdminDataset() {
    if (state.serverAvailable && state.adminToken) {
      const res = await fetch("/api/admin/data", {
        headers: { Authorization: "Bearer " + state.adminToken },
      });
      if (res.ok) {
        const d = await res.json();
        state.adminStudents = d.students || [];
        return;
      }
    }
    state.adminStudents = JSON.parse(JSON.stringify(state.students));
  }

  // ==========================================================================
  // PENYARINGAN CAKUPAN KELAS
  // ==========================================================================
  function getScopedStudents() {
    if (state.kelasFilter === "ALL") return state.students;
    return state.students.filter((s) => s.kelas === state.kelasFilter);
  }

  // ==========================================================================
  // RENDER UTAMA DASHBOARD PUBLIK
  // ==========================================================================
  function renderAll() {
    const scopeLabel =
      state.kelasFilter === "ALL" ? "Semua Kelas (X-1, X-2, X-3)" : "Kelas " + state.kelasFilter;
    document.getElementById("activeScopeBadge").textContent = "Cakupan: " + scopeLabel;

    const scoped = getScopedStudents();
    renderSnapshot(scoped);
    renderQuadrantScatter(scoped);
    renderClassDistribution();
    renderDimensionBars(scoped);
    renderParentAlignmentChart(scoped);
    renderBingungPanel(scoped);
    renderStudentMatrix(scoped);
    if (state.isAdminUnlocked) {
      renderAdminQuickList();
    }
  }

  // 1. GAMBARAN CEPAT 3-5 DETIK
  function renderSnapshot(scoped) {
    const filled = scoped.filter((s) => s.has_ampa);
    const ipaCount = filled.filter((s) => s.minat.arah === "IPA").length;
    const ipsCount = filled.filter((s) => s.minat.arah === "IPS").length;
    const seimbangCount = filled.filter((s) => s.minat.arah === "Seimbang").length;
    const totalFilled = Math.max(1, filled.length);

    document.getElementById("ampaFilledCaption").textContent =
      filled.length === scoped.length
        ? `Lengkap · ${scoped.length} dari ${scoped.length} siswi terpetakan AMPA`
        : `${filled.length} dari ${scoped.length} siswi terpetakan AMPA`;

    const minatSegments = [
      {
        key: "IPA",
        label: "Rekomendasi IPA",
        count: ipaCount,
        cls: "seg-ipa",
        swatch: "#F6D110",
        tip: "Mayoritas ketertarikan pada eksplorasi ilmiah, eksperimen sains, dan penalaran kuantitatif.",
      },
      {
        key: "IPS",
        label: "Rekomendasi IPS",
        count: ipsCount,
        cls: "seg-ips",
        swatch: "#81CEEB",
        tip: "Kecenderungan minat kuat pada dinamika sosial, hukum, ekonomi, komunikasi, dan kemasyarakatan.",
      },
      {
        key: "Seimbang",
        label: "Minat Seimbang",
        count: seimbangCount,
        cls: "seg-seimbang",
        swatch: "#9CA3AF",
        tip: "Ketertarikan pada rumpun IPA dan IPS relatif setara; perlu eksplorasi nilai rapor & tujuan kuliah.",
      },
    ];

    const minatBar = document.getElementById("minatSegBar");
    const minatLegend = document.getElementById("minatSegLegend");
    minatBar.innerHTML = minatSegments
      .filter((seg) => seg.count > 0)
      .map((seg) => {
        const flex = (seg.count / totalFilled).toFixed(3);
        return `<div class="seg-piece ${seg.cls}" style="flex:${flex}"
          data-tip-title="${esc(seg.label)} (${seg.count} siswi)"
          data-tip-body="${esc(seg.tip)}"
          data-jump-search="${esc(seg.key)}"></div>`;
      })
      .join("");

    minatLegend.innerHTML = minatSegments
      .map(
        (seg) => `
        <div class="legend-chip" data-tip-title="${esc(seg.label)}" data-tip-body="${esc(seg.tip)}">
          <span class="legend-swatch" style="background:${seg.swatch}"></span>
          <span>${esc(seg.label)} · <strong>${seg.count}</strong></span>
        </div>`
      )
      .join("");

    // Strip 1B: Pilihan Jurusan Siswi
    const pilihanDoneList = scoped.filter((s) => s.pilihan_done);
    const pilihanIpaCount = pilihanDoneList.filter(
      (s) => s.aspirasi && s.aspirasi.pilihan_siswi === "IPA"
    ).length;
    const pilihanIpsCount = pilihanDoneList.filter(
      (s) => s.aspirasi && s.aspirasi.pilihan_siswi === "IPS"
    ).length;
    const pilihanBelumCount = scoped.length - pilihanDoneList.length;
    const totalScopedForPilihan = Math.max(1, scoped.length);

    const pilihanCapEl = document.getElementById("pilihanFilledCaption");
    if (pilihanCapEl) {
      pilihanCapEl.textContent =
        pilihanDoneList.length === scoped.length
          ? `Lengkap · ${scoped.length} dari ${scoped.length} siswi sudah memilih`
          : `${pilihanDoneList.length} dari ${scoped.length} siswi sudah memilih`;
    }

    const pilihanSegments = [
      {
        pilihan: "IPA",
        label: "Pilih IPA",
        count: pilihanIpaCount,
        cls: "seg-ipa",
        swatchStyle: "background:#F6D110;border:1px solid #1A1A1A;",
        tip: "Siswi yang telah memilih peminatan IPA (melalui formulir pilihan jurusan maupun konseling peminatan).",
      },
      {
        pilihan: "IPS",
        label: "Pilih IPS",
        count: pilihanIpsCount,
        cls: "seg-ips",
        swatchStyle: "background:#81CEEB;border:1px solid #1A1A1A;",
        tip: "Siswi yang telah memilih peminatan IPS (melalui formulir pilihan jurusan maupun konseling peminatan).",
      },
      {
        pilihan: "BELUM",
        label: "Belum Memilih",
        count: pilihanBelumCount,
        cls: "seg-incomplete",
        swatchStyle: "background:#FFFFFF;border:1px dashed #9CA3AF;",
        tip: "Siswi yang belum mengisi pilihan jurusan peminatan.",
      },
    ];

    const pilihanBar = document.getElementById("pilihanSegBar");
    const pilihanLegend = document.getElementById("pilihanSegLegend");
    if (pilihanBar && pilihanLegend) {
      pilihanBar.innerHTML = pilihanSegments
        .filter((seg) => seg.count > 0)
        .map((seg) => {
          const flex = (seg.count / totalScopedForPilihan).toFixed(3);
          return `<div class="seg-piece ${seg.cls}" style="flex:${flex}"
            data-filter-pilihan="${seg.pilihan}"
            data-tip-title="${esc(seg.label)} (${seg.count} siswi)"
            data-tip-body="${esc(seg.tip)} Klik untuk menyaring di Student Matrix."></div>`;
        })
        .join("");

      pilihanLegend.innerHTML = pilihanSegments
        .map(
          (seg) => `
          <div class="legend-chip" data-filter-pilihan="${seg.pilihan}"
            data-tip-title="${esc(seg.label)}"
            data-tip-body="${esc(seg.tip)} Klik untuk menampilkan daftar siswinya.">
            <span class="legend-swatch" style="${seg.swatchStyle}"></span>
            <span>${esc(seg.label)} · <strong>${seg.count}</strong></span>
          </div>`
        )
        .join("");
    }

    // Strip 2: Keselarasan 3 Sumber Data BK
    const selarasCount = scoped.filter((s) => s.pola === "selaras").length;
    const mismatchCount = scoped.filter((s) => s.pola === "ketidaksesuaian").length;
    const eksplorCount = scoped.filter((s) => s.pola === "eksplorasi").length;
    const belumCount = scoped.filter((s) => s.pola === "belum_lengkap").length;
    const totalScoped = Math.max(1, scoped.length);

    const polaSegments = [
      {
        pola: "selaras",
        label: "Selaras",
        count: selarasCount,
        cls: "seg-selaras",
        swatchStyle: "background:#DCEAF0;border:1px solid #1A1A1A;",
        tip: "Minat AMPA, kesiapan belajar, dan pilihan siswi saling mendukung pada rumpun yang sama.",
      },
      {
        pola: "eksplorasi",
        label: "Ragu / Eksplorasi",
        count: eksplorCount,
        cls: "seg-eksplorasi",
        swatchStyle: "background:#9CA3AF;border:1px solid #1A1A1A;",
        tip: "AMPA seimbang atau siswi sudah memilih namun masih bimbang terkait arah IPA/IPS.",
      },
      {
        pola: "ketidaksesuaian",
        label: "Ketidaksesuaian / Prioritas",
        count: mismatchCount,
        cls: "seg-mismatch",
        swatchStyle: "background:#1A1A1A;border:1px solid #1A1A1A;",
        tip: "Pilihan siswi berbeda dari AMPA, bertentangan dengan harapan orang tua, kesiapan perlu dukungan, atau prioritas konseling.",
      },
      {
        pola: "belum_lengkap",
        label: "Belum Memilih",
        count: belumCount,
        cls: "seg-incomplete",
        swatchStyle: "background:#FFFFFF;border:1px dashed #9CA3AF;",
        tip: "Siswi belum menetapkan pilihan jurusan peminatan.",
      },
    ];

    const polaBar = document.getElementById("polaSegBar");
    const polaLegend = document.getElementById("polaSegLegend");
    polaBar.innerHTML = polaSegments
      .filter((seg) => seg.count > 0)
      .map((seg) => {
        const flex = (seg.count / totalScoped).toFixed(3);
        return `<div class="seg-piece ${seg.cls}" style="flex:${flex}"
          data-filter-pola="${seg.pola}"
          data-tip-title="${esc(seg.label)} (${seg.count} siswi)"
          data-tip-body="${esc(seg.tip)} Klik untuk menyaring di Student Matrix."></div>`;
      })
      .join("");

    polaLegend.innerHTML = polaSegments
      .map(
        (seg) => `
        <div class="legend-chip" data-filter-pola="${seg.pola}"
          data-tip-title="${esc(seg.label)}"
          data-tip-body="${esc(seg.tip)} Klik untuk menampilkan daftar siswinya.">
          <span class="legend-swatch" style="${seg.swatchStyle}"></span>
          <span>${esc(seg.label)} · <strong>${seg.count}</strong></span>
        </div>`
      )
      .join("");

    // 3 Kartu Insight Pola Kunci untuk Diskusi Guru & BK
    const konsCount = scoped.filter((s) => s.counseling_done).length;
    const pilihanCount = pilihanDoneList.length;
    const prioCount = scoped.filter(
      (s) => s.aspirasi && s.aspirasi.masih_bingung && s.aspirasi.masih_bingung.prioritas
    ).length;
    const bingungArahCount = scoped.filter(
      (s) => s.aspirasi && s.aspirasi.masih_bingung && s.aspirasi.masih_bingung.status === "arah"
    ).length;

    const trioEl = document.getElementById("insightTrio");
    trioEl.innerHTML = `
      <article class="insight-card tone-warn" data-filter-pola="ketidaksesuaian"
        data-tip-title="Prioritas Diskusi Dewan Guru & BK"
        data-tip-body="Klik kartu ini untuk langsung meninjau siswi dengan perbedaan pilihan vs AMPA, prioritas konseling, atau perbedaan harapan orang tua.">
        <div>
          <div class="insight-top">
            <span class="insight-tag">Pola Ketidaksesuaian</span>
          </div>
          <h4 class="insight-headline">${mismatchCount} Siswi Perlu Penyelarasan (${prioCount} Prioritas ★)</h4>
          <p class="insight-body">
            Mencakup siswi yang pilihannya berbeda dari rekomendasi AMPA, bertentangan dengan harapan orang tua, kesiapan belajar perlu dukungan, atau prioritas konseling.
          </p>
        </div>
        <span class="insight-action">Tinjau daftar siswi →</span>
      </article>

      <article class="insight-card tone-explore" data-filter-bingung="arah"
        data-tip-title="Sudah Memilih, Masih Bingung Arah"
        data-tip-body="Klik untuk meninjau siswi yang telah mengisi pilihan jurusan namun masih mencatat kebimbangan arah IPA/IPS.">
        <div>
          <div class="insight-top">
            <span class="insight-tag">Kebimbangan Peminatan</span>
          </div>
          <h4 class="insight-headline">${bingungArahCount} Siswi Masih Bingung Arah IPA/IPS</h4>
          <p class="insight-body">
            Telah memilih jurusan tetapi masih ragu menentukan arah rumpun studi; telaah bersama catatan konseling BK dan nilai rapor mata pelajaran akan membantu pemantapan.
          </p>
        </div>
        <span class="insight-action">Lihat siswi masih bingung →</span>
      </article>

      <article class="insight-card tone-align" data-filter-pola="selaras"
        data-tip-title="Kelompok Profil Selaras"
        data-tip-body="Klik untuk melihat siswi yang minat AMPA, kesiapan belajar, dan pilihan siswinya sudah konsisten.">
        <div>
          <div class="insight-top">
            <span class="insight-tag">Konsistensi Tiga Sumber</span>
          </div>
          <h4 class="insight-headline">${selarasCount} Siswi Sudah Selaras (${pilihanCount} Pilihan · ${konsCount} BK)</h4>
          <p class="insight-body">
            Minat terukur AMPA, kesiapan belajar, serta pilihan siswi dan dukungan orang tua sudah searah; konfirmasi capaian akademik dilakukan melalui nilai rapor.
          </p>
        </div>
        <span class="insight-action">Lihat siswi selaras →</span>
      </article>
    `;
  }

  // 2. PETA KUADRAN INTERAKTIF (SVG SCATTER PLOT)
  function renderQuadrantScatter(scoped) {
    const svg = document.getElementById("quadrantSvg");
    const W = 680;
    const H = 310;
    const padL = 74;
    const padR = 28;
    const padT = 38;
    const padB = 38;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    // X: selisih (-2.1 .. +2.1), Y: kesiapan rata (2.4 .. 5.05) — ambang Tinggi >= 4.00, Sedang >= 3.00
    const xOf = (sel) => {
      const clamped = Math.max(-2.1, Math.min(2.1, sel));
      return padL + ((clamped + 2.1) / 4.2) * plotW;
    };
    const yOf = (kes) => {
      const clamped = Math.max(2.4, Math.min(5.05, kes));
      return padT + 8 + (1 - (clamped - 2.4) / 2.65) * (plotH - 12);
    };

    const xZeroL = xOf(-0.25);
    const xZeroR = xOf(0.25);
    const xCenter = xOf(0);
    const yHigh = yOf(4.0);
    const yMid = yOf(3.0);

    let markup = `
      <rect x="${xZeroL.toFixed(1)}" y="${padT}" width="${(xZeroR - xZeroL).toFixed(1)}" height="${plotH}"
        fill="#E5E7EB" opacity="0.7"
        data-tip-title="Zona Minat Seimbang"
        data-tip-body="Siswi di area tengah memiliki ketertarikan yang hampir setara antara bidang IPA dan IPS (selisih < 0,25)." />

      <line x1="${padL}" y1="${yHigh.toFixed(1)}" x2="${W - padR}" y2="${yHigh.toFixed(1)}" stroke="#CBD9DC" stroke-dasharray="3 3" />
      <line x1="${padL}" y1="${yMid.toFixed(1)}" x2="${W - padR}" y2="${yMid.toFixed(1)}" stroke="#9CA3AF" stroke-dasharray="3 3" />
      <line x1="${xCenter.toFixed(1)}" y1="${padT}" x2="${xCenter.toFixed(1)}" y2="${H - padB}" stroke="#6B7280" stroke-width="1" stroke-dasharray="2 3" />

      <text x="${padL + 4}" y="22" font-size="10.5" font-weight="600" letter-spacing="0.5" fill="#1A1A1A">← CENDERUNG IPS</text>
      <text x="${xCenter.toFixed(1)}" y="22" text-anchor="middle" font-size="10" font-weight="500" fill="#6B7280">SEIMBANG</text>
      <text x="${W - padR - 4}" y="22" text-anchor="end" font-size="10.5" font-weight="600" letter-spacing="0.5" fill="#1A1A1A">CENDERUNG IPA →</text>

      <text x="${padL - 10}" y="${(padT + 20).toFixed(1)}" text-anchor="end" font-size="10" font-weight="500" fill="#1A1A1A">Tinggi</text>
      <text x="${padL - 10}" y="${((yHigh + yMid) / 2 + 4).toFixed(1)}" text-anchor="end" font-size="10" font-weight="400" fill="#666666">Sedang</text>
      <text x="${padL - 10}" y="${(H - padB - 4).toFixed(1)}" text-anchor="end" font-size="10" font-weight="500" fill="#1A1A1A">Dukungan</text>

      <text x="${W / 2}" y="${H - 8}" text-anchor="middle" font-size="10.5" font-weight="300" fill="#666666">Sumbu Mendatar: Keseimbangan Minat IPS (Biru) ↔ IPA (Kuning) · Sumbu Tegak: Kesiapan Belajar</text>
    `;

    const validStudents = scoped.filter(
      (s) => s.has_ampa && s.minat.selisih != null && s.kesiapan.rata != null
    );

    validStudents.forEach((s, idx) => {
      const hash = ((idx * 37) % 11) - 5;
      const cx = xOf(s.minat.selisih) + hash * 1.1;
      const cy = yOf(s.kesiapan.rata) + (((idx * 19) % 7) - 3) * 1.1;

      let fill = "#9CA3AF";
      let dotStroke = "#4B5563";
      if (s.aspirasi.arah === "IPA") {
        fill = "#F6D110";
        dotStroke = "#1A1A1A";
      } else if (s.aspirasi.arah === "IPS") {
        fill = "#81CEEB";
        dotStroke = "#1A1A1A";
      }

      const isMismatch = s.pola === "ketidaksesuaian";
      const isBingung = Boolean(
        s.aspirasi && s.aspirasi.masih_bingung && s.aspirasi.masih_bingung.status
      );
      let dimmed = false;
      if (state.scatterHighlight === "ketidaksesuaian" && !isMismatch) dimmed = true;
      if (state.scatterHighlight === "bingung" && !isBingung) dimmed = true;
      if (state.scatterHighlight === "pilihan" && !s.pilihan_done) dimmed = true;
      if (state.scatterHighlight === "counseling" && !s.counseling_done) dimmed = true;

      const opacity = dimmed ? "0.16" : "0.96";
      const radius = isMismatch ? 5.6 : 5.2;

      const careerText =
        s.aspirasi.bidang_studi && s.aspirasi.bidang_studi.length
          ? s.aspirasi.bidang_studi.join(", ")
          : "eksplorasi bidang studi";

      const pilihanNote = s.pilihan_done
        ? ` · Pilihan Siswi: ${s.aspirasi.pilihan_siswi}`
        : " · Belum mengisi pilihan";
      const bingungNote =
        s.aspirasi.masih_bingung && s.aspirasi.masih_bingung.label
          ? ` · ${s.aspirasi.masih_bingung.label}`
          : "";
      const tipSummary = `Minat AMPA: ${s.minat.arah} · Kesiapan: ${s.kesiapan.level}${pilihanNote}${bingungNote} (${careerText}).`;

      if (isMismatch && !dimmed) {
        markup += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${radius + 3.6}"
          fill="none" stroke="#1A1A1A" stroke-width="2.2" opacity="0.96" pointer-events="none" />`;
      }

      markup += `<circle class="student-dot"
        cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${radius}"
        fill="${fill}" stroke="${dotStroke}" stroke-width="1.2" opacity="${opacity}"
        data-student-id="${esc(s.id)}"
        data-tip-title="${esc(s.nama)} (${esc(s.kelas)})"
        data-tip-body="${esc(tipSummary)}" />`;
    });

    svg.innerHTML = markup;
  }

  // 3. DISTRIBUSI PER KELAS & PROFIL DIMENSI
  function renderClassDistribution() {
    const classes = ["X-1", "X-2", "X-3"];
    const container = document.getElementById("classDistContainer");
    container.innerHTML = classes
      .map((kls) => {
        const list = state.students.filter((s) => s.kelas === kls);
        const total = Math.max(1, list.length);
        const cIpa = list.filter((s) => s.minat.arah === "IPA").length;
        const cIps = list.filter((s) => s.minat.arah === "IPS").length;
        const cSeimbang = list.filter((s) => s.minat.arah === "Seimbang").length;
        const cBelum = list.filter((s) => s.minat.arah === "Belum Isi").length;

        const parts = [
          {
            c: cIpa,
            cls: "seg-ipa",
            t: `${kls} · Rekomendasi IPA`,
            b: `${cIpa} siswi menunjukkan kecenderungan minat ilmiah & kuantitatif pada kelas ${kls}.`,
          },
          {
            c: cIps,
            cls: "seg-ips",
            t: `${kls} · Rekomendasi IPS`,
            b: `${cIps} siswi menunjukkan kecenderungan minat sosial & kemasyarakatan pada kelas ${kls}.`,
          },
          {
            c: cSeimbang,
            cls: "seg-seimbang",
            t: `${kls} · Minat Seimbang`,
            b: `${cSeimbang} siswi memiliki profil minat berimbang antara IPA dan IPS.`,
          },
          {
            c: cBelum,
            cls: "seg-incomplete",
            t: `${kls} · Belum Lengkap AMPA`,
            b: `${cBelum} siswi di kelas ${kls} belum melengkapi kuesioner AMPA.`,
          },
        ];

        const barsHtml = parts
          .filter((p) => p.c > 0)
          .map(
            (p) => `<div class="seg-piece ${p.cls}" style="flex:${(p.c / total).toFixed(3)}"
              data-select-kelas="${kls}"
              data-tip-title="${esc(p.t)}"
              data-tip-body="${esc(p.b)}"></div>`
          )
          .join("");

        return `
          <div class="class-dist-row">
            <span class="class-dist-label">${kls}</span>
            <div class="class-mini-bar">${barsHtml}</div>
          </div>`;
      })
      .join("");
  }

  function avgOf(arr) {
    const valid = arr.filter((v) => typeof v === "number" && !isNaN(v));
    if (!valid.length) return 0;
    return valid.reduce((a, b) => a + b, 0) / valid.length;
  }

  function qualLabel(val) {
    if (val >= 4.15) return "Sangat Kuat";
    if (val >= 3.65) return "Kuat";
    if (val >= 3.15) return "Moderat";
    return "Berkembang";
  }

  function renderDimensionBars(scoped) {
    const filled = scoped.filter((s) => s.has_ampa && s.minat.m1_ilmiah != null);
    const minatDims = [
      {
        name: "Eksplorasi Ilmiah",
        val: avgOf(filled.map((s) => s.minat.m1_ilmiah)),
        color: "var(--ipa)",
        desc: "Ketertarikan memahami fenomena alam, biologi, reaksi materi, dan eksperimen.",
      },
      {
        name: "Kuantitatif & Logika",
        val: avgOf(filled.map((s) => s.minat.m2_kuantitatif)),
        color: "var(--ipa-mid)",
        desc: "Minat terhadap pemecahan persoalan numerik, rumus, dan penalaran sistematis.",
      },
      {
        name: "Interaksi Sosial",
        val: avgOf(filled.map((s) => s.minat.m3_sosial)),
        color: "var(--ips)",
        desc: "Ketertarikan mempelajari perilaku manusia, komunikasi, ekonomi, dan dinamika kelompok.",
      },
      {
        name: "Sejarah & Masyarakat",
        val: avgOf(filled.map((s) => s.minat.m4_masyarakat)),
        color: "var(--ips-mid)",
        desc: "Minat menelaah peristiwa masyarakat, kebijakan publik, hukum, dan konteks kewilayahan.",
      },
    ];

    const kesiapanDims = [
      {
        name: "Kemandirian",
        val: avgOf(filled.map((s) => s.kesiapan.k4_kemandirian)),
        color: "#525C65",
        desc: "Inisiatif belajar mandiri tanpa harus selalu menunggu instruksi eksternal.",
      },
      {
        name: "Ketekunan",
        val: avgOf(filled.map((s) => s.kesiapan.k3_ketekunan)),
        color: "#525C65",
        desc: "Daya tahan dalam menyelesaikan tugas atau materi yang menantang.",
      },
      {
        name: "Strategi Belajar",
        val: avgOf(filled.map((s) => s.kesiapan.k2_strategi)),
        color: "#525C65",
        desc: "Kemampuan memilih cara mencatat, merangkum, dan mengevaluasi pemahaman materi.",
      },
      {
        name: "Manajemen Waktu",
        val: avgOf(filled.map((s) => s.kesiapan.k1_waktu)),
        color: "#525C65",
        desc: "Kedisiplinan membagi waktu belajar di tengah padatnya aktivitas sekolah/asrama.",
      },
    ];

    const renderGroup = (dims) =>
      dims
        .map((d) => {
          const pct = Math.min(100, Math.max(12, (d.val / 5) * 100)).toFixed(1);
          const q = d.val ? qualLabel(d.val) : "—";
          return `
          <div class="dim-row"
            data-tip-title="Dimensi ${esc(d.name)} (${q})"
            data-tip-body="${esc(d.desc)}">
            <span class="dim-name">${esc(d.name)}</span>
            <div class="dim-track"><div class="dim-fill" style="width:${pct}%;background:${d.color};"></div></div>
            <span class="dim-qual">${q}</span>
          </div>`;
        })
        .join("");

    document.getElementById("minatDimBars").innerHTML = renderGroup(minatDims);
    document.getElementById("kesiapanDimBars").innerHTML = renderGroup(kesiapanDims);
  }

  // 3B. GRAFIK KESELARASAN HARAPAN ORANG TUA & PILIHAN SISWI
  function renderParentAlignmentChart(scoped) {
    const cMismatch = scoped.filter(
      (s) => s.aspirasi.konteks_ortu === "Perlu Penyelarasan Ortu"
    );
    const cPressure = scoped.filter(
      (s) => s.aspirasi.konteks_ortu === "Tekanan Keluarga"
    );
    const cSupport = scoped.filter(
      (s) => s.aspirasi.konteks_ortu === "Ortu Mendukung"
    );
    const cFree = scoped.filter(
      (s) => s.aspirasi.konteks_ortu === "Ortu Membebaskan"
    );
    const cUnmapped = scoped.filter(
      (s) => !s.aspirasi.konteks_ortu || s.aspirasi.konteks_ortu === "Belum Tercatat"
    );

    const mappedTotal = cMismatch.length + cPressure.length + cSupport.length + cFree.length;

    const capEl = document.getElementById("parentMappedCaption");
    if (capEl) {
      capEl.textContent = `${mappedTotal} siswi tercatat konteks orang tua`;
    }

    const rows = [
      {
        key: "Perlu Penyelarasan Ortu",
        label: "Bertentangan dgn Ortu",
        count: cMismatch.length,
        color: "#1A1A1A",
        swatchStyle: "background:#1A1A1A;border:1px solid #1A1A1A;",
        fillCls: "",
        baseMax: Math.max(1, mappedTotal),
        tip: "Pilihan jurusan siswi tercatat bertentangan dengan harapan orang tua sehingga memerlukan jembatan komunikasi kolaboratif. Klik untuk menyaring di Student Matrix.",
      },
      {
        key: "Tekanan Keluarga",
        label: "Tekanan Keluarga",
        count: cPressure.length,
        color: "#F6D110",
        swatchStyle: "background:#F6D110;border:1px solid #1A1A1A;",
        fillCls: "fill-bordered",
        baseMax: Math.max(1, mappedTotal),
        tip: "Pilihan searah dengan harapan orang tua, namun siswi merasa tertekan atau belum nyaman sepenuhnya. Klik untuk menyaring di Student Matrix.",
      },
      {
        key: "Ortu Mendukung",
        label: "Ortu Mendukung Searah",
        count: cSupport.length,
        color: "#DCEAF0",
        swatchStyle: "background:#DCEAF0;border:1px solid #1A1A1A;",
        fillCls: "fill-bordered",
        baseMax: Math.max(1, mappedTotal),
        tip: "Harapan orang tua dan pilihan siswi sudah sejalan sehingga memperkuat motivasi belajar. Klik untuk menyaring di Student Matrix.",
      },
      {
        key: "Ortu Membebaskan",
        label: "Ortu Membebaskan Pilihan",
        count: cFree.length,
        color: "#DCEAF0",
        swatchStyle: "background:#DCEAF0;border:1px solid #1A1A1A;",
        fillCls: "fill-bordered",
        baseMax: Math.max(1, mappedTotal),
        tip: "Orang tua menyerahkan keputusan pada minat dan kenyamanan belajar siswi. Klik untuk menyaring di Student Matrix.",
      },
      {
        key: "Belum Tercatat",
        label: "Belum Tercatat",
        count: cUnmapped.length,
        color: "#FFFFFF",
        swatchStyle: "background:#FFFFFF;border:1px dashed #9CA3AF;",
        fillCls: "fill-dashed",
        baseMax: Math.max(1, scoped.length),
        tip: "Konteks dukungan orang tua belum tertulis pada formulir maupun konseling awal.",
      },
    ];

    const barsEl = document.getElementById("parentChartBars");
    if (barsEl) {
      barsEl.innerHTML = rows
        .map((r) => {
          const pct =
            r.count > 0 ? Math.min(100, Math.max(10, (r.count / r.baseMax) * 100)).toFixed(1) : 0;
          return `
            <div class="parent-bar-row" data-filter-ortu="${esc(r.key)}"
              data-tip-title="${esc(r.label)} (${r.count} siswi)"
              data-tip-body="${esc(r.tip)}">
              <span class="parent-bar-label">
                <span class="legend-swatch" style="${r.swatchStyle}border-radius:50%;"></span>
                <span>${esc(r.label)}</span>
              </span>
              <div class="parent-bar-track">
                <div class="parent-bar-fill ${r.fillCls}" style="width:${pct}%;background:${r.color};"></div>
              </div>
              <span class="parent-bar-count">${r.count}</span>
            </div>`;
        })
        .join("");
    }

    const summaryEl = document.getElementById("parentMismatchSummaryText");
    const chipsEl = document.getElementById("parentMismatchChips");
    if (summaryEl && chipsEl) {
      if (cMismatch.length === 0 && cPressure.length === 0) {
        summaryEl.textContent =
          "Pada cakupan kelas ini belum tercatat pilihan siswi yang bertentangan atau tertekan harapan orang tua.";
        chipsEl.innerHTML = "";
      } else {
        const parts = [];
        if (cMismatch.length) {
          parts.push(`${cMismatch.length} siswi bertentangan arah dengan harapan orang tua`);
        }
        if (cPressure.length) {
          parts.push(`${cPressure.length} siswi searah namun merasa tekanan keluarga`);
        }
        summaryEl.textContent = `Terdapat ${parts.join(" serta ")} sehingga memerlukan dialog bersama BK, siswi, dan orang tua:`;
        const renderChip = (s, tagNote = "") => {
          const shortTip = `${tagNote ? tagNote + " · " : ""}Minat AMPA: ${s.minat.arah} · Pilihan Siswi: ${s.aspirasi.pilihan_siswi || s.aspirasi.arah}. ${(s.ringkasan_konseling && s.ringkasan_konseling.fokus_diskusi) || ""}`;
          return `
              <button type="button" class="parent-stu-chip"
                data-open-student="${esc(s.id)}"
                data-tip-title="${esc(s.nama)} (${esc(s.kelas)})"
                data-tip-body="${esc(shortTip)}">
                <span>${esc(s.nama)}</span>
                <span style="color:#6B7280;font-weight:600;">${esc(s.kelas)}${tagNote ? " · " + esc(tagNote) : ""}</span>
              </button>`;
        };
        chipsEl.innerHTML =
          cMismatch.map((s) => renderChip(s)).join("") +
          cPressure.map((s) => renderChip(s, "Tekanan")).join("");
      }
    }
  }

  // 3C. PANEL PEMETAAN SISWI SUDAH MEMILIH TETAPI MASIH BINGUNG (Catatan BK)
  function renderBingungPanel(scoped) {
    const barsEl = document.getElementById("bingungChartBars");
    const capEl = document.getElementById("bingungTotalCaption");
    const summaryEl = document.getElementById("bingungPrioritySummaryText");
    const chipsEl = document.getElementById("bingungPriorityChips");
    if (!barsEl) return;

    const chosen = scoped.filter((s) => s.pilihan_done);
    const cPrio = scoped.filter(
      (s) => s.aspirasi && s.aspirasi.masih_bingung && s.aspirasi.masih_bingung.prioritas
    );
    const cArahAll = scoped.filter(
      (s) => s.aspirasi && s.aspirasi.masih_bingung && s.aspirasi.masih_bingung.status === "arah"
    );
    const cKemampuan = scoped.filter(
      (s) => s.aspirasi && s.aspirasi.masih_bingung && s.aspirasi.masih_bingung.status === "kemampuan"
    );
    const cMantap = chosen.filter(
      (s) => !s.aspirasi.masih_bingung || !s.aspirasi.masih_bingung.status
    );

    if (capEl) {
      capEl.textContent = `${cArahAll.length} bingung arah · ${cKemampuan.length} ragu kemampuan`;
    }

    const baseMax = Math.max(1, chosen.length);
    const rows = [
      {
        key: "prioritas",
        label: "★ Prioritas Konseling",
        count: cPrio.length,
        color: "#1A1A1A",
        swatchStyle: "background:#1A1A1A;border:1px solid #1A1A1A;",
        fillCls: "",
        tip: "Siswi dengan beberapa tanda keraguan sekaligus (bingung arah, pilihan berbeda dari AMPA, atau bertentangan dengan orang tua). Klik untuk menyaring.",
      },
      {
        key: "arah",
        label: "Masih Bingung Arah IPA/IPS",
        count: cArahAll.length,
        color: "#9CA3AF",
        swatchStyle: "background:#9CA3AF;border:1px solid #1A1A1A;",
        fillCls: "fill-bordered",
        tip: "Total siswi yang sudah memilih jurusan namun masih bimbang antara IPA dan IPS (termasuk prioritas konseling). Klik untuk menyaring.",
      },
      {
        key: "kemampuan",
        label: "Ragu Kemampuan Diri",
        count: cKemampuan.length,
        color: "#F6D110",
        swatchStyle: "background:#F6D110;border:1px solid #1A1A1A;",
        fillCls: "fill-bordered",
        tip: "Arah pilihan IPA/IPS sudah yakin, namun siswi ragu pada kesanggupan belajar (mis. kimia/hitungan) — cocok diberi pendampingan strategi belajar. Klik untuk menyaring.",
      },
      {
        key: "mantap",
        label: "Pilihan Sudah Mantap",
        count: cMantap.length,
        color: "#DCEAF0",
        swatchStyle: "background:#DCEAF0;border:1px solid #1A1A1A;",
        fillCls: "fill-bordered",
        tip: "Siswi yang telah memilih jurusan tanpa catatan kebimbangan arah maupun keraguan kemampuan diri.",
      },
    ];

    barsEl.innerHTML = rows
      .map((r) => {
        const pct = r.count > 0 ? Math.min(100, Math.max(8, (r.count / baseMax) * 100)).toFixed(1) : 0;
        return `
          <div class="parent-bar-row" data-filter-bingung="${esc(r.key)}"
            data-tip-title="${esc(r.label)} (${r.count} siswi)"
            data-tip-body="${esc(r.tip)}">
            <span class="parent-bar-label">
              <span class="legend-swatch" style="${r.swatchStyle}border-radius:50%;"></span>
              <span>${esc(r.label)}</span>
            </span>
            <div class="parent-bar-track">
              <div class="parent-bar-fill ${r.fillCls}" style="width:${pct}%;background:${r.color};"></div>
            </div>
            <span class="parent-bar-count">${r.count}</span>
          </div>`;
      })
      .join("");

    if (summaryEl && chipsEl) {
      if (cPrio.length === 0) {
        summaryEl.textContent =
          "Pada cakupan kelas ini tidak terdapat siswi berstatus prioritas konseling peminatan.";
        chipsEl.innerHTML = "";
      } else {
        summaryEl.textContent = `Terdapat ${cPrio.length} siswi prioritas konseling peminatan yang memiliki beberapa indikator sekaligus (kebimbangan arah, perbedaan pilihan dengan AMPA, atau harapan orang tua):`;
        chipsEl.innerHTML = cPrio
          .map((s) => {
            const shortTip = `Pilihan Siswi: ${s.aspirasi.pilihan_siswi} · AMPA: ${s.minat.arah}. ${(s.ringkasan_konseling && s.ringkasan_konseling.fokus_diskusi) || ""}`;
            return `
              <button type="button" class="parent-stu-chip"
                data-open-student="${esc(s.id)}"
                data-tip-title="★ ${esc(s.nama)} (${esc(s.kelas)})"
                data-tip-body="${esc(shortTip)}">
                <span>★ ${esc(s.nama)}</span>
                <span style="color:#6B7280;font-weight:600;">${esc(s.kelas)}</span>
              </button>`;
          })
          .join("");
      }
    }
  }

  // ==========================================================================
  // 4. STUDENT MATRIX (PERBANDINGAN 3 SUMBER DATA SECARA VISUAL)
  // ==========================================================================
  function renderGaugeDots(level, kind) {
    if (!level || level === "Belum Isi" || level === "Data Terpisah") {
      const lbl = level === "Data Terpisah" ? "Data Terpisah" : "Belum Isi";
      return `<span class="dir-pill dir-empty">${esc(lbl)}</span>`;
    }
    let count = 2;
    let dotCls = "on-mid";
    if (level === "Tinggi") {
      count = 3;
      dotCls = "on-strong";
    } else if (level === "Perlu Dukungan") {
      count = 1;
      dotCls = "on-warn";
    }
    const labelShort = level === "Perlu Dukungan" ? "Dukungan" : level;
    const dots = [1, 2, 3]
      .map((i) => `<span class="gauge-dot ${i <= count ? dotCls : ""}"></span>`)
      .join("");
    return `
      <span class="level-gauge" data-kind="${kind}">
        <span class="gauge-dots">${dots}</span>
        <span class="gauge-text">${esc(labelShort)}</span>
      </span>`;
  }

  function dirPillHtml(arah) {
    if (arah === "IPA") return `<span class="dir-pill dir-ipa">IPA</span>`;
    if (arah === "IPS") return `<span class="dir-pill dir-ips">IPS</span>`;
    if (arah === "Seimbang" || arah === "Lintas / Ragu") {
      return `<span class="dir-pill dir-seimbang">${esc(arah === "Lintas / Ragu" ? "Lintas / Ragu" : "Seimbang")}</span>`;
    }
    return `<span class="dir-pill dir-empty">Belum Memilih</span>`;
  }

  function patternBadgeHtml(pola) {
    const map = {
      selaras: { text: "Selaras", cls: "pat-selaras" },
      ketidaksesuaian: { text: "Ketidaksesuaian", cls: "pat-ketidaksesuaian" },
      eksplorasi: { text: "Perlu Eksplorasi", cls: "pat-eksplorasi" },
      belum_lengkap: { text: "Belum Memilih", cls: "pat-belum_lengkap" },
    };
    const m = map[pola] || map.belum_lengkap;
    return `<span class="pattern-badge ${m.cls}">${m.text}</span>`;
  }

  function renderStudentMatrix(scoped) {
    const q = state.searchQuery.trim().toLowerCase();
    const list = scoped.filter((s) => {
      if (state.polaFilter !== "ALL" && s.pola !== state.polaFilter) return false;
      if (state.ortuFilter !== "ALL") {
        const ctx = (s.aspirasi && s.aspirasi.konteks_ortu) || "Belum Tercatat";
        if (ctx !== state.ortuFilter) return false;
      }
      if (state.pilihanFilter === "DONE" && !s.pilihan_done) return false;
      if (state.pilihanFilter === "BELUM" && s.pilihan_done) return false;
      if (
        (state.pilihanFilter === "IPA" || state.pilihanFilter === "IPS") &&
        (!s.pilihan_done || s.aspirasi.pilihan_siswi !== state.pilihanFilter)
      ) {
        return false;
      }
      if (state.bingungFilter !== "ALL") {
        const mb = (s.aspirasi && s.aspirasi.masih_bingung) || {};
        if (state.bingungFilter === "prioritas" && !mb.prioritas) return false;
        if (state.bingungFilter === "arah" && mb.status !== "arah") return false;
        if (state.bingungFilter === "kemampuan" && mb.status !== "kemampuan") return false;
        if (state.bingungFilter === "mantap" && (!s.pilihan_done || Boolean(mb.status))) return false;
      }
      if (state.onlyCounseling && !s.counseling_done) return false;
      if (q) {
        const mbLabel =
          (s.aspirasi && s.aspirasi.masih_bingung && s.aspirasi.masih_bingung.label) || "";
        const hay = [
          s.nama,
          s.kelas,
          s.minat.arah,
          s.aspirasi.arah,
          s.aspirasi.pilihan_siswi || "",
          s.aspirasi.alasan_pilihan || "",
          mbLabel,
          ...(s.aspirasi.bidang_studi || []),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    state.filteredList = list;
    document.getElementById("matrixCountLabel").textContent =
      `Menampilkan ${list.length} dari ${scoped.length} siswi`;

    const container = document.getElementById("matrixList");
    if (!list.length) {
      container.innerHTML = `
        <div class="card" style="text-align:center;color:var(--ink-secondary);padding:2rem;">
          Tidak ada siswi yang sesuai dengan saringan saat ini. Silakan ubah filter atau kata kunci pencarian.
        </div>`;
      return;
    }

    container.innerHTML = list
      .map((s) => {
        const minatTip = s.has_ampa
          ? `Rekomendasi minat AMPA: ${s.minat.arah} (${s.minat.kekuatan.toLowerCase()}).`
          : "Instrumen minat AMPA belum diisi oleh siswi.";

        const kesTip =
          s.kesiapan.level === "Data Terpisah"
            ? "Rincian skor kesiapan AMPA tersimpan terpisah dari database utama."
            : s.kesiapan.level !== "Belum Isi"
            ? `Kesiapan belajar (waktu, strategi, ketekunan, kemandirian) pada kategori ${s.kesiapan.level.toLowerCase()}.`
            : "Indikator kesiapan belajar belum tersedia.";

        const bidangStr =
          s.aspirasi.bidang_studi && s.aspirasi.bidang_studi.length
            ? s.aspirasi.bidang_studi.join(", ")
            : "belum spesifik";

        const mb = (s.aspirasi && s.aspirasi.masih_bingung) || {};
        const aspTip =
          s.pilihan_done && s.counseling_done
            ? `Pilihan Siswi: ${s.aspirasi.pilihan_siswi} (${s.aspirasi.alasan_pilihan || "tercatat"}) & memiliki Catatan BK (${bidangStr}).`
            : s.pilihan_done
            ? `Pilihan Siswi: ${s.aspirasi.pilihan_siswi}${s.aspirasi.alasan_pilihan ? " — " + s.aspirasi.alasan_pilihan : ""} (${bidangStr}).`
            : s.counseling_done
            ? `Telah mengikuti sesi konseling BK namun belum mengisi pilihan jurusan final (${bidangStr}).`
            : `Belum mengisi pilihan jurusan (aspirasi awal: ${s.aspirasi.arah}; ${bidangStr}).`;

        const patTip =
          (s.ringkasan_konseling && s.ringkasan_konseling.fokus_diskusi) ||
          "Klik baris ini untuk melihat profil lengkap siswi.";

        const bingungTagHtml = mb.prioritas
          ? `<span class="bingung-badge is-prio" title="${esc(mb.label)}">★ Prioritas</span>`
          : mb.status === "arah"
          ? `<span class="bingung-badge" title="${esc(mb.label)}">Bingung</span>`
          : mb.status === "kemampuan"
          ? `<span class="bingung-badge" title="${esc(mb.label)}">Ragu Diri</span>`
          : "";

        return `
        <div class="matrix-row ${s.pola === "ketidaksesuaian" ? "row-mismatch" : ""}"
          data-open-student="${esc(s.id)}">
          <div class="stu-identity">
            <span class="stu-class-tag">${esc(s.kelas)}</span>
            <span class="stu-name">${esc(s.nama)}</span>
          </div>

          <div data-tip-title="Sumber 1 · Minat AMPA" data-tip-body="${esc(minatTip)}">
            ${dirPillHtml(s.minat.arah)}
          </div>

          <div data-tip-title="Sumber 2 · Kesiapan Belajar" data-tip-body="${esc(kesTip)}">
            ${renderGaugeDots(s.kesiapan.level, "kes")}
          </div>

          <div class="kons-badge-wrap" style="flex-wrap:wrap;" data-tip-title="Sumber 3 · Pilihan Siswi & BK" data-tip-body="${esc(aspTip)}">
            ${dirPillHtml(s.pilihan_done ? s.aspirasi.pilihan_siswi : s.aspirasi.arah)}
            ${s.pilihan_done ? `<span class="verified-pilihan" title="Pilihan Jurusan Siswi Tercatat">Pilihan Siswi</span>` : ""}
            ${s.counseling_done ? `<span class="verified-kons" title="Memiliki Catatan Konseling BK"><svg class="ico" style="width:10px;height:10px;stroke-width:2.4;" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg></span>` : ""}
            ${bingungTagHtml}
          </div>

          <div data-tip-title="Sintesis Pola · ${esc(s.nama)}" data-tip-body="${esc(patTip)}">
            ${patternBadgeHtml(s.pola)}
          </div>
        </div>`;
      })
      .join("");
  }

  // ==========================================================================
  // 5. STUDENT DETAIL DRAWER (SAAT NAMA SISWI DIKLIK)
  // ==========================================================================
  function openStudentDetail(studentId) {
    const stu = state.students.find((s) => s.id === studentId);
    if (!stu) return;
    state.activeStudentId = studentId;
    hideTooltip();

    const editBtn = document.getElementById("editInAdminBtn");
    editBtn.style.display = state.isAdminUnlocked ? "inline-flex" : "none";

    let balancePct = 50;
    let markerColor = "#9CA3AF";
    const hasDetailScores = stu.has_ampa && stu.minat.selisih != null;
    if (hasDetailScores) {
      const clamped = Math.max(-2.0, Math.min(2.0, stu.minat.selisih));
      balancePct = 50 + (clamped / 2.0) * 44;
      if (stu.minat.arah === "IPA") markerColor = "#F6D110";
      else if (stu.minat.arah === "IPS") markerColor = "#81CEEB";
    }

    const subBar = (label, val, maxVal, color, tip) => {
      const hasVal = val != null && !isNaN(val);
      const pct = hasVal ? Math.min(100, Math.max(10, (val / maxVal) * 100)).toFixed(0) : 0;
      const q = hasVal ? qualLabel((val / maxVal) * 5) : "Belum isi";
      return `
        <div class="dim-row" style="grid-template-columns:138px 1fr 76px;"
          data-tip-title="${esc(label)}" data-tip-body="${esc(tip)}">
          <span class="dim-name">${esc(label)}</span>
          <div class="dim-track"><div class="dim-fill" style="width:${pct}%;background:${color};"></div></div>
          <span class="dim-qual">${q}</span>
        </div>`;
    };

    const icoStudy = `<svg class="ico" style="width:13px;height:13px;" viewBox="0 0 24 24"><polygon points="12 3 2 8 12 13 22 8 12 3"/><path d="M6 10.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-5.5"/></svg>`;
    const icoIdea = `<svg class="ico" style="width:13px;height:13px;" viewBox="0 0 24 24"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>`;
    const icoParent = `<svg class="ico" style="width:13px;height:13px;" viewBox="0 0 24 24"><circle cx="9" cy="7" r="3"/><circle cx="16" cy="9" r="2.5"/><path d="M3 19c0-3 2.7-5 6-5s6 2 6 5"/><path d="M15 19c0-2.2 1.8-3.8 4-3.8 1.2 0 2.2.5 3 1.3"/></svg>`;
    const icoCheck = `<svg class="ico" style="width:10px;height:10px;stroke-width:2.4;" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>`;

    const rk = stu.ringkasan_konseling || {};
    const mb = (stu.aspirasi && stu.aspirasi.masih_bingung) || {};

    const bidangTags =
      stu.aspirasi.bidang_studi && stu.aspirasi.bidang_studi.length
        ? stu.aspirasi.bidang_studi.map((b) => `<span class="soft-tag">${icoStudy}<span>${esc(b)}</span></span>`).join("")
        : `<span class="soft-tag">${icoStudy}<span>Bidang studi masih dieksplorasi</span></span>`;

    const gayaTags = (stu.aspirasi.gaya_belajar || [])
      .map((g) => `<span class="soft-tag">${icoIdea}<span>${esc(g)}</span></span>`)
      .join("");

    const ortuTag =
      stu.aspirasi.konteks_ortu && stu.aspirasi.konteks_ortu !== "Belum Tercatat"
        ? `<span class="soft-tag">${icoParent}<span>${esc(stu.aspirasi.konteks_ortu)}</span></span>`
        : "";

    const bingungBanner = mb.label
      ? `<span class="soft-tag" style="background:${mb.prioritas ? "#1A1A1A" : "#FFF9C7"};color:${mb.prioritas ? "#F6D110" : "#1A1A1A"};border:1px solid #1A1A1A;">
          <span>${mb.prioritas ? "★ " : ""}${esc(mb.label)}</span>
        </span>`
      : "";

    const bodyEl = document.getElementById("drawerBody");
    bodyEl.innerHTML = `
      <div class="detail-hero-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
          <span class="stu-class-tag">Kelas ${esc(stu.kelas)}</span>
          ${patternBadgeHtml(stu.pola)}
        </div>
        <h2 class="detail-name">${esc(stu.nama)}</h2>

        <div class="three-source-strip">
          <div class="mini-source-box">
            <span class="mini-source-lbl">01 · Minat AMPA</span>
            ${dirPillHtml(stu.minat.arah)}
          </div>
          <div class="mini-source-box">
            <span class="mini-source-lbl">02 · Kesiapan Belajar</span>
            ${renderGaugeDots(stu.kesiapan.level, "kes")}
          </div>
          <div class="mini-source-box">
            <span class="mini-source-lbl">03 · Pilihan Siswi &amp; BK</span>
            <div class="kons-badge-wrap" style="flex-wrap:wrap;">
              ${dirPillHtml(stu.pilihan_done ? stu.aspirasi.pilihan_siswi : stu.aspirasi.arah)}
              ${stu.pilihan_done ? `<span class="verified-pilihan" title="Pilihan Jurusan Siswi Tercatat">Pilihan Siswi</span>` : ""}
              ${stu.counseling_done ? `<span class="verified-kons" title="Memiliki Catatan Konseling BK">${icoCheck}</span>` : ""}
            </div>
          </div>
        </div>

        <div class="tag-list" style="margin-top:0.85rem;">
          ${bingungBanner}
          ${bidangTags}
          ${ortuTag}
          ${gayaTags}
        </div>
      </div>

      <!-- Ringkasan Konseling Terstruktur (Bebas Catatan Mentah) -->
      <div class="counseling-summary-card">
        <h3 class="card-title">Ringkasan Pilihan Siswi, Konseling &amp; Pertimbangan Guru</h3>
        <div class="summary-grid">
          <div class="summary-item">
            <div class="summary-item-label">Pilihan Jurusan Siswi</div>
            <p class="summary-item-text">
              ${
                stu.pilihan_done
                  ? `Memilih <strong>${esc(stu.aspirasi.pilihan_siswi)}</strong>${
                      stu.aspirasi.sumber_pilihan
                        ? ` (${esc(stu.aspirasi.sumber_pilihan)})`
                        : ""
                    }${
                      stu.aspirasi.kesesuaian_ampa
                        ? ` · Kesesuaian AMPA: <strong>${esc(stu.aspirasi.kesesuaian_ampa)}</strong>`
                        : ""
                    }${
                      stu.aspirasi.bertentangan_ortu
                        ? ` · Bertentangan dgn Ortu: <strong>${esc(stu.aspirasi.bertentangan_ortu)}</strong>`
                        : ""
                    }.${
                      stu.aspirasi.alasan_pilihan
                        ? `<br/><span style="color:var(--ink-secondary);">Alasan pilihan: ${esc(stu.aspirasi.alasan_pilihan)}.</span>`
                        : ""
                    }${
                      stu.aspirasi.keterangan_khusus
                        ? `<br/><span style="color:var(--ink-muted);font-size:0.8rem;">Catatan: ${esc(stu.aspirasi.keterangan_khusus)}.</span>`
                        : ""
                    }`
                  : `<span style="color:var(--ink-muted);">Belum mengisi pilihan jurusan siswi.${
                      stu.aspirasi.keterangan_khusus ? " (" + esc(stu.aspirasi.keterangan_khusus) + ")" : ""
                    }</span>`
              }
            </p>
          </div>
          <div class="summary-item">
            <div class="summary-item-label">Arah Peminatan &amp; Rencana Studi</div>
            <p class="summary-item-text">${esc(rk.arah_studi || "")}</p>
          </div>
          <div class="summary-item">
            <div class="summary-item-label">Kesiapan &amp; Preferensi Belajar</div>
            <p class="summary-item-text">${esc(rk.profil_belajar || "")}</p>
          </div>
          <div class="summary-item ${stu.pola === "ketidaksesuaian" ? "highlight-focus" : ""}">
            <div class="summary-item-label">Fokus Diskusi &amp; Tindak Lanjut BK</div>
            <p class="summary-item-text">${esc(rk.fokus_diskusi || "")}</p>
          </div>
        </div>
      </div>

      <!-- Visualisasi Profil Indikator Minat & Kesiapan -->
      <div class="card">
        <h3 class="card-title" style="margin-bottom:0.65rem;">Visualisasi Profil Minat &amp; Kesiapan Belajar</h3>
        ${
          hasDetailScores
            ? `
            <div class="balance-meter-wrap"
              data-tip-title="Keseimbangan Minat IPS ↔ IPA"
              data-tip-body="Posisi penanda menggambarkan arah dominan minat terukur siswi antara rumpun sosial (kiri) dan sains-kuantitatif (kanan).">
              <div class="balance-labels">
                <span style="color:var(--ink);">← Cenderung IPS (Biru)</span>
                <span style="color:#6B7280;font-weight:500;">Seimbang</span>
                <span style="color:var(--ink);">Cenderung IPA (Kuning) →</span>
              </div>
              <div class="balance-track">
                <div class="balance-center-tick"></div>
                <div class="balance-marker" style="left:${balancePct.toFixed(1)}%;background:${markerColor};"></div>
              </div>
            </div>

            <div class="dim-group-label">Rincian Empat Dimensi Minat</div>
            <div class="dim-bars">
              ${subBar("Eksplorasi Ilmiah", stu.minat.m1_ilmiah, 5, "var(--ipa)", "Ketertarikan pada konsep biologi, kimia, fisika, dan gejala alam.")}
              ${subBar("Penalaran Kuantitatif", stu.minat.m2_kuantitatif, 5, "var(--ipa-mid)", "Kenyamanan mengolah angka, hitungan, dan logika matematika.")}
              ${subBar("Dinamika Sosial", stu.minat.m3_sosial, 5, "var(--ips)", "Minat memahami perilaku sosial, ekonomi, dan interaksi manusia.")}
              ${subBar("Sejarah & Masyarakat", stu.minat.m4_masyarakat, 5, "var(--ips-mid)", "Ketertarikan pada kajian sejarah, hukum, geografi, dan pranata sosial.")}
            </div>

            <div class="dim-group-label" style="margin-top:0.9rem;">Rincian Kesiapan Belajar</div>
            <div class="dim-bars">
              ${subBar("Manajemen Waktu", stu.kesiapan.k1_waktu, 5, "#525C65", "Keteraturan menjadwalkan belajar harian dan tugas.")}
              ${subBar("Strategi Belajar", stu.kesiapan.k2_strategi, 5, "#525C65", "Keterampilan memahami materi secara efektif.")}
              ${subBar("Ketekunan", stu.kesiapan.k3_ketekunan, 5, "#525C65", "Daya juang saat menghadapi materi pelajaran yang sulit.")}
              ${subBar("Kemandirian", stu.kesiapan.k4_kemandirian, 5, "#525C65", "Inisiatif belajar mandiri.")}
            </div>
          `
            : `<p style="font-size:0.86rem;color:var(--ink-secondary);margin:0;">Rekomendasi AMPA tercatat mengarah ke <strong>${esc(stu.minat.arah)}</strong>, sedangkan rincian angka per dimensi tersimpan terpisah dari database utama.</p>`
        }
      </div>

      <div class="ethics-note" style="margin-top:0;">
        <svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
        <span>Gunakan profil ini bersama nilai rapor mata pelajaran, pengamatan wali kelas dan guru bidang studi, serta dialog bersama siswi dan orang tua.</span>
      </div>
    `;

    document.getElementById("drawerBackdrop").classList.add("open");
    const drawer = document.getElementById("detailDrawer");
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
  }

  function closeStudentDetail() {
    document.getElementById("drawerBackdrop").classList.remove("open");
    const drawer = document.getElementById("detailDrawer");
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    state.activeStudentId = null;
  }

  function stepStudentDetail(delta) {
    const list = state.filteredList.length ? state.filteredList : state.students;
    if (!list.length || !state.activeStudentId) return;
    const idx = list.findIndex((s) => s.id === state.activeStudentId);
    if (idx === -1) return;
    const nextIdx = (idx + delta + list.length) % list.length;
    openStudentDetail(list[nextIdx].id);
  }

  // ==========================================================================
  // 6. RUANG ADMIN BERPROTEKSI KODE AKSES
  // ==========================================================================
  function updateAdminHeaderState() {
    const btn = document.getElementById("adminToggleBtn");
    const svg = document.getElementById("adminLockSvg");
    const lbl = document.getElementById("adminBtnLabel");
    if (state.isAdminUnlocked) {
      btn.classList.add("unlocked");
      if (svg) {
        svg.innerHTML = `<rect x="5" y="11" width="14" height="10" rx="1.5"></rect><path d="M8 11V7a4 4 0 0 1 7.8-1"></path>`;
      }
      lbl.textContent = state.activeView === "admin" ? "Ruang Admin" : "Buka Admin";
    } else {
      btn.classList.remove("unlocked");
      if (svg) {
        svg.innerHTML = `<rect x="5" y="11" width="14" height="10" rx="1.5"></rect><path d="M8 11V7a4 4 0 0 1 8 0v4"></path>`;
      }
      lbl.textContent = "Admin";
    }
  }

  function switchView(view) {
    state.activeView = view;
    const pub = document.getElementById("publicView");
    const adm = document.getElementById("adminView");
    const pubNav = document.getElementById("publicNavLinks");
    const clsSw = document.getElementById("globalClassSwitcher");
    if (view === "admin") {
      pub.classList.add("hidden");
      adm.classList.add("active");
      pubNav.style.display = "none";
      clsSw.style.display = "none";
      renderAdminQuickList();
    } else {
      pub.classList.remove("hidden");
      adm.classList.remove("active");
      pubNav.style.display = "flex";
      clsSw.style.display = "inline-flex";
    }
    updateAdminHeaderState();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleAdminLogin(pin) { throw new Error("Mode publik khusus Guru (baca-saja).");
    if (state.serverAvailable) {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        throw new Error(j.error || "Kode akses tidak sesuai.");
      }
      state.adminToken = j.token;
      sessionStorage.setItem("icounsel_admin_token", j.token);
      state.isAdminUnlocked = true;
      await fetchAdminDataset();
      return;
    }

    const expectedPin = localStorage.getItem(LOCAL_PIN_KEY) || "bk2026";
    if (pin.trim() !== expectedPin) {
      throw new Error("Kode akses Admin tidak sesuai.");
    }
    state.isAdminUnlocked = true;
    state.adminStudents = JSON.parse(JSON.stringify(state.students));
  }

  async function lockAdminSession() {
    if (state.serverAvailable && state.adminToken) {
      try {
        await fetch("/api/admin/logout", {
          method: "POST",
          headers: { Authorization: "Bearer " + state.adminToken },
        });
      } catch (_) {}
    }
    state.adminToken = "";
    state.isAdminUnlocked = false;
    state.adminStudents = null;
    sessionStorage.removeItem("icounsel_admin_token");
    switchView("public");
    showToast("Ruang Admin telah dikunci — siap ditampilkan di depan guru.");
  }

  function synthesizeClientSummary(payload) {
    const minat = payload.minat.arah;
    const pil = payload.aspirasi.pilihan_siswi;
    const asp = pil || payload.aspirasi.arah;
    const kes = payload.kesiapan.level;
    const ortu = payload.aspirasi.konteks_ortu;
    const mb = payload.aspirasi.masih_bingung || {};
    const bidang = (payload.aspirasi.bidang_studi || []).join(", ") || "eksplorasi bidang studi";

    let pola = "selaras";
    if (minat === "Belum Isi" || !payload.pilihan_done) {
      pola = "belum_lengkap";
    } else if (
      mb.prioritas ||
      ((minat === "IPA" || minat === "IPS") && (asp === "IPA" || asp === "IPS") && minat !== asp) ||
      ortu === "Perlu Penyelarasan Ortu" ||
      kes === "Perlu Dukungan"
    ) {
      pola = "ketidaksesuaian";
    } else if (
      mb.status === "arah" ||
      ortu === "Tekanan Keluarga" ||
      minat === "Seimbang" ||
      asp === "Lintas / Ragu" ||
      asp === "Belum Terpetakan"
    ) {
      pola = "eksplorasi";
    }

    let fokus = "";
    if (!payload.pilihan_done) {
      fokus =
        "Siswi belum mengisi pilihan jurusan; jadwalkan konfirmasi pilihan peminatan bersama Guru BK dengan meninjau capaian rapor.";
    } else if (mb.prioritas) {
      fokus =
        "Termasuk prioritas konseling peminatan karena memiliki beberapa indikator keraguan sekaligus; prioritaskan sesi konseling terpadu bersama telaah nilai rapor dan orang tua.";
    } else if (mb.status === "kemampuan") {
      fokus =
        "Arah pilihan jurusan sudah yakin namun siswi ragu pada kemampuan diri; fokuskan pada pendampingan strategi belajar dan telaah nilai rapor bersama guru mapel.";
    } else if (pola === "ketidaksesuaian") {
      if (minat !== asp && (asp === "IPA" || asp === "IPS") && (minat === "IPA" || minat === "IPS")) {
        fokus = `Rekomendasi minat AMPA mengarah ke ${minat}, sedangkan pilihan siswi adalah ${asp} (${bidang}). Tinjau capaian rapor mata pelajaran pendukung bersama guru bidang studi.`;
      } else if (ortu === "Perlu Penyelarasan Ortu") {
        fokus =
          "Pilihan jurusan siswi tercatat bertentangan dengan harapan orang tua; perlu ruang komunikasi kolaboratif bersama BK dan orang tua.";
      } else {
        fokus =
          "Indikator kesiapan belajar memerlukan pendampingan strategi belajar yang lebih terstruktur.";
      }
    } else if (pola === "eksplorasi") {
      fokus = `Minat AMPA seimbang atau siswi masih bimbang arah peminatan (${bidang}); tinjau kenyamanan belajar dan capaian rapor pada mapel IPA & IPS.`;
    } else {
      const target = asp === "IPA" || asp === "IPS" ? asp : minat;
      fokus = `Minat AMPA, kesiapan belajar, dan pilihan siswi ke ${target} (${bidang}) tampak selaras; konfirmasi dengan nilai rapor serta pertahankan konsistensi belajar.`;
    }

    const arahStudi = payload.pilihan_done
      ? `Siswi memilih peminatan ${pil}${payload.aspirasi.alasan_pilihan ? " — " + payload.aspirasi.alasan_pilihan : ""} (target studi: ${bidang}). Rekomendasi minat AMPA: ${minat}.`
      : `Rekomendasi minat AMPA mengarah ke ${minat}, namun pilihan siswi belum ditetapkan (${bidang}).`;

    const profilBelajar =
      kes === "Data Terpisah"
        ? "Rekomendasi AMPA telah tercatat, sedangkan rincian skor indikator AMPA tersimpan terpisah. Pertimbangan akademik mengacu pada nilai rapor."
        : kes !== "Belum Isi"
        ? `Kesiapan belajar berada pada kategori ${kes.toLowerCase()}. Pertimbangan capaian akademik mengacu langsung pada nilai rapor mata pelajaran.`
        : "Profil kesiapan belajar menunggu kelengkapan instrumen AMPA; pertimbangan akademik mengacu pada nilai rapor.";

    return {
      pola,
      ringkasan_konseling: {
        arah_studi: arahStudi,
        profil_belajar: profilBelajar,
        fokus_diskusi: fokus,
        poin_perhatian: [],
      },
    };
  }

  function resetAdminForm() {
    document.getElementById("adminFormTitle").textContent = "Tambah Data Siswi Baru";
    document.getElementById("f_id").value = "";
    document.getElementById("studentAdminForm").reset();
    document.getElementById("deleteStudentBtn").style.display = "none";
  }

  function loadStudentIntoAdminForm(studentId) {
    const srcList = state.adminStudents || state.students;
    const s = srcList.find((x) => x.id === studentId);
    if (!s) return;

    document.getElementById("adminFormTitle").textContent = "Perbarui Data: " + s.nama;
    document.getElementById("f_id").value = s.id;
    document.getElementById("f_nama").value = s.nama || "";
    document.getElementById("f_kelas").value = s.kelas || "X-1";
    document.getElementById("f_minat_arah").value = (s.minat && s.minat.arah) || "Belum Isi";
    document.getElementById("f_rata_ipa").value =
      s.minat && s.minat.rata_ipa != null ? s.minat.rata_ipa : "";
    document.getElementById("f_rata_ips").value =
      s.minat && s.minat.rata_ips != null ? s.minat.rata_ips : "";

    document.getElementById("f_kes_level").value =
      (s.kesiapan && s.kesiapan.level) || "Belum Isi";
    document.getElementById("f_kes_rata").value =
      s.kesiapan && s.kesiapan.rata != null ? s.kesiapan.rata : "";

    document.getElementById("f_pilihan_siswi").value =
      (s.aspirasi && s.aspirasi.pilihan_siswi) || "";
    document.getElementById("f_alasan_pilihan").value =
      (s.aspirasi && s.aspirasi.alasan_pilihan) || "";
    document.getElementById("f_kons_pilihan").value =
      (s.aspirasi && s.aspirasi.pilihan_konseling) || "";

    const mb = (s.aspirasi && s.aspirasi.masih_bingung) || {};
    document.getElementById("f_masih_bingung").value = mb.prioritas
      ? "prioritas"
      : mb.status || "";

    document.getElementById("f_aspirasi_arah").value =
      (s.aspirasi && s.aspirasi.arah) || "Belum Terpetakan";
    document.getElementById("f_bidang_studi").value =
      s.aspirasi && s.aspirasi.bidang_studi ? s.aspirasi.bidang_studi.join(", ") : "";
    document.getElementById("f_ortu").value =
      (s.aspirasi && s.aspirasi.konteks_ortu) || "Belum Tercatat";

    const internal = s.admin_internal || {};
    const rawParts = [
      internal.catatan_bk_tambahan,
      internal.catatan_konseling_asli,
      internal.catatan_bingung_bk ? `[Catatan Kebimbangan] ${internal.catatan_bingung_bk}` : "",
    ].filter(Boolean);
    document.getElementById("f_internal_note").value = rawParts.join("\n");
    document.getElementById("f_fokus_diskusi").value =
      (s.ringkasan_konseling && s.ringkasan_konseling.fokus_diskusi) || "";

    document.getElementById("deleteStudentBtn").style.display = "inline-flex";
  }

  function collectFormPayload() {
    const rIpaRaw = document.getElementById("f_rata_ipa").value;
    const rIpsRaw = document.getElementById("f_rata_ips").value;
    const kesRataRaw = document.getElementById("f_kes_rata").value;
    const pilihanSiswi = document.getElementById("f_pilihan_siswi").value;
    const alasanPilihan = document.getElementById("f_alasan_pilihan").value.trim();
    const konsPilihan = document.getElementById("f_kons_pilihan").value;
    const bingungVal = document.getElementById("f_masih_bingung").value;
    const bidangStr = document.getElementById("f_bidang_studi").value;
    const bidangArr = bidangStr
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);

    const rIpa = rIpaRaw !== "" ? parseFloat(rIpaRaw) : null;
    const rIps = rIpsRaw !== "" ? parseFloat(rIpsRaw) : null;
    const minatArah = document.getElementById("f_minat_arah").value;
    const formArah =
      pilihanSiswi || konsPilihan || document.getElementById("f_aspirasi_arah").value;
    const internalNote = document.getElementById("f_internal_note").value.trim();

    let bingungObj = { status: "", prioritas: false, subkelompok: "", label: "" };
    if (bingungVal === "prioritas") {
      bingungObj = {
        status: "arah",
        prioritas: true,
        subkelompok: "",
        label: "Bingung Arah IPA/IPS · Prioritas Konseling",
      };
    } else if (bingungVal === "arah") {
      bingungObj = {
        status: "arah",
        prioritas: false,
        subkelompok: "",
        label: "Masih Bingung Arah IPA/IPS",
      };
    } else if (bingungVal === "kemampuan") {
      bingungObj = {
        status: "kemampuan",
        prioritas: false,
        subkelompok: "B",
        label: "Ragu Kemampuan Diri (Arah Sudah Yakin)",
      };
    }

    const payload = {
      nama: document.getElementById("f_nama").value.trim(),
      kelas: document.getElementById("f_kelas").value,
      has_ampa: minatArah !== "Belum Isi" || (rIpa != null && rIps != null),
      pilihan_done: pilihanSiswi === "IPA" || pilihanSiswi === "IPS",
      counseling_done: konsPilihan === "IPA" || konsPilihan === "IPS" || Boolean(internalNote),
      minat: {
        arah: minatArah,
        auto_calc: rIpa != null && rIps != null,
        rata_ipa: rIpa,
        rata_ips: rIps,
        selisih: rIpa != null && rIps != null ? +(rIpa - rIps).toFixed(2) : null,
        kekuatan: "Moderat",
      },
      kesiapan: {
        level: document.getElementById("f_kes_level").value,
        rata: kesRataRaw !== "" ? parseFloat(kesRataRaw) : null,
      },
      aspirasi: {
        pilihan_siswi: pilihanSiswi,
        alasan_pilihan: alasanPilihan,
        pilihan_konseling: konsPilihan,
        arah: formArah,
        bidang_studi: bidangArr,
        konteks_ortu: document.getElementById("f_ortu").value,
        masih_bingung: bingungObj,
      },
      admin_internal: {
        catatan_bk_tambahan: internalNote,
      },
    };

    const synth = synthesizeClientSummary(payload);
    payload.pola = synth.pola;
    const customFokus = document.getElementById("f_fokus_diskusi").value.trim();
    payload.ringkasan_konseling = {
      ...synth.ringkasan_konseling,
      fokus_diskusi: customFokus || synth.ringkasan_konseling.fokus_diskusi,
    };
    return payload;
  }

  function renderAdminQuickList() {
    const src = state.adminStudents || state.students;
    const allOpt = document.querySelector('#adminListFilter option[value="all"]');
    if (allOpt) {
      allOpt.textContent = `Semua Siswi (${src.length})`;
    }
    const q = (document.getElementById("adminQuickSearch").value || "").trim().toLowerCase();
    const mode = document.getElementById("adminListFilter").value;

    const filtered = src.filter((s) => {
      const mb = (s.aspirasi && s.aspirasi.masih_bingung) || {};
      if (mode === "priority" && !mb.status) return false;
      if (mode === "incomplete" && s.pilihan_done && s.counseling_done) return false;
      if (mode === "mismatch" && s.pola !== "ketidaksesuaian") return false;
      if (q && !`${s.nama} ${s.kelas}`.toLowerCase().includes(q)) return false;
      return true;
    });

    document.getElementById("adminPendingCount").textContent = `${filtered.length} siswi`;
    const listEl = document.getElementById("adminStudentQuickList");
    listEl.innerHTML = filtered
      .map((s) => {
        const mb = (s.aspirasi && s.aspirasi.masih_bingung) || {};
        const statusParts = [];
        if (mb.prioritas) statusParts.push("★ Prioritas");
        else if (mb.status === "arah") statusParts.push("Bingung Arah");
        else if (mb.status === "kemampuan") statusParts.push("Ragu Diri");
        if (!s.pilihan_done) statusParts.push("Belum Memilih");
        else statusParts.push(`Pilih ${s.aspirasi.pilihan_siswi}`);
        if (!s.counseling_done) statusParts.push("Belum BK");
        else statusParts.push("Ada BK");
        const statusNote = statusParts.join(" · ");
        return `
          <div class="pending-item">
            <div>
              <strong>${esc(s.nama)}</strong>
              <span style="font-size:0.75rem;color:var(--ink-muted);margin-left:0.35rem;">${esc(s.kelas)} · ${esc(statusNote)}</span>
            </div>
            <button type="button" class="chip-btn" data-admin-edit="${esc(s.id)}">Pilih / Edit</button>
          </div>`;
      })
      .join("");
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || "");
        const idx = res.indexOf(",");
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // ==========================================================================
  // EVENT LISTENERS INTERAKTIF
  // ==========================================================================
  function bindEvents() {
    document.getElementById("globalClassSwitcher").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-kelas]");
      if (!btn) return;
      state.kelasFilter = btn.getAttribute("data-kelas");
      document
        .querySelectorAll("#globalClassSwitcher .class-btn")
        .forEach((b) => b.classList.toggle("active", b === btn));
      renderAll();
    });

    // Klik pada segmen/kartu pola, pilihan siswi, atau bingung di Snapshot -> filter Student Matrix
    document.getElementById("ringkasan").addEventListener("click", (e) => {
      const pilihanTarget = e.target.closest("[data-filter-pilihan]");
      if (pilihanTarget) {
        const pv = pilihanTarget.getAttribute("data-filter-pilihan");
        state.polaFilter = "ALL";
        state.ortuFilter = "ALL";
        state.bingungFilter = "ALL";
        state.pilihanFilter = state.pilihanFilter === pv ? "ALL" : pv;
        syncMatrixFilterButtons();
        renderStudentMatrix(getScopedStudents());
        document.getElementById("student-matrix").scrollIntoView({ behavior: "smooth" });
        return;
      }
      const bingungTarget = e.target.closest("[data-filter-bingung]");
      if (bingungTarget) {
        const bv = bingungTarget.getAttribute("data-filter-bingung");
        state.polaFilter = "ALL";
        state.ortuFilter = "ALL";
        state.pilihanFilter = "ALL";
        state.bingungFilter = state.bingungFilter === bv ? "ALL" : bv;
        syncMatrixFilterButtons();
        renderStudentMatrix(getScopedStudents());
        document.getElementById("student-matrix").scrollIntoView({ behavior: "smooth" });
        return;
      }
      const polaTarget = e.target.closest("[data-filter-pola]");
      if (polaTarget) {
        const pola = polaTarget.getAttribute("data-filter-pola");
        state.pilihanFilter = "ALL";
        state.bingungFilter = "ALL";
        state.ortuFilter = "ALL";
        state.polaFilter = pola;
        syncMatrixFilterButtons();
        renderStudentMatrix(getScopedStudents());
        document.getElementById("student-matrix").scrollIntoView({ behavior: "smooth" });
      }
    });

    document.getElementById("classDistContainer").addEventListener("click", (e) => {
      const seg = e.target.closest("[data-select-kelas]");
      if (!seg) return;
      const kls = seg.getAttribute("data-select-kelas");
      state.kelasFilter = kls;
      document
        .querySelectorAll("#globalClassSwitcher .class-btn")
        .forEach((b) => b.classList.toggle("active", b.getAttribute("data-kelas") === kls));
      renderAll();
    });

    document.getElementById("scatterHighlightBtns").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-hl]");
      if (!btn) return;
      state.scatterHighlight = btn.getAttribute("data-hl");
      document
        .querySelectorAll("#scatterHighlightBtns .chip-btn")
        .forEach((b) => b.classList.toggle("active", b === btn));
      renderQuadrantScatter(getScopedStudents());
    });

    document.getElementById("quadrantSvg").addEventListener("click", (e) => {
      const dot = e.target.closest("[data-student-id]");
      if (dot) {
        openStudentDetail(dot.getAttribute("data-student-id"));
      }
    });

    // Grafik Keselarasan Orang Tua & Pilihan Siswi
    document.getElementById("parentChartBars").addEventListener("click", (e) => {
      const row = e.target.closest("[data-filter-ortu]");
      if (!row) return;
      const targetOrtu = row.getAttribute("data-filter-ortu");
      state.polaFilter = "ALL";
      state.bingungFilter = "ALL";
      state.ortuFilter = state.ortuFilter === targetOrtu ? "ALL" : targetOrtu;
      syncMatrixFilterButtons();
      renderStudentMatrix(getScopedStudents());
      document.getElementById("student-matrix").scrollIntoView({ behavior: "smooth" });
    });

    document.getElementById("parentMismatchChips").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-open-student]");
      if (chip) {
        openStudentDetail(chip.getAttribute("data-open-student"));
      }
    });

    // Panel Siswi Masih Bingung
    const bingungBarsEl = document.getElementById("bingungChartBars");
    if (bingungBarsEl) {
      bingungBarsEl.addEventListener("click", (e) => {
        const row = e.target.closest("[data-filter-bingung]");
        if (!row) return;
        const targetB = row.getAttribute("data-filter-bingung");
        state.polaFilter = "ALL";
        state.ortuFilter = "ALL";
        state.pilihanFilter = "ALL";
        state.bingungFilter = state.bingungFilter === targetB ? "ALL" : targetB;
        syncMatrixFilterButtons();
        renderStudentMatrix(getScopedStudents());
        document.getElementById("student-matrix").scrollIntoView({ behavior: "smooth" });
      });
    }

    const bingungChipsEl = document.getElementById("bingungPriorityChips");
    if (bingungChipsEl) {
      bingungChipsEl.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-open-student]");
        if (chip) {
          openStudentDetail(chip.getAttribute("data-open-student"));
        }
      });
    }

    // Matrix Search & Filters
    document.getElementById("studentSearchInput").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderStudentMatrix(getScopedStudents());
    });

    document.getElementById("matrixPatternFilters").addEventListener("click", (e) => {
      const polaBtn = e.target.closest("[data-pola]");
      if (polaBtn) {
        state.polaFilter = polaBtn.getAttribute("data-pola");
        if (state.polaFilter === "ALL") {
          state.ortuFilter = "ALL";
          state.pilihanFilter = "ALL";
          state.bingungFilter = "ALL";
        }
        syncMatrixFilterButtons();
        renderStudentMatrix(getScopedStudents());
        return;
      }
      const bingungBtn = e.target.closest("#filterBingungBtn");
      if (bingungBtn) {
        state.bingungFilter = state.bingungFilter === "ALL" ? "arah" : "ALL";
        syncMatrixFilterButtons();
        renderStudentMatrix(getScopedStudents());
        return;
      }
      const ortuBtn = e.target.closest("#filterOrtuMismatchBtn");
      if (ortuBtn) {
        state.ortuFilter =
          state.ortuFilter === "Perlu Penyelarasan Ortu" ? "ALL" : "Perlu Penyelarasan Ortu";
        syncMatrixFilterButtons();
        renderStudentMatrix(getScopedStudents());
        return;
      }
      const pilihanBtn = e.target.closest("#filterPilihanBtn");
      if (pilihanBtn) {
        state.pilihanFilter = state.pilihanFilter === "ALL" ? "DONE" : "ALL";
        syncMatrixFilterButtons();
        renderStudentMatrix(getScopedStudents());
        return;
      }
      const konsBtn = e.target.closest("#filterCounselingBtn");
      if (konsBtn) {
        state.onlyCounseling = !state.onlyCounseling;
        konsBtn.classList.toggle("active", state.onlyCounseling);
        renderStudentMatrix(getScopedStudents());
      }
    });

    document.getElementById("matrixList").addEventListener("click", (e) => {
      const row = e.target.closest("[data-open-student]");
      if (row) {
        openStudentDetail(row.getAttribute("data-open-student"));
      }
    });

    document.getElementById("closeDrawerBtn").addEventListener("click", closeStudentDetail);
    document.getElementById("drawerBackdrop").addEventListener("click", closeStudentDetail);
    document.getElementById("prevStudentBtn").addEventListener("click", () => stepStudentDetail(-1));
    document.getElementById("nextStudentBtn").addEventListener("click", () => stepStudentDetail(1));
    document.getElementById("editInAdminBtn").addEventListener("click", () => {
      const sid = state.activeStudentId;
      closeStudentDetail();
      switchView("admin");
      if (sid) loadStudentIntoAdminForm(sid);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeStudentDetail();
        document.getElementById("adminLoginModal").classList.remove("open");
      } else if (state.activeStudentId && e.key === "ArrowRight") {
        stepStudentDetail(1);
      } else if (state.activeStudentId && e.key === "ArrowLeft") {
        stepStudentDetail(-1);
      }
    });

    document.getElementById("brandHomeLink").addEventListener("click", (e) => {
      if (state.activeView === "admin") {
        e.preventDefault();
        switchView("public");
      }
    });

    document.getElementById("adminToggleBtn").addEventListener("click", () => {
      if (state.isAdminUnlocked) {
        switchView(state.activeView === "admin" ? "public" : "admin");
      } else {
        document.getElementById("loginErrorMsg").style.display = "none";
        document.getElementById("adminPinInput").value = "";
        document.getElementById("adminLoginModal").classList.add("open");
        setTimeout(() => document.getElementById("adminPinInput").focus(), 60);
      }
    });

    const closeLogin = () => document.getElementById("adminLoginModal").classList.remove("open");
    document.getElementById("closeLoginModalBtn").addEventListener("click", closeLogin);
    document.getElementById("cancelLoginBtn").addEventListener("click", closeLogin);

    document.getElementById("adminLoginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pin = document.getElementById("adminPinInput").value;
      const errEl = document.getElementById("loginErrorMsg");
      try {
        await handleAdminLogin(pin);
        closeLogin();
        switchView("admin");
        showToast("Selamat datang di Ruang Admin i-counsel.");
      } catch (err) {
        errEl.textContent = err.message || "Gagal membuka Ruang Admin.";
        errEl.style.display = "block";
      }
    });

    document.getElementById("backToPublicBtn").addEventListener("click", () => switchView("public"));
    document.getElementById("lockAdminBtn").addEventListener("click", lockAdminSession);
    document.getElementById("resetFormBtn").addEventListener("click", resetAdminForm);

    document.getElementById("autoSynthBtn").addEventListener("click", () => {
      const p = collectFormPayload();
      const synth = synthesizeClientSummary(p);
      document.getElementById("f_fokus_diskusi").value = synth.ringkasan_konseling.fokus_diskusi;
      showToast("Ringkasan diskusi publik disusun otomatis.");
    });

    document.getElementById("adminQuickSearch").addEventListener("input", renderAdminQuickList);
    document.getElementById("adminListFilter").addEventListener("change", renderAdminQuickList);
    document.getElementById("adminStudentQuickList").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-admin-edit]");
      if (btn) {
        loadStudentIntoAdminForm(btn.getAttribute("data-admin-edit"));
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });

    // Simpan Siswi
    document.getElementById("studentAdminForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const existingId = document.getElementById("f_id").value;
      const payload = collectFormPayload();
      if (!payload.nama) {
        showToast("Nama siswi wajib diisi.");
        return;
      }

      if (state.serverAvailable && state.adminToken) {
        const url = existingId ? `/api/admin/student/${existingId}` : "/api/admin/student";
        const method = existingId ? "PUT" : "POST";
        const res = await fetch(url, {
          method,
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + state.adminToken,
          },
          body: JSON.stringify(payload),
        });
        const j = await res.json();
        if (!res.ok || !j.ok) {
          showToast(j.error || "Gagal menyimpan data.");
          return;
        }
        await fetchAdminDataset();
        await loadPublicData();
        resetAdminForm();
        showToast("Data siswi berhasil disimpan & diperbarui ke Dashboard Publik.");
        return;
      }

      if (existingId) {
        const idx = state.students.findIndex((s) => s.id === existingId);
        if (idx >= 0) {
          state.students[idx] = { ...state.students[idx], ...payload, id: existingId };
        }
      } else {
        payload.id = "STU-LOC-" + Date.now().toString(36).toUpperCase();
        state.students.push(payload);
      }
      state.students.sort((a, b) => (a.kelas + a.nama).localeCompare(b.kelas + b.nama));
      state.adminStudents = JSON.parse(JSON.stringify(state.students));
      const stripped = state.students.map((s) => {
        const c = { ...s };
        delete c.admin_internal;
        return c;
      });
      localStorage.setItem(
        LOCAL_STORAGE_KEY,
        JSON.stringify({ meta: state.meta, students: stripped })
      );
      renderAll();
      resetAdminForm();
      showToast("Data tersimpan & langsung tampil di Dashboard Publik.");
    });

    // Hapus Siswi
    document.getElementById("deleteStudentBtn").addEventListener("click", async () => {
      const sid = document.getElementById("f_id").value;
      if (!sid) return;
      if (!window.confirm("Hapus data siswi ini dari daftar peminatan?")) return;

      if (state.serverAvailable && state.adminToken) {
        const res = await fetch(`/api/admin/student/${sid}`, {
          method: "DELETE",
          headers: { Authorization: "Bearer " + state.adminToken },
        });
        if (res.ok) {
          await fetchAdminDataset();
          await loadPublicData();
          resetAdminForm();
          showToast("Data siswi telah dihapus.");
        }
        return;
      }

      state.students = state.students.filter((s) => s.id !== sid);
      state.adminStudents = JSON.parse(JSON.stringify(state.students));
      localStorage.setItem(
        LOCAL_STORAGE_KEY,
        JSON.stringify({ meta: state.meta, students: state.students })
      );
      renderAll();
      resetAdminForm();
      showToast("Data siswi telah dihapus.");
    });

    // Impor Excel (.xlsx) / Catatan (.md) via Backend API
    document.getElementById("importXlsxBtn").addEventListener("click", async () => {
      const ampaFile = document.getElementById("xlsxAmpaInput").files[0];
      const catEl = document.getElementById("mdCatatanInput");
      const catFile = catEl ? catEl.files[0] : null;
      if (!ampaFile && !catFile) {
        showToast("Pilih minimal satu file (.xlsx atau .md) terlebih dahulu.");
        return;
      }
      if (!state.serverAvailable) {
        showToast("Jalankan server lokal (Mulai_i-counsel.command) untuk mengimpor file langsung.");
        return;
      }
      const body = {};
      if (ampaFile) body.ampa_b64 = await fileToBase64(ampaFile);
      if (catFile) body.catatan_md_b64 = await fileToBase64(catFile);

      const res = await fetch("/api/admin/import-xlsx", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + state.adminToken,
        },
        body: JSON.stringify(body),
      });
      const j = await res.json();
      if (res.ok && j.ok) {
        await fetchAdminDataset();
        await loadPublicData();
        showToast(`Berhasil menyinkronkan ${j.total} data siswi.`);
      } else {
        showToast(j.error || "Gagal memproses file.");
      }
    });

    // Unduh JSON Backup
    document.getElementById("exportJsonBtn").addEventListener("click", () => {
      const blob = new Blob(
        [JSON.stringify({ meta: state.meta, students: state.adminStudents || state.students }, null, 2)],
        { type: "application/json" }
      );
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "cadangan_icounsel_ipa_ips.json";
      a.click();
    });

    // Ubah Kode Akses Admin
    document.getElementById("changePinForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const oldPin = document.getElementById("oldPinInput").value;
      const newPin = document.getElementById("newPinInput").value.trim();
      if (newPin.length < 4) {
        showToast("Kode akses baru minimal 4 karakter.");
        return;
      }
      if (state.serverAvailable && state.adminToken) {
        const res = await fetch("/api/admin/change-pin", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + state.adminToken,
          },
          body: JSON.stringify({ old_pin: oldPin, new_pin: newPin }),
        });
        const j = await res.json();
        if (!res.ok) {
          showToast(j.error || "Gagal mengubah kode akses.");
          return;
        }
      } else {
        const cur = localStorage.getItem(LOCAL_PIN_KEY) || "bk2026";
        if (oldPin !== cur) {
          showToast("Kode akses lama tidak sesuai.");
          return;
        }
        localStorage.setItem(LOCAL_PIN_KEY, newPin);
      }
      document.getElementById("changePinForm").reset();
      showToast("Kode akses Admin berhasil diperbarui.");
    });
  }

  function syncMatrixFilterButtons() {
    document.querySelectorAll("#matrixPatternFilters [data-pola]").forEach((btn) => {
      const isAll = btn.getAttribute("data-pola") === "ALL";
      const active =
        isAll
          ? state.polaFilter === "ALL" &&
            state.ortuFilter === "ALL" &&
            state.pilihanFilter === "ALL" &&
            state.bingungFilter === "ALL"
          : btn.getAttribute("data-pola") === state.polaFilter;
      btn.classList.toggle("active", active);
    });

    const bingungBtn = document.getElementById("filterBingungBtn");
    if (bingungBtn) {
      bingungBtn.classList.toggle("active", state.bingungFilter !== "ALL");
      const lbl = bingungBtn.querySelector("span");
      if (lbl) {
        lbl.textContent =
          state.bingungFilter === "prioritas"
            ? "★ Prioritas Konseling"
            : state.bingungFilter === "kemampuan"
            ? "Ragu Kemampuan Diri"
            : state.bingungFilter === "mantap"
            ? "Pilihan Mantap"
            : "Masih Bingung";
      }
    }

    const ortuBtn = document.getElementById("filterOrtuMismatchBtn");
    if (ortuBtn) {
      ortuBtn.classList.toggle("active", state.ortuFilter === "Perlu Penyelarasan Ortu");
    }

    const pilihanBtn = document.getElementById("filterPilihanBtn");
    if (pilihanBtn) {
      pilihanBtn.classList.toggle("active", state.pilihanFilter !== "ALL");
      const lbl = pilihanBtn.querySelector("span");
      if (lbl) {
        lbl.textContent =
          state.pilihanFilter === "IPA"
            ? "Pilihan Siswi: IPA"
            : state.pilihanFilter === "IPS"
            ? "Pilihan Siswi: IPS"
            : state.pilihanFilter === "BELUM"
            ? "Belum Memilih"
            : "Pilihan Siswi";
      }
    }
  }

  bindEvents();
  loadPublicData().then(checkExistingAdminSession);
})();
