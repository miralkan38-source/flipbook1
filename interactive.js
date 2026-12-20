// 8. Sınıf Arapça Flipbook — Sayfa İçi Etkileşimli Dinleme Etkinlikleri Motoru
// Desteklenen türler:
//   1. listen-choose   (Dinle -> görsel / saat / kelime / ses seç)
//   2. listen-match    (Ses/Görsel/Saat eşleştirme — eğri SVG çizgili)
//   3. multi-select    (Tekli veya çoklu işaretleme — tablo, kart, cümle)
//   4. true-false      (✓ / ✕ döngülü işaretleme)
//   5. order-sequence  (١–٦ sıralama)
//   6. fill-blanks     (Kelime bankalı boşluk doldurma)
//   7. listen-dialogue (Satır bazlı dinleme ve tekrar etme)

window.InteractiveEngine = (() => {
  const AR_NUMS = ["", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];
  const MATCH_PALETTE = ["#3b82f6", "#8b5cf6", "#ec4899", "#0ea5e9", "#f59e0b"];

  const SVG_ICONS = {
    audio: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`,
    play: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>`,
    check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
    reset: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`,
    zoom: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`,
    pen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>`,
    keyboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16h8"/></svg>`,
    key: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`
  };

  let host = null;
  const clipAudio = new Audio();
  clipAudio.preload = "auto";
  let activeClip = null; // { activityId, key, src, start, end }
  let clipRafId = null;

  function init(hostApi) {
    host = hostApi;
  }

  function getActState(act) {
    const store = host.getActivityStore();
    if (!store[act.id]) {
      store[act.id] = {
        selections: {},     // listen-choose | true-false | true-false-picker | fill-blanks
        selectedSet: [],    // multi-select: [optId, ...]
        matches: {},        // listen-match: { sourceId: targetId }
        pendingMatch: null, // listen-match: { side: 'source'|'target', id }
        orderList: [],      // order-sequence: [itemId1, itemId2, ...]
        mazePath: [],       // maze-path: [nodeId1, nodeId2, ...]
        wbTexts: {},        // write-blank: { blankId: "typed Arabic text" }
        wbStrokes: {},      // write-blank: { blankId: [{ color, points: [[nx,ny],...] }] }
        wbActiveId: null,   // write-blank: active blank id
        wbActiveMode: null, // write-blank: 'chooser' | 'keyboard' | 'pen'
        wbShowKb: false,    // write-blank: virtual Arabic keyboard visible
        wbPenColor: "#1d4ed8",
        wbShowAnswers: false,
        activeBlankId: null,// fill-blanks: currently focused blank id
        clockTimes: {},     // clock-set: { clockId: totalMinutes (0..719) }
        clockTouched: {},   // clock-set: { clockId: true }
        openPickerId: null, // true-false-picker: currently open popover itemId
        itemResults: {},    // per-item 'correct' | 'wrong' | 'missed'
        checked: false
      };
    }
    return store[act.id];
  }

  function refreshClipPlayingUI() {
    document.querySelectorAll("[data-clip-key]").forEach((btn) => {
      const isPlaying =
        Boolean(activeClip) &&
        btn.dataset.actId === activeClip.activityId &&
        btn.dataset.clipKey === activeClip.key;
      btn.classList.toggle("is-playing", isPlaying);
    });
  }

  function clearAudioDockSyncUI() {
    document.querySelectorAll(".is-synced").forEach((node) => {
      node.classList.remove("is-synced");
    });
  }

  function updateAudioDockSyncUI(hotspotId, currentTime, isPlaying) {
    clearAudioDockSyncUI();
    if (!hotspotId || !isPlaying) return;
    const acts = host.getActivities().filter((a) => a.linkedHotspotId === hotspotId);
    acts.forEach((act) => {
      // Sync listen-choose items & per-option clips
      if (act.items) {
        act.items.forEach((item) => {
          if (item.start != null) {
            const s0 = item.syncStart ?? item.start;
            const s1 = item.syncEnd ?? item.end;
            if (currentTime >= s0 && currentTime <= s1) {
              const b = document.querySelector(`[data-act-id="${act.id}"][data-clip-key="${item.id}"]`);
              if (b) b.classList.add("is-synced");
            }
          }
          if (item.options) {
            item.options.forEach((opt) => {
              if (opt.audio) {
                const s0 = opt.audio.syncStart ?? opt.audio.start;
                const s1 = opt.audio.syncEnd ?? opt.audio.end;
                if (currentTime >= s0 && currentTime <= s1) {
                  const b = document.querySelector(`[data-act-id="${act.id}"][data-clip-key="${opt.id}"]`);
                  if (b) b.classList.add("is-synced");
                }
              }
            });
          }
        });
      }
      // Sync listen-match targets/sources
      if (act.targets) {
        act.targets.forEach((tItem) => {
          if (tItem.start != null) {
            const s0 = tItem.syncStart ?? tItem.start;
            const s1 = tItem.syncEnd ?? tItem.end;
            if (currentTime >= s0 && currentTime <= s1) {
              const b = document.querySelector(`[data-act-id="${act.id}"][data-clip-key="${tItem.id}"]`);
              if (b) b.classList.add("is-synced");
            }
          }
        });
      }
      // Sync audioClips (multi-select / dialogue)
      if (act.audioClips) {
        act.audioClips.forEach((clip) => {
          const s0 = clip.syncStart ?? clip.start;
          const s1 = clip.syncEnd ?? clip.end;
          if (currentTime >= s0 && currentTime <= s1) {
            const b = document.querySelector(`[data-act-id="${act.id}"][data-clip-key="${clip.id}"]`);
            if (b) b.classList.add("is-synced");
          }
        });
      }
      if (act.lines) {
        act.lines.forEach((line) => {
          if (currentTime >= line.start && currentTime <= line.end) {
            const b = document.querySelector(`[data-act-id="${act.id}"][data-clip-key="${line.id}"]`);
            if (b) b.classList.add("is-synced");
          }
        });
      }
    });
  }

  function stopClip() {
    if (clipRafId) {
      cancelAnimationFrame(clipRafId);
      clipRafId = null;
    }
    activeClip = null;
    try {
      clipAudio.pause();
    } catch (_) {}
    refreshClipPlayingUI();
  }

  function monitorClipPlayback() {
    if (!activeClip) return;
    if (clipAudio.ended || clipAudio.currentTime >= activeClip.end) {
      stopClip();
      return;
    }
    clipRafId = requestAnimationFrame(monitorClipPlayback);
  }

  function playClip(act, key, start, end, autoFocus = true) {
    if (activeClip && activeClip.activityId === act.id && activeClip.key === key) {
      stopClip();
      return;
    }

    host.pauseAudioDock();
    if (autoFocus && act.focusRegion && host.getZoom() < 1.15) {
      host.focusActivity(act, false);
    }

    stopClip();
    activeClip = { activityId: act.id, key, src: act.audioSrc, start, end };
    refreshClipPlayingUI();

    const startPlayback = () => {
      if (!activeClip || activeClip.activityId !== act.id || activeClip.key !== key) return;
      try {
        clipAudio.currentTime = start;
      } catch (_) {}
      clipAudio.play().catch(() => stopClip());
      clipRafId = requestAnimationFrame(monitorClipPlayback);
    };

    const resolvedSrc = new URL(act.audioSrc, window.location.href).href;
    if (clipAudio.src !== resolvedSrc) {
      clipAudio.src = act.audioSrc;
      clipAudio.addEventListener("loadedmetadata", startPlayback, { once: true });
      clipAudio.load();
    } else if (clipAudio.readyState >= 1) {
      startPlayback();
    } else {
      clipAudio.addEventListener("loadedmetadata", startPlayback, { once: true });
    }
  }

  function nudgeElements(nodes) {
    nodes.forEach((n) => {
      n.classList.remove("ia-nudge");
      void n.offsetWidth;
      n.classList.add("ia-nudge");
    });
  }

  // --- Ortak Mini Kontrol Çubuğu (Karekodun hemen altında) ---
  function buildToolbar(act, wrap, { onCheck, onReset, showCheck = true } = {}) {
    const linkedHs = act.linkedHotspotId && host.getHotspotById ? host.getHotspotById(act.linkedHotspotId) : null;
    if (!linkedHs && !act.toolbar) return {};

    const bar = document.createElement("div");
    bar.className = "ia-toolbar interactive-el";

    if (linkedHs) {
      bar.classList.add("ia-toolbar-qr");
      const cx = linkedHs.x + linkedHs.w / 2;
      const top = linkedHs.y + linkedHs.h + 0.0265;
      bar.style.left = `${(cx * 100).toFixed(3)}%`;
      bar.style.top = `${(top * 100).toFixed(3)}%`;
    } else if (act.toolbar) {
      if (act.toolbar.compact) bar.classList.add("is-compact");
      bar.style.left = `${(act.toolbar.x * 100).toFixed(3)}%`;
      bar.style.top = `${(act.toolbar.y * 100).toFixed(3)}%`;
      bar.style.width = `${(act.toolbar.w * 100).toFixed(3)}%`;
      bar.style.height = `${(act.toolbar.h * 100).toFixed(3)}%`;
    }

    let btnCheck = null;
    let scorePill = null;
    if (showCheck && onCheck && !act.freeMatch) {
      btnCheck = document.createElement("button");
      btnCheck.type = "button";
      btnCheck.className = "ia-pill-btn ia-btn-check interactive-el";
      btnCheck.title = "Seçimleri kontrol et";
      btnCheck.innerHTML = `${SVG_ICONS.check}<span>Kontrol Et</span>`;
      btnCheck.addEventListener("click", (e) => {
        e.stopPropagation();
        onCheck();
      });
      bar.appendChild(btnCheck);
    }

    // Alt yardımcı satır (Skor + Sıfırla + Yakınlaştır)
    const subRow = document.createElement("div");
    subRow.className = "ia-toolbar-sub";

    if (showCheck && onCheck && !act.freeMatch) {
      scorePill = document.createElement("span");
      scorePill.className = "ia-score-pill hidden";
      subRow.appendChild(scorePill);
    }

    let btnReset = null;
    if (onReset) {
      btnReset = document.createElement("button");
      btnReset.type = "button";
      btnReset.className = "ia-icon-btn ia-btn-reset hidden interactive-el";
      btnReset.title = "Seçimleri sıfırla";
      btnReset.setAttribute("aria-label", "Sıfırla");
      btnReset.innerHTML = SVG_ICONS.reset;
      btnReset.addEventListener("click", (e) => {
        e.stopPropagation();
        onReset();
      });
      subRow.appendChild(btnReset);
    }

    if (act.focusRegion) {
      const btnZoom = document.createElement("button");
      btnZoom.type = "button";
      btnZoom.className = "ia-icon-btn ia-btn-zoom interactive-el";
      btnZoom.dataset.actId = act.id;
      btnZoom.title = "Etkinliğe yakınlaştır";
      btnZoom.setAttribute("aria-label", "Etkinliğe yakınlaştır");
      btnZoom.innerHTML = SVG_ICONS.zoom;
      if (host.getZoom() > 1.05 && host.getFocusedActivityId() === act.id) {
        btnZoom.classList.add("is-active");
      }
      btnZoom.addEventListener("click", (e) => {
        e.stopPropagation();
        host.focusActivity(act, true);
      });
      subRow.appendChild(btnZoom);
    }

    if (subRow.childNodes.length) {
      bar.appendChild(subRow);
    }

    wrap.appendChild(bar);
    return { bar, btnCheck, btnReset, scorePill };
  }

  function updateToolbarScore({ btnCheck, btnReset, scorePill }, { answeredCount, correctCount, wrongCount, total, checked }) {
    if (btnReset) {
      btnReset.classList.toggle("hidden", answeredCount === 0 && !checked);
    }
    const allPerfect = checked && correctCount === total && wrongCount === 0 && answeredCount >= total;
    if (btnCheck) {
      btnCheck.classList.toggle("is-ready", answeredCount > 0 && !allPerfect);
      btnCheck.classList.toggle("is-perfect", allPerfect);
      btnCheck.innerHTML = allPerfect
        ? `${SVG_ICONS.check}<span>${total}/${total} Tam!</span>`
        : `${SVG_ICONS.check}<span>Kontrol Et</span>`;
    }
    if (scorePill) {
      if (checked && !allPerfect && (correctCount > 0 || wrongCount > 0)) {
        scorePill.textContent = `${correctCount}/${total}`;
        scorePill.classList.remove("hidden");
        scorePill.classList.toggle("has-wrong", wrongCount > 0 || correctCount < total);
      } else {
        scorePill.classList.add("hidden");
      }
    }
  }

  // =========================================================================
  // 1) LISTEN-CHOOSE (Ses 1, Ses 2, Ses 6, Ses 11, Ses 13)
  // =========================================================================
  function renderListenChoose(act, wrap) {
    const st = getActState(act);
    let tbRefs = {};

    const updateUI = () => {
      const total = act.items.length;
      let answeredCount = 0;
      let correctCount = 0;
      let wrongCount = 0;

      act.items.forEach((item) => {
        const selId = st.selections[item.id] || null;
        const res = st.itemResults[item.id] || null;
        if (selId) answeredCount++;
        if (res === "correct") correctCount++;
        if (res === "wrong") wrongCount++;

        const rowAudioBtn = wrap.querySelector(`.ia-audio-btn[data-clip-key="${item.id}"]`);
        if (rowAudioBtn) {
          rowAudioBtn.classList.toggle("is-answered", Boolean(selId));
          rowAudioBtn.classList.toggle("is-correct", res === "correct");
          const tip = rowAudioBtn.querySelector(".ia-tooltip-sub");
          if (tip) {
            if (res === "correct" && item.transcriptAr) {
              tip.innerHTML = `<span class="ar-text">${item.transcriptAr}</span>${item.transcriptTr ? ` · ${item.transcriptTr}` : ""}`;
              tip.classList.remove("hidden");
            } else {
              tip.textContent = "";
              tip.classList.add("hidden");
            }
          }
        }

        item.options.forEach((opt) => {
          const isSel = selId === opt.id;
          const isCorrect = isSel && res === "correct";
          const isWrong = isSel && res === "wrong";
          wrap
            .querySelectorAll(`[data-item-id="${item.id}"][data-opt-id="${opt.id}"]`)
            .forEach((node) => {
              node.classList.toggle("is-selected", isSel && !isCorrect && !isWrong);
              node.classList.toggle("is-correct", isCorrect);
              node.classList.toggle("is-wrong", isWrong);
              node.setAttribute("aria-pressed", String(isSel));
            });
        });
      });

      updateToolbarScore(tbRefs, {
        answeredCount,
        correctCount,
        wrongCount,
        total,
        checked: st.checked
      });
    };

    tbRefs = buildToolbar(act, wrap, {
      onCheck: () => {
        const answered = Object.keys(st.selections).length;
        if (answered === 0) {
          nudgeElements(wrap.querySelectorAll(".ia-audio-btn, .ia-option-box"));
          host.playTone("partial");
          return;
        }
        st.checked = true;
        let correctCnt = 0;
        let anyMissing = false;
        act.items.forEach((item) => {
          const picked = st.selections[item.id];
          if (!picked) {
            st.itemResults[item.id] = null;
            anyMissing = true;
            nudgeElements(wrap.querySelectorAll(`.ia-circle-btn[data-item-id="${item.id}"]`));
          } else if (picked === item.correctOptionId) {
            st.itemResults[item.id] = "correct";
            correctCnt++;
          } else {
            st.itemResults[item.id] = "wrong";
          }
        });
        updateUI();
        host.playTone(correctCnt === act.items.length && !anyMissing ? "success" : "partial");
      },
      onReset: () => {
        st.selections = {};
        st.itemResults = {};
        st.checked = false;
        stopClip();
        updateUI();
      }
    });

    act.items.forEach((item) => {
      // Satır kulaklık noktası (Ses 1, 11, 13)
      if (item.audioHotspot) {
        const ah = item.audioHotspot;
        const audioBtn = document.createElement("button");
        audioBtn.type = "button";
        audioBtn.className = "ia-audio-btn interactive-el";
        audioBtn.dataset.actId = act.id;
        audioBtn.dataset.clipKey = item.id;
        audioBtn.style.left = `${(ah.cx * 100).toFixed(3)}%`;
        audioBtn.style.top = `${(ah.cy * 100).toFixed(3)}%`;
        audioBtn.style.width = `${(ah.w * 100).toFixed(3)}%`;
        audioBtn.style.height = `${(ah.h * 100).toFixed(3)}%`;
        audioBtn.setAttribute("aria-label", item.labelTr || "Dinle");
        audioBtn.innerHTML = `
          <span class="ia-wave-ring" aria-hidden="true"></span>
          <span class="ia-audio-badge" aria-hidden="true">${SVG_ICONS.audio}</span>
          <span class="ia-tooltip">
            <span class="ia-tooltip-main">${item.labelTr || "Dinle"}</span>
            <span class="ia-tooltip-sub hidden"></span>
          </span>
        `;
        audioBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          playClip(act, item.id, item.start, item.end);
        });
        wrap.appendChild(audioBtn);
      }

      // Seçenekler
      item.options.forEach((opt) => {
        const selectOption = (e) => {
          e.stopPropagation();
          st.selections[item.id] = opt.id;
          if (st.itemResults[item.id]) st.itemResults[item.id] = null;
          host.playTone("select");
          updateUI();
        };

        const setHoverPair = (hovering) => {
          wrap
            .querySelectorAll(`[data-item-id="${item.id}"][data-opt-id="${opt.id}"]`)
            .forEach((node) => node.classList.toggle("is-hovered", hovering));
        };

        // Seçenek bazlı ses düğmesi (örn. Ses 2: her seçeneğin kendi kulaklık simgesi)
        if (opt.audioHotspot && opt.audio) {
          const oah = opt.audioHotspot;
          const optAudio = document.createElement("button");
          optAudio.type = "button";
          optAudio.className = "ia-audio-btn ia-audio-opt interactive-el";
          optAudio.dataset.actId = act.id;
          optAudio.dataset.clipKey = opt.id;
          optAudio.style.left = `${(oah.cx * 100).toFixed(3)}%`;
          optAudio.style.top = `${(oah.cy * 100).toFixed(3)}%`;
          optAudio.style.width = `${(oah.w * 100).toFixed(3)}%`;
          optAudio.style.height = `${(oah.h * 100).toFixed(3)}%`;
          optAudio.setAttribute("aria-label", opt.audio.labelTr || "Sesi dinle");
          optAudio.innerHTML = `
            <span class="ia-wave-ring" aria-hidden="true"></span>
            <span class="ia-audio-badge" aria-hidden="true">${SVG_ICONS.audio}</span>
            <span class="ia-tooltip">
              <span class="ia-tooltip-main">${opt.audio.labelTr || "Dinle"}</span>
            </span>
          `;
          optAudio.addEventListener("click", (e) => {
            e.stopPropagation();
            playClip(act, opt.id, opt.audio.start, opt.audio.end);
          });
          wrap.appendChild(optAudio);
        }

        // Seçilebilir görsel / saat / kelime kutusu
        if (opt.box) {
          const boxBtn = document.createElement("button");
          boxBtn.type = "button";
          boxBtn.className = "ia-option-box interactive-el";
          if (opt.shape === "circle") boxBtn.classList.add("shape-circle");
          if (opt.shape === "pill") boxBtn.classList.add("shape-pill");
          boxBtn.dataset.itemId = item.id;
          boxBtn.dataset.optId = opt.id;
          boxBtn.style.left = `${(opt.box.x * 100).toFixed(3)}%`;
          boxBtn.style.top = `${(opt.box.y * 100).toFixed(3)}%`;
          boxBtn.style.width = `${(opt.box.w * 100).toFixed(3)}%`;
          boxBtn.style.height = `${(opt.box.h * 100).toFixed(3)}%`;
          boxBtn.setAttribute("aria-label", opt.labelTr || "Seç");
          boxBtn.innerHTML = `<span class="ia-box-badge" aria-hidden="true"></span>`;
          boxBtn.addEventListener("click", selectOption);
          boxBtn.addEventListener("mouseenter", () => setHoverPair(true));
          boxBtn.addEventListener("mouseleave", () => setHoverPair(false));
          wrap.appendChild(boxBtn);
        }

        // Seçim dairesi (○)
        if (opt.circle) {
          const circBtn = document.createElement("button");
          circBtn.type = "button";
          circBtn.className = "ia-circle-btn interactive-el";
          if (opt.circle.size) {
            circBtn.style.width = `${(opt.circle.size * 100).toFixed(3)}%`;
          }
          circBtn.dataset.itemId = item.id;
          circBtn.dataset.optId = opt.id;
          circBtn.style.left = `${(opt.circle.cx * 100).toFixed(3)}%`;
          circBtn.style.top = `${(opt.circle.cy * 100).toFixed(3)}%`;
          circBtn.setAttribute("aria-label", `${opt.labelTr || "Seçenek"} dairesi`);
          circBtn.innerHTML = `<span class="ia-circle-mark" aria-hidden="true"></span>`;
          circBtn.addEventListener("click", selectOption);
          circBtn.addEventListener("mouseenter", () => setHoverPair(true));
          circBtn.addEventListener("mouseleave", () => setHoverPair(false));
          wrap.appendChild(circBtn);
        }
      });
    });

    updateUI();
  }

  // =========================================================================
  // 2) LISTEN-MATCH (Ses 3, Ses 9, Ses 14 — SVG Eğri Çizgili Eşleştirme)
  // =========================================================================
  function renderListenMatch(act, wrap) {
    const st = getActState(act);
    let tbRefs = {};

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "ia-match-svg");
    svg.setAttribute("viewBox", "0 0 1000 1000");
    svg.setAttribute("preserveAspectRatio", "none");
    wrap.appendChild(svg);

    const srcMap = Object.fromEntries(act.sources.map((s, idx) => [s.id, { ...s, idx }]));
    const tgtMap = Object.fromEntries(act.targets.map((t, idx) => [t.id, { ...t, idx }]));

    const updateUI = () => {
      svg.innerHTML = "";
      const entries = Object.entries(st.matches);
      let correctCnt = 0;
      let wrongCnt = 0;

      // Düğüm sınıflarını temizle
      wrap.querySelectorAll(".ia-match-dot").forEach((dot) => {
        dot.classList.remove("is-pending", "is-connected", "is-correct", "is-wrong");
        dot.style.removeProperty("--match-color");
      });

      if (st.pendingMatch) {
        const pDot = wrap.querySelector(
          `.ia-match-dot[data-side="${st.pendingMatch.side}"][data-node-id="${st.pendingMatch.id}"]`
        );
        if (pDot) pDot.classList.add("is-pending");
      }

      entries.forEach(([sId, tId]) => {
        const s = srcMap[sId];
        const t = tgtMap[tId];
        if (!s || !t) return;
        const res = st.itemResults[sId] || null;
        if (res === "correct") correctCnt++;
        if (res === "wrong") wrongCnt++;

        const color =
          res === "correct"
            ? "#10b981"
            : res === "wrong"
              ? "#f43f5e"
              : MATCH_PALETTE[s.idx % MATCH_PALETTE.length];

        const x1 = s.dot.cx * 1000;
        const y1 = s.dot.cy * 1000;
        const x2 = t.dot.cx * 1000;
        const y2 = t.dot.cy * 1000;

        // Yatay mı dikey mi eşleştirme? (Y farkı büyükse dikey S-eğrisi, X farkı büyükse yatay S-eğrisi)
        const dx = Math.abs(x2 - x1);
        const dy = Math.abs(y2 - y1);
        let d;
        if (dy >= dx * 0.7) {
          const my = (y1 + y2) / 2;
          d = `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`;
        } else {
          const mx = (x1 + x2) / 2;
          d = `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
        }

        const path = document.createElementNS(svgNS, "path");
        path.setAttribute("d", d);
        path.setAttribute("class", `ia-match-line${res ? ` is-${res}` : ""}`);
        path.setAttribute("stroke", color);
        svg.appendChild(path);

        const sDot = wrap.querySelector(`.ia-match-dot[data-side="source"][data-node-id="${sId}"]`);
        const tDot = wrap.querySelector(`.ia-match-dot[data-side="target"][data-node-id="${tId}"]`);
        [sDot, tDot].forEach((dot) => {
          if (!dot) return;
          dot.classList.add("is-connected");
          dot.style.setProperty("--match-color", color);
          if (res === "correct") dot.classList.add("is-correct");
          if (res === "wrong") dot.classList.add("is-wrong");
        });
      });

      updateToolbarScore(tbRefs, {
        answeredCount: entries.length,
        correctCount: correctCnt,
        wrongCount: wrongCnt,
        total: act.sources.length,
        checked: st.checked
      });
    };

    const handleDotClick = (side, nodeId) => {
      // Eğer henüz bekleyen nokta yoksa:
      if (!st.pendingMatch) {
        // Zaten bağlı bir noktaya tıklandıysa bağlantıyı kaldır (kolay düzenleme!)
        if (side === "source" && st.matches[nodeId]) {
          delete st.matches[nodeId];
          delete st.itemResults[nodeId];
          host.playTone("select");
          updateUI();
          return;
        }
        if (side === "target") {
          const linkedSrc = Object.keys(st.matches).find((k) => st.matches[k] === nodeId);
          if (linkedSrc) {
            delete st.matches[linkedSrc];
            delete st.itemResults[linkedSrc];
            host.playTone("select");
            updateUI();
            return;
          }
        }
        st.pendingMatch = { side, id: nodeId };
        host.playTone("select");
        updateUI();
        return;
      }

      // Aynı noktaya tekrar tıklandıysa iptal et
      if (st.pendingMatch.side === side && st.pendingMatch.id === nodeId) {
        st.pendingMatch = null;
        updateUI();
        return;
      }

      // Aynı taraftan başka bir noktaya tıklandıysa seçimi ona kaydır
      if (st.pendingMatch.side === side) {
        st.pendingMatch = { side, id: nodeId };
        host.playTone("select");
        updateUI();
        return;
      }

      // Karşı taraftan tıklandı -> Eşleştir!
      const sId = side === "source" ? nodeId : st.pendingMatch.id;
      const tId = side === "target" ? nodeId : st.pendingMatch.id;

      // Bu target daha önce başka bir source'a bağlıysa eski bağı kopar
      Object.keys(st.matches).forEach((k) => {
        if (st.matches[k] === tId) {
          delete st.matches[k];
          delete st.itemResults[k];
        }
      });

      st.matches[sId] = tId;
      delete st.itemResults[sId];
      st.pendingMatch = null;
      host.playTone("select");
      updateUI();
    };

    tbRefs = buildToolbar(act, wrap, {
      showCheck: !act.freeMatch,
      onCheck: () => {
        const entries = Object.entries(st.matches);
        if (entries.length === 0) {
          nudgeElements(wrap.querySelectorAll(".ia-match-dot"));
          host.playTone("partial");
          return;
        }
        st.checked = true;
        let correctCnt = 0;
        let allAnswered = true;
        act.sources.forEach((s) => {
          const pickedT = st.matches[s.id];
          if (!pickedT) {
            st.itemResults[s.id] = null;
            allAnswered = false;
          } else if (pickedT === s.correctTargetId) {
            st.itemResults[s.id] = "correct";
            correctCnt++;
          } else {
            st.itemResults[s.id] = "wrong";
          }
        });
        updateUI();
        host.playTone(correctCnt === act.sources.length && allAnswered ? "success" : "partial");
      },
      onReset: () => {
        st.matches = {};
        st.pendingMatch = null;
        st.itemResults = {};
        st.checked = false;
        stopClip();
        updateUI();
      }
    });

    // Kaynak noktaları (örn. 4 görsel)
    act.sources.forEach((s) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "ia-match-dot interactive-el";
      dot.dataset.side = "source";
      dot.dataset.nodeId = s.id;
      dot.style.left = `${(s.dot.cx * 100).toFixed(3)}%`;
      dot.style.top = `${(s.dot.cy * 100).toFixed(3)}%`;
      dot.title = s.labelTr || "Eşleştirmek için tıkla";
      dot.addEventListener("click", (e) => {
        e.stopPropagation();
        handleDotClick("source", s.id);
      });
      wrap.appendChild(dot);

      // İsteğe bağlı görsel tıklama alanı
      if (s.hitBox) {
        const hit = document.createElement("button");
        hit.type = "button";
        hit.className = "ia-match-hit interactive-el";
        hit.style.left = `${(s.hitBox.x * 100).toFixed(3)}%`;
        hit.style.top = `${(s.hitBox.y * 100).toFixed(3)}%`;
        hit.style.width = `${(s.hitBox.w * 100).toFixed(3)}%`;
        hit.style.height = `${(s.hitBox.h * 100).toFixed(3)}%`;
        hit.title = s.labelTr || "Eşleştirmek için tıkla";
        hit.addEventListener("click", (e) => {
          e.stopPropagation();
          handleDotClick("source", s.id);
        });
        wrap.appendChild(hit);
      }
    });

    // Hedef noktaları (örn. 5 kulaklık veya 5 dijital saat)
    act.targets.forEach((t) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "ia-match-dot interactive-el";
      dot.dataset.side = "target";
      dot.dataset.nodeId = t.id;
      dot.style.left = `${(t.dot.cx * 100).toFixed(3)}%`;
      dot.style.top = `${(t.dot.cy * 100).toFixed(3)}%`;
      dot.title = t.labelTr || "Eşleştirmek için tıkla";
      dot.addEventListener("click", (e) => {
        e.stopPropagation();
        handleDotClick("target", t.id);
      });
      wrap.appendChild(dot);

      // Hedef ses kulaklık düğmesi varsa (Ses 3 / Ses 9)
      if (t.audioHotspot && t.start != null) {
        const ah = t.audioHotspot;
        const aBtn = document.createElement("button");
        aBtn.type = "button";
        aBtn.className = "ia-audio-btn ia-audio-compact interactive-el";
        aBtn.dataset.actId = act.id;
        aBtn.dataset.clipKey = t.id;
        aBtn.style.left = `${(ah.cx * 100).toFixed(3)}%`;
        aBtn.style.top = `${(ah.cy * 100).toFixed(3)}%`;
        aBtn.style.width = `${(ah.w * 100).toFixed(3)}%`;
        aBtn.style.height = `${(ah.h * 100).toFixed(3)}%`;
        aBtn.setAttribute("aria-label", t.labelTr || "Sesi dinle");
        aBtn.innerHTML = `
          <span class="ia-wave-ring" aria-hidden="true"></span>
          <span class="ia-audio-badge" aria-hidden="true">${SVG_ICONS.audio}</span>
          <span class="ia-tooltip"><span class="ia-tooltip-main">${t.labelTr || "Dinle"}</span></span>
        `;
        aBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          playClip(act, t.id, t.start, t.end);
        });
        wrap.appendChild(aBtn);
      } else if (t.hitBox) {
        // Saat gövdesi tıklama alanı (Ses 14)
        const hit = document.createElement("button");
        hit.type = "button";
        hit.className = "ia-match-hit interactive-el";
        hit.style.left = `${(t.hitBox.x * 100).toFixed(3)}%`;
        hit.style.top = `${(t.hitBox.y * 100).toFixed(3)}%`;
        hit.style.width = `${(t.hitBox.w * 100).toFixed(3)}%`;
        hit.style.height = `${(t.hitBox.h * 100).toFixed(3)}%`;
        hit.title = t.labelTr || "Eşleştirmek için tıkla";
        hit.addEventListener("click", (e) => {
          e.stopPropagation();
          handleDotClick("target", t.id);
        });
        wrap.appendChild(hit);
      }
    });

    updateUI();
  }

  // =========================================================================
  // 3) MULTI-SELECT (Ses 4, Ses 5, Ses 8, Ses 12, Ses 17)
  // =========================================================================
  function renderMultiSelect(act, wrap) {
    const st = getActState(act);
    let tbRefs = {};
    const correctIds = new Set(act.options.filter((o) => o.correct).map((o) => o.id));
    const totalCorrect = correctIds.size;

    const updateUI = () => {
      const selSet = new Set(st.selectedSet);
      let correctCount = 0;
      let wrongCount = 0;

      act.options.forEach((opt) => {
        const isSel = selSet.has(opt.id);
        const res = st.itemResults[opt.id] || null;
        if (res === "correct") correctCount++;
        if (res === "wrong") wrongCount++;

        const node = wrap.querySelector(`[data-opt-id="${opt.id}"]`);
        if (!node) return;
        node.classList.toggle("is-selected", isSel && !res);
        node.classList.toggle("is-correct", res === "correct");
        node.classList.toggle("is-wrong", res === "wrong");
        node.classList.toggle("is-missed", res === "missed");
        node.setAttribute("aria-pressed", String(isSel));
      });

      updateToolbarScore(tbRefs, {
        answeredCount: st.selectedSet.length,
        correctCount,
        wrongCount,
        total: totalCorrect,
        checked: st.checked
      });
    };

    tbRefs = buildToolbar(act, wrap, {
      onCheck: () => {
        if (st.selectedSet.length === 0) {
          nudgeElements(wrap.querySelectorAll(".ia-circle-btn, .ia-check-card"));
          host.playTone("partial");
          return;
        }
        st.checked = true;
        st.itemResults = {};
        const selSet = new Set(st.selectedSet);
        let correctCnt = 0;
        let wrongCnt = 0;
        act.options.forEach((opt) => {
          const picked = selSet.has(opt.id);
          if (picked && opt.correct) {
            st.itemResults[opt.id] = "correct";
            correctCnt++;
          } else if (picked && !opt.correct) {
            st.itemResults[opt.id] = "wrong";
            wrongCnt++;
          } else if (!picked && opt.correct) {
            st.itemResults[opt.id] = "missed";
          }
        });
        updateUI();
        host.playTone(correctCnt === totalCorrect && wrongCnt === 0 ? "success" : "partial");
      },
      onReset: () => {
        st.selectedSet = [];
        st.itemResults = {};
        st.checked = false;
        stopClip();
        updateUI();
      }
    });

    // İsteğe bağlı kişi / satır ses klipleri (Ses 4: İrem/Can/Canan, Ses 5: 5 kişi başlığı)
    (act.audioClips || []).forEach((clip) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ia-clip-btn interactive-el";
      btn.dataset.actId = act.id;
      btn.dataset.clipKey = clip.id;
      btn.style.left = `${(clip.box.x * 100).toFixed(3)}%`;
      btn.style.top = `${(clip.box.y * 100).toFixed(3)}%`;
      btn.style.width = `${(clip.box.w * 100).toFixed(3)}%`;
      btn.style.height = `${(clip.box.h * 100).toFixed(3)}%`;
      btn.title = clip.labelTr || "Dinle";
      btn.innerHTML = `<span class="ia-clip-badge" aria-hidden="true">${SVG_ICONS.audio}</span>`;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        playClip(act, clip.id, clip.start, clip.end);
      });
      wrap.appendChild(btn);
    });

    act.options.forEach((opt) => {
      const onToggle = (e) => {
        e.stopPropagation();
        if (act.singleChoice) {
          st.selectedSet = st.selectedSet[0] === opt.id ? [] : [opt.id];
        } else {
          const idx = st.selectedSet.indexOf(opt.id);
          if (idx >= 0) st.selectedSet.splice(idx, 1);
          else st.selectedSet.push(opt.id);
        }
        st.itemResults = {};
        st.checked = false;
        host.playTone("select");
        updateUI();
      };

      if (opt.circle) {
        const c = document.createElement("button");
        c.type = "button";
        c.className = "ia-circle-btn interactive-el";
        if (opt.circle.size) c.style.width = `${(opt.circle.size * 100).toFixed(3)}%`;
        c.dataset.optId = opt.id;
        c.style.left = `${(opt.circle.cx * 100).toFixed(3)}%`;
        c.style.top = `${(opt.circle.cy * 100).toFixed(3)}%`;
        c.setAttribute("aria-label", opt.labelTr || "Seç");
        c.innerHTML = `<span class="ia-circle-mark" aria-hidden="true"></span>`;
        c.addEventListener("click", onToggle);
        wrap.appendChild(c);
      } else if (opt.box) {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "ia-check-card interactive-el";
        if (act.cardStyle === "word-ring" || opt.style === "word-ring") {
          card.classList.add("is-word-ring");
        }
        card.dataset.optId = opt.id;
        card.style.left = `${(opt.box.x * 100).toFixed(3)}%`;
        card.style.top = `${(opt.box.y * 100).toFixed(3)}%`;
        card.style.width = `${(opt.box.w * 100).toFixed(3)}%`;
        card.style.height = `${(opt.box.h * 100).toFixed(3)}%`;
        card.setAttribute("aria-label", opt.labelTr || "Seç");
        card.innerHTML = `<span class="ia-card-check" aria-hidden="true"></span>`;
        card.addEventListener("click", onToggle);
        wrap.appendChild(card);
      }
    });

    updateUI();
  }

  // =========================================================================
  // 4) TRUE-FALSE (Ses 7 — ✓ / ✕ Döngüsü)
  // =========================================================================
  function renderTrueFalse(act, wrap) {
    const st = getActState(act);
    let tbRefs = {};

    const updateUI = () => {
      const total = act.items.length;
      let answeredCount = 0;
      let correctCount = 0;
      let wrongCount = 0;

      act.items.forEach((item) => {
        const val = st.selections[item.id]; // true | false | undefined
        const res = st.itemResults[item.id] || null;
        if (val !== undefined) answeredCount++;
        if (res === "correct") correctCount++;
        if (res === "wrong") wrongCount++;

        const c = wrap.querySelector(`.ia-tf-btn[data-item-id="${item.id}"]`);
        if (!c) return;
        c.classList.toggle("val-true", val === true && !res);
        c.classList.toggle("val-false", val === false && !res);
        c.classList.toggle("is-correct", res === "correct");
        c.classList.toggle("is-wrong", res === "wrong");
        const mark = c.querySelector(".ia-tf-mark");
        if (mark) {
          mark.textContent = val === true ? "✓" : val === false ? "✕" : "";
        }
      });

      updateToolbarScore(tbRefs, {
        answeredCount,
        correctCount,
        wrongCount,
        total,
        checked: st.checked
      });
    };

    tbRefs = buildToolbar(act, wrap, {
      onCheck: () => {
        if (Object.keys(st.selections).length === 0) {
          nudgeElements(wrap.querySelectorAll(".ia-tf-btn"));
          host.playTone("partial");
          return;
        }
        st.checked = true;
        let correctCnt = 0;
        let allAnswered = true;
        act.items.forEach((item) => {
          const val = st.selections[item.id];
          if (val === undefined) {
            st.itemResults[item.id] = null;
            allAnswered = false;
            nudgeElements(wrap.querySelectorAll(`.ia-tf-btn[data-item-id="${item.id}"]`));
          } else if (val === item.correctAnswer) {
            st.itemResults[item.id] = "correct";
            correctCnt++;
          } else {
            st.itemResults[item.id] = "wrong";
          }
        });
        updateUI();
        host.playTone(correctCnt === act.items.length && allAnswered ? "success" : "partial");
      },
      onReset: () => {
        st.selections = {};
        st.itemResults = {};
        st.checked = false;
        stopClip();
        updateUI();
      }
    });

    act.items.forEach((item) => {
      // Görsele tıklayarak ilgili cümleyi dinle
      if (item.picBox && item.start != null) {
        const picBtn = document.createElement("button");
        picBtn.type = "button";
        picBtn.className = "ia-clip-btn interactive-el";
        picBtn.dataset.actId = act.id;
        picBtn.dataset.clipKey = item.id;
        picBtn.style.left = `${(item.picBox.x * 100).toFixed(3)}%`;
        picBtn.style.top = `${(item.picBox.y * 100).toFixed(3)}%`;
        picBtn.style.width = `${(item.picBox.w * 100).toFixed(3)}%`;
        picBtn.style.height = `${(item.picBox.h * 100).toFixed(3)}%`;
        picBtn.title = item.labelTr || "Dinle";
        picBtn.innerHTML = `<span class="ia-clip-badge" aria-hidden="true">${SVG_ICONS.audio}</span>`;
        picBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          playClip(act, item.id, item.start, item.end);
        });
        wrap.appendChild(picBtn);
      }

      // ✓ / ✕ döngü dairesi
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ia-circle-btn ia-tf-btn interactive-el";
      if (item.circle.size) btn.style.width = `${(item.circle.size * 100).toFixed(3)}%`;
      btn.dataset.itemId = item.id;
      btn.style.left = `${(item.circle.cx * 100).toFixed(3)}%`;
      btn.style.top = `${(item.circle.cy * 100).toFixed(3)}%`;
      btn.title = "Tıkla: ✓ (Doğru) → ✕ (Yanlış)";
      btn.innerHTML = `<span class="ia-tf-mark" aria-hidden="true"></span>`;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const cur = st.selections[item.id];
        if (cur === undefined) st.selections[item.id] = true;
        else if (cur === true) st.selections[item.id] = false;
        else delete st.selections[item.id];
        delete st.itemResults[item.id];
        host.playTone("select");
        updateUI();
      });
      wrap.appendChild(btn);
    });

    updateUI();
  }

  // =========================================================================
  // 5) ORDER-SEQUENCE (Ses 10 — ١–٦ Sıralama)
  // =========================================================================
  function renderOrderSequence(act, wrap) {
    const st = getActState(act);
    let tbRefs = {};

    const updateUI = () => {
      const total = act.items.length;
      let correctCount = 0;
      let wrongCount = 0;

      act.items.forEach((item) => {
        const rank = st.orderList.indexOf(item.id) + 1; // 0 = atanmadı
        const res = st.itemResults[item.id] || null;
        if (res === "correct") correctCount++;
        if (res === "wrong") wrongCount++;

        const c = wrap.querySelector(`.ia-order-btn[data-item-id="${item.id}"]`);
        if (!c) return;
        c.classList.toggle("is-selected", rank > 0 && !res);
        c.classList.toggle("is-correct", res === "correct");
        c.classList.toggle("is-wrong", res === "wrong");
        const numSpan = c.querySelector(".ia-order-num");
        if (numSpan) {
          numSpan.textContent = rank > 0 ? AR_NUMS[rank] || String(rank) : "";
        }
      });

      updateToolbarScore(tbRefs, {
        answeredCount: st.orderList.length,
        correctCount,
        wrongCount,
        total,
        checked: st.checked
      });
    };

    tbRefs = buildToolbar(act, wrap, {
      onCheck: () => {
        if (st.orderList.length === 0) {
          nudgeElements(wrap.querySelectorAll(".ia-order-btn"));
          host.playTone("partial");
          return;
        }
        st.checked = true;
        let correctCnt = 0;
        let allAnswered = true;
        act.items.forEach((item) => {
          const rank = st.orderList.indexOf(item.id) + 1;
          if (rank === 0) {
            st.itemResults[item.id] = null;
            allAnswered = false;
            nudgeElements(wrap.querySelectorAll(`.ia-order-btn[data-item-id="${item.id}"]`));
          } else if (rank === item.correctOrder) {
            st.itemResults[item.id] = "correct";
            correctCnt++;
          } else {
            st.itemResults[item.id] = "wrong";
          }
        });
        updateUI();
        host.playTone(correctCnt === act.items.length && allAnswered ? "success" : "partial");
      },
      onReset: () => {
        st.orderList = [];
        st.itemResults = {};
        st.checked = false;
        stopClip();
        updateUI();
      }
    });

    act.items.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ia-circle-btn ia-order-btn interactive-el";
      if (item.circle.size) btn.style.width = `${(item.circle.size * 100).toFixed(3)}%`;
      btn.dataset.itemId = item.id;
      btn.style.left = `${(item.circle.cx * 100).toFixed(3)}%`;
      btn.style.top = `${(item.circle.cy * 100).toFixed(3)}%`;
      btn.title = `${item.labelTr || "Sahne"} — Sıralamak için tıkla`;
      btn.innerHTML = `<span class="ia-order-num ar-text" aria-hidden="true"></span>`;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = st.orderList.indexOf(item.id);
        if (idx >= 0) {
          st.orderList.splice(idx, 1);
        } else {
          st.orderList.push(item.id);
        }
        st.itemResults = {};
        st.checked = false;
        host.playTone("select");
        updateUI();
      });
      wrap.appendChild(btn);
    });

    updateUI();
  }

  // =========================================================================
  // 6) FILL-BLANKS (Boşluğa Tıkla -> Çerçeve Açılsın -> Cevabı Seç)
  // =========================================================================
  function renderFillBlanks(act, wrap) {
    ensurePickerOutsideClick();
    const st = getActState(act);
    let tbRefs = {};

    const rawWords =
      act.wordBank && act.wordBank.length
        ? act.wordBank
        : (act.wordBankItems || []).map((i) => i.word);
    const words = Array.from(new Set(rawWords));
    const maxLen = words.reduce((m, w) => Math.max(m, w.length), 0);
    const layoutClass =
      maxLen <= 2 ? "is-compact-row" : maxLen >= 16 ? "is-list" : "is-grid";

    const updateUI = () => {
      const total = act.blanks.length;
      const usageCount = {};
      Object.values(st.selections).forEach((w) => {
        if (w) usageCount[w] = (usageCount[w] || 0) + 1;
      });
      let answeredCount = 0;
      let correctCount = 0;
      let wrongCount = 0;

      act.blanks.forEach((b) => {
        const val = st.selections[b.id] || "";
        const res = st.itemResults[b.id] || null;
        const isOpen = st.openPickerId === b.id;
        if (val) answeredCount++;
        if (res === "correct") correctCount++;
        if (res === "wrong") wrongCount++;

        const holder = wrap.querySelector(`.ia-blank-wrap[data-blank-id="${b.id}"]`);
        const slot = wrap.querySelector(`.ia-blank-slot[data-blank-id="${b.id}"]`);
        const pop = wrap.querySelector(`.ia-blank-pop[data-blank-id="${b.id}"]`);
        if (!slot || !holder || !pop) return;

        slot.textContent = val || (b.box.w >= 0.11 && act.blankShape !== "circle" ? "··· ▾" : "▾");
        slot.classList.toggle("is-empty", !val);
        slot.classList.toggle("is-active", isOpen);
        slot.classList.toggle("is-open", isOpen);
        slot.classList.toggle("is-filled", Boolean(val) && !res);
        slot.classList.toggle("is-correct", res === "correct");
        slot.classList.toggle("is-wrong", res === "wrong");
        holder.classList.toggle("is-open", isOpen);
        pop.classList.toggle("is-open", isOpen);

        pop.querySelectorAll(".ia-blank-opt").forEach((optBtn) => {
          const w = optBtn.dataset.word;
          const isCurrent = val === w;
          const usedElsewhere = !isCurrent && (usageCount[w] || 0) > 0;
          optBtn.classList.toggle("is-current", isCurrent);
          optBtn.classList.toggle("is-used-elsewhere", usedElsewhere);
        });

        const clearBtn = pop.querySelector(".ia-blank-clear");
        if (clearBtn) {
          clearBtn.hidden = !val;
        }
      });

      updateToolbarScore(tbRefs, {
        answeredCount,
        correctCount,
        wrongCount,
        total,
        checked: st.checked
      });
    };

    tbRefs = buildToolbar(act, wrap, {
      onCheck: () => {
        closeAllPickers();
        if (Object.keys(st.selections).length === 0) {
          nudgeElements(wrap.querySelectorAll(".ia-blank-slot"));
          host.playTone("partial");
          return;
        }
        st.checked = true;
        let correctCnt = 0;
        let allAnswered = true;
        act.blanks.forEach((b) => {
          const val = st.selections[b.id];
          if (!val) {
            st.itemResults[b.id] = null;
            allAnswered = false;
            nudgeElements(wrap.querySelectorAll(`.ia-blank-slot[data-blank-id="${b.id}"]`));
          } else if (val === b.correctWord) {
            st.itemResults[b.id] = "correct";
            correctCnt++;
          } else {
            st.itemResults[b.id] = "wrong";
          }
        });
        updateUI();
        host.playTone(correctCnt === act.blanks.length && allAnswered ? "success" : "partial");
      },
      onReset: () => {
        closeAllPickers();
        st.selections = {};
        st.itemResults = {};
        st.openPickerId = null;
        st.checked = false;
        stopClip();
        updateUI();
      }
    });

    // Boşluk slotları + tıklayınca açılan seçim çerçevesi
    act.blanks.forEach((b) => {
      const holder = document.createElement("div");
      holder.className = "ia-blank-wrap interactive-el";
      holder.dataset.blankId = b.id;
      holder.style.left = `${(b.box.x * 100).toFixed(3)}%`;
      holder.style.top = `${(b.box.y * 100).toFixed(3)}%`;
      holder.style.width = `${(b.box.w * 100).toFixed(3)}%`;
      holder.style.height = `${(b.box.h * 100).toFixed(3)}%`;

      const slot = document.createElement("button");
      slot.type = "button";
      slot.className = "ia-blank-slot ar-text interactive-el";
      if (act.blankShape === "circle") slot.classList.add("is-circle");
      if (act.compactFont) slot.classList.add("is-compact-font");
      slot.dataset.blankId = b.id;
      slot.title = "Seçenekleri açmak için tıklayın";

      slot.addEventListener("click", (e) => {
        e.stopPropagation();
        const wasOpen = st.openPickerId === b.id;
        closeAllPickers();
        if (!wasOpen) {
          st.openPickerId = b.id;
          host.playTone("select");
        }
        updateUI();
      });

      // Seçenek çerçevesi (popover)
      const pop = document.createElement("div");
      pop.className = `ia-blank-pop ${layoutClass} interactive-el`;
      pop.dataset.blankId = b.id;
      if (b.box.y > 0.62) pop.classList.add("pop-above");
      const cx = b.box.x + b.box.w / 2;
      if (cx < 0.32) pop.classList.add("pop-align-left");
      else if (cx > 0.66) pop.classList.add("pop-align-right");
      pop.addEventListener("click", (e) => e.stopPropagation());

      const optsWrap = document.createElement("div");
      optsWrap.className = "ia-blank-pop-opts";

      words.forEach((word) => {
        const opt = document.createElement("button");
        opt.type = "button";
        opt.className = "ia-blank-opt ar-text interactive-el";
        opt.dataset.word = word;
        opt.textContent = word;
        opt.addEventListener("click", (e) => {
          e.stopPropagation();
          st.selections[b.id] = word;
          delete st.itemResults[b.id];
          st.openPickerId = null;
          host.playTone("select");
          updateUI();
        });
        optsWrap.appendChild(opt);
      });

      pop.appendChild(optsWrap);

      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "ia-blank-clear interactive-el";
      clearBtn.textContent = "Temizle ✕";
      clearBtn.hidden = true;
      clearBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        delete st.selections[b.id];
        delete st.itemResults[b.id];
        st.openPickerId = null;
        host.playTone("select");
        updateUI();
      });
      pop.appendChild(clearBtn);

      holder.appendChild(slot);
      holder.appendChild(pop);
      wrap.appendChild(holder);
    });

    updateUI();
  }

  // =========================================================================
  // 7) LISTEN-DIALOGUE (Ses 15 — Satır Bazlı Diyalog Dinleme)
  // =========================================================================
  function renderListenDialogue(act, wrap) {
    buildToolbar(act, wrap, { showCheck: false });

    (act.lines || []).forEach((line) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ia-dialogue-line interactive-el";
      btn.dataset.actId = act.id;
      btn.dataset.clipKey = line.id;
      btn.style.left = `${(line.box.x * 100).toFixed(3)}%`;
      btn.style.top = `${(line.box.y * 100).toFixed(3)}%`;
      btn.style.width = `${(line.box.w * 100).toFixed(3)}%`;
      btn.style.height = `${(line.box.h * 100).toFixed(3)}%`;
      btn.title = line.labelTr || "Bu satırı dinle";
      btn.innerHTML = `<span class="ia-line-speaker" aria-hidden="true">${SVG_ICONS.audio}</span>`;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        playClip(act, line.id, line.start, line.end);
      });
      wrap.appendChild(btn);
    });
  }

  // =========================================================================
  // 8) CLOCK-SET (Sayfa 23 Etkinlik 3 — Saat & Dakika Çizimi)
  // =========================================================================
  function renderClockSet(act, wrap) {
    const st = getActState(act);
    const svgNS = "http://www.w3.org/2000/svg";
    let tbRefs = {};

    const formatClockLabel = (totalMin) => {
      const m = ((totalMin % 60) + 60) % 60;
      const hRaw = Math.floor((((totalMin % 720) + 720) % 720) / 60);
      const h = hRaw === 0 ? 12 : hRaw;
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    };

    const updateUI = () => {
      const total = act.clocks.length;
      let answeredCount = 0;
      let correctCount = 0;
      let wrongCount = 0;

      act.clocks.forEach((clk) => {
        const touched = Boolean(st.clockTouched[clk.id]);
        const mins = touched ? st.clockTimes[clk.id] : 0; // 0 = 12:00
        const res = st.itemResults[clk.id] || null;
        if (touched) answeredCount++;
        if (res === "correct") correctCount++;
        if (res === "wrong") wrongCount++;

        const face = wrap.querySelector(`.ia-clock-face[data-clock-id="${clk.id}"]`);
        if (face) {
          face.classList.toggle("is-touched", touched);
          face.classList.toggle("is-correct", res === "correct");
          face.classList.toggle("is-wrong", res === "wrong");
          face.title = touched ? `Ayarlı saat: ${formatClockLabel(mins)}` : "Alttaki düğmelerle saati ayarla";

          const norm = ((mins % 720) + 720) % 720;
          const minDeg = (norm % 60) * 6;
          const hourDeg = (norm / 720) * 360;

          const hHand = face.querySelector(".ia-clock-hour");
          const mHand = face.querySelector(".ia-clock-minute");
          if (hHand) hHand.setAttribute("transform", `rotate(${hourDeg.toFixed(1)} 50 50)`);
          if (mHand) mHand.setAttribute("transform", `rotate(${minDeg.toFixed(1)} 50 50)`);
        }
      });

      updateToolbarScore(tbRefs, {
        answeredCount,
        correctCount,
        wrongCount,
        total,
        checked: st.checked
      });
    };

    tbRefs = buildToolbar(act, wrap, {
      onCheck: () => {
        const touchedCount = Object.keys(st.clockTouched).length;
        if (touchedCount === 0) {
          nudgeElements(wrap.querySelectorAll(".ia-clock-controls"));
          host.playTone("partial");
          return;
        }
        st.checked = true;
        let correctCnt = 0;
        let allTouched = true;

        act.clocks.forEach((clk) => {
          if (!st.clockTouched[clk.id]) {
            st.itemResults[clk.id] = null;
            allTouched = false;
            nudgeElements(wrap.querySelectorAll(`.ia-clock-controls[data-clock-id="${clk.id}"]`));
            return;
          }
          const cur = ((st.clockTimes[clk.id] % 720) + 720) % 720;
          const target = ((clk.targetHour % 12) * 60 + clk.targetMinute) % 720;
          if (cur === target) {
            st.itemResults[clk.id] = "correct";
            correctCnt++;
          } else {
            st.itemResults[clk.id] = "wrong";
          }
        });

        updateUI();
        host.playTone(correctCnt === act.clocks.length && allTouched ? "success" : "partial");
      },
      onReset: () => {
        st.clockTimes = {};
        st.clockTouched = {};
        st.itemResults = {};
        st.checked = false;
        updateUI();
      }
    });

    act.clocks.forEach((clk) => {
      // 1) Saat kadranı üzerindeki SVG akrep/yelkovan katmanı
      const face = document.createElement("div");
      face.className = "ia-clock-face interactive-el";
      face.dataset.clockId = clk.id;
      face.style.left = `${(clk.cx * 100).toFixed(3)}%`;
      face.style.top = `${(clk.cy * 100).toFixed(3)}%`;
      face.style.width = `${(clk.w * 100).toFixed(3)}%`;
      face.style.height = `${(clk.h * 100).toFixed(3)}%`;

      const svg = document.createElementNS(svgNS, "svg");
      svg.setAttribute("viewBox", "0 0 100 100");
      svg.setAttribute("class", "ia-clock-svg");
      svg.innerHTML = `
        <line class="ia-clock-hour" x1="50" y1="53" x2="50" y2="27" />
        <line class="ia-clock-minute" x1="50" y1="54" x2="50" y2="15" />
        <circle class="ia-clock-pivot" cx="50" cy="50" r="3.6" />
      `;
      face.appendChild(svg);

      const badge = document.createElement("span");
      badge.className = "ia-clock-badge";
      badge.setAttribute("aria-hidden", "true");
      face.appendChild(badge);
      wrap.appendChild(face);

      // 2) Saatin hemen altındaki Saat (Akrep) & Dakika (Yelkovan) kontrol çubuğu
      const ctrl = document.createElement("div");
      ctrl.className = "ia-clock-controls interactive-el";
      ctrl.dataset.clockId = clk.id;
      ctrl.style.left = `${(clk.cx * 100).toFixed(3)}%`;
      ctrl.style.top = `${((clk.cy + clk.h / 2 + 0.003) * 100).toFixed(3)}%`;

      const adjust = (deltaMin) => {
        const cur = st.clockTouched[clk.id] ? st.clockTimes[clk.id] : 0;
        st.clockTimes[clk.id] = ((cur + deltaMin) % 720 + 720) % 720;
        st.clockTouched[clk.id] = true;
        delete st.itemResults[clk.id];
        host.playTone("select");
        updateUI();
      };

      const makeStepper = (cls, label, stepMinus, stepPlus, titlePrefix) => {
        const grp = document.createElement("div");
        grp.className = `ia-clock-stepper ${cls}`;

        const btnDec = document.createElement("button");
        btnDec.type = "button";
        btnDec.className = "ia-step-btn interactive-el";
        btnDec.textContent = "‹";
        btnDec.title = `${titlePrefix} geri al`;
        btnDec.setAttribute("aria-label", `${titlePrefix} geri al`);
        btnDec.addEventListener("click", (e) => {
          e.stopPropagation();
          adjust(stepMinus);
        });

        const lbl = document.createElement("span");
        lbl.className = "ia-step-label";
        lbl.textContent = label;

        const btnInc = document.createElement("button");
        btnInc.type = "button";
        btnInc.className = "ia-step-btn interactive-el";
        btnInc.textContent = "›";
        btnInc.title = `${titlePrefix} ileri al`;
        btnInc.setAttribute("aria-label", `${titlePrefix} ileri al`);
        btnInc.addEventListener("click", (e) => {
          e.stopPropagation();
          adjust(stepPlus);
        });

        grp.appendChild(btnDec);
        grp.appendChild(lbl);
        grp.appendChild(btnInc);
        return grp;
      };

      ctrl.appendChild(makeStepper("is-hour", "Saat", -60, 60, "Saati"));
      ctrl.appendChild(makeStepper("is-min", "Dk", -5, 5, "Dakikayı"));
      wrap.appendChild(ctrl);
    });

    updateUI();
  }

  // =========================================================================
  // 9) TRUE-FALSE-PICKER (Sayfa 23 Etkinlik 4 — Tıkla -> Yeşil ✓ / Kırmızı ✕ Aç)
  // =========================================================================
  let pickerDocBound = false;
  function closeAllPickers() {
    document
      .querySelectorAll(
        ".ia-tf-picker-pop.is-open, .ia-shape-pop.is-open, .ia-blank-pop.is-open, .ia-blank-wrap.is-open, .ia-blank-slot.is-open, .ia-wb-wrap.is-open, .ia-wb-wrap.is-pen-mode, .ia-wb-wrap.is-kb-mode, .ia-wb-pop.is-open"
      )
      .forEach((node) => {
        node.classList.remove("is-open", "is-active", "is-pen-mode", "is-kb-mode");
      });
    if (host) {
      const store = host.getActivityStore();
      Object.values(store).forEach((s) => {
        if (s && s.openPickerId) s.openPickerId = null;
        if (s && s.wbActiveId) {
          s.wbActiveId = null;
          s.wbActiveMode = null;
          s.wbShowKb = false;
        }
      });
    }
  }

  function ensurePickerOutsideClick() {
    if (pickerDocBound) return;
    pickerDocBound = true;
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".ia-tf-picker-wrap, .ia-shape-wrap, .ia-blank-wrap, .ia-wb-wrap")) {
        closeAllPickers();
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeAllPickers();
    });
  }

  function renderTrueFalsePicker(act, wrap) {
    ensurePickerOutsideClick();
    const st = getActState(act);
    let tbRefs = {};

    const updateUI = () => {
      const total = act.items.length;
      let answeredCount = 0;
      let correctCount = 0;
      let wrongCount = 0;

      act.items.forEach((item) => {
        const val = st.selections[item.id]; // true | false | undefined
        const res = st.itemResults[item.id] || null;
        if (val !== undefined) answeredCount++;
        if (res === "correct") correctCount++;
        if (res === "wrong") wrongCount++;

        const holder = wrap.querySelector(`.ia-tf-picker-wrap[data-item-id="${item.id}"]`);
        if (!holder) return;
        const btn = holder.querySelector(".ia-tf-pick-circle");
        const pop = holder.querySelector(".ia-tf-picker-pop");
        const mark = btn.querySelector(".ia-tf-pick-mark");

        btn.classList.toggle("picked-true", val === true);
        btn.classList.toggle("picked-false", val === false);
        btn.classList.toggle("is-open", st.openPickerId === item.id);
        btn.classList.toggle("res-correct", res === "correct");
        btn.classList.toggle("res-wrong", res === "wrong");
        if (mark) {
          mark.textContent = val === true ? "✓" : val === false ? "✕" : "";
        }
        if (pop) {
          pop.classList.toggle("is-open", st.openPickerId === item.id);
        }
      });

      updateToolbarScore(tbRefs, {
        answeredCount,
        correctCount,
        wrongCount,
        total,
        checked: st.checked
      });
    };

    tbRefs = buildToolbar(act, wrap, {
      onCheck: () => {
        st.openPickerId = null;
        if (Object.keys(st.selections).length === 0) {
          nudgeElements(wrap.querySelectorAll(".ia-tf-pick-circle"));
          host.playTone("partial");
          return;
        }
        st.checked = true;
        let correctCnt = 0;
        let allAnswered = true;
        act.items.forEach((item) => {
          const val = st.selections[item.id];
          if (val === undefined) {
            st.itemResults[item.id] = null;
            allAnswered = false;
            nudgeElements(wrap.querySelectorAll(`.ia-tf-pick-circle[data-item-id="${item.id}"]`));
          } else if (val === item.correctAnswer) {
            st.itemResults[item.id] = "correct";
            correctCnt++;
          } else {
            st.itemResults[item.id] = "wrong";
          }
        });
        updateUI();
        host.playTone(correctCnt === act.items.length && allAnswered ? "success" : "partial");
      },
      onReset: () => {
        st.selections = {};
        st.itemResults = {};
        st.openPickerId = null;
        st.checked = false;
        updateUI();
      }
    });

    act.items.forEach((item) => {
      const holder = document.createElement("div");
      holder.className = "ia-tf-picker-wrap interactive-el";
      holder.dataset.itemId = item.id;
      holder.style.left = `${(item.circle.cx * 100).toFixed(3)}%`;
      holder.style.top = `${(item.circle.cy * 100).toFixed(3)}%`;

      const circleBtn = document.createElement("button");
      circleBtn.type = "button";
      circleBtn.className = "ia-tf-pick-circle interactive-el";
      circleBtn.dataset.itemId = item.id;
      if (item.circle.size) {
        circleBtn.style.width = `${(item.circle.size * 100).toFixed(3)}cqw`;
      }
      circleBtn.title = "Yeşil tik (✓) veya kırmızı çarpı (✕) seçmek için tıkla";
      circleBtn.innerHTML = `<span class="ia-tf-pick-mark" aria-hidden="true"></span><span class="ia-tf-res-badge" aria-hidden="true"></span>`;
      circleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        st.openPickerId = st.openPickerId === item.id ? null : item.id;
        host.playTone("select");
        updateUI();
      });

      const pop = document.createElement("div");
      pop.className = "ia-tf-picker-pop interactive-el";
      pop.setAttribute("role", "menu");

      const btnYes = document.createElement("button");
      btnYes.type = "button";
      btnYes.className = "ia-pick-opt opt-true interactive-el";
      btnYes.textContent = "✓";
      btnYes.title = "Doğru (✓)";
      btnYes.setAttribute("aria-label", "Doğru seç");
      btnYes.addEventListener("click", (e) => {
        e.stopPropagation();
        st.selections[item.id] = true;
        delete st.itemResults[item.id];
        st.openPickerId = null;
        host.playTone("select");
        updateUI();
      });

      const btnNo = document.createElement("button");
      btnNo.type = "button";
      btnNo.className = "ia-pick-opt opt-false interactive-el";
      btnNo.textContent = "✕";
      btnNo.title = "Yanlış (✕)";
      btnNo.setAttribute("aria-label", "Yanlış seç");
      btnNo.addEventListener("click", (e) => {
        e.stopPropagation();
        st.selections[item.id] = false;
        delete st.itemResults[item.id];
        st.openPickerId = null;
        host.playTone("select");
        updateUI();
      });

      pop.appendChild(btnYes);
      pop.appendChild(btnNo);
      holder.appendChild(circleBtn);
      holder.appendChild(pop);
      wrap.appendChild(holder);
    });

    updateUI();
  }

  // =========================================================================
  // 10) SHAPE-CLASSIFY (Sayfa 35 Etkinlik 6 — Kare / Daire / Üçgen Çizimi)
  // =========================================================================
  function renderShapeClassify(act, wrap) {
    ensurePickerOutsideClick();
    const st = getActState(act);
    let tbRefs = {};
    const targetCount = act.items.filter((i) => i.correctShapes && i.correctShapes.length > 0).length;

    const updateUI = () => {
      let answeredCount = 0;
      let correctCount = 0;
      let wrongCount = 0;

      act.items.forEach((item) => {
        const chosen = st.selections[item.id] || null; // 'square' | 'circle' | 'triangle'
        const res = st.itemResults[item.id] || null;
        if (chosen) answeredCount++;
        if (res === "correct") correctCount++;
        if (res === "wrong") wrongCount++;

        const holder = wrap.querySelector(`.ia-shape-wrap[data-item-id="${item.id}"]`);
        if (!holder) return;
        const btn = holder.querySelector(".ia-shape-btn");
        const pop = holder.querySelector(".ia-shape-pop");
        btn.classList.toggle("shape-square", chosen === "square");
        btn.classList.toggle("shape-circle", chosen === "circle");
        btn.classList.toggle("shape-triangle", chosen === "triangle");
        btn.classList.toggle("is-open", st.openPickerId === item.id);
        btn.classList.toggle("res-correct", res === "correct");
        btn.classList.toggle("res-wrong", res === "wrong");
        btn.classList.toggle("res-missed", res === "missed");
        if (pop) pop.classList.toggle("is-open", st.openPickerId === item.id);
      });

      updateToolbarScore(tbRefs, {
        answeredCount,
        correctCount,
        wrongCount,
        total: targetCount,
        checked: st.checked
      });
    };

    tbRefs = buildToolbar(act, wrap, {
      onCheck: () => {
        st.openPickerId = null;
        if (Object.keys(st.selections).length === 0) {
          nudgeElements(wrap.querySelectorAll(".ia-shape-btn"));
          host.playTone("partial");
          return;
        }
        st.checked = true;
        st.itemResults = {};
        let correctCnt = 0;
        let wrongCnt = 0;

        act.items.forEach((item) => {
          const chosen = st.selections[item.id] || null;
          const valid = item.correctShapes || [];
          if (chosen) {
            if (valid.includes(chosen)) {
              st.itemResults[item.id] = "correct";
              correctCnt++;
            } else {
              st.itemResults[item.id] = "wrong";
              wrongCnt++;
            }
          } else if (valid.length > 0) {
            st.itemResults[item.id] = "missed";
          }
        });

        updateUI();
        host.playTone(correctCnt === targetCount && wrongCnt === 0 ? "success" : "partial");
      },
      onReset: () => {
        st.selections = {};
        st.itemResults = {};
        st.openPickerId = null;
        st.checked = false;
        updateUI();
      }
    });

    const SHAPES = [
      { key: "square",   label: "صَباحًا (Kare)",    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>` },
      { key: "circle",   label: "ظُهْرًا (Daire)",   svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><circle cx="12" cy="12" r="8.5"/></svg>` },
      { key: "triangle", label: "مَساءً (Üçgen)",    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"><polygon points="12,3.5 21,19.5 3,19.5"/></svg>` }
    ];

    act.items.forEach((item) => {
      const holder = document.createElement("div");
      holder.className = "ia-shape-wrap interactive-el";
      holder.dataset.itemId = item.id;
      holder.style.left = `${(item.box.x * 100).toFixed(3)}%`;
      holder.style.top = `${(item.box.y * 100).toFixed(3)}%`;
      holder.style.width = `${(item.box.w * 100).toFixed(3)}%`;
      holder.style.height = `${(item.box.h * 100).toFixed(3)}%`;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ia-shape-btn interactive-el";
      btn.title = `${item.labelTr || "Kelime"} — Şekil seçmek için tıkla`;
      btn.innerHTML = `
        <svg class="ia-shape-tri-svg" viewBox="0 0 100 88" preserveAspectRatio="none" aria-hidden="true">
          <polygon points="50,4 96,84 4,84" />
        </svg>
        <span class="ia-tf-res-badge" aria-hidden="true"></span>
      `;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        st.openPickerId = st.openPickerId === item.id ? null : item.id;
        host.playTone("select");
        updateUI();
      });

      const pop = document.createElement("div");
      pop.className = "ia-shape-pop interactive-el";
      SHAPES.forEach((sh) => {
        const optBtn = document.createElement("button");
        optBtn.type = "button";
        optBtn.className = `ia-shape-opt opt-${sh.key} interactive-el`;
        optBtn.title = sh.label;
        optBtn.innerHTML = sh.svg;
        optBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (st.selections[item.id] === sh.key) delete st.selections[item.id];
          else st.selections[item.id] = sh.key;
          delete st.itemResults[item.id];
          st.openPickerId = null;
          host.playTone("select");
          updateUI();
        });
        pop.appendChild(optBtn);
      });

      holder.appendChild(btn);
      holder.appendChild(pop);
      wrap.appendChild(holder);
    });

    updateUI();
  }

  // =========================================================================
  // 11) WORD-ORDER (Sayfa 51 Etkinlik 4 — Kelime Sıralayarak Cümle Kurma)
  // =========================================================================
  function renderWordOrder(act, wrap) {
    const st = getActState(act);
    let tbRefs = {};

    const updateUI = () => {
      const total = act.items.length;
      let answeredCount = 0;
      let correctCount = 0;
      let wrongCount = 0;

      act.items.forEach((item) => {
        const chosenIdxs = st.selections[item.id] || [];
        const res = st.itemResults[item.id] || null;
        if (chosenIdxs.length > 0) answeredCount++;
        if (res === "correct") correctCount++;
        if (res === "wrong") wrongCount++;

        const pool = wrap.querySelector(`.ia-wo-pool[data-item-id="${item.id}"]`);
        if (pool) {
          pool.querySelectorAll(".ia-wo-chip").forEach((chip) => {
            const idx = Number(chip.dataset.chunkIdx);
            const used = chosenIdxs.includes(idx);
            chip.classList.toggle("is-used", used);
            chip.disabled = used;
          });
        }

        const line = wrap.querySelector(`.ia-wo-line[data-item-id="${item.id}"]`);
        if (line) {
          line.classList.toggle("is-correct", res === "correct");
          line.classList.toggle("is-wrong", res === "wrong");
          line.innerHTML = "";
          if (chosenIdxs.length === 0) {
            line.innerHTML = `<span class="ia-wo-placeholder">Yukarıdaki kelimelere sırayla tıklayın...</span>`;
          } else {
            chosenIdxs.forEach((cIdx, pos) => {
              const placed = document.createElement("button");
              placed.type = "button";
              placed.className = "ia-wo-placed ar-text interactive-el";
              placed.textContent = item.chunks[cIdx];
              placed.title = "Geri almak için tıkla";
              placed.addEventListener("click", (e) => {
                e.stopPropagation();
                chosenIdxs.splice(pos, 1);
                st.selections[item.id] = chosenIdxs;
                delete st.itemResults[item.id];
                host.playTone("select");
                updateUI();
              });
              line.appendChild(placed);
            });
          }
        }
      });

      updateToolbarScore(tbRefs, {
        answeredCount,
        correctCount,
        wrongCount,
        total,
        checked: st.checked
      });
    };

    tbRefs = buildToolbar(act, wrap, {
      onCheck: () => {
        const anyStarted = act.items.some((i) => (st.selections[i.id] || []).length > 0);
        if (!anyStarted) {
          nudgeElements(wrap.querySelectorAll(".ia-wo-pool"));
          host.playTone("partial");
          return;
        }
        st.checked = true;
        let correctCnt = 0;
        let allComplete = true;

        act.items.forEach((item) => {
          const idxs = st.selections[item.id] || [];
          if (idxs.length < item.chunks.length) {
            st.itemResults[item.id] = idxs.length > 0 ? "wrong" : null;
            allComplete = false;
            return;
          }
          const built = idxs.map((i) => item.chunks[i]).join(" ");
          if ((item.validSentences || []).includes(built)) {
            st.itemResults[item.id] = "correct";
            correctCnt++;
          } else {
            st.itemResults[item.id] = "wrong";
          }
        });

        updateUI();
        host.playTone(correctCnt === act.items.length && allComplete ? "success" : "partial");
      },
      onReset: () => {
        st.selections = {};
        st.itemResults = {};
        st.checked = false;
        updateUI();
      }
    });

    act.items.forEach((item) => {
      // Kelime parçaları şeridi (üst satır)
      const pool = document.createElement("div");
      pool.className = "ia-wo-pool interactive-el";
      pool.dataset.itemId = item.id;
      pool.style.left = `${(item.poolBox.x * 100).toFixed(3)}%`;
      pool.style.top = `${(item.poolBox.y * 100).toFixed(3)}%`;
      pool.style.width = `${(item.poolBox.w * 100).toFixed(3)}%`;
      pool.style.height = `${(item.poolBox.h * 100).toFixed(3)}%`;

      item.chunks.forEach((chunk, idx) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "ia-wo-chip ar-text interactive-el";
        chip.dataset.chunkIdx = String(idx);
        chip.textContent = chunk;
        chip.addEventListener("click", (e) => {
          e.stopPropagation();
          const arr = st.selections[item.id] || [];
          if (!arr.includes(idx)) {
            arr.push(idx);
            st.selections[item.id] = arr;
            delete st.itemResults[item.id];
            host.playTone("select");
            updateUI();
          }
        });
        pool.appendChild(chip);
      });
      wrap.appendChild(pool);

      // Kurulan cümle satırı (noktalı çizgi üzerinde)
      const line = document.createElement("div");
      line.className = "ia-wo-line interactive-el";
      line.dataset.itemId = item.id;
      line.style.left = `${(item.lineBox.x * 100).toFixed(3)}%`;
      line.style.top = `${(item.lineBox.y * 100).toFixed(3)}%`;
      line.style.width = `${(item.lineBox.w * 100).toFixed(3)}%`;
      line.style.height = `${(item.lineBox.h * 100).toFixed(3)}%`;
      wrap.appendChild(line);
    });

    updateUI();
  }

  // =========================================================================
  // 12) MAZE-PATH (Sayfa 29 Etkinlik 15 — Yolu Sırayla Takip Etme Labirenti)
  // =========================================================================
  function renderMazePath(act, wrap) {
    const st = getActState(act);
    if (!Array.isArray(st.mazePath)) st.mazePath = [];
    let tbRefs = {};

    const nodes = act.nodes || [];
    const nodeMap = {};
    const adj = {};
    nodes.forEach((n) => {
      nodeMap[n.id] = n;
      adj[n.id] = new Set();
    });
    nodes.forEach((n) => {
      (n.neighbors || []).forEach((nb) => {
        if (adj[n.id] && adj[nb]) {
          adj[n.id].add(nb);
          adj[nb].add(n.id);
        }
      });
    });

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "ia-maze-svg");
    svg.setAttribute("viewBox", "0 0 1000 1000");
    svg.setAttribute("preserveAspectRatio", "none");
    wrap.appendChild(svg);

    const getCenter = (node) => ({
      x: (node.box.x + node.box.w / 2) * 1000,
      y: (node.box.y + node.box.h / 2) * 1000
    });

    const getNextSet = () => {
      const visited = new Set(st.mazePath);
      if (st.mazePath.length === 0) {
        return new Set(act.startId ? [act.startId] : []);
      }
      const head = st.mazePath[st.mazePath.length - 1];
      const next = new Set();
      (adj[head] || []).forEach((nb) => {
        if (!visited.has(nb)) next.add(nb);
      });
      return next;
    };

    const drawTrail = () => {
      svg.innerHTML = "";
      if (st.mazePath.length < 2) return;
      for (let i = 0; i < st.mazePath.length - 1; i++) {
        const a = nodeMap[st.mazePath[i]];
        const b = nodeMap[st.mazePath[i + 1]];
        if (!a || !b) continue;
        const p1 = getCenter(a);
        const p2 = getCenter(b);
        const line = document.createElementNS(svgNS, "line");
        line.setAttribute("x1", p1.x.toFixed(1));
        line.setAttribute("y1", p1.y.toFixed(1));
        line.setAttribute("x2", p2.x.toFixed(1));
        line.setAttribute("y2", p2.y.toFixed(1));
        let cls = "ia-maze-line";
        if (st.checked) {
          const ok = a.valid && b.valid;
          cls += ok ? " is-correct" : " is-wrong";
        }
        line.setAttribute("class", cls);
        svg.appendChild(line);
      }
    };

    const updateUI = () => {
      const nextSet = getNextSet();
      const headId = st.mazePath.length ? st.mazePath[st.mazePath.length - 1] : null;
      const idxMap = {};
      st.mazePath.forEach((id, i) => {
        idxMap[id] = i;
      });

      let correctCount = 0;
      let wrongCount = 0;
      st.mazePath.forEach((id) => {
        const res = st.itemResults[id];
        if (res === "correct") correctCount++;
        else if (res === "wrong") wrongCount++;
      });

      nodes.forEach((n) => {
        const btn = wrap.querySelector(`.ia-maze-node[data-node-id="${n.id}"]`);
        if (!btn) return;
        const stepIdx = idxMap[n.id];
        const isVisited = stepIdx !== undefined;
        const isHead = headId === n.id;
        const isNext = nextSet.has(n.id);
        const res = st.itemResults[n.id] || null;

        btn.classList.toggle("is-visited", isVisited && !res);
        btn.classList.toggle("is-head", isHead);
        btn.classList.toggle("is-next", isNext);
        btn.classList.toggle("is-start-pulse", st.mazePath.length === 0 && n.id === act.startId);
        btn.classList.toggle("is-locked", !isVisited && !isNext);
        btn.classList.toggle("is-correct", res === "correct");
        btn.classList.toggle("is-wrong", res === "wrong");

        const badge = btn.querySelector(".ia-maze-step");
        if (badge) {
          if (res === "correct") badge.textContent = "✓";
          else if (res === "wrong") badge.textContent = "✕";
          else if (isVisited) badge.textContent = String(stepIdx + 1);
          else badge.textContent = "";
        }

        if (isHead) {
          btn.title = `${n.labelTr} — Son adımı geri almak için tıklayın`;
        } else if (isVisited) {
          btn.title = `${n.labelTr} — Bu adıma geri dönmek için tıklayın`;
        } else if (isNext) {
          btn.title = `${n.labelTr} — Sıradaki adım olarak seç`;
        } else {
          btn.title = "Yolu sırayla takip ederek ilerleyin";
        }
      });

      drawTrail();

      // Araç çubuğu durum rozeti ve Sıfırla/Kontrol Et düğmeleri
      if (tbRefs.btnReset) {
        tbRefs.btnReset.classList.toggle("hidden", st.mazePath.length === 0 && !st.checked);
      }
      const reachedExit =
        st.checked &&
        st.mazePath.length > 0 &&
        st.mazePath[0] === act.startId &&
        headId === act.exitId &&
        wrongCount === 0;
      if (tbRefs.btnCheck) {
        tbRefs.btnCheck.classList.toggle("is-ready", st.mazePath.length > 0 && !reachedExit);
        tbRefs.btnCheck.classList.toggle("is-perfect", reachedExit);
        tbRefs.btnCheck.innerHTML = reachedExit
          ? `${SVG_ICONS.check}<span>Çıkışa Ulaştın!</span>`
          : `${SVG_ICONS.check}<span>Kontrol Et</span>`;
      }
      if (tbRefs.scorePill) {
        if (st.checked && !reachedExit) {
          tbRefs.scorePill.classList.remove("hidden");
          tbRefs.scorePill.classList.toggle("has-wrong", wrongCount > 0);
          tbRefs.scorePill.textContent =
            wrongCount > 0 ? `${correctCount}✓ · ${wrongCount}✕` : `${correctCount}✓ · Devam et`;
        } else {
          tbRefs.scorePill.classList.add("hidden");
        }
      }
    };

    tbRefs = buildToolbar(act, wrap, {
      onCheck: () => {
        if (st.mazePath.length === 0) {
          const startBtn = wrap.querySelector(`.ia-maze-node[data-node-id="${act.startId}"]`);
          if (startBtn) nudgeElements([startBtn]);
          host.playTone("partial");
          return;
        }
        st.checked = true;
        st.itemResults = {};
        let wrongCnt = 0;
        st.mazePath.forEach((id) => {
          const node = nodeMap[id];
          if (node && node.valid) {
            st.itemResults[id] = "correct";
          } else {
            st.itemResults[id] = "wrong";
            wrongCnt++;
          }
        });
        const headId = st.mazePath[st.mazePath.length - 1];
        const reachedExit =
          st.mazePath[0] === act.startId && headId === act.exitId && wrongCnt === 0;
        updateUI();
        if (!reachedExit && wrongCnt === 0) {
          nudgeElements(wrap.querySelectorAll(".ia-maze-node.is-next"));
        }
        host.playTone(reachedExit ? "success" : "partial");
      },
      onReset: () => {
        st.mazePath = [];
        st.itemResults = {};
        st.checked = false;
        stopClip();
        updateUI();
      }
    });

    nodes.forEach((n) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ia-maze-node interactive-el";
      btn.dataset.nodeId = n.id;
      btn.style.left = `${(n.box.x * 100).toFixed(3)}%`;
      btn.style.top = `${(n.box.y * 100).toFixed(3)}%`;
      btn.style.width = `${(n.box.w * 100).toFixed(3)}%`;
      btn.style.height = `${(n.box.h * 100).toFixed(3)}%`;
      btn.setAttribute("aria-label", n.labelTr || n.id);
      btn.innerHTML = `<span class="ia-maze-step" aria-hidden="true"></span>`;

      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const existingIdx = st.mazePath.indexOf(n.id);
        const nextSet = getNextSet();

        if (existingIdx !== -1) {
          // Son adıma tıklanırsa son adımı geri al; önceki bir adıma tıklanırsa oraya kadar geri dön
          if (existingIdx === st.mazePath.length - 1) {
            st.mazePath.pop();
          } else {
            st.mazePath = st.mazePath.slice(0, existingIdx + 1);
          }
          st.checked = false;
          st.itemResults = {};
          host.playTone("select");
          updateUI();
          return;
        }

        if (nextSet.has(n.id)) {
          st.mazePath.push(n.id);
          st.checked = false;
          st.itemResults = {};
          host.playTone("select");
          updateUI();
        } else {
          // Sırayla gitmeyen tıklamada mevcut devam edilebilir adımları vurgula
          nudgeElements(wrap.querySelectorAll(".ia-maze-node.is-next"));
          host.playTone("partial");
        }
      });

      wrap.appendChild(btn);
    });

    updateUI();
  }

  // =========================================================================
  // 13) WRITE-BLANK (Sayfa 47, 48, 49, 52 — Kalem & Klavye ile Yazı Yazma)
  // =========================================================================
  const AR_KB_ROWS = [
    ["ض", "ص", "ث", "ق", "ف", "غ", "ع", "ه", "خ", "ح", "ج", "د"],
    ["ش", "س", "ي", "ب", "ل", "ا", "ت", "ن", "م", "ك", "ط", "ذ"],
    ["ئ", "ء", "ؤ", "ر", "لا", "ى", "ة", "و", "ز", "ظ", "أ", "إ"]
  ];

  const PEN_COLORS = [
    { id: "blue", hex: "#1d4ed8", label: "Lacivert" },
    { id: "dark", hex: "#0f172a", label: "Siyah" },
    { id: "violet", hex: "#7c3aed", label: "Mor" }
  ];

  function normalizeArabicForCompare(str) {
    return String(str || "")
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "") // hareke & tatweel kaldır
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/[.\u060C\u061B\u061F?!,:\-–—()«»""'']/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function renderWriteBlank(act, wrap) {
    ensurePickerOutsideClick();
    const st = getActState(act);
    if (!st.wbTexts) st.wbTexts = {};
    if (!st.wbStrokes) st.wbStrokes = {};
    if (!st.wbPenColor) st.wbPenColor = "#1d4ed8";

    const hasAnswerKey = !act.noAnswerKey;
    const blanks = act.blanks || [];
    const canvasMap = {};
    let tbRefs = {};
    let ansToggleBtn = null;

    const redrawCanvas = (blankId) => {
      const entry = canvasMap[blankId];
      if (!entry) return;
      const { canvas } = entry;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      const strokes = st.wbStrokes[blankId] || [];
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const baseStrokeW = Math.max(1.8, Math.min(3.6, rect.height * 0.065));
      strokes.forEach((stroke) => {
        const pts = stroke.points || [];
        if (!pts.length) return;
        ctx.strokeStyle = stroke.color || "#1d4ed8";
        ctx.fillStyle = stroke.color || "#1d4ed8";
        ctx.lineWidth = baseStrokeW;
        if (pts.length === 1) {
          ctx.beginPath();
          ctx.arc(pts[0][0] * rect.width, pts[0][1] * rect.height, baseStrokeW * 0.65, 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        ctx.beginPath();
        ctx.moveTo(pts[0][0] * rect.width, pts[0][1] * rect.height);
        for (let i = 1; i < pts.length - 1; i++) {
          const xc = ((pts[i][0] + pts[i + 1][0]) / 2) * rect.width;
          const yc = ((pts[i][1] + pts[i + 1][1]) / 2) * rect.height;
          ctx.quadraticCurveTo(pts[i][0] * rect.width, pts[i][1] * rect.height, xc, yc);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last[0] * rect.width, last[1] * rect.height);
        ctx.stroke();
      });
    };

    const evaluateBlank = (b) => {
      const text = (st.wbTexts[b.id] || "").trim();
      const strokes = st.wbStrokes[b.id] || [];
      if (!text && !strokes.length) return null;
      if (!hasAnswerKey) return "written";
      if (!text && strokes.length) return "handwritten";
      if (act.openEndedModel) {
        const norm = normalizeArabicForCompare(text);
        const minChars = act.minAnswerChars || 2;
        return norm.length >= minChars ? "correct" : "wrong";
      }
      const normUser = normalizeArabicForCompare(text);
      const accepted = (b.acceptedAnswers && b.acceptedAnswers.length ? b.acceptedAnswers : [b.modelAnswer]).filter(Boolean);
      let ok = accepted.some((ans) => normalizeArabicForCompare(ans) === normUser);
      if (!ok && Array.isArray(b.acceptedKeywordGroups) && b.acceptedKeywordGroups.length) {
        ok = b.acceptedKeywordGroups.some((requiredGroups) =>
          requiredGroups.every((synonyms) =>
            synonyms.some((kw) => normUser.includes(normalizeArabicForCompare(kw)))
          )
        );
      }
      return ok ? "correct" : "wrong";
    };

    const updateUI = () => {
      let answeredCount = 0;
      let correctCount = 0;
      let wrongCount = 0;
      let handCount = 0;

      blanks.forEach((b) => {
        const holder = wrap.querySelector(`.ia-wb-wrap[data-blank-id="${b.id}"]`);
        if (!holder) return;
        const slot = holder.querySelector(".ia-wb-slot");
        const input = holder.querySelector(".ia-wb-input");
        const textDisplay = holder.querySelector(".ia-wb-text");
        const hint = holder.querySelector(".ia-wb-hint");
        const pop = holder.querySelector(".ia-wb-pop");
        const chooserView = holder.querySelector(".ia-wb-chooser-view");
        const penView = holder.querySelector(".ia-wb-pen-view");
        const kbView = holder.querySelector(".ia-wb-kb-view");
        const vkb = holder.querySelector(".ia-wb-vkb");
        const ansPill = holder.querySelector(".ia-wb-answer-pill");
        const clearChooserBtn = holder.querySelector(".ia-wb-chooser-clear");

        const textVal = (st.wbTexts[b.id] || "").trim();
        const hasStrokes = (st.wbStrokes[b.id] || []).length > 0;
        const hasAny = Boolean(textVal) || hasStrokes;
        const isActive = st.wbActiveId === b.id;
        const mode = isActive ? st.wbActiveMode : null;
        const res = st.itemResults[b.id] || null;

        if (hasAny) answeredCount++;
        if (res === "correct") correctCount++;
        else if (res === "wrong") wrongCount++;
        else if (res === "handwritten") handCount++;

        holder.classList.toggle("is-open", isActive);
        holder.classList.toggle("is-pen-mode", mode === "pen");
        holder.classList.toggle("is-kb-mode", mode === "keyboard");
        slot.classList.toggle("is-empty", !hasAny);
        slot.classList.toggle("is-filled", hasAny && !res);
        slot.classList.toggle("is-correct", res === "correct");
        slot.classList.toggle("is-wrong", res === "wrong");
        slot.classList.toggle("is-handwritten", res === "handwritten");
        slot.classList.toggle("is-active", isActive);

        if (textDisplay) {
          textDisplay.textContent = textVal;
          textDisplay.hidden = !textVal || mode === "keyboard";
        }
        if (input) {
          if (input.value !== (st.wbTexts[b.id] || "")) {
            input.value = st.wbTexts[b.id] || "";
          }
          input.hidden = mode !== "keyboard";
        }
        if (hint) {
          hint.hidden = hasAny || mode === "keyboard" || mode === "pen";
        }

        if (pop) {
          pop.classList.toggle("is-open", Boolean(mode));
        }
        if (chooserView) chooserView.hidden = mode !== "chooser";
        if (penView) penView.hidden = mode !== "pen";
        if (kbView) kbView.hidden = mode !== "keyboard";
        if (vkb) vkb.hidden = !(mode === "keyboard" && st.wbShowKb);
        if (clearChooserBtn) clearChooserBtn.hidden = !hasAny;

        holder.querySelectorAll(".ia-wb-color").forEach((cBtn) => {
          cBtn.classList.toggle("is-selected", cBtn.dataset.color === st.wbPenColor);
        });
        const vkbToggle = holder.querySelector(".ia-wb-vkb-toggle");
        if (vkbToggle) vkbToggle.classList.toggle("is-active", Boolean(st.wbShowKb));

        if (ansPill && hasAnswerKey && b.modelAnswer) {
          const showThisAns =
            st.wbShowAnswers ||
            (st.checked && (res === "wrong" || res === "handwritten" || (act.openEndedModel && res === "correct")));
          ansPill.hidden = !showThisAns;
        }

        requestAnimationFrame(() => redrawCanvas(b.id));
      });

      if (ansToggleBtn) {
        ansToggleBtn.classList.toggle("is-active", Boolean(st.wbShowAnswers));
      }

      if (tbRefs.btnReset) {
        tbRefs.btnReset.classList.toggle("hidden", answeredCount === 0 && !st.checked && !st.wbShowAnswers);
      }
      const allPerfect =
        hasAnswerKey &&
        st.checked &&
        wrongCount === 0 &&
        handCount === 0 &&
        correctCount === blanks.length &&
        answeredCount >= blanks.length;
      if (tbRefs.btnCheck) {
        tbRefs.btnCheck.classList.toggle("is-ready", answeredCount > 0 && !allPerfect);
        tbRefs.btnCheck.classList.toggle("is-perfect", allPerfect);
        tbRefs.btnCheck.innerHTML = allPerfect
          ? `${SVG_ICONS.check}<span>${blanks.length}/${blanks.length} Tam!</span>`
          : `${SVG_ICONS.check}<span>Kontrol Et</span>`;
      }
      if (tbRefs.scorePill) {
        if (hasAnswerKey && st.checked && !allPerfect) {
          tbRefs.scorePill.classList.remove("hidden");
          tbRefs.scorePill.classList.toggle("has-wrong", wrongCount > 0);
          tbRefs.scorePill.textContent =
            handCount > 0 && wrongCount === 0
              ? `${answeredCount}/${blanks.length}`
              : `${correctCount}/${blanks.length}`;
        } else {
          tbRefs.scorePill.classList.add("hidden");
        }
      }
    };

    tbRefs = buildToolbar(act, wrap, {
      showCheck: hasAnswerKey,
      onCheck: () => {
        closeAllPickers();
        let anyFilled = false;
        st.itemResults = {};
        blanks.forEach((b) => {
          const r = evaluateBlank(b);
          if (r) {
            anyFilled = true;
            st.itemResults[b.id] = r;
          }
        });
        if (!anyFilled) {
          nudgeElements(wrap.querySelectorAll(".ia-wb-slot"));
          host.playTone("partial");
          return;
        }
        st.checked = true;
        const allCorrect = blanks.every((b) => st.itemResults[b.id] === "correct");
        updateUI();
        host.playTone(allCorrect ? "success" : "partial");
      },
      onReset: () => {
        closeAllPickers();
        st.wbTexts = {};
        st.wbStrokes = {};
        st.itemResults = {};
        st.checked = false;
        st.wbShowAnswers = false;
        updateUI();
      }
    });

    // Cevap Anahtarı (Model Cevapları Göster/Gizle) düğmesi — 52. sayfa 6. etkinlik hariç
    if (hasAnswerKey && tbRefs.bar) {
      ansToggleBtn = document.createElement("button");
      ansToggleBtn.type = "button";
      ansToggleBtn.className = "ia-pill-btn ia-btn-answers interactive-el";
      ansToggleBtn.innerHTML = `${SVG_ICONS.key}<span>${act.openEndedModel ? "Örnekler" : "Cevaplar"}</span>`;
      ansToggleBtn.title = act.openEndedModel
        ? "Örnek cevapları göster / gizle"
        : "Doğru cevap anahtarını göster / gizle";
      ansToggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        st.wbShowAnswers = !st.wbShowAnswers;
        host.playTone("select");
        updateUI();
      });
      const subRow = tbRefs.bar.querySelector(".ia-toolbar-sub");
      if (subRow && subRow.parentNode === tbRefs.bar) {
        tbRefs.bar.insertBefore(ansToggleBtn, subRow);
      } else {
        tbRefs.bar.appendChild(ansToggleBtn);
      }
    }

    blanks.forEach((b) => {
      const holder = document.createElement("div");
      holder.className = "ia-wb-wrap interactive-el";
      holder.dataset.blankId = b.id;
      holder.style.left = `${(b.box.x * 100).toFixed(3)}%`;
      holder.style.top = `${(b.box.y * 100).toFixed(3)}%`;
      holder.style.width = `${(b.box.w * 100).toFixed(3)}%`;
      holder.style.height = `${(b.box.h * 100).toFixed(3)}%`;

      const slot = document.createElement("div");
      slot.className = "ia-wb-slot interactive-el";
      if (act.compactFont) slot.classList.add("is-compact-font");
      slot.title = "Kalem veya klavye ile yazmak için tıklayın";

      // El yazısı tuvali (kalem katmanı)
      const canvas = document.createElement("canvas");
      canvas.className = "ia-wb-canvas interactive-el";
      slot.appendChild(canvas);
      canvasMap[b.id] = { canvas };

      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => redrawCanvas(b.id));
        ro.observe(canvas);
      }

      // Yazılan metin görünümü
      const textDisplay = document.createElement("div");
      textDisplay.className = "ia-wb-text ar-text";
      textDisplay.hidden = true;
      slot.appendChild(textDisplay);

      // Satır içi Arapça metin girişi (klavye modu)
      const input = document.createElement("input");
      input.type = "text";
      input.dir = "rtl";
      input.className = "ia-wb-input ar-text interactive-el";
      input.placeholder = "Buraya yazın...";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.hidden = true;
      input.addEventListener("click", (e) => e.stopPropagation());
      input.addEventListener("input", () => {
        st.wbTexts[b.id] = input.value;
        delete st.itemResults[b.id];
        st.checked = false;
      });
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          st.wbActiveId = null;
          st.wbActiveMode = null;
          st.wbShowKb = false;
          updateUI();
        }
      });
      slot.appendChild(input);

      // Boş durum ipucu
      const hint = document.createElement("span");
      hint.className = "ia-wb-hint";
      hint.setAttribute("aria-hidden", "true");
      hint.innerHTML = `${SVG_ICONS.pen}`;
      slot.appendChild(hint);

      // Boşluğa tıklayınca Kalem / Klavye seçim çerçevesi açılsın
      slot.addEventListener("click", (e) => {
        e.stopPropagation();
        if (st.wbActiveId === b.id && (st.wbActiveMode === "pen" || st.wbActiveMode === "keyboard")) {
          return;
        }
        const wasChooser = st.wbActiveId === b.id && st.wbActiveMode === "chooser";
        closeAllPickers();
        if (!wasChooser) {
          st.wbActiveId = b.id;
          st.wbActiveMode = "chooser";
          st.wbShowKb = false;
          host.playTone("select");
        }
        updateUI();
      });

      // Kalem çizimi (Pointer Events — fare, dokunmatik, akıllı tahta kalemi)
      let drawingStroke = null;
      const getNormPt = (ev) => {
        const rect = canvas.getBoundingClientRect();
        const nx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
        const ny = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
        return [nx, ny];
      };

      canvas.addEventListener("pointerdown", (e) => {
        if (st.wbActiveId !== b.id || st.wbActiveMode !== "pen") return;
        if ((e.pointerType === "mouse" && e.button !== 0) || !e.isPrimary) return;
        e.stopPropagation();
        e.preventDefault();
        if (canvas.setPointerCapture) {
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch {}
        }
        if (!st.wbStrokes[b.id]) st.wbStrokes[b.id] = [];
        drawingStroke = { color: st.wbPenColor || "#1d4ed8", points: [getNormPt(e)] };
        st.wbStrokes[b.id].push(drawingStroke);
        delete st.itemResults[b.id];
        st.checked = false;
        redrawCanvas(b.id);
      });

      canvas.addEventListener("pointermove", (e) => {
        if (!drawingStroke) return;
        e.stopPropagation();
        e.preventDefault();
        const pt = getNormPt(e);
        const pts = drawingStroke.points;
        const prev = pts[pts.length - 1];
        if (Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 0.003) {
          pts.push(pt);
          redrawCanvas(b.id);
        }
      });

      const endDraw = (e) => {
        if (!drawingStroke) return;
        e.stopPropagation();
        drawingStroke = null;
        updateUI();
      };
      canvas.addEventListener("pointerup", endDraw);
      canvas.addEventListener("pointercancel", endDraw);

      // Açılan seçim ve araç çerçevesi (Kalem / Klavye)
      const pop = document.createElement("div");
      pop.className = "ia-wb-pop interactive-el";
      if (b.box.y > 0.62) pop.classList.add("pop-above");
      const cx = b.box.x + b.box.w / 2;
      if (cx < 0.28) pop.classList.add("pop-align-left");
      else if (cx > 0.72) pop.classList.add("pop-align-right");
      pop.addEventListener("click", (e) => e.stopPropagation());

      // 1) İlk Seçim Görünümü: Kalem mi Klavye mi?
      const chooserView = document.createElement("div");
      chooserView.className = "ia-wb-chooser-view";

      const btnChoosePen = document.createElement("button");
      btnChoosePen.type = "button";
      btnChoosePen.className = "ia-wb-mode-btn is-pen interactive-el";
      btnChoosePen.innerHTML = `${SVG_ICONS.pen}<span>Kalem</span>`;
      btnChoosePen.addEventListener("click", (e) => {
        e.stopPropagation();
        st.wbActiveId = b.id;
        st.wbActiveMode = "pen";
        st.wbShowKb = false;
        host.playTone("select");
        updateUI();
      });

      const btnChooseKb = document.createElement("button");
      btnChooseKb.type = "button";
      btnChooseKb.className = "ia-wb-mode-btn is-kb interactive-el";
      btnChooseKb.innerHTML = `${SVG_ICONS.keyboard}<span>Klavye</span>`;
      btnChooseKb.addEventListener("click", (e) => {
        e.stopPropagation();
        st.wbActiveId = b.id;
        st.wbActiveMode = "keyboard";
        host.playTone("select");
        updateUI();
        setTimeout(() => {
          input.focus();
          const len = input.value.length;
          try {
            input.setSelectionRange(len, len);
          } catch {}
        }, 20);
      });

      const btnClearChooser = document.createElement("button");
      btnClearChooser.type = "button";
      btnClearChooser.className = "ia-wb-mini-btn is-danger ia-wb-chooser-clear interactive-el";
      btnClearChooser.textContent = "Sil";
      btnClearChooser.title = "Bu boşluğu temizle";
      btnClearChooser.addEventListener("click", (e) => {
        e.stopPropagation();
        delete st.wbTexts[b.id];
        delete st.wbStrokes[b.id];
        delete st.itemResults[b.id];
        st.wbActiveId = null;
        st.wbActiveMode = null;
        host.playTone("select");
        updateUI();
      });

      chooserView.appendChild(btnChoosePen);
      chooserView.appendChild(btnChooseKb);
      chooserView.appendChild(btnClearChooser);
      pop.appendChild(chooserView);

      // 2) Kalem Araç Çubuğu
      const penView = document.createElement("div");
      penView.className = "ia-wb-pen-view";
      penView.hidden = true;

      PEN_COLORS.forEach((c) => {
        const dot = document.createElement("button");
        dot.type = "button";
        dot.className = "ia-wb-color interactive-el";
        dot.dataset.color = c.hex;
        dot.style.background = c.hex;
        dot.title = c.label;
        dot.addEventListener("click", (e) => {
          e.stopPropagation();
          st.wbPenColor = c.hex;
          updateUI();
        });
        penView.appendChild(dot);
      });

      const btnUndo = document.createElement("button");
      btnUndo.type = "button";
      btnUndo.className = "ia-wb-mini-btn interactive-el";
      btnUndo.textContent = "↶";
      btnUndo.title = "Son çizgiyi geri al";
      btnUndo.addEventListener("click", (e) => {
        e.stopPropagation();
        if (st.wbStrokes[b.id] && st.wbStrokes[b.id].length) {
          st.wbStrokes[b.id].pop();
          delete st.itemResults[b.id];
          updateUI();
        }
      });

      const btnClearInk = document.createElement("button");
      btnClearInk.type = "button";
      btnClearInk.className = "ia-wb-mini-btn is-danger interactive-el";
      btnClearInk.textContent = "Sil";
      btnClearInk.title = "Çizimi temizle";
      btnClearInk.addEventListener("click", (e) => {
        e.stopPropagation();
        st.wbStrokes[b.id] = [];
        delete st.itemResults[b.id];
        updateUI();
      });

      const btnSwitchKb = document.createElement("button");
      btnSwitchKb.type = "button";
      btnSwitchKb.className = "ia-wb-mini-btn interactive-el";
      btnSwitchKb.innerHTML = SVG_ICONS.keyboard;
      btnSwitchKb.title = "Klavyeye geç";
      btnSwitchKb.addEventListener("click", (e) => {
        e.stopPropagation();
        st.wbActiveMode = "keyboard";
        updateUI();
        setTimeout(() => input.focus(), 20);
      });

      const btnDonePen = document.createElement("button");
      btnDonePen.type = "button";
      btnDonePen.className = "ia-wb-mini-btn is-done interactive-el";
      btnDonePen.textContent = "✓ Bitti";
      btnDonePen.addEventListener("click", (e) => {
        e.stopPropagation();
        st.wbActiveId = null;
        st.wbActiveMode = null;
        updateUI();
      });

      penView.appendChild(btnUndo);
      penView.appendChild(btnClearInk);
      penView.appendChild(btnSwitchKb);
      penView.appendChild(btnDonePen);
      pop.appendChild(penView);

      // 3) Klavye Araç Çubuğu + Açılır Arapça Ekran Klavyesi
      const kbView = document.createElement("div");
      kbView.className = "ia-wb-kb-view";
      kbView.hidden = true;

      const kbBar = document.createElement("div");
      kbBar.className = "ia-wb-kb-bar";

      const btnToggleVkb = document.createElement("button");
      btnToggleVkb.type = "button";
      btnToggleVkb.className = "ia-wb-mini-btn ia-wb-vkb-toggle ar-text interactive-el";
      btnToggleVkb.textContent = "أ ب ت";
      btnToggleVkb.title = "Arapça ekran klavyesini aç / kapat";
      btnToggleVkb.addEventListener("click", (e) => {
        e.stopPropagation();
        st.wbShowKb = !st.wbShowKb;
        updateUI();
        input.focus();
      });

      const btnSwitchPen = document.createElement("button");
      btnSwitchPen.type = "button";
      btnSwitchPen.className = "ia-wb-mini-btn interactive-el";
      btnSwitchPen.innerHTML = SVG_ICONS.pen;
      btnSwitchPen.title = "Kaleme geç";
      btnSwitchPen.addEventListener("click", (e) => {
        e.stopPropagation();
        st.wbActiveMode = "pen";
        st.wbShowKb = false;
        updateUI();
      });

      const btnClearTxt = document.createElement("button");
      btnClearTxt.type = "button";
      btnClearTxt.className = "ia-wb-mini-btn is-danger interactive-el";
      btnClearTxt.textContent = "Sil";
      btnClearTxt.addEventListener("click", (e) => {
        e.stopPropagation();
        st.wbTexts[b.id] = "";
        input.value = "";
        delete st.itemResults[b.id];
        updateUI();
        input.focus();
      });

      const btnDoneKb = document.createElement("button");
      btnDoneKb.type = "button";
      btnDoneKb.className = "ia-wb-mini-btn is-done interactive-el";
      btnDoneKb.textContent = "✓";
      btnDoneKb.title = "Tamam";
      btnDoneKb.addEventListener("click", (e) => {
        e.stopPropagation();
        st.wbActiveId = null;
        st.wbActiveMode = null;
        st.wbShowKb = false;
        updateUI();
      });

      kbBar.appendChild(btnToggleVkb);
      kbBar.appendChild(btnSwitchPen);
      kbBar.appendChild(btnClearTxt);
      kbBar.appendChild(btnDoneKb);
      kbView.appendChild(kbBar);

      // Kompakt Arapça Ekran Klavyesi
      const vkb = document.createElement("div");
      vkb.className = "ia-wb-vkb interactive-el";
      vkb.hidden = true;
      AR_KB_ROWS.forEach((rowChars) => {
        const rowEl = document.createElement("div");
        rowEl.className = "ia-wb-vkb-row";
        rowChars.forEach((ch) => {
          const kBtn = document.createElement("button");
          kBtn.type = "button";
          kBtn.className = "ia-wb-key ar-text interactive-el";
          kBtn.textContent = ch;
          kBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const pos = input.selectionStart ?? input.value.length;
            const end = input.selectionEnd ?? pos;
            const next = input.value.slice(0, pos) + ch + input.value.slice(end);
            input.value = next;
            st.wbTexts[b.id] = next;
            delete st.itemResults[b.id];
            st.checked = false;
            input.focus();
            try {
              input.setSelectionRange(pos + ch.length, pos + ch.length);
            } catch {}
          });
          rowEl.appendChild(kBtn);
        });
        vkb.appendChild(rowEl);
      });

      const actionRow = document.createElement("div");
      actionRow.className = "ia-wb-vkb-row";

      const spBtn = document.createElement("button");
      spBtn.type = "button";
      spBtn.className = "ia-wb-key is-space interactive-el";
      spBtn.textContent = "Boşluk";
      spBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const pos = input.selectionStart ?? input.value.length;
        const next = input.value.slice(0, pos) + " " + input.value.slice(pos);
        input.value = next;
        st.wbTexts[b.id] = next;
        input.focus();
        try {
          input.setSelectionRange(pos + 1, pos + 1);
        } catch {}
      });

      const bsBtn = document.createElement("button");
      bsBtn.type = "button";
      bsBtn.className = "ia-wb-key is-bksp interactive-el";
      bsBtn.textContent = "⌫";
      bsBtn.title = "Sil";
      bsBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const pos = input.selectionStart ?? input.value.length;
        if (pos > 0) {
          const next = input.value.slice(0, pos - 1) + input.value.slice(pos);
          input.value = next;
          st.wbTexts[b.id] = next;
          input.focus();
          try {
            input.setSelectionRange(pos - 1, pos - 1);
          } catch {}
        }
      });

      actionRow.appendChild(spBtn);
      actionRow.appendChild(bsBtn);
      vkb.appendChild(actionRow);
      kbView.appendChild(vkb);
      pop.appendChild(kbView);

      holder.appendChild(slot);
      holder.appendChild(pop);

      // Doğru / Örnek Cevap Etiketi (Cevaplar açıkken veya Kontrol Et sonrası görünür)
      if (hasAnswerKey && b.modelAnswer) {
        const ansPill = document.createElement("div");
        ansPill.className = "ia-wb-answer-pill ar-text interactive-el";
        ansPill.textContent = b.modelAnswer;
        ansPill.hidden = true;
        ansPill.title = "Kitap cevap anahtarı";
        holder.appendChild(ansPill);
      }

      wrap.appendChild(holder);
    });

    updateUI();
  }

  // --- Ana Render Girişi ---
  function renderPage(container, bookPage) {
    container.innerHTML = "";
    if (!bookPage || !host) return;

    const activities = host.getActivities().filter((a) => a.bookPage === bookPage);
    if (!activities.length) return;

    activities.forEach((act) => {
      const wrap = document.createElement("div");
      wrap.className = `ia-activity ia-type-${act.type}`;
      wrap.dataset.actId = act.id;

      if (act.type === "listen-choose") renderListenChoose(act, wrap);
      else if (act.type === "listen-match") renderListenMatch(act, wrap);
      else if (act.type === "multi-select") renderMultiSelect(act, wrap);
      else if (act.type === "true-false") renderTrueFalse(act, wrap);
      else if (act.type === "order-sequence") renderOrderSequence(act, wrap);
      else if (act.type === "fill-blanks") renderFillBlanks(act, wrap);
      else if (act.type === "listen-dialogue") renderListenDialogue(act, wrap);
      else if (act.type === "clock-set") renderClockSet(act, wrap);
      else if (act.type === "true-false-picker") renderTrueFalsePicker(act, wrap);
      else if (act.type === "shape-classify") renderShapeClassify(act, wrap);
      else if (act.type === "word-order") renderWordOrder(act, wrap);
      else if (act.type === "maze-path") renderMazePath(act, wrap);
      else if (act.type === "write-blank") renderWriteBlank(act, wrap);

      container.appendChild(wrap);
    });

    refreshClipPlayingUI();
  }

  return {
    init,
    renderPage,
    stopClip,
    clearAudioDockSyncUI,
    updateAudioDockSyncUI
  };
})();
