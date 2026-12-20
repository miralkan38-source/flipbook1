(() => {
  const DATA = window.FLIPBOOK_DATA;
  if (!DATA) return;

  // --- Yardımcı İkonlar ---
  const ICONS = {
    video: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>`,
    audio: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`,
    interactive: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 16.8l-6.2 4.5 2.4-7.4L2 9.4h7.6z"/></svg>`
  };

  const TYPE_LABELS = {
    video: "Video",
    audio: "Ses",
    interactive: "Etkileşimli Etkinlik"
  };

  // --- Durum ---
  const IMG_VER = "?v=hd2";
  const pageUrl = (src) => (src ? `${src}${IMG_VER}` : "");

  const state = {
    singleMode: window.innerWidth < 860,
    spreadIndex: 0, // 0..21 (her yayılım: sağda 10+2i, solda 11+2i)
    pageIndex: 0,   // tek sayfa modunda 0..43
    basePageW: 0,
    basePageH: 0,
    zoom: 1,
    panX: 0,
    panY: 0,
    showHotspots: true,
    soundEnabled: true,
    isFlipping: false,
    mediaFilter: "all",
    activeMediaId: null,
    autoZoomed: false,
    focusedActivityId: null,
    activityState: {}
  };

  const totalSpreads = Math.ceil(DATA.pages.length / 2);

  // --- DOM Elemanları ---
  const el = {
    stage: document.getElementById("stage"),
    viewport: document.getElementById("viewport"),
    bookWrapper: document.getElementById("bookWrapper"),
    book: document.getElementById("book"),
    leftSlot: document.getElementById("leftPageSlot"),
    rightSlot: document.getElementById("rightPageSlot"),
    leftImg: document.getElementById("leftImg"),
    rightImg: document.getElementById("rightImg"),
    leftInteractive: document.getElementById("leftInteractive"),
    rightInteractive: document.getElementById("rightInteractive"),
    leftHotspots: document.getElementById("leftHotspots"),
    rightHotspots: document.getElementById("rightHotspots"),
    flipOverlay: document.getElementById("flipOverlay"),
    flipSheet: document.getElementById("flipSheet"),
    flipFrontImg: document.getElementById("flipFrontImg"),
    flipBackImg: document.getElementById("flipBackImg"),

    sectionLabel: document.getElementById("currentSectionLabel"),
    pageInput: document.getElementById("pageInput"),
    pageSlider: document.getElementById("pageSlider"),
    spreadMediaPills: document.getElementById("spreadMediaPills"),

    navNext: document.getElementById("navNext"),
    navPrev: document.getElementById("navPrev"),
    btnFirst: document.getElementById("btnFirst"),
    btnPrev: document.getElementById("btnPrev"),
    btnNext: document.getElementById("btnNext"),
    btnLast: document.getElementById("btnLast"),

    btnZoomOut: document.getElementById("btnZoomOut"),
    btnZoomReset: document.getElementById("btnZoomReset"),
    btnZoomIn: document.getElementById("btnZoomIn"),
    btnHotspots: document.getElementById("btnHotspots"),
    btnViewMode: document.getElementById("btnViewMode"),
    btnSound: document.getElementById("btnSound"),
    btnFullscreen: document.getElementById("btnFullscreen"),

    btnDrawer: document.getElementById("btnDrawer"),
    btnDrawerClose: document.getElementById("btnDrawerClose"),
    drawer: document.getElementById("drawer"),
    drawerBackdrop: document.getElementById("drawerBackdrop"),
    tabSections: document.getElementById("tabSections"),
    mediaList: document.getElementById("mediaList"),
    thumbsGrid: document.getElementById("thumbsGrid"),

    audioDock: document.getElementById("audioDock"),
    audioTitleTr: document.getElementById("audioTitleTr"),
    audioTitleAr: document.getElementById("audioTitleAr"),
    audioPageTag: document.getElementById("audioPageTag"),
    audioPlayer: document.getElementById("audioPlayer"),
    btnAudioPlay: document.getElementById("btnAudioPlay"),
    iconAudioPlay: document.getElementById("iconAudioPlay"),
    btnAudioBack: document.getElementById("btnAudioBack"),
    audioCurrentTime: document.getElementById("audioCurrentTime"),
    audioDuration: document.getElementById("audioDuration"),
    audioSeek: document.getElementById("audioSeek"),
    btnAudioFit: document.getElementById("btnAudioFit"),
    btnAudioSpeed: document.getElementById("btnAudioSpeed"),
    btnAudioMute: document.getElementById("btnAudioMute"),
    btnAudioClose: document.getElementById("btnAudioClose"),

    mediaModal: document.getElementById("mediaModal"),
    modalCard: document.getElementById("modalCard"),
    modalTypeBadge: document.getElementById("modalTypeBadge"),
    modalTitleTr: document.getElementById("modalTitleTr"),
    modalTitleAr: document.getElementById("modalTitleAr"),
    modalPageNum: document.getElementById("modalPageNum"),
    btnVideoSpeed: document.getElementById("btnVideoSpeed"),
    modalExternalLink: document.getElementById("modalExternalLink"),
    videoStage: document.getElementById("videoStage"),
    modalVideo: document.getElementById("modalVideo"),
    iframeStage: document.getElementById("iframeStage"),
    modalIframe: document.getElementById("modalIframe"),
    modalLoader: document.getElementById("modalLoader"),
    offlineNotice: document.getElementById("offlineNotice"),
    offlineFolderPath: document.getElementById("offlineFolderPath"),
    btnRetryOnline: document.getElementById("btnRetryOnline"),
    offlineExternalBtn: document.getElementById("offlineExternalBtn"),
    modalHint: document.getElementById("modalHint"),
    modalSiblings: document.getElementById("modalSiblings"),
    btnModalClose: document.getElementById("btnModalClose")
  };

  // --- Sayfa Çevirme Sesi (Web Audio API ile yumuşak kağıt hışırtısı) ---
  let audioCtx = null;
  function playFlipSound() {
    if (!state.soundEnabled) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();

      const duration = 0.22;
      const sampleRate = audioCtx.sampleRate;
      const length = Math.floor(sampleRate * duration);
      const buffer = audioCtx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.sin(Math.PI * t) * Math.pow(1 - t, 1.3);
        data[i] = (Math.random() * 2 - 1) * env * 0.14;
      }

      const noise = audioCtx.createBufferSource();
      noise.buffer = buffer;

      const filter = audioCtx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1400, audioCtx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(650, audioCtx.currentTime + duration);
      filter.Q.value = 0.9;

      const gain = audioCtx.createGain();
      gain.gain.value = 0.7;

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(audioCtx.destination);
      noise.start();
    } catch (_) {
      // Ses engellenirse sessiz devam et
    }
  }

  function playUiTone(kind) {
    if (!state.soundEnabled) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const now = audioCtx.currentTime;

      const playNote = (freq, startOffset, dur, peakGain, type = "sine") => {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + startOffset);
        g.gain.setValueAtTime(0.0001, now + startOffset);
        g.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
        osc.connect(g);
        g.connect(audioCtx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + dur + 0.02);
      };

      if (kind === "select") {
        playNote(620, 0, 0.08, 0.06, "sine");
      } else if (kind === "success") {
        playNote(523.25, 0, 0.16, 0.08, "triangle");
        playNote(659.25, 0.09, 0.18, 0.08, "triangle");
        playNote(783.99, 0.18, 0.28, 0.09, "triangle");
      } else if (kind === "partial") {
        playNote(440, 0, 0.14, 0.06, "sine");
        playNote(370, 0.11, 0.18, 0.06, "sine");
      }
    } catch (_) {
      // Sessiz devam
    }
  }

  // --- Yardımcı Fonksiyonlar ---
  function getPageObjByBookPage(bookPage) {
    return DATA.pages.find((p) => p.bookPage === bookPage);
  }

  function getHotspotsForPage(bookPage) {
    return DATA.hotspots.filter((h) => h.bookPage === bookPage);
  }

  function getInteractiveActivitiesForPage(bookPage) {
    return (DATA.interactiveActivities || []).filter((a) => a.bookPage === bookPage);
  }

  function getSectionForPage(bookPage) {
    return (
      DATA.sections.find((s) => bookPage >= s.startPage && bookPage <= s.endPage) ||
      DATA.sections[0]
    );
  }

  function getCurrentPages() {
    if (state.singleMode) {
      return {
        right: DATA.pages[state.pageIndex],
        left: null
      };
    }
    const rightIdx = state.spreadIndex * 2;
    const leftIdx = rightIdx + 1;
    return {
      right: DATA.pages[rightIdx] || null,
      left: DATA.pages[leftIdx] || null
    };
  }

  // --- Kitap Boyutlandırma (Viewport'a kusursuz sığdırma) ---
  function layoutBook() {
    const rect = el.viewport.getBoundingClientRect();
    const padX = window.innerWidth < 900 ? 24 : 156;
    const padY = window.innerWidth < 900 ? 24 : 40;
    const availW = Math.max(240, rect.width - padX);
    const availH = Math.max(260, rect.height - padY);

    const cur = getCurrentPages();
    const refP = cur.right || DATA.pages[0];
    const aspect = refP ? refP.width / refP.height : 2211 / 3118;
    let pageH, pageW;

    if (state.singleMode) {
      pageH = availH;
      pageW = pageH * aspect;
      if (pageW > availW) {
        pageW = availW;
        pageH = pageW / aspect;
      }
      el.book.classList.add("single-mode");
    } else {
      pageH = availH;
      pageW = pageH * aspect;
      if (pageW * 2 > availW) {
        pageW = availW / 2;
        pageH = pageW / aspect;
      }
      el.book.classList.remove("single-mode");
    }

    state.basePageW = Math.floor(pageW);
    state.basePageH = Math.floor(pageH);
    applyTransform();
  }

  function applyTransform() {
    // Gerçek CSS genişlik/yükseklik ile yakınlaştırma (GPU bitmap bulanıklığını önler)
    const wPx = `${Math.round(state.basePageW * state.zoom)}px`;
    const hPx = `${Math.round(state.basePageH * state.zoom)}px`;
    el.rightSlot.style.width = wPx;
    el.rightSlot.style.height = hPx;
    if (!state.singleMode) {
      el.leftSlot.style.width = wPx;
      el.leftSlot.style.height = hPx;
    }

    const px = Math.round(state.panX);
    const py = Math.round(state.panY);
    el.bookWrapper.style.transform = px || py ? `translate(${px}px, ${py}px)` : "";
    el.btnZoomReset.textContent = `${Math.round(state.zoom * 100)}%`;
    el.viewport.classList.toggle("zoomed", state.zoom > 1.01);
    if (el.btnAudioFit) {
      el.btnAudioFit.classList.toggle("hidden", state.zoom <= 1.05);
    }
    document.querySelectorAll(".ia-btn-zoom").forEach((btn) => {
      const isFocused = state.zoom > 1.05 && state.focusedActivityId === btn.dataset.actId;
      btn.classList.toggle("is-active", isFocused);
      btn.title = isFocused ? "Tam görünüme dön (100%)" : "Etkinliğe yakınlaştır";
    });
  }

  let focusAnimTimer = null;
  function triggerSmoothFocus() {
    el.bookWrapper.classList.add("smooth-focus");
    clearTimeout(focusAnimTimer);
    focusAnimTimer = setTimeout(() => {
      el.bookWrapper.classList.remove("smooth-focus");
    }, 460);
  }

  function setZoom(nextZoom, smooth = false) {
    const prevZoom = state.zoom;
    const clamped = Math.min(3, Math.max(1, Number(nextZoom.toFixed(2))));
    if (smooth) triggerSmoothFocus();
    state.zoom = clamped;
    if (clamped <= 1.01) {
      state.panX = 0;
      state.panY = 0;
      state.autoZoomed = false;
      state.focusedActivityId = null;
    } else if (prevZoom > 1.01) {
      const ratio = clamped / prevZoom;
      state.panX *= ratio;
      state.panY *= ratio;
    }
    applyTransform();
  }

  function zoomToRegion(bookPage, region, options = {}) {
    if (!region) return;
    const { reserveBottom = 108, actId = null } = options;
    const cur = getCurrentPages();
    const isRight = cur.right && cur.right.bookPage === bookPage;
    const isLeft = !state.singleMode && cur.left && cur.left.bookPage === bookPage;
    if (!isRight && !isLeft) return;

    const slot = isLeft ? el.leftSlot : el.rightSlot;
    const pageW = state.basePageW || parseFloat(slot.style.width) || slot.offsetWidth;
    const pageH = state.basePageH || parseFloat(slot.style.height) || slot.offsetHeight;
    if (!pageW || !pageH) return;

    const stageRect = el.stage.getBoundingClientRect();
    const padX = window.innerWidth < 900 ? 24 : 140;
    const padTop = 20;
    const availW = Math.max(220, stageRect.width - padX);
    const availH = Math.max(200, stageRect.height - padTop - reserveBottom);

    const regW = region.w * pageW;
    const regH = region.h * pageH;
    const fitZ = Math.min(availW / regW, availH / regH);
    const targetZoom = Math.min(2.6, Math.max(1.42, Number(fitZ.toFixed(2))));

    const slotOffsetX = state.singleMode ? 0 : isLeft ? -pageW / 2 : pageW / 2;
    const bx = slotOffsetX + (region.x + region.w / 2 - 0.5) * pageW;
    const by = (region.y + region.h / 2 - 0.5) * pageH;

    // Etkinliği yüzen ses çubuğunun üstünde ortala
    const verticalBias = -(reserveBottom - padTop) / 2;

    triggerSmoothFocus();
    state.zoom = targetZoom;
    state.panX = Math.round(-targetZoom * bx);
    state.panY = Math.round(-targetZoom * by + verticalBias);
    state.autoZoomed = true;
    state.focusedActivityId = actId;
    applyTransform();
  }

  function focusActivity(act, toggleIfActive = false) {
    if (!act || !act.focusRegion) return;
    if (toggleIfActive && state.zoom > 1.05 && state.focusedActivityId === act.id) {
      setZoom(1, true);
      return;
    }
    const dockOpen = !el.audioDock.classList.contains("hidden");
    zoomToRegion(act.bookPage, act.focusRegion, {
      reserveBottom: dockOpen ? 116 : 36,
      actId: act.id
    });
  }

  // --- Karekod Hotspot Katmanı Oluşturma ---
  function renderHotspots(container, pageObj) {
    container.innerHTML = "";
    if (!pageObj) return;

    const list = getHotspotsForPage(pageObj.bookPage);
    list.forEach((hs) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `qr-hotspot type-${hs.type}`;
      if (hs.rotated) btn.classList.add("rotated");
      if (hs.x < 0.22) btn.classList.add("align-left");
      else if (hs.x + hs.w > 0.78) btn.classList.add("align-right");

      btn.style.left = `${(hs.x * 100).toFixed(3)}%`;
      btn.style.top = `${(hs.y * 100).toFixed(3)}%`;
      btn.style.width = `${(hs.w * 100).toFixed(3)}%`;
      btn.style.height = `${(hs.h * 100).toFixed(3)}%`;
      btn.setAttribute("aria-label", `${hs.titleTr} (${hs.titleAr}) — Açmak için tıklayın`);

      btn.innerHTML = `
        <span class="hotspot-pin" aria-hidden="true">${ICONS[hs.type]}</span>
        <span class="hotspot-tooltip">
          <span class="tooltip-dot"></span>
          <span>${hs.titleTr}</span>
          <span class="ar-text" style="color:#64748b;font-weight:500;">${hs.titleAr}</span>
        </span>
      `;

      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openMedia(hs);
      });

      container.appendChild(btn);
    });
  }

  // --- Sayfa İçi Etkileşimli Dinleme / Seçme Motoru Köprüsü ---
  const IE = window.InteractiveEngine;
  if (IE) {
    IE.init({
      getActivities: () => DATA.interactiveActivities || [],
      getHotspotById: (id) => DATA.hotspots.find((h) => h.id === id) || null,
      getActivityStore: () => state.activityState,
      getZoom: () => state.zoom,
      getFocusedActivityId: () => state.focusedActivityId,
      focusActivity: (act, toggle) => focusActivity(act, toggle),
      pauseAudioDock: () => {
        if (!el.audioPlayer.paused) {
          el.audioPlayer.pause();
          IE.clearAudioDockSyncUI();
        }
      },
      playTone: (kind) => playUiTone(kind)
    });
  }

  function stopClip() {
    if (IE) IE.stopClip();
  }

  function clearAudioDockSyncUI() {
    if (IE) IE.clearAudioDockSyncUI();
  }

  function updateAudioDockSyncUI() {
    if (!IE) return;
    const playing = !el.audioPlayer.paused && !el.audioPlayer.ended;
    IE.updateAudioDockSyncUI(state.activeMediaId, el.audioPlayer.currentTime, playing);
  }

  function renderInteractiveActivities(container, pageObj) {
    if (!pageObj || !IE) {
      container.innerHTML = "";
      return;
    }
    IE.renderPage(container, pageObj.bookPage);
    updateAudioDockSyncUI();
  }

  // --- Sayfaları Ekrana Basma ---
  function renderCurrentView() {
    layoutBook();
    const { right, left } = getCurrentPages();

    if (right) {
      el.rightImg.src = pageUrl(right.image);
      el.rightImg.alt = `Sayfa ${right.bookPage}`;
      renderHotspots(el.rightHotspots, right);
      renderInteractiveActivities(el.rightInteractive, right);
    } else {
      el.rightInteractive.innerHTML = "";
    }
    if (!state.singleMode && left) {
      el.leftImg.src = pageUrl(left.image);
      el.leftImg.alt = `Sayfa ${left.bookPage}`;
      renderHotspots(el.leftHotspots, left);
      renderInteractiveActivities(el.leftInteractive, left);
    } else {
      el.leftHotspots.innerHTML = "";
      el.leftInteractive.innerHTML = "";
    }

    el.book.classList.toggle("hotspots-visible", state.showHotspots);

    // Üst bölüm etiketi
    const refPage = right ? right.bookPage : 10;
    const sec = getSectionForPage(refPage);
    el.sectionLabel.innerHTML = `${sec.titleTr} · <span class="ar-text">${sec.titleAr}</span>`;

    // Sayfa numarası & slider
    if (state.singleMode) {
      el.pageInput.value = `${right.bookPage}`;
      el.pageSlider.max = String(DATA.pages.length - 1);
      el.pageSlider.value = String(state.pageIndex);
    } else {
      el.pageInput.value = left ? `${right.bookPage}–${left.bookPage}` : `${right.bookPage}`;
      el.pageSlider.max = String(totalSpreads - 1);
      el.pageSlider.value = String(state.spreadIndex);
    }

    // İleri / Geri buton durumları
    const atStart = state.singleMode ? state.pageIndex === 0 : state.spreadIndex === 0;
    const atEnd = state.singleMode
      ? state.pageIndex === DATA.pages.length - 1
      : state.spreadIndex === totalSpreads - 1;

    el.navPrev.disabled = atStart;
    el.btnPrev.disabled = atStart;
    el.btnFirst.disabled = atStart;
    el.navNext.disabled = atEnd;
    el.btnNext.disabled = atEnd;
    el.btnLast.disabled = atEnd;

    // Mevcut yayılımdaki karekod kısayolları
    const visibleHotspots = [
      ...(right ? getHotspotsForPage(right.bookPage) : []),
      ...(!state.singleMode && left ? getHotspotsForPage(left.bookPage) : [])
    ];
    renderQuickMediaPills(visibleHotspots);

    // Çekmecedeki aktif öğeleri güncelle
    updateDrawerActiveStates(refPage);

    // Komşu sayfaları önceden yükle
    preloadAdjacentPages();
  }

  function renderQuickMediaPills(list) {
    el.spreadMediaPills.innerHTML = "";
    if (!list.length) {
      el.spreadMediaPills.innerHTML = `<span class="no-media-note">Bu sayfada karekod yok</span>`;
      return;
    }
    list.forEach((hs) => {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = `quick-media-pill ${hs.type}`;
      pill.innerHTML = `${ICONS[hs.type]}<span>${hs.titleTr}</span>`;
      pill.title = `${hs.titleTr} (${hs.titleAr})`;
      pill.addEventListener("click", () => openMedia(hs));
      el.spreadMediaPills.appendChild(pill);
    });
  }

  function preloadAdjacentPages() {
    const pagesToPreload = [];
    if (state.singleMode) {
      [state.pageIndex - 1, state.pageIndex + 1, state.pageIndex + 2].forEach((i) => {
        if (DATA.pages[i]) pagesToPreload.push(DATA.pages[i].image);
      });
    } else {
      [state.spreadIndex - 1, state.spreadIndex + 1].forEach((s) => {
        if (s >= 0 && s < totalSpreads) {
          const r = DATA.pages[s * 2];
          const l = DATA.pages[s * 2 + 1];
          if (r) pagesToPreload.push(r.image);
          if (l) pagesToPreload.push(l.image);
        }
      });
    }
    pagesToPreload.forEach((src) => {
      const img = new Image();
      img.src = pageUrl(src);
    });
  }

  // --- 3D Sayfa Çevirme Geçişi ---
  function goToSpread(targetSpread, animate = true) {
    const clamped = Math.max(0, Math.min(totalSpreads - 1, targetSpread));
    if (clamped === state.spreadIndex || state.isFlipping) return;
    stopClip();
    if (state.autoZoomed) {
      state.zoom = 1;
      state.panX = 0;
      state.panY = 0;
      state.autoZoomed = false;
      state.focusedActivityId = null;
      applyTransform();
    }

    const direction = clamped > state.spreadIndex ? "next" : "prev";

    if (!animate || state.singleMode || state.zoom > 1.01) {
      state.spreadIndex = clamped;
      state.pageIndex = clamped * 2;
      renderCurrentView();
      return;
    }

    state.isFlipping = true;
    playFlipSound();

    const oldRight = DATA.pages[state.spreadIndex * 2];
    const oldLeft = DATA.pages[state.spreadIndex * 2 + 1];
    const newRight = DATA.pages[clamped * 2];
    const newLeft = DATA.pages[clamped * 2 + 1];

    el.flipSheet.className = "flip-sheet";
    if (direction === "next") {
      // RTL Sonraki: Sol sayfa soldan sağa çevrilir -> altından yeni sol görünür, arkasından yeni sağ gelir
      el.flipSheet.classList.add("dir-next");
      el.flipFrontImg.src = pageUrl(oldLeft.image);
      el.flipBackImg.src = pageUrl(newRight.image);
      el.leftImg.src = pageUrl(newLeft.image);
      el.leftHotspots.innerHTML = "";
      el.leftInteractive.innerHTML = "";
    } else {
      // RTL Önceki: Sağ sayfa sağdan sola çevrilir -> altından yeni sağ görünür, arkasından yeni sol gelir
      el.flipSheet.classList.add("dir-prev");
      el.flipFrontImg.src = pageUrl(oldRight.image);
      el.flipBackImg.src = pageUrl(newLeft.image);
      el.rightImg.src = pageUrl(newRight.image);
      el.rightHotspots.innerHTML = "";
      el.rightInteractive.innerHTML = "";
    }

    el.flipOverlay.classList.add("active");
    // Reflow tetikle
    void el.flipSheet.offsetWidth;
    el.flipSheet.classList.add("flipped");

    setTimeout(() => {
      state.spreadIndex = clamped;
      state.pageIndex = clamped * 2;
      el.flipOverlay.classList.remove("active");
      el.flipSheet.className = "flip-sheet";
      state.isFlipping = false;
      renderCurrentView();
    }, 570);
  }

  function goToSinglePage(targetIdx, animate = true) {
    const clamped = Math.max(0, Math.min(DATA.pages.length - 1, targetIdx));
    if (clamped === state.pageIndex) return;
    stopClip();
    if (state.autoZoomed) {
      state.zoom = 1;
      state.panX = 0;
      state.panY = 0;
      state.autoZoomed = false;
      state.focusedActivityId = null;
      applyTransform();
    }
    const dir = clamped > state.pageIndex ? "slide-next" : "slide-prev";
    state.pageIndex = clamped;
    state.spreadIndex = Math.floor(clamped / 2);
    if (animate) {
      playFlipSound();
      el.book.classList.remove("slide-next", "slide-prev");
      void el.book.offsetWidth;
      el.book.classList.add(dir);
    }
    renderCurrentView();
  }

  function stepNext() {
    if (state.singleMode) goToSinglePage(state.pageIndex + 1);
    else goToSpread(state.spreadIndex + 1);
  }

  function stepPrev() {
    if (state.singleMode) goToSinglePage(state.pageIndex - 1);
    else goToSpread(state.spreadIndex - 1);
  }

  function jumpToBookPage(bookPage, animate = true) {
    const clamped = Math.max(DATA.firstBookPage, Math.min(DATA.lastBookPage, bookPage));
    const idx = clamped - DATA.firstBookPage;
    if (state.singleMode) {
      goToSinglePage(idx, animate);
    } else {
      const sp = Math.floor(idx / 2);
      if (sp === state.spreadIndex) renderCurrentView();
      else goToSpread(sp, animate);
    }
  }

  // --- Medya Oynatıcıları (Çevrimdışı HTML5 Ses & Video · Etkileşimli Etkinlik) ---
  const SPEEDS = [1, 1.25, 0.75];
  let audioSpeedIdx = 0;
  let videoSpeedIdx = 0;
  let currentModalHotspot = null;

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function updateAudioPlayIcon() {
    const playing = !el.audioPlayer.paused && !el.audioPlayer.ended;
    el.iconAudioPlay.innerHTML = playing
      ? `<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>`
      : `<path d="M8 5.14v14l11-7-11-7z"/>`;
  }

  function loadInteractiveIntoModal(hs, forceOnline = false) {
    el.videoStage.classList.add("hidden");
    el.btnVideoSpeed.classList.add("hidden");
    el.modalExternalLink.href = hs.url;
    el.modalExternalLink.classList.remove("hidden");

    const hasLocal = Boolean(hs.localSrc);
    if (hasLocal) {
      el.modalExternalLink.href = hs.localSrc;
      el.offlineNotice.classList.add("hidden");
      el.iframeStage.classList.remove("hidden");
      el.modalLoader.classList.remove("loaded");
      el.modalIframe.onload = () => el.modalLoader.classList.add("loaded");
      el.modalIframe.src = hs.localSrc;
      el.modalHint.textContent = "Çevrimdışı yerel etkileşimli etkinlikten açılıyor (internet gerektirmez).";
      return;
    }

    if (!navigator.onLine && !forceOnline) {
      el.iframeStage.classList.add("hidden");
      el.modalIframe.src = "about:blank";
      el.offlineFolderPath.textContent = hs.activityFolder || "activities/etkinlik";
      el.offlineExternalBtn.href = hs.url;
      el.offlineNotice.classList.remove("hidden");
      el.modalHint.textContent = "Bu etkinlik Articulate 360 bulutunda barındırılıyor.";
      return;
    }

    el.offlineNotice.classList.add("hidden");
    el.iframeStage.classList.remove("hidden");
    el.modalLoader.classList.remove("loaded");
    el.modalIframe.onload = () => el.modalLoader.classList.add("loaded");
    el.modalIframe.src = hs.embedUrl || hs.url;
    el.modalHint.innerHTML = `İçerik görüntülenmezse sağ üstteki <strong>Yeni Sekmede Aç</strong> düğmesini kullanabilirsiniz.`;
  }

  function openMedia(hs) {
    state.activeMediaId = hs.id;
    stopClip();

    if (hs.type === "audio") {
      // Çevrimdışı yerel HTML5 ses oynatıcı (sayfayı kapatmadan dinleme)
      closeModal();
      el.audioTitleTr.textContent = hs.titleTr;
      el.audioTitleAr.textContent = hs.titleAr;
      el.audioPageTag.textContent = `Sayfa ${hs.bookPage}`;

      audioSpeedIdx = 0;
      el.btnAudioSpeed.textContent = "1x";
      el.audioPlayer.pause();
      el.audioPlayer.src = hs.localSrc;
      el.audioPlayer.playbackRate = 1;
      el.audioCurrentTime.textContent = "0:00";
      el.audioDuration.textContent = "0:00";
      el.audioSeek.value = "0";
      el.audioDock.classList.remove("hidden");

      el.audioPlayer.play().catch(() => {});
      updateAudioPlayIcon();

      // Ses ikonuna tıklanınca ilgili dinleme etkinliğine yumuşakça yakınlaştır
      const linkedAct = (DATA.interactiveActivities || []).find(
        (a) => a.linkedHotspotId === hs.id
      );
      if (linkedAct && linkedAct.focusRegion) {
        requestAnimationFrame(() => {
          zoomToRegion(hs.bookPage, linkedAct.focusRegion, {
            reserveBottom: 118,
            actId: linkedAct.id
          });
        });
      }
      return;
    }

    // Video veya Etkileşimli Etkinlik
    closeAudioDock();
    currentModalHotspot = hs;

    el.modalCard.classList.toggle("mode-interactive", hs.type === "interactive");
    el.modalTypeBadge.className = `media-badge ${hs.type}`;
    el.modalTypeBadge.innerHTML = `${ICONS[hs.type]} ${TYPE_LABELS[hs.type]}`;
    el.modalTitleTr.textContent = hs.titleTr;
    el.modalTitleAr.textContent = hs.titleAr;
    el.modalPageNum.textContent = `Sayfa ${hs.bookPage}`;

    if (hs.type === "video") {
      el.iframeStage.classList.add("hidden");
      el.offlineNotice.classList.add("hidden");
      el.modalIframe.src = "about:blank";
      el.modalExternalLink.classList.add("hidden");

      videoSpeedIdx = 0;
      el.btnVideoSpeed.textContent = "Hız: 1x";
      el.btnVideoSpeed.classList.remove("hidden");
      el.videoStage.classList.remove("hidden");

      el.modalVideo.pause();
      el.modalVideo.src = hs.localSrc;
      el.modalVideo.playbackRate = 1;
      el.modalVideo.currentTime = 0;
      el.modalVideo.play().catch(() => {});
      el.modalHint.textContent = "Çevrimdışı yerel video dosyasından oynatılıyor (internet gerektirmez).";
    } else {
      el.modalVideo.pause();
      el.modalVideo.removeAttribute("src");
      loadInteractiveIntoModal(hs, false);
    }

    // Aynı sayfadaki diğer içeriklere hızlı geçiş
    const siblings = getHotspotsForPage(hs.bookPage).filter((item) => item.id !== hs.id);
    el.modalSiblings.innerHTML = "";
    siblings.forEach((sib) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `quick-media-pill ${sib.type}`;
      b.innerHTML = `${ICONS[sib.type]}<span>${sib.titleTr}</span>`;
      b.addEventListener("click", () => openMedia(sib));
      el.modalSiblings.appendChild(b);
    });

    el.mediaModal.classList.remove("hidden");
  }

  function closeAudioDock() {
    el.audioPlayer.pause();
    el.audioPlayer.removeAttribute("src");
    el.audioPlayer.load();
    el.audioDock.classList.add("hidden");
    updateAudioPlayIcon();
    clearAudioDockSyncUI();
  }

  function closeModal() {
    el.modalVideo.pause();
    el.modalVideo.removeAttribute("src");
    el.modalVideo.load();
    el.modalIframe.src = "about:blank";
    el.mediaModal.classList.add("hidden");
    currentModalHotspot = null;
  }

  // Yerel HTML5 Ses Oynatıcı Kontrolleri
  el.btnAudioPlay.addEventListener("click", () => {
    if (el.audioPlayer.paused) el.audioPlayer.play().catch(() => {});
    else el.audioPlayer.pause();
  });

  el.btnAudioBack.addEventListener("click", () => {
    el.audioPlayer.currentTime = Math.max(0, el.audioPlayer.currentTime - 5);
  });

  el.btnAudioSpeed.addEventListener("click", () => {
    audioSpeedIdx = (audioSpeedIdx + 1) % SPEEDS.length;
    const rate = SPEEDS[audioSpeedIdx];
    el.audioPlayer.playbackRate = rate;
    el.btnAudioSpeed.textContent = `${rate}x`;
  });

  if (el.btnAudioFit) {
    el.btnAudioFit.addEventListener("click", () => setZoom(1, true));
  }

  el.btnAudioMute.addEventListener("click", () => {
    el.audioPlayer.muted = !el.audioPlayer.muted;
    el.btnAudioMute.classList.toggle("active", el.audioPlayer.muted);
  });

  el.audioPlayer.addEventListener("play", () => {
    stopClip();
    updateAudioPlayIcon();
    updateAudioDockSyncUI();
  });
  el.audioPlayer.addEventListener("pause", () => {
    updateAudioPlayIcon();
    clearAudioDockSyncUI();
  });
  el.audioPlayer.addEventListener("ended", () => {
    updateAudioPlayIcon();
    clearAudioDockSyncUI();
  });

  el.audioPlayer.addEventListener("loadedmetadata", () => {
    el.audioDuration.textContent = formatTime(el.audioPlayer.duration);
    el.audioSeek.max = String(el.audioPlayer.duration || 100);
  });

  el.audioPlayer.addEventListener("timeupdate", () => {
    el.audioCurrentTime.textContent = formatTime(el.audioPlayer.currentTime);
    if (!el.audioSeek.matches(":active")) {
      el.audioSeek.value = String(el.audioPlayer.currentTime);
    }
    updateAudioDockSyncUI();
  });

  el.audioSeek.addEventListener("input", () => {
    el.audioPlayer.currentTime = Number(el.audioSeek.value);
  });

  // Video hızı ve çevrimdışı tekrar deneme
  el.btnVideoSpeed.addEventListener("click", () => {
    videoSpeedIdx = (videoSpeedIdx + 1) % SPEEDS.length;
    const rate = SPEEDS[videoSpeedIdx];
    el.modalVideo.playbackRate = rate;
    el.btnVideoSpeed.textContent = `Hız: ${rate}x`;
  });

  el.btnRetryOnline.addEventListener("click", () => {
    if (currentModalHotspot) loadInteractiveIntoModal(currentModalHotspot, true);
  });

  // --- Çekmece (Bölümler, Medya Dizini, Sayfa Önizlemeleri) ---
  function buildDrawer() {
    // 1) Bölümler
    el.tabSections.innerHTML = "";
    DATA.sections.forEach((sec) => {
      const mediaCount = DATA.hotspots.filter(
        (h) => h.bookPage >= sec.startPage && h.bookPage <= sec.endPage
      ).length;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "section-item";
      btn.dataset.start = String(sec.startPage);
      btn.dataset.end = String(sec.endPage);
      btn.innerHTML = `
        <div class="section-item-titles">
          <strong>${sec.titleTr}</strong>
          <span class="ar-text">${sec.titleAr}</span>
        </div>
        <span class="section-page-badge">s. ${sec.startPage}–${sec.endPage}${mediaCount ? ` · ${mediaCount}` : ""}</span>
      `;
      btn.addEventListener("click", () => {
        jumpToBookPage(sec.startPage, false);
        closeDrawer();
      });
      el.tabSections.appendChild(btn);
    });

    // 2) Medya Dizini
    renderMediaList();

    // 3) Sayfa Önizlemeleri (22 Çift Sayfa Yayılımı)
    el.thumbsGrid.innerHTML = "";
    for (let s = 0; s < totalSpreads; s++) {
      const rPage = DATA.pages[s * 2];
      const lPage = DATA.pages[s * 2 + 1];
      const spHotspots = [
        ...getHotspotsForPage(rPage.bookPage),
        ...(lPage ? getHotspotsForPage(lPage.bookPage) : [])
      ];

      const card = document.createElement("button");
      card.type = "button";
      card.className = "thumb-card";
      card.dataset.spread = String(s);

      const dotsHtml = spHotspots
        .map((h) => `<span class="thumb-dot ${h.type}" title="${h.titleTr}"></span>`)
        .join("");

      // RTL: solda tek sayfa (lPage), sağda çift sayfa (rPage)
      card.innerHTML = `
        <div class="thumb-spread-imgs">
          <img src="${pageUrl(lPage ? lPage.thumb : rPage.thumb)}" alt="s.${lPage ? lPage.bookPage : rPage.bookPage}" loading="lazy" />
          <img src="${pageUrl(rPage.thumb)}" alt="s.${rPage.bookPage}" loading="lazy" />
        </div>
        <div class="thumb-meta">
          <span>s. ${rPage.bookPage}–${lPage ? lPage.bookPage : rPage.bookPage}</span>
          <span class="thumb-dots">${dotsHtml}</span>
        </div>
      `;
      card.addEventListener("click", () => {
        jumpToBookPage(rPage.bookPage, false);
        closeDrawer();
      });
      el.thumbsGrid.appendChild(card);
    }
  }

  function renderMediaList() {
    el.mediaList.innerHTML = "";
    const filtered =
      state.mediaFilter === "all"
        ? DATA.hotspots
        : DATA.hotspots.filter((h) => h.type === state.mediaFilter);

    filtered.forEach((hs) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "media-row";
      row.innerHTML = `
        <div class="media-row-left">
          <span class="media-icon-circle ${hs.type}">${ICONS[hs.type]}</span>
          <div class="media-row-text">
            <strong>${hs.titleTr}</strong>
            <span class="ar-text">${hs.titleAr}</span>
          </div>
        </div>
        <span class="page-chip">s. ${hs.bookPage}</span>
      `;
      row.addEventListener("click", () => {
        jumpToBookPage(hs.bookPage, false);
        closeDrawer();
        openMedia(hs);
      });
      el.mediaList.appendChild(row);
    });
  }

  function updateDrawerActiveStates(refPage) {
    el.tabSections.querySelectorAll(".section-item").forEach((item) => {
      const st = Number(item.dataset.start);
      const en = Number(item.dataset.end);
      item.classList.toggle("active", refPage >= st && refPage <= en);
    });
    el.thumbsGrid.querySelectorAll(".thumb-card").forEach((card) => {
      card.classList.toggle("active", Number(card.dataset.spread) === state.spreadIndex);
    });
  }

  function openDrawer() {
    el.drawer.classList.add("open");
    el.drawer.setAttribute("aria-hidden", "false");
    el.drawerBackdrop.classList.remove("hidden");
  }

  function closeDrawer() {
    el.drawer.classList.remove("open");
    el.drawer.setAttribute("aria-hidden", "true");
    el.drawerBackdrop.classList.add("hidden");
  }

  // --- Olay Dinleyicileri ---
  el.navNext.addEventListener("click", stepNext);
  el.btnNext.addEventListener("click", stepNext);
  el.navPrev.addEventListener("click", stepPrev);
  el.btnPrev.addEventListener("click", stepPrev);

  el.btnFirst.addEventListener("click", () => jumpToBookPage(DATA.firstBookPage, false));
  el.btnLast.addEventListener("click", () => jumpToBookPage(DATA.lastBookPage, false));

  el.pageSlider.addEventListener("input", (e) => {
    const val = Number(e.target.value);
    if (state.singleMode) goToSinglePage(val, false);
    else goToSpread(val, false);
  });

  el.pageInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const parsed = parseInt(el.pageInput.value.replace(/[^0-9]/g, ""), 10);
      if (!isNaN(parsed)) jumpToBookPage(parsed, false);
      el.pageInput.blur();
    }
  });

  el.pageInput.addEventListener("focus", () => el.pageInput.select());

  // Zoom
  el.btnZoomIn.addEventListener("click", () => setZoom(state.zoom + 0.25));
  el.btnZoomOut.addEventListener("click", () => setZoom(state.zoom - 0.25));
  el.btnZoomReset.addEventListener("click", () => setZoom(1));

  el.viewport.addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.16 : -0.16;
        setZoom(state.zoom + delta);
      }
    },
    { passive: false }
  );

  // Yakınlaştırıldığında sürükleyerek kaydırma
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startPanX = 0;
  let startPanY = 0;

  el.viewport.addEventListener("mousedown", (e) => {
    if (state.zoom <= 1.01 || e.target.closest(".qr-hotspot, .interactive-el")) return;
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    startPanX = state.panX;
    startPanY = state.panY;
    el.viewport.classList.add("dragging");
  });

  window.addEventListener("mousemove", (e) => {
    if (!isDragging) return;
    state.panX = startPanX + (e.clientX - dragStartX);
    state.panY = startPanY + (e.clientY - dragStartY);
    applyTransform();
  });

  window.addEventListener("mouseup", () => {
    if (!isDragging) return;
    isDragging = false;
    el.viewport.classList.remove("dragging");
  });

  // Çift tıklama ile hızlı yakınlaştırma
  el.book.addEventListener("dblclick", (e) => {
    if (e.target.closest(".qr-hotspot, .interactive-el")) return;
    setZoom(state.zoom > 1.1 ? 1 : 1.75);
  });

  // Dokunmatik kaydırma (Swipe)
  let touchStartX = 0;
  let touchStartY = 0;
  let touchIgnored = false;
  el.stage.addEventListener(
    "touchstart",
    (e) => {
      touchIgnored =
        Boolean(e.target.closest(".qr-hotspot, .interactive-el")) ||
        document.body.classList.contains("ia-is-dragging");
      if (!touchIgnored && e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      }
    },
    { passive: true }
  );

  el.stage.addEventListener(
    "touchend",
    (e) => {
      if (touchIgnored || state.zoom > 1.05 || e.changedTouches.length !== 1) {
        touchIgnored = false;
        return;
      }
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        // RTL kitapta sağa kaydırmak = sonraki sayfa, sola kaydırmak = önceki sayfa
        if (dx > 0) stepNext();
        else stepPrev();
      }
    },
    { passive: true }
  );

  // Araç çubuğu düğmeleri
  el.btnHotspots.addEventListener("click", () => {
    state.showHotspots = !state.showHotspots;
    el.btnHotspots.classList.toggle("active", state.showHotspots);
    el.book.classList.toggle("hotspots-visible", state.showHotspots);
  });

  el.btnViewMode.addEventListener("click", () => {
    state.singleMode = !state.singleMode;
    el.btnViewMode.classList.toggle("active", state.singleMode);
    if (!state.singleMode) {
      state.spreadIndex = Math.floor(state.pageIndex / 2);
    }
    setZoom(1);
    layoutBook();
    renderCurrentView();
  });

  el.btnSound.addEventListener("click", () => {
    state.soundEnabled = !state.soundEnabled;
    el.btnSound.classList.toggle("active", state.soundEnabled);
  });

  el.btnFullscreen.addEventListener("click", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.();
    } else {
      document.exitFullscreen?.();
    }
  });

  // Çekmece olayları
  el.btnDrawer.addEventListener("click", openDrawer);
  el.btnDrawerClose.addEventListener("click", closeDrawer);
  el.drawerBackdrop.addEventListener("click", closeDrawer);

  document.querySelectorAll(".drawer-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;
      document.querySelectorAll(".drawer-tab").forEach((t) => t.classList.toggle("active", t === tab));
      document.getElementById("tabSections").classList.toggle("active", target === "sections");
      document.getElementById("tabMedia").classList.toggle("active", target === "media");
      document.getElementById("tabThumbs").classList.toggle("active", target === "thumbs");
    });
  });

  document.querySelectorAll(".filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.mediaFilter = chip.dataset.filter;
      document.querySelectorAll(".filter-chip").forEach((c) => c.classList.toggle("active", c === chip));
      renderMediaList();
    });
  });

  // Modal & Audio Dock kapatma
  el.btnAudioClose.addEventListener("click", closeAudioDock);
  el.btnModalClose.addEventListener("click", closeModal);
  el.mediaModal.addEventListener("click", (e) => {
    if (e.target === el.mediaModal) closeModal();
  });

  // Klavye Kısayolları (RTL doğal yön: Sol ok = Sonraki, Sağ ok = Önceki)
  window.addEventListener("keydown", (e) => {
    const ae = document.activeElement;
    if (ae && (ae === el.pageInput || ae.matches("input, textarea, [contenteditable]"))) return;

    if (e.key === "Escape") {
      if (!el.mediaModal.classList.contains("hidden")) closeModal();
      else if (!el.audioDock.classList.contains("hidden")) closeAudioDock();
      else if (el.drawer.classList.contains("open")) closeDrawer();
      return;
    }

    if (!el.mediaModal.classList.contains("hidden")) return;

    if (e.key === "ArrowLeft") {
      e.preventDefault();
      stepNext();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      stepPrev();
    } else if (e.key === "Home") {
      e.preventDefault();
      jumpToBookPage(DATA.firstBookPage, false);
    } else if (e.key === "End") {
      e.preventDefault();
      jumpToBookPage(DATA.lastBookPage, false);
    } else if (e.key === "+" || e.key === "=") {
      setZoom(state.zoom + 0.25);
    } else if (e.key === "-") {
      setZoom(state.zoom - 0.25);
    } else if (e.key === "0") {
      setZoom(1);
    }
  });

  window.addEventListener("resize", () => {
    layoutBook();
  });

  // --- Başlat ---
  buildDrawer();
  layoutBook();
  renderCurrentView();
})();
