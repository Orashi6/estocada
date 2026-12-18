(() => {
  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  if (tg) {
    tg.ready();
    tg.expand();
  }

  const urlParams = new URLSearchParams(window.location.search);
  const devToken = urlParams.get("dev_token") || "";

  const state = {
    admin: null,
    summary: null,
    bots: [],
    health: {},
    totals: null,
    hubTab: "bots", // "bots" | "server"
    hubFilter: "all",
    monitorData: null,
    monitorTimer: null,
    monitorAuto: true,
    currentBot: null,
    currentTab: null,
    currentModule: null, // Active dedicated sub-section inside "Bo'limlar"
    // Bot data
    overviewData: null,
    overviewUsers: [],
    overviewUserQuery: "",
    userFilter: "all",
    duelSettingQuery: "",
    // DB table state
    tables: [],
    currentTable: null,
    tableData: null,
    dbSearch: "",
    dbOffset: 0,
    dbLimit: 25,
    dbSortBy: "",
    dbSortDir: "desc",
    // API proxy state
    apiLastResponse: null,
    apiViewMode: "table",
  };

  const $ = (id) => document.getElementById(id);

  // Geometric Brand SVG Emblems
  const BOT_SVGS = {
    xon_mafia: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 18h20"/><path d="M5 18l2-10 5 4 5-4 2 10"/><circle cx="12" cy="5" r="1.5"/></svg>`,
    giftolishbot: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5" rx="1"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>`,
    duelbot: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" y1="19" x2="19" y2="13"/><line x1="16" y1="16" x2="20" y2="20"/><polyline points="9.5 17.5 21 6 21 3 18 3 6.5 14.5"/><line x1="11" y1="19" x2="5" y2="13"/><line x1="8" y1="16" x2="4" y2="20"/></svg>`,
    block_guide: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>`,
    generic: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="18" x2="12" y2="21"/></svg>`,
  };

  // Crisp 1.8px Stroke UI Icons for Bottom Dock & Dedicated Modules
  const UI_ICONS = {
    overview: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>`,
    users: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
    manage: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`,
    db: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>`,
    broadcast: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>`,
    coins: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/></svg>`,
    star: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
    ticket: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/></svg>`,
    channel: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1"/></svg>`,
    shield: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
    card: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>`,
    wallet: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>`,
    box: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>`,
    flame: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>`,
    castle: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 20v-9H2v9"/><path d="M18 11V4H6v7"/><path d="M15 20v-4a3 3 0 0 0-6 0v4"/></svg>`,
    file: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`,
    globe: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`,
    chevron: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`,
  };

  function haptic(type = "light") {
    try {
      if (type === "success") tg?.HapticFeedback?.notificationOccurred("success");
      else if (type === "error") tg?.HapticFeedback?.notificationOccurred("error");
      else tg?.HapticFeedback?.impactOccurred(type);
    } catch (_) {}
  }

  function showToast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add("hidden"), 2600);
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtNum(val) {
    const n = Number(val);
    if (Number.isNaN(n)) return String(val ?? "0");
    return n.toLocaleString("ru-RU");
  }

  function initials(name) {
    const s = String(name || "?").replace(/^@/, "").trim();
    const parts = s.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return s.slice(0, 2).toUpperCase() || "?";
  }

  function formatCellValue(val) {
    if (val === null || val === undefined) return "—";
    if (typeof val === "object") return JSON.stringify(val);
    const str = String(val);
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str)) {
      const d = new Date(str);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleString("uz-UZ", {
          year: "2-digit",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        });
      }
    }
    return str;
  }

  function positionSegmentIndicator(containerId, indicatorId) {
    const container = $(containerId);
    const indicator = $(indicatorId);
    if (!container || !indicator) return;
    const active = container.querySelector(".seg-btn.active");
    if (!active) {
      indicator.style.width = "0px";
      return;
    }
    indicator.style.width = `${active.offsetWidth}px`;
    indicator.style.transform = `translateX(${active.offsetLeft - 3}px)`;
  }

  // Pulse-to-Confirm + Button-to-Progress
  async function runCraftButton(btn, asyncFn, doneLabel = "Saqlandi") {
    if (!btn) return asyncFn();
    const originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span>Bajarilmoqda…</span>`;
    try {
      const result = await asyncFn();
      btn.classList.add("is-confirmed");
      btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg><span>${escapeHtml(doneLabel)}</span>`;
      haptic("success");
      await new Promise((r) => setTimeout(r, 600));
      return result;
    } catch (err) {
      haptic("error");
      throw err;
    } finally {
      btn.classList.remove("is-confirmed");
      btn.innerHTML = originalHtml;
      btn.disabled = false;
    }
  }

  // Hold-to-Confirm
  function bindHoldButton(btn, onConfirm) {
    if (!btn || btn.dataset.holdBound === "1") return;
    btn.dataset.holdBound = "1";
    const duration = Number(btn.dataset.holdMs || 850);
    const fill = btn.querySelector(".hold-fill");
    let timer = null;
    let fired = false;

    const startHold = (e) => {
      if (btn.disabled) return;
      if (e.type === "mousedown" && e.button !== 0) return;
      fired = false;
      haptic("light");
      if (fill) {
        fill.style.transition = `width ${duration}ms linear`;
        fill.style.width = "100%";
      }
      timer = setTimeout(async () => {
        fired = true;
        haptic("medium");
        if (fill) {
          fill.style.transition = "width 0.15s ease";
          fill.style.width = "0%";
        }
        await onConfirm();
      }, duration);
    };

    const cancelHold = () => {
      clearTimeout(timer);
      if (!fired && fill) {
        fill.style.transition = "width 0.2s ease";
        fill.style.width = "0%";
      }
    };

    btn.addEventListener("pointerdown", startHold);
    btn.addEventListener("pointerup", cancelHold);
    btn.addEventListener("pointerleave", cancelHold);
    btn.addEventListener("pointercancel", cancelHold);
  }

  async function apiFetch(path, options = {}) {
    const headers = {
      Accept: "application/json",
      ...(options.headers || {}),
    };
    if (tg && tg.initData) headers["X-Telegram-Init-Data"] = tg.initData;
    if (devToken) headers["X-Dev-Admin-Token"] = devToken;
    if (options.body && typeof options.body === "object" && !(options.body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(options.body);
    }

    const res = await fetch(path, { ...options, headers });
    let data = null;
    try {
      data = await res.json();
    } catch (_) {
      data = { ok: false, error: `HTTP ${res.status}` };
    }
    if (!res.ok) {
      const err = new Error(data?.error || `Xatolik (HTTP ${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  // Safe HTML preview sanitizer for Broadcast Studio
  function renderSafeTelegramPreview(raw) {
    const escaped = escapeHtml(raw);
    return escaped
      .replace(/&lt;(\/?)(b|strong|i|em|u|s|code|pre)&gt;/gi, "<$1$2>")
      .replace(/&lt;a\s+href=&quot;(https?:\/\/[^&quot;]+)&quot;&gt;/gi, '<a href="$1" target="_blank" rel="noopener">')
      .replace(/&lt;\/a&gt;/gi, "</a>");
  }

  // ------------------------------------------------------------------
  // Bootstrap & Hub
  // ------------------------------------------------------------------

  async function bootstrap() {
    $("loading-screen").classList.remove("hidden");
    $("error-screen").classList.add("hidden");
    $("main-shell").classList.add("hidden");

    try {
      const [meRes, botsRes] = await Promise.all([apiFetch("/api/me"), apiFetch("/api/bots")]);
      state.admin = meRes.admin;
      state.summary = meRes.summary;
      state.bots = botsRes.bots || [];

      renderHub();
      $("loading-screen").classList.add("hidden");
      $("main-shell").classList.remove("hidden");
      requestAnimationFrame(() => positionSegmentIndicator("hub-filter-bar", "hub-filter-indicator"));

      refreshHealth(false);
    } catch (err) {
      $("loading-screen").classList.add("hidden");
      $("error-screen").classList.remove("hidden");
      $("error-title").textContent = err.status === 403 ? "Kirish rad etildi" : "Ulanish xatosi";
      $("error-message").textContent = err.message || "Noma'lum xatolik yuz berdi.";
    }
  }

  async function refreshHealth(animateBtn = true) {
    const refreshBtn = $("health-refresh-btn");
    if (animateBtn) refreshBtn.classList.add("is-loading");
    $("stat-online").textContent = "…";
    for (const bot of state.bots) {
      state.health[bot.id] = { status: bot.is_configured ? "checking" : "unconfigured" };
    }
    renderBotCards();

    try {
      const res = await apiFetch("/api/bots/health");
      state.health = res.health || {};
      state.totals = res.totals || null;
      updateHubSummaryStats();
      renderBotCards();
      if (state.currentBot) {
        renderBotBanner();
        if (state.currentTab === "overview" || state.currentTab === "manage") {
          await loadBotOverview(state.currentBot);
        }
      }

      if (animateBtn) {
        refreshBtn.classList.remove("is-loading");
        refreshBtn.classList.add("is-done");
        haptic("success");
        setTimeout(() => refreshBtn.classList.remove("is-done"), 1000);
      }
    } catch (err) {
      refreshBtn.classList.remove("is-loading");
      $("stat-online").textContent = "!";
      showToast(err.message);
    }
  }

  function updateHubSummaryStats() {
    const totalBots = state.bots.length;
    const connectedBots = state.bots.filter((b) => b.is_configured).length;
    const pct = totalBots ? Math.round((connectedBots / totalBots) * 100) : 0;

    $("stat-configured").textContent = String(connectedBots);
    $("stat-bots-ratio").textContent = `${connectedBots} / ${totalBots}`;
    $("stat-configured-bar").style.width = `${pct}%`;

    $("cnt-all").textContent = String(totalBots);
    $("cnt-connected").textContent = String(connectedBots);

    if (state.totals) {
      $("stat-online").textContent = `${state.totals.online_bots} / ${connectedBots}`;
      $("stat-online-sub").textContent =
        state.totals.online_bots === connectedBots ? "Barchasi barqaror" : "Ba'zi botlar oflayn";
      $("stat-total-users").textContent = fmtNum(state.totals.total_users);
      $("stat-alerts").textContent = fmtNum(state.totals.total_alerts);
      $("stat-alerts-sub").textContent =
        state.totals.total_alerts > 0 ? "E'tibor talab qiladi" : "Hamma navbat bo'sh";
    }
  }

  function renderHub(targetHubTab = null) {
    if (targetHubTab) state.hubTab = targetHubTab;
    state.currentBot = null;
    state.currentModule = null;
    $("bot-view").classList.add("hidden");
    $("bot-dock").classList.add("hidden");
    $("hub-dock").classList.remove("hidden");
    document.body.classList.add("dock-visible");
    $("nav-back-btn").classList.add("hidden");
    if (tg?.BackButton) tg.BackButton.hide();

    $("hub-dock")
      .querySelectorAll(".dock-item")
      .forEach((b) => b.classList.toggle("active", b.dataset.hubTab === state.hubTab));

    const isServer = state.hubTab === "server";
    $("hub-view").classList.toggle("hidden", isServer);
    $("server-view").classList.toggle("hidden", !isServer);

    if (isServer) {
      $("topbar-title").textContent = "Server & Monitoring";
      $("topbar-subtitle").textContent = "Northflank · Neon DB · Telegram API";
      loadServerMonitoring(false);
      startMonitorAutoRefresh();
    } else {
      stopMonitorAutoRefresh();
      $("topbar-title").textContent = "Admin Hub";
      $("topbar-subtitle").textContent = `${state.bots.length} ta bot yagona boshqaruvda`;
      const adminName = state.admin?.username
        ? `@${state.admin.username}`
        : state.admin?.first_name || "Admin";
      $("admin-badge").textContent = adminName;
      updateHubSummaryStats();
      renderBotCards();
      requestAnimationFrame(() => positionSegmentIndicator("hub-filter-bar", "hub-filter-indicator"));
    }
  }

  function startMonitorAutoRefresh() {
    stopMonitorAutoRefresh();
    $("monitor-live-dot").classList.toggle("paused", !state.monitorAuto);
    if (!state.monitorAuto) return;
    state.monitorTimer = setInterval(() => {
      if (!state.currentBot && state.hubTab === "server") {
        loadServerMonitoring(false);
      }
    }, 15000);
  }

  function stopMonitorAutoRefresh() {
    if (state.monitorTimer) {
      clearInterval(state.monitorTimer);
      state.monitorTimer = null;
    }
  }

  function buildSparklineSvg(points, tone = "#10b981") {
    if (!points || points.length < 2) {
      return `<svg class="sparkline-svg" viewBox="0 0 120 28"><line x1="0" y1="14" x2="120" y2="14" stroke="rgba(148,163,184,0.28)" stroke-width="1.5" stroke-dasharray="3 3"/></svg>`;
    }
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = Math.max(1, max - min);
    const coords = points.map((v, i) => {
      const x = (i / (points.length - 1)) * 116 + 2;
      const y = 24 - ((v - min) / span) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const last = coords[coords.length - 1].split(",");
    return `
      <svg class="sparkline-svg" viewBox="0 0 120 28" preserveAspectRatio="none">
        <polyline fill="none" stroke="${tone}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(" ")}"/>
        <circle cx="${last[0]}" cy="${last[1]}" r="2.6" fill="${tone}"/>
      </svg>`;
  }

  async function loadServerMonitoring(animateBtn = false) {
    const refreshBtn = $("health-refresh-btn");
    if (animateBtn) refreshBtn.classList.add("is-loading");
    if (!state.monitorData) {
      $("server-overview-card").innerHTML = `<div class="skel skel-card"></div>`;
      $("monitor-bots-list").innerHTML = `<div class="skel skel-card"></div><div class="skel skel-card"></div>`;
    }

    try {
      const data = await apiFetch("/api/monitoring");
      state.monitorData = data;
      renderServerMonitoring();

      const badCount = (data.summary?.offline || 0) + (data.summary?.degraded || 0);
      const badge = $("hub-server-badge");
      if (badCount > 0) {
        badge.textContent = String(badCount);
        badge.classList.remove("hidden");
      } else {
        badge.classList.add("hidden");
      }

      if (animateBtn) {
        refreshBtn.classList.remove("is-loading");
        refreshBtn.classList.add("is-done");
        haptic("success");
        setTimeout(() => refreshBtn.classList.remove("is-done"), 1000);
      }
    } catch (err) {
      refreshBtn.classList.remove("is-loading");
      $("server-overview-card").innerHTML = `<div class="surface-card empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  function renderServerMonitoring() {
    const data = state.monitorData;
    if (!data) return;
    const srv = data.server || {};
    const mem = srv.memory || {};
    const disk = srv.disk || {};
    const sum = data.summary || {};

    const ts = new Date((data.timestamp || Date.now() / 1000) * 1000);
    $("monitor-updated-at").textContent = `Yangilandi · ${ts.toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
    $("monitor-total-db-mb").textContent = `Jami DB: ${sum.total_db_mb || 0} MB`;

    const memPct = mem.percent != null ? mem.percent : Math.min(100, Math.round(((mem.used_mb || 0) / 512) * 100));
    const memTone = memPct > 85 ? "red" : memPct > 65 ? "amber" : "green";
    const diskTone = (disk.percent || 0) > 85 ? "red" : (disk.percent || 0) > 70 ? "amber" : "green";

    $("server-overview-card").innerHTML = `
      <div class="stats-grid" style="margin-bottom:12px">
        <div class="stat-card">
          <span class="stat-label">Server Uptime</span>
          <strong class="stat-value tone-green" style="font-size:18px">${escapeHtml(srv.uptime_human || "0d")}</strong>
          <span class="stat-sub">Python ${escapeHtml(srv.python_version || "")}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Botlar holati</span>
          <strong class="stat-value ${sum.offline ? "tone-red" : "tone-green"}">${sum.online || 0} / ${sum.total || 0}</strong>
          <span class="stat-sub">${sum.degraded ? `${sum.degraded} degraded` : sum.offline ? `${sum.offline} oflayn` : "Barchasi barqaror"}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">API So'rovlar</span>
          <strong class="stat-value">${fmtNum(srv.api_requests || 0)}</strong>
          <span class="stat-sub">O'rtacha ${srv.avg_api_ms || 0} ms · ${srv.api_errors || 0} xato</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">CPU Load / Tasks</span>
          <strong class="stat-value" style="font-size:18px">${(srv.load_avg || [0])[0]}</strong>
          <span class="stat-sub">${srv.cpu_count || 1} core · ${srv.async_tasks || 0} task · ${srv.active_db_pools || 0} pool</span>
        </div>
      </div>

      <div class="surface-card">
        <div class="card-head" style="margin-bottom:10px">
          <div class="card-title">Konteyner resurslari</div>
          <span class="pill-tag">${escapeHtml(srv.platform || "Linux")}</span>
        </div>
        <div class="resource-row">
          <div class="resource-head">
            <span class="muted">RAM xotira</span>
            <b>${mem.used_mb || 0} MB ${mem.limit_mb ? `/ ${mem.limit_mb} MB (${memPct}%)` : ""}</b>
          </div>
          <div class="progress-track"><div class="progress-fill ${memTone}" style="width:${memPct}%"></div></div>
        </div>
        <div class="resource-row">
          <div class="resource-head">
            <span class="muted">Disk maydoni</span>
            <b>${disk.used_gb || 0} GB / ${disk.total_gb || 0} GB (${disk.percent || 0}%)</b>
          </div>
          <div class="progress-track"><div class="progress-fill ${diskTone}" style="width:${disk.percent || 0}%"></div></div>
        </div>
      </div>
    `;

    const probeDot = (status) => {
      if (status === "online") return `<span class="status-dot" style="background:var(--green)"></span>`;
      if (status === "offline") return `<span class="status-dot" style="background:var(--red)"></span>`;
      return `<span class="status-dot" style="background:var(--text-sec)"></span>`;
    };

    const overallPill = (st) => {
      if (st === "online") return `<span class="status-pill status-online"><span class="status-dot"></span>Online</span>`;
      if (st === "degraded") return `<span class="status-pill status-degraded"><span class="status-dot"></span>Qisman</span>`;
      if (st === "offline") return `<span class="status-pill status-offline"><span class="status-dot"></span>Offline</span>`;
      return `<span class="status-pill status-unconfigured"><span class="status-dot"></span>Sozlanmagan</span>`;
    };

    $("monitor-bots-list").innerHTML = (data.bots || [])
      .map((b) => {
        const svg = BOT_SVGS[b.kind] || BOT_SVGS.generic;
        const db = b.db || {};
        const http = b.http || {};
        const tgp = b.telegram || {};
        const sparkColor = b.overall === "online" ? "#10b981" : b.overall === "degraded" ? "#f59e0b" : "#f43f5e";

        const dbVal = !db.configured ? "Yo'q" : db.status === "online" ? `${db.latency_ms} ms` : "Xatolik";
        const httpVal = !http.configured ? "Yo'q" : http.status === "online" ? `${http.http_status} · ${http.latency_ms}ms` : "Offline";
        const tgVal = !tgp.configured ? "Token yo'q" : tgp.status === "online" ? `@${tgp.username || "ok"}` : "Xatolik";

        const errs = [db.error && `Neon DB: ${db.error}`, http.error && `HTTP: ${http.error}`, tgp.error && `Telegram: ${tgp.error}`].filter(Boolean);
        const stPct = db.storage_percent || 0;
        const stTone = stPct > 80 ? "red" : stPct > 60 ? "amber" : "green";

        return `
          <div class="surface-card" style="margin-bottom:0">
            <div class="item-row-top monitor-open-bot" data-bot-id="${escapeHtml(b.bot_id)}" style="cursor:pointer;margin-bottom:10px">
              <div class="bot-identity">
                <div class="bot-emblem emblem-${escapeHtml(b.kind)}">${svg}</div>
                <div style="min-width:0">
                  <div class="bot-name">${escapeHtml(b.name)}</div>
                  <div class="muted small tabular">${db.status === "online" ? `${fmtNum(db.users || 0)} user · ${db.db_size_mb} MB` : escapeHtml(b.kind)}</div>
                </div>
              </div>
              ${overallPill(b.overall)}
            </div>

            <div class="probe-grid">
              <div class="probe-box">
                <div class="probe-label">${probeDot(db.status)}Neon DB</div>
                <div class="probe-val">${escapeHtml(dbVal)}</div>
              </div>
              <div class="probe-box">
                <div class="probe-label">${probeDot(http.status)}HTTP</div>
                <div class="probe-val">${escapeHtml(httpVal)}</div>
              </div>
              <div class="probe-box">
                <div class="probe-label">${probeDot(tgp.status)}Telegram</div>
                <div class="probe-val">${escapeHtml(tgVal)}</div>
              </div>
            </div>

            ${
              db.status === "online"
                ? `<div class="resource-row" style="margin-top:10px">
                    <div class="resource-head">
                      <span class="muted">Neon hajmi (512 MB limit)</span>
                      <b>${db.db_size_mb} MB (${stPct}%)</b>
                    </div>
                    <div class="progress-track"><div class="progress-fill ${stTone}" style="width:${Math.max(2, stPct)}%"></div></div>
                  </div>
                  <div class="db-metrics-strip">
                    <div class="db-mini-stat"><span>Jadvallar</span><b>${fmtNum(db.table_count)}</b></div>
                    <div class="db-mini-stat"><span>Qatorlar</span><b>${fmtNum(db.approx_rows)}</b></div>
                    <div class="db-mini-stat"><span>Ulanish</span><b>${fmtNum(db.connections)}</b></div>
                    <div class="db-mini-stat"><span>Cache Hit</span><b>${db.cache_hit_pct}%</b></div>
                  </div>`
                : ""
            }

            ${
              b.primary_latency_ms != null
                ? `<div class="sparkline-wrap" style="margin-top:8px">
                    <div class="muted small tabular">Ping tarixi · hozir <b>${b.primary_latency_ms} ms</b></div>
                    ${buildSparklineSvg(b.latency_history, sparkColor)}
                  </div>`
                : ""
            }

            ${errs.length ? `<div class="diag-error" style="margin-top:8px">${escapeHtml(errs.join(" | "))}</div>` : ""}
          </div>
        `;
      })
      .join("");

    $("monitor-bots-list").querySelectorAll(".monitor-open-bot").forEach((el) => {
      el.addEventListener("click", () => {
        const bot = state.bots.find((x) => x.id === el.dataset.botId);
        if (bot) {
          haptic("light");
          openBotWorkspace(bot);
        }
      });
    });

    const incidents = data.incidents || [];
    $("monitor-incidents-wrap").innerHTML = incidents.length
      ? `
        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Oxirgi xatoliklar / hodisalar</div>
            <span class="pill-tag red">${incidents.length}</span>
          </div>
          <div class="item-list">
            ${incidents
              .slice(0, 8)
              .map((inc) => {
                const t = new Date(inc.ts * 1000).toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
                return `
                  <div class="item-row">
                    <div class="item-row-top">
                      <div class="item-title">${escapeHtml(inc.bot_name)} · ${escapeHtml(inc.source)}</div>
                      <span class="muted small tabular">${t}</span>
                    </div>
                    <div class="item-sub" style="color:var(--red)">${escapeHtml(inc.message)}</div>
                  </div>`;
              })
              .join("")}
          </div>
        </div>`
      : `
        <div class="surface-card" style="text-align:center;padding:16px">
          <span class="pill-tag green">Barcha tizimlarda xatolik qayd etilmagan</span>
        </div>`;
  }

  function statusBadgeHtml(botId, isConfigured) {
    const h = state.health[botId];
    if (!isConfigured) return `<span class="status-pill status-unconfigured"><span class="status-dot"></span>Sozlanmagan</span>`;
    if (!h || h.status === "checking") return `<span class="status-pill status-checking"><span class="status-dot"></span>Tekshiruv</span>`;
    if (h.status === "online") {
      const ms = h.latency_ms != null ? ` · ${h.latency_ms}ms` : "";
      return `<span class="status-pill status-online"><span class="status-dot"></span>Online${ms}</span>`;
    }
    return `<span class="status-pill status-offline"><span class="status-dot"></span>Offline</span>`;
  }

  function renderBotCards() {
    const grid = $("bots-grid");
    const visibleBots =
      state.hubFilter === "connected" ? state.bots.filter((b) => b.is_configured) : state.bots;

    if (!visibleBots.length) {
      grid.innerHTML = `<div class="surface-card empty-state">Hozircha ulangan botlar yo'q.</div>`;
      return;
    }

    grid.innerHTML = visibleBots
      .map((bot) => {
        const h = state.health[bot.id] || {};
        const metrics = h.metrics || {};
        const svg = BOT_SVGS[bot.kind] || BOT_SVGS.generic;
        const metricText = metrics.subtitle_metric
          ? escapeHtml(metrics.subtitle_metric)
          : bot.is_configured
            ? "Boshqarish uchun bosing"
            : `${escapeHtml(bot.env_prefix)}DATABASE_URL kiritilmagan`;
        const alertHtml = metrics.alert_label ? `<span class="alert-chip">${escapeHtml(metrics.alert_label)}</span>` : "";

        return `
          <article class="bot-card" data-bot-id="${escapeHtml(bot.id)}">
            <div class="bot-card-top">
              <div class="bot-identity">
                <div class="bot-emblem emblem-${escapeHtml(bot.kind)}">${svg}</div>
                <div style="min-width:0">
                  <h3 class="bot-name">${escapeHtml(bot.name)}</h3>
                  <p class="bot-desc">${escapeHtml(bot.description)}</p>
                </div>
              </div>
              ${statusBadgeHtml(bot.id, bot.is_configured)}
            </div>
            <div class="bot-card-foot">
              <span class="bot-metric-text">${metricText}</span>
              ${alertHtml}
            </div>
          </article>
        `;
      })
      .join("");

    grid.querySelectorAll(".bot-card").forEach((card) => {
      card.addEventListener("click", () => {
        haptic("light");
        const bot = state.bots.find((b) => b.id === card.dataset.botId);
        if (bot) openBotWorkspace(bot);
      });
    });
  }

  // ------------------------------------------------------------------
  // Bot Workspace + Floating Bottom Dock
  // ------------------------------------------------------------------

  function openBotWorkspace(bot) {
    stopMonitorAutoRefresh();
    state.currentBot = bot;
    state.currentModule = null;
    state.overviewData = null;
    state.overviewUsers = [];
    state.overviewUserQuery = "";
    state.userFilter = "all";
    state.duelSettingQuery = "";
    state.tables = [];
    state.currentTable = null;
    state.tableData = null;
    state.dbSearch = "";
    state.dbOffset = 0;
    state.dbSortBy = "";
    state.apiLastResponse = null;

    $("hub-view").classList.add("hidden");
    $("server-view").classList.add("hidden");
    $("hub-dock").classList.add("hidden");
    $("bot-view").classList.remove("hidden");
    $("nav-back-btn").classList.remove("hidden");
    $("topbar-title").textContent = bot.name;
    $("topbar-subtitle").textContent = bot.description || "Boshqaruv paneli";

    if (tg?.BackButton) tg.BackButton.show();

    renderBotBanner();
    renderBotDock(bot);
  }

  function renderBotBanner() {
    const bot = state.currentBot;
    if (!bot) return;
    const h = state.health[bot.id] || {};
    const svg = BOT_SVGS[bot.kind] || BOT_SVGS.generic;
    const sub = h.metrics?.subtitle_metric || h.detail || bot.kind;
    $("bot-banner").innerHTML = `
      <div class="bot-identity">
        <div class="bot-emblem emblem-${escapeHtml(bot.kind)}">${svg}</div>
        <div style="min-width:0">
          <div class="bot-name">${escapeHtml(bot.name)}</div>
          <div class="muted small tabular truncate">${escapeHtml(sub)}</div>
        </div>
      </div>
      ${statusBadgeHtml(bot.id, bot.is_configured)}
    `;
  }

  function renderBotDock(bot) {
    const h = state.health[bot.id] || {};
    const alertCount = Number(h.metrics?.alerts || 0);

    const items = [];
    if (bot.has_adapter) {
      items.push({ id: "overview", label: "Umumiy", icon: UI_ICONS.overview });
      items.push({
        id: "users",
        label: bot.kind === "giftolishbot" || bot.kind === "block_guide" ? "Userlar" : "O'yinchilar",
        icon: UI_ICONS.users,
      });
      if (bot.kind !== "block_guide") {
        items.push({
          id: "manage",
          label: "Bo'limlar",
          icon: UI_ICONS.manage,
          badge: alertCount > 0 ? alertCount : 0,
        });
      }
    }
    if (bot.has_db) items.push({ id: "db", label: "Jadvallar", icon: UI_ICONS.db });
    if (bot.has_adapter) items.push({ id: "broadcast", label: "Broadcast", icon: UI_ICONS.broadcast });
    if (bot.has_api && items.length < 5) items.push({ id: "api", label: "API", icon: UI_ICONS.globe });
    if (bot.has_admin_url && items.length < 5) items.push({ id: "embed", label: "Link", icon: UI_ICONS.globe });
    if (!bot.is_configured) items.push({ id: "setup", label: "Sozlash", icon: UI_ICONS.manage });

    const dock = $("bot-dock");
    dock.innerHTML = items
      .map(
        (it) => `
        <button class="dock-item" data-tab="${it.id}">
          ${it.icon}
          <span>${it.label}</span>
          ${it.badge ? `<span class="dock-badge">${it.badge}</span>` : ""}
        </button>`
      )
      .join("");

    dock.classList.remove("hidden");
    document.body.classList.add("dock-visible");

    dock.querySelectorAll(".dock-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        haptic("light");
        switchBotTab(btn.dataset.tab);
      });
    });

    switchBotTab(items[0].id);
  }

  function switchBotTab(tabId, targetModuleId = null) {
    state.currentTab = tabId;
    if (tabId !== "manage") {
      state.currentModule = null;
    } else if (targetModuleId) {
      state.currentModule = targetModuleId;
    }

    $("bot-dock")
      .querySelectorAll(".dock-item")
      .forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tabId));

    ["overview", "users", "manage", "db", "broadcast", "api", "embed", "setup"].forEach((id) => {
      $(`tab-${id}`).classList.toggle("hidden", id !== tabId);
    });

    const bot = state.currentBot;
    if (!bot) return;

    if (tabId === "overview") {
      loadBotOverview(bot);
    } else if (tabId === "users") {
      renderUserFilterPills(bot);
      if (!state.overviewUsers.length) loadBotUsers(bot);
      else renderOverviewUsers();
    } else if (tabId === "manage") {
      if (!state.overviewData) {
        loadBotOverview(bot).then(() => renderManageView());
      } else {
        renderManageView();
      }
    } else if (tabId === "db") {
      if (!state.tables.length) loadBotTables(bot);
    } else if (tabId === "broadcast") {
      $("broadcast-count-badge").textContent = bot.has_broadcast ? "Tayyor" : `${bot.env_prefix}TOKEN yo'q`;
    } else if (tabId === "api") {
      renderApiTab(bot);
    } else if (tabId === "embed") {
      renderEmbedTab(bot);
    } else if (tabId === "setup") {
      renderSetupGuide(bot);
    }
  }

  function navigateBack() {
    if (!$("modal-backdrop").classList.contains("hidden")) {
      closeModal();
      return;
    }
    if (state.currentTab === "manage" && state.currentModule) {
      state.currentModule = null;
      renderManageView();
      return;
    }
    if (state.currentBot) {
      renderHub();
    }
  }

  // ------------------------------------------------------------------
  // TAB 1: EXECUTIVE OVERVIEW
  // ------------------------------------------------------------------

  async function loadBotOverview(bot) {
    if (!state.overviewData) {
      $("overview-kpis").innerHTML = `
        <div class="skel skel-stat"></div><div class="skel skel-stat"></div>
        <div class="skel skel-stat"></div><div class="skel skel-stat"></div>
      `;
    }

    try {
      const ovRes = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/overview`);
      state.overviewData = ovRes;
      renderOverview();
      if (state.currentTab === "manage") renderManageView();
    } catch (err) {
      $("overview-kpis").innerHTML = `<div class="surface-card" style="grid-column:1/-1">${escapeHtml(err.message)}</div>`;
    }
  }

  async function runBotAction(action, payload, reloadOverview = true) {
    const bot = state.currentBot;
    if (!bot) return;
    const res = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/action`, {
      method: "POST",
      body: { action, payload },
    });
    haptic("success");
    showToast(res.message || "Saqlandi");
    if (reloadOverview) {
      await loadBotOverview(bot);
    }
    if (state.currentTab === "users") {
      await loadBotUsers(bot);
    }
    return res;
  }

  function renderOverview() {
    const ov = state.overviewData;
    const bot = state.currentBot;
    if (!ov || !bot) return;

    const toneMap = { green: "tone-green", red: "tone-red", amber: "tone-amber", accent: "tone-accent" };
    $("overview-kpis").innerHTML = (ov.kpis || [])
      .map(
        (k) => `
        <div class="stat-card">
          <span class="stat-label">${escapeHtml(k.label)}</span>
          <strong class="stat-value ${toneMap[k.tone] || ""}">${escapeHtml(fmtNum(k.value))}</strong>
        </div>`
      )
      .join("");

    // Quick-jump cards straight into the hottest dedicated sections
    const qm = $("overview-quick-modules");
    let quickJumps = [];
    if (bot.kind === "giftolishbot") {
      quickJumps = [
        { mod: "gb_topups", title: "Topup navbati", count: (ov.pending_topups || []).length, tone: (ov.pending_topups || []).length ? "amber" : "" },
        { mod: "gb_orders", title: "Buyurtmalar", count: (ov.pending_orders || []).length, tone: (ov.pending_orders || []).length ? "amber" : "" },
        { mod: "gb_prices", title: "Stars narxlari", count: (ov.prices || []).length, tone: "" },
        { mod: "gb_settings", title: "Barcha 17 sozlama", count: (ov.toggles || []).length + (ov.value_settings || []).length, tone: "" },
      ];
    } else if (bot.kind === "xon_mafia") {
      quickJumps = [
        { mod: "xm_economy", title: "Iqtisodiyot", count: (ov.economy_settings || []).length, tone: "" },
        { mod: "xm_promos", title: "Promokodlar", count: (ov.promos || []).length, tone: "" },
        { mod: "xm_stars", title: "Stars paketlari", count: (ov.star_packages || []).length, tone: "" },
        { mod: "xm_channels", title: "Majburiy kanallar", count: (ov.channels || []).length, tone: "" },
      ];
    } else if (bot.kind === "duelbot") {
      const activeBosses = (ov.bosses || []).filter((b) => b.status === "active").length;
      quickJumps = [
        { mod: "db_bosses", title: "World Bosslar", count: activeBosses ? `${activeBosses} faol` : (ov.bosses || []).length, tone: activeBosses ? "green" : "" },
        { mod: "db_global", title: "Mavsum & Toggles", count: (ov.toggles || []).length, tone: "" },
        { mod: "db_settings", title: "Narx & Tizim", count: (ov.settings || []).length, tone: "" },
        { mod: "db_fsub", title: "Majburiy kanallar", count: (ov.channels || []).length, tone: "" },
      ];
    }

    if (quickJumps.length) {
      qm.innerHTML = `
        <div class="quick-jump-grid">
          ${quickJumps
            .map(
              (q) => `
            <button class="quick-jump-card" data-jump-mod="${q.mod}">
              <span class="small" style="font-weight:650">${escapeHtml(q.title)}</span>
              <span class="pill-tag ${q.tone}">${escapeHtml(String(q.count))}</span>
            </button>`
            )
            .join("")}
        </div>
      `;
      qm.querySelectorAll(".quick-jump-card").forEach((b) => {
        b.addEventListener("click", () => {
          haptic("light");
          switchBotTab("manage", b.dataset.jumpMod);
        });
      });
    } else {
      qm.innerHTML = "";
    }

    // Show only top 3 critical toggles on Overview (full set lives in dedicated Settings module!)
    const topToggles = (ov.toggles || []).slice(0, 3);
    if (topToggles.length) {
      $("overview-toggles").innerHTML = `
        <div class="surface-card">
          <div class="card-head" style="margin-bottom:4px">
            <div class="card-title">Asosiy kalitlar</div>
            ${
              (ov.toggles || []).length > 3
                ? `<button id="ov-all-toggles-btn" class="btn btn-ghost btn-xs">Barchasi (${ov.toggles.length})</button>`
                : ""
            }
          </div>
          ${renderToggleRowsHtml(topToggles)}
        </div>
      `;
      bindToggleInputs($("overview-toggles"));
      $("ov-all-toggles-btn")?.addEventListener("click", () => {
        const target = bot.kind === "giftolishbot" ? "gb_settings" : "db_global";
        switchBotTab("manage", target);
      });
    } else {
      $("overview-toggles").innerHTML = "";
    }

    // Bottom highlight card on Overview
    const queues = $("overview-queues");
    if (bot.kind === "block_guide" && ov.choice_split) {
      const ig = ov.choice_split.instagram || 0;
      const tgc = ov.choice_split.telegram || 0;
      const tot = Math.max(1, ig + tgc);
      const igPct = Math.round((ig / tot) * 100);
      const tgPct = 100 - igPct;
      queues.innerHTML = `
        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Platforma tanlovi nisbati</div>
            <span class="pill-tag">${fmtNum(ig + tgc)} ta bosish</span>
          </div>
          <div class="split-bar">
            <div class="split-ig" style="width:${igPct}%"></div>
            <div class="split-tg" style="width:${tgPct}%"></div>
          </div>
          <div class="meta-bar" style="margin:0">
            <span>Instagram: <b>${fmtNum(ig)}</b> (${igPct}%)</span>
            <span>Telegram: <b>${fmtNum(tgc)}</b> (${tgPct}%)</span>
          </div>
        </div>
      `;
    } else if ((ov.recent_payments || []).length) {
      const pays = ov.recent_payments;
      queues.innerHTML = `
        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Oxirgi Stars to'lovlar</div>
            <span class="pill-tag green">${pays.length}</span>
          </div>
          <div class="item-list">
            ${pays
              .slice(0, 5)
              .map(
                (p) => `
              <div class="item-row">
                <div class="item-row-top">
                  <div>
                    <div class="item-title">${escapeHtml(p.full_name || "User #" + p.user_id)}</div>
                    <div class="item-sub">${escapeHtml(p.item_key ? p.item_key : `${p.olmos || 0} Olmos`)} · ID ${p.user_id}</div>
                  </div>
                  <span class="pill-tag green">${fmtNum(p.stars ?? p.amount)} Stars</span>
                </div>
              </div>`
              )
              .join("")}
          </div>
        </div>
      `;
    } else {
      queues.innerHTML = "";
    }
  }

  function renderToggleRowsHtml(toggles) {
    return toggles
      .map(
        (t) => `
      <div class="toggle-row">
        <div>
          <div class="toggle-label">${escapeHtml(t.label)}</div>
          ${t.desc ? `<div class="toggle-desc">${escapeHtml(t.desc)}</div>` : ""}
        </div>
        <label class="craft-switch">
          <input type="checkbox" class="bot-toggle-input" data-key="${escapeHtml(t.key)}" ${t.value ? "checked" : ""} />
          <span class="craft-track"><span class="craft-thumb"></span></span>
        </label>
      </div>`
      )
      .join("");
  }

  function bindToggleInputs(root) {
    root.querySelectorAll(".bot-toggle-input").forEach((inp) => {
      inp.addEventListener("change", () => {
        haptic("light");
        runBotAction("toggle_setting", { key: inp.dataset.key, value: inp.checked }, false).catch((e) => {
          inp.checked = !inp.checked;
          showToast(e.message);
        });
      });
    });
  }

  // ------------------------------------------------------------------
  // TAB 3: DEDICATED PER-SECTION MODULES HUB & DETAIL SCREENS
  // ------------------------------------------------------------------

  function getModulesForBot(bot, ov) {
    if (bot.kind === "xon_mafia") {
      return [
        { id: "xm_economy", title: "Iqtisodiyot & Limit", sub: "Kurs, welcome, VIP, log", count: (ov.economy_settings || []).length, icon: UI_ICONS.coins, tone: "accent" },
        { id: "xm_stars", title: "Stars Paketlari", sub: "Olmos ↔ Stars narxi", count: (ov.star_packages || []).length, icon: UI_ICONS.star, tone: "amber" },
        { id: "xm_promos", title: "Promokodlar", sub: "Yaratish va nazorat", count: (ov.promos || []).length, icon: UI_ICONS.ticket, tone: "green" },
        { id: "xm_channels", title: "Majburiy Kanallar", sub: "Obuna tekshiruvi", count: (ov.channels || []).length, icon: UI_ICONS.channel, tone: "" },
        { id: "xm_subadmins", title: "Sub-adminlar", sub: "Yordamchi adminlar", count: (ov.sub_admins || []).length, icon: UI_ICONS.shield, tone: "" },
        { id: "xm_clans", title: "Klanlar", sub: "Faol klanlar ro'yxati", count: (ov.clans || []).length, icon: UI_ICONS.castle, tone: "" },
        { id: "xm_logs", title: "To'lov & Audit", sub: "Stars va admin loglar", count: (ov.audit_logs || []).length, icon: UI_ICONS.file, tone: "" },
      ];
    }
    if (bot.kind === "giftolishbot") {
      const pTop = (ov.pending_topups || []).length;
      const pOrd = (ov.pending_orders || []).length;
      return [
        { id: "gb_topups", title: "Topup Navbati", sub: "Tasdiqlash / rad etish", count: pTop, icon: UI_ICONS.wallet, tone: pTop ? "amber" : "green" },
        { id: "gb_orders", title: "Buyurtmalar", sub: "Pending gift buyurtma", count: pOrd, icon: UI_ICONS.box, tone: pOrd ? "amber" : "green" },
        { id: "gb_settings", title: "Sozlamalar", sub: "10 switch · 7 qiymat", count: (ov.toggles || []).length + (ov.value_settings || []).length, icon: UI_ICONS.manage, tone: "accent" },
        { id: "gb_prices", title: "Stars Narxlari", sub: "Paket narx jadvali", count: (ov.prices || []).length, icon: UI_ICONS.star, tone: "" },
        { id: "gb_cards", title: "To'lov Kartalari", sub: "Karta raqamlari", count: (ov.cards || []).length, icon: UI_ICONS.card, tone: "" },
        { id: "gb_cashback", title: "Cashback", sub: "Darajalar va foizlar", count: (ov.cashback_tiers || []).length, icon: UI_ICONS.coins, tone: "" },
        { id: "gb_fsub", title: "Majburiy Kanallar", sub: "FSub ro'yxati", count: (ov.channels || []).length, icon: UI_ICONS.channel, tone: "" },
        { id: "gb_promos", title: "Promokodlar", sub: "Pul va chegirma kodlar", count: (ov.promos || []).length, icon: UI_ICONS.ticket, tone: "" },
        { id: "gb_extras", title: "Userbot & Loglar", sub: "Userbot, konkurs, filtr", count: (ov.userbots || []).length + (ov.contests || []).length, icon: UI_ICONS.file, tone: "" },
      ];
    }
    if (bot.kind === "duelbot") {
      const activeBoss = (ov.bosses || []).filter((b) => b.status === "active").length;
      return [
        { id: "db_bosses", title: "World Bosslar", sub: "Spawn va HP nazorati", count: activeBoss ? `${activeBoss} faol` : (ov.bosses || []).length, icon: UI_ICONS.flame, tone: activeBoss ? "red" : "amber" },
        { id: "db_global", title: "Global & Mavsum", sub: "6 switch · 24s 2x · Reset", count: (ov.toggles || []).length, icon: UI_ICONS.manage, tone: "accent" },
        { id: "db_settings", title: "Narx & Tizim", sub: "bot_settings kalitlari", count: (ov.settings || []).length, icon: UI_ICONS.coins, tone: "" },
        { id: "db_kv", title: "WebApp & KV", sub: "webapp_url va matnlar", count: (ov.kv_settings || []).length, icon: UI_ICONS.globe, tone: "" },
        { id: "db_fsub", title: "Majburiy Kanallar", sub: "force_sub_channels", count: (ov.channels || []).length, icon: UI_ICONS.channel, tone: "" },
        { id: "db_castles", title: "Qal'a & Jamoalar", sub: "Top qal'a va jamoalar", count: (ov.top_castles || []).length + (ov.top_teams || []).length, icon: UI_ICONS.castle, tone: "" },
        { id: "db_payments", title: "Stars To'lovlar", sub: "Oxirgi xaridlar", count: (ov.recent_payments || []).length, icon: UI_ICONS.star, tone: "green" },
      ];
    }
    return [];
  }

  function renderManageView() {
    const bot = state.currentBot;
    const ov = state.overviewData;
    if (!bot || !ov) return;

    const modules = getModulesForBot(bot, ov);

    if (!state.currentModule) {
      $("module-grid-view").classList.remove("hidden");
      $("module-detail-view").classList.add("hidden");
      $("module-grid").innerHTML = modules
        .map(
          (m) => `
          <button class="module-tile" data-mod="${m.id}">
            <div class="module-tile-top">
              <div class="module-icon ${m.tone ? "tone-" + m.tone : ""}">${m.icon}</div>
              <span class="pill-tag ${m.tone}">${escapeHtml(String(m.count))}</span>
            </div>
            <div>
              <div class="module-title">${escapeHtml(m.title)}</div>
              <div class="module-sub">${escapeHtml(m.sub)}</div>
            </div>
          </button>`
        )
        .join("");

      $("module-grid").querySelectorAll(".module-tile").forEach((tile) => {
        tile.addEventListener("click", () => {
          haptic("light");
          state.currentModule = tile.dataset.mod;
          renderManageView();
        });
      });
      return;
    }

    const activeMod = modules.find((m) => m.id === state.currentModule);
    $("module-grid-view").classList.add("hidden");
    $("module-detail-view").classList.remove("hidden");
    $("module-detail-title").textContent = activeMod ? activeMod.title : "Bo'lim";
    $("module-header-cta").innerHTML = "";
    renderSingleModuleDetail(state.currentModule, ov);
  }

  function renderSingleModuleDetail(modId, ov) {
    const body = $("module-detail-body");
    const cta = $("module-header-cta");

    // ---------------- XON MAFIA MODULES ----------------
    if (modId === "xm_economy") {
      const eco = ov.economy_settings || [];
      cta.innerHTML = `<button id="xm-reset-prices" class="btn btn-danger btn-xs hold-btn" data-hold-ms="800"><span class="hold-fill"></span><span class="hold-label">Narx Reset</span></button>`;
      body.innerHTML = `
        <div class="surface-card">
          <div class="card-head"><div class="card-title">Iqtisodiyot va limitlar</div><span class="pill-tag">bot_settings</span></div>
          <div class="settings-grid">
            ${eco
              .map(
                (s) => `
              <div class="setting-chip xm-edit-setting" data-key="${escapeHtml(s.key)}" data-label="${escapeHtml(s.label)}" data-val="${escapeHtml(s.value)}">
                <span class="small truncate">${escapeHtml(s.label)}</span>
                <b class="tabular">${escapeHtml(s.value || "—")}</b>
              </div>`
              )
              .join("")}
          </div>
        </div>`;
      bindHoldButton($("xm-reset-prices"), () => runBotAction("reset_custom_prices", {}));
      body.querySelectorAll(".xm-edit-setting").forEach((chip) => {
        chip.addEventListener("click", () => {
          openModal(
            chip.dataset.label,
            `<div class="form-field"><label class="field-label"><code>${escapeHtml(chip.dataset.key)}</code></label><input id="m-val" class="input" value="${escapeHtml(chip.dataset.val)}" /></div>`,
            `<button id="m-save" class="btn btn-primary">Saqlash</button>`
          );
          $("m-save").addEventListener("click", () => {
            runCraftButton($("m-save"), async () => {
              await runBotAction("set_setting", { key: chip.dataset.key, value: $("m-val").value });
              closeModal();
            }).catch((e) => showToast(e.message));
          });
        });
      });
      return;
    }

    if (modId === "xm_stars") {
      const pkgs = ov.star_packages || [];
      cta.innerHTML = `<button id="xm-add-spkg" class="btn btn-primary btn-sm">+ Paket</button>`;
      body.innerHTML = `
        <div class="item-list">
          ${
            pkgs.length
              ? pkgs
                  .map(
                    (sp) => `
                <div class="item-row">
                  <div class="item-row-top">
                    <div>
                      <div class="item-title">${fmtNum(sp.olmos)} Olmos</div>
                      <div class="item-sub">${fmtNum(sp.stars)} Telegram Stars</div>
                    </div>
                    <button class="btn btn-danger btn-xs hold-btn xm-del-spkg" data-olmos="${sp.olmos}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">O'chirish</span></button>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="surface-card empty-state">Maxsus paket kiritilmagan (standart narxlar ishlayapti).</div>`
          }
        </div>`;
      $("xm-add-spkg").addEventListener("click", () => {
        openModal(
          "Stars paketi qo'shish",
          `<div class="form-field"><label class="field-label">Olmos soni</label><input id="sp-olmos" type="number" class="input" value="10" /></div>
           <div class="form-field"><label class="field-label">Stars narxi</label><input id="sp-stars" type="number" class="input" value="50" /></div>`,
          `<button id="sp-save" class="btn btn-primary">Saqlash</button>`
        );
        $("sp-save").addEventListener("click", () => {
          runCraftButton($("sp-save"), async () => {
            await runBotAction("upsert_star_package", { olmos: Number($("sp-olmos").value), stars: Number($("sp-stars").value) });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });
      body.querySelectorAll(".xm-del-spkg").forEach((b) => bindHoldButton(b, () => runBotAction("delete_star_package", { olmos: Number(b.dataset.olmos) })));
      return;
    }

    if (modId === "xm_promos") {
      const promos = ov.promos || [];
      cta.innerHTML = `<button id="xm-add-promo" class="btn btn-primary btn-sm">+ Yaratish</button>`;
      body.innerHTML = `
        <div class="item-list">
          ${
            promos.length
              ? promos
                  .map((p) => {
                    const pct = p.max_uses ? Math.min(100, Math.round((p.used_count / p.max_uses) * 100)) : 0;
                    return `
                    <div class="item-row">
                      <div class="item-row-top">
                        <div>
                          <div class="item-title"><code>${escapeHtml(p.code)}</code></div>
                          <div class="item-sub">Coin: ${fmtNum(p.coin)} · Olmos: ${fmtNum(p.olmos)} · Ishlatilgan: ${p.used_count}/${p.max_uses}</div>
                        </div>
                        <button class="btn btn-danger btn-xs hold-btn xm-del-promo" data-code="${escapeHtml(p.code)}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">O'chirish</span></button>
                      </div>
                      <div class="progress-track"><div class="progress-fill ${pct >= 100 ? "red" : "green"}" style="width:${pct}%"></div></div>
                    </div>`;
                  })
                  .join("")
              : `<div class="surface-card empty-state">Hozircha promokodlar yo'q.</div>`
          }
        </div>`;
      $("xm-add-promo").addEventListener("click", openCreateXmPromoModal);
      body.querySelectorAll(".xm-del-promo").forEach((b) => bindHoldButton(b, () => runBotAction("delete_promo", { code: b.dataset.code })));
      return;
    }

    if (modId === "xm_channels") {
      const channels = ov.channels || [];
      cta.innerHTML = `<button id="xm-add-ch" class="btn btn-primary btn-sm">+ Kanal</button>`;
      body.innerHTML = `
        <div class="item-list">
          ${
            channels.length
              ? channels
                  .map(
                    (ch) => `
                <div class="item-row">
                  <div class="item-row-top">
                    <div style="min-width:0">
                      <div class="item-title truncate">${escapeHtml(ch.title)}</div>
                      <div class="item-sub truncate">${escapeHtml(ch.channel_id)} · ${escapeHtml(ch.invite_url)}</div>
                    </div>
                    <button class="btn btn-danger btn-xs hold-btn xm-del-ch" data-id="${escapeHtml(ch.channel_id)}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">O'chirish</span></button>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="surface-card empty-state">Majburiy kanal ulanmagan.</div>`
          }
        </div>`;
      $("xm-add-ch").addEventListener("click", () => {
        openModal(
          "Majburiy kanal qo'shish",
          `<div class="form-field"><label class="field-label">Kanal ID yoki @username</label><input id="ch-id" class="input" placeholder="-1001234567890" /></div>
           <div class="form-field"><label class="field-label">Kanal nomi</label><input id="ch-title" class="input" placeholder="Rasmiy kanal" /></div>
           <div class="form-field"><label class="field-label">Taklif havolasi</label><input id="ch-url" class="input" placeholder="https://t.me/..." /></div>`,
          `<button id="ch-save" class="btn btn-primary">Qo'shish</button>`
        );
        $("ch-save").addEventListener("click", () => {
          runCraftButton($("ch-save"), async () => {
            await runBotAction("add_channel", { channel_id: $("ch-id").value, title: $("ch-title").value, invite_url: $("ch-url").value });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });
      body.querySelectorAll(".xm-del-ch").forEach((b) => bindHoldButton(b, () => runBotAction("delete_channel", { channel_id: b.dataset.id })));
      return;
    }

    if (modId === "xm_subadmins") {
      const subAdmins = ov.sub_admins || [];
      cta.innerHTML = `<button id="xm-add-sub" class="btn btn-primary btn-sm">+ Qo'shish</button>`;
      body.innerHTML = `
        <div class="item-list">
          ${
            subAdmins.length
              ? subAdmins
                  .map(
                    (sa) => `
                <div class="item-row">
                  <div class="item-row-top">
                    <div>
                      <div class="item-title">ID: ${sa.user_id}</div>
                      <div class="item-sub">Ruxsatlar: ${escapeHtml(sa.permissions)}</div>
                    </div>
                    <button class="btn btn-danger btn-xs hold-btn xm-del-sub" data-uid="${sa.user_id}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">O'chirish</span></button>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="surface-card empty-state">Sub-adminlar qo'shilmagan.</div>`
          }
        </div>`;
      $("xm-add-sub").addEventListener("click", () => {
        openModal(
          "Sub-admin qo'shish",
          `<div class="form-field"><label class="field-label">Telegram User ID</label><input id="sa-uid" type="number" class="input" placeholder="123456789" /></div>
           <div class="form-field"><label class="field-label">Ruxsatlar</label><input id="sa-perm" class="input" value="all" /></div>`,
          `<button id="sa-save" class="btn btn-primary">Qo'shish</button>`
        );
        $("sa-save").addEventListener("click", () => {
          runCraftButton($("sa-save"), async () => {
            await runBotAction("add_sub_admin", { user_id: Number($("sa-uid").value), permissions: $("sa-perm").value });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });
      body.querySelectorAll(".xm-del-sub").forEach((b) => bindHoldButton(b, () => runBotAction("delete_sub_admin", { user_id: Number(b.dataset.uid) })));
      return;
    }

    if (modId === "xm_clans") {
      const clans = ov.clans || [];
      body.innerHTML = `
        <div class="item-list">
          ${
            clans.length
              ? clans
                  .map(
                    (c) => `
                <div class="item-row">
                  <div class="item-row-top">
                    <div>
                      <div class="item-title">${escapeHtml(c.name)} ${c.tag ? `[${escapeHtml(c.tag)}]` : ""}</div>
                      <div class="item-sub">Klan #${c.id}</div>
                    </div>
                    <button class="btn btn-danger btn-xs hold-btn xm-del-clan" data-id="${c.id}" data-hold-ms="800"><span class="hold-fill"></span><span class="hold-label">O'chirish</span></button>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="surface-card empty-state">Klanlar topilmadi.</div>`
          }
        </div>`;
      body.querySelectorAll(".xm-del-clan").forEach((b) => bindHoldButton(b, () => runBotAction("delete_clan", { clan_id: Number(b.dataset.id) })));
      return;
    }

    if (modId === "xm_logs") {
      const pays = ov.recent_payments || [];
      const audits = ov.audit_logs || [];
      body.innerHTML = `
        <div class="surface-card">
          <div class="card-head"><div class="card-title">Stars to'lovlari</div><span class="pill-tag green">${pays.length}</span></div>
          <div class="item-list">
            ${
              pays.length
                ? pays
                    .map(
                      (p) => `
                  <div class="item-row">
                    <div class="item-row-top">
                      <div><div class="item-title">User #${p.user_id}</div><div class="item-sub">${p.olmos} Olmos · ${escapeHtml(formatCellValue(p.created_at))}</div></div>
                      <span class="pill-tag green">${fmtNum(p.stars)} Stars</span>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">To'lovlar yo'q.</div>`
            }
          </div>
        </div>
        <div class="surface-card">
          <div class="card-head"><div class="card-title">Admin audit loglari</div><span class="pill-tag">${audits.length}</span></div>
          <div class="item-list">
            ${
              audits.length
                ? audits
                    .map(
                      (a) => `
                  <div class="item-row">
                    <div class="item-title">${escapeHtml(a.action)} ${a.target ? `· ${escapeHtml(a.target)}` : ""}</div>
                    <div class="item-sub">Admin ${a.admin_id} · ${escapeHtml(a.details || "")}</div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Audit loglar yo'q.</div>`
            }
          </div>
        </div>`;
      return;
    }

    // ---------------- GIFTILOLISHBOT MODULES ----------------
    if (modId === "gb_topups") {
      const topups = ov.pending_topups || [];
      body.innerHTML = `
        <div class="item-list">
          ${
            topups.length
              ? topups
                  .map(
                    (tp) => `
                <div class="item-row">
                  <div class="item-row-top">
                    <div>
                      <div class="item-title">#${tp.id} · ${fmtNum(tp.amount)} so'm</div>
                      <div class="item-sub">${escapeHtml(tp.username ? "@" + tp.username : tp.tg_id)} · Karta: ${escapeHtml(tp.card || "—")}</div>
                    </div>
                    <span class="pill-tag amber">pending</span>
                  </div>
                  <div class="row-actions">
                    <button class="btn btn-success btn-sm act-approve-topup" data-id="${tp.id}">Tasdiqlash (+Balans)</button>
                    <button class="btn btn-danger btn-sm hold-btn act-reject-topup" data-id="${tp.id}" data-hold-ms="750"><span class="hold-fill"></span><span class="hold-label">Ushlab — Rad etish</span></button>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="surface-card empty-state">Kutilayotgan topuplar yo'q.</div>`
          }
        </div>`;
      body.querySelectorAll(".act-approve-topup").forEach((b) => {
        b.addEventListener("click", () => runCraftButton(b, () => runBotAction("approve_topup", { topup_id: Number(b.dataset.id) }), "Tasdiqlandi").catch((e) => showToast(e.message)));
      });
      body.querySelectorAll(".act-reject-topup").forEach((b) => bindHoldButton(b, () => runBotAction("reject_topup", { topup_id: Number(b.dataset.id) })));
      return;
    }

    if (modId === "gb_orders") {
      const orders = ov.pending_orders || [];
      body.innerHTML = `
        <div class="item-list">
          ${
            orders.length
              ? orders
                  .map(
                    (o) => `
                <div class="item-row">
                  <div class="item-row-top">
                    <div>
                      <div class="item-title">#${o.id} · ${fmtNum(o.stars)} Stars (${fmtNum(o.price)} so'm)</div>
                      <div class="item-sub">${escapeHtml(o.username ? "@" + o.username : o.tg_id)} → ${escapeHtml(o.target)}</div>
                    </div>
                    <span class="pill-tag amber">pending</span>
                  </div>
                  <div class="row-actions">
                    <button class="btn btn-success btn-sm act-order-done" data-id="${o.id}">Bajarildi</button>
                    <button class="btn btn-danger btn-sm hold-btn act-order-cancel" data-id="${o.id}" data-hold-ms="750"><span class="hold-fill"></span><span class="hold-label">Ushlab — Bekor</span></button>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="surface-card empty-state">Kutilayotgan buyurtmalar yo'q.</div>`
          }
        </div>`;
      body.querySelectorAll(".act-order-done").forEach((b) => {
        b.addEventListener("click", () => runCraftButton(b, () => runBotAction("update_order_status", { order_id: Number(b.dataset.id), status: "done" }), "Bajarildi").catch((e) => showToast(e.message)));
      });
      body.querySelectorAll(".act-order-cancel").forEach((b) => bindHoldButton(b, () => runBotAction("update_order_status", { order_id: Number(b.dataset.id), status: "cancelled" })));
      return;
    }

    if (modId === "gb_settings") {
      const toggles = ov.toggles || [];
      const valSettings = ov.value_settings || [];
      body.innerHTML = `
        <div class="surface-card">
          <div class="card-title" style="margin-bottom:6px">Tizim switch'lari (${toggles.length})</div>
          ${renderToggleRowsHtml(toggles)}
        </div>
        <div class="surface-card">
          <div class="card-head"><div class="card-title">Qiymat sozlamalari</div><span class="pill-tag">${valSettings.length}</span></div>
          <div class="settings-grid">
            ${valSettings
              .map(
                (s) => `
              <div class="setting-chip gb-edit-setting" data-key="${escapeHtml(s.key)}" data-label="${escapeHtml(s.label)}" data-val="${escapeHtml(s.value)}">
                <span class="small truncate">${escapeHtml(s.label)}</span>
                <b class="tabular truncate">${escapeHtml(s.value || "—")}</b>
              </div>`
              )
              .join("")}
          </div>
        </div>`;
      bindToggleInputs(body);
      body.querySelectorAll(".gb-edit-setting").forEach((chip) => {
        chip.addEventListener("click", () => {
          openModal(
            chip.dataset.label,
            `<div class="form-field"><label class="field-label"><code>${escapeHtml(chip.dataset.key)}</code></label><input id="gs-val" class="input" value="${escapeHtml(chip.dataset.val)}" /></div>`,
            `<button id="gs-save" class="btn btn-primary">Saqlash</button>`
          );
          $("gs-save").addEventListener("click", () => {
            runCraftButton($("gs-save"), async () => {
              await runBotAction("set_setting", { key: chip.dataset.key, value: $("gs-val").value });
              closeModal();
            }).catch((e) => showToast(e.message));
          });
        });
      });
      return;
    }

    if (modId === "gb_prices") {
      const prices = ov.prices || [];
      cta.innerHTML = `<button id="gb-add-price" class="btn btn-primary btn-sm">+ Narx</button>`;
      body.innerHTML = `
        <div class="settings-grid">
          ${prices
            .map(
              (p) => `
            <div class="setting-chip gb-edit-price" data-stars="${p.stars}" data-price="${p.price}" data-active="${p.active ? "1" : "0"}">
              <span class="small"><b>${fmtNum(p.stars)} Stars</b> ${p.active ? "" : "(nofaol)"}</span>
              <b class="tabular">${fmtNum(p.price)} so'm</b>
            </div>`
            )
            .join("")}
        </div>`;
      const openPriceModal = (stars = "", price = "", active = true) => {
        openModal(
          stars ? `${stars} Stars narxi` : "Yangi Stars narxi",
          `<div class="form-field"><label class="field-label">Stars soni</label><input id="pr-stars" type="number" class="input" value="${escapeHtml(stars)}" ${stars ? "readonly" : ""} /></div>
           <div class="form-field"><label class="field-label">Narxi (so'm)</label><input id="pr-price" type="number" class="input" value="${escapeHtml(price)}" /></div>
           <div class="toggle-row"><span>Faol</span><label class="craft-switch"><input id="pr-active" type="checkbox" ${active ? "checked" : ""}/><span class="craft-track"><span class="craft-thumb"></span></span></label></div>`,
          `${stars ? `<button id="pr-del" class="btn btn-danger hold-btn" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">O'chirish</span></button>` : ""}
           <button id="pr-save" class="btn btn-primary">Saqlash</button>`
        );
        $("pr-save").addEventListener("click", () => {
          runCraftButton($("pr-save"), async () => {
            await runBotAction("upsert_price", { stars: Number($("pr-stars").value), price: Number($("pr-price").value), active: $("pr-active").checked });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
        if ($("pr-del")) bindHoldButton($("pr-del"), async () => { await runBotAction("delete_price", { stars: Number(stars) }); closeModal(); });
      };
      $("gb-add-price").addEventListener("click", () => openPriceModal());
      body.querySelectorAll(".gb-edit-price").forEach((c) => c.addEventListener("click", () => openPriceModal(c.dataset.stars, c.dataset.price, c.dataset.active === "1")));
      return;
    }

    if (modId === "gb_cards") {
      const cards = ov.cards || [];
      cta.innerHTML = `<button id="gb-add-card" class="btn btn-primary btn-sm">+ Karta</button>`;
      body.innerHTML = `
        <div class="item-list">
          ${
            cards.length
              ? cards
                  .map(
                    (c) => `
                <div class="item-row">
                  <div class="item-row-top">
                    <div>
                      <div class="item-title"><code>${escapeHtml(c.number)}</code></div>
                      <div class="item-sub">${c.active ? "Faol" : "O'chirilgan"}</div>
                    </div>
                    <div class="row-actions">
                      <button class="btn btn-ghost btn-xs gb-toggle-card" data-id="${c.id}" data-active="${c.active ? "0" : "1"}">${c.active ? "O'chirish" : "Yoqish"}</button>
                      <button class="btn btn-danger btn-xs hold-btn gb-del-card" data-id="${c.id}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">Del</span></button>
                    </div>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="surface-card empty-state">Kartalar kiritilmagan.</div>`
          }
        </div>`;
      $("gb-add-card").addEventListener("click", () => {
        openModal(
          "To'lov kartasi qo'shish",
          `<div class="form-field"><label class="field-label">Karta raqami</label><input id="c-num" class="input" placeholder="8600 0000 0000 0000" /></div>`,
          `<button id="c-save" class="btn btn-primary">Qo'shish</button>`
        );
        $("c-save").addEventListener("click", () => {
          runCraftButton($("c-save"), async () => { await runBotAction("add_card", { number: $("c-num").value }); closeModal(); }).catch((e) => showToast(e.message));
        });
      });
      body.querySelectorAll(".gb-toggle-card").forEach((b) => b.addEventListener("click", () => runBotAction("toggle_card", { card_id: Number(b.dataset.id), active: b.dataset.active === "1" })));
      body.querySelectorAll(".gb-del-card").forEach((b) => bindHoldButton(b, () => runBotAction("delete_card", { card_id: Number(b.dataset.id) })));
      return;
    }

    if (modId === "gb_cashback") {
      const tiers = ov.cashback_tiers || [];
      cta.innerHTML = `<button id="gb-add-cb" class="btn btn-primary btn-sm">+ Daraja</button>`;
      body.innerHTML = `
        <div class="item-list">
          ${
            tiers.length
              ? tiers
                  .map(
                    (cb) => `
                <div class="item-row">
                  <div class="item-row-top">
                    <div>
                      <div class="item-title">${fmtNum(cb.threshold)} so'm dan → ${cb.percent}%</div>
                      <div class="item-sub">Tier #${cb.id}</div>
                    </div>
                    <button class="btn btn-danger btn-xs hold-btn gb-del-cb" data-id="${cb.id}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">Del</span></button>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="surface-card empty-state">Cashback darajalari kiritilmagan.</div>`
          }
        </div>`;
      $("gb-add-cb").addEventListener("click", () => {
        openModal(
          "Cashback darajasi",
          `<div class="form-field"><label class="field-label">Minimal xarid summasi (so'm)</label><input id="cb-thr" type="number" class="input" value="100000" /></div>
           <div class="form-field"><label class="field-label">Cashback foizi (%)</label><input id="cb-pct" type="number" class="input" value="3" /></div>`,
          `<button id="cb-save" class="btn btn-primary">Saqlash</button>`
        );
        $("cb-save").addEventListener("click", () => {
          runCraftButton($("cb-save"), async () => {
            await runBotAction("upsert_cashback_tier", { threshold: Number($("cb-thr").value), percent: Number($("cb-pct").value) });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });
      body.querySelectorAll(".gb-del-cb").forEach((b) => bindHoldButton(b, () => runBotAction("delete_cashback_tier", { id: Number(b.dataset.id) })));
      return;
    }

    if (modId === "gb_fsub") {
      const channels = ov.channels || [];
      cta.innerHTML = `<button id="gb-add-fsub" class="btn btn-primary btn-sm">+ Kanal</button>`;
      body.innerHTML = `
        <div class="item-list">
          ${
            channels.length
              ? channels
                  .map(
                    (ch) => `
                <div class="item-row">
                  <div class="item-row-top">
                    <div style="min-width:0">
                      <div class="item-title truncate">${escapeHtml(ch.title)}</div>
                      <div class="item-sub truncate">ID: ${ch.chat_id} ${ch.username ? "· @" + escapeHtml(ch.username) : ""} · ${ch.active ? "Faol" : "Nofaol"}</div>
                    </div>
                    <div class="row-actions">
                      <button class="btn btn-ghost btn-xs gb-toggle-fsub" data-id="${ch.id}" data-active="${ch.active ? "0" : "1"}">${ch.active ? "Pause" : "Faol"}</button>
                      <button class="btn btn-danger btn-xs hold-btn gb-del-fsub" data-id="${ch.id}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">Del</span></button>
                    </div>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="surface-card empty-state">Majburiy kanallar yo'q.</div>`
          }
        </div>`;
      $("gb-add-fsub").addEventListener("click", () => {
        openModal(
          "Majburiy kanal qo'shish",
          `<div class="form-field"><label class="field-label">Chat ID</label><input id="gf-id" type="number" class="input" placeholder="-1001234567890" /></div>
           <div class="form-field"><label class="field-label">Nom</label><input id="gf-title" class="input" placeholder="Kanal nomi" /></div>
           <div class="form-field"><label class="field-label">Username (ixtiyoriy)</label><input id="gf-user" class="input" placeholder="mychannel" /></div>
           <div class="form-field"><label class="field-label">Invite link (ixtiyoriy)</label><input id="gf-link" class="input" placeholder="https://t.me/+..." /></div>`,
          `<button id="gf-save" class="btn btn-primary">Qo'shish</button>`
        );
        $("gf-save").addEventListener("click", () => {
          runCraftButton($("gf-save"), async () => {
            await runBotAction("add_fsub", { chat_id: Number($("gf-id").value), title: $("gf-title").value, username: $("gf-user").value, invite_link: $("gf-link").value });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });
      body.querySelectorAll(".gb-toggle-fsub").forEach((b) => b.addEventListener("click", () => runBotAction("toggle_fsub", { id: Number(b.dataset.id), active: b.dataset.active === "1" })));
      body.querySelectorAll(".gb-del-fsub").forEach((b) => bindHoldButton(b, () => runBotAction("delete_fsub", { id: Number(b.dataset.id) })));
      return;
    }

    if (modId === "gb_promos") {
      const promos = ov.promos || [];
      cta.innerHTML = `<button id="gb-add-promo" class="btn btn-primary btn-sm">+ Promokod</button>`;
      body.innerHTML = `
        <div class="item-list">
          ${
            promos.length
              ? promos
                  .map((p) => {
                    const pct = p.max_uses ? Math.min(100, Math.round((p.used_count / p.max_uses) * 100)) : 0;
                    return `
                    <div class="item-row">
                      <div class="item-row-top">
                        <div>
                          <div class="item-title"><code>${escapeHtml(p.code)}</code> · ${escapeHtml(p.kind)}: ${fmtNum(p.value)}</div>
                          <div class="item-sub">${p.used_count}/${p.max_uses || "∞"} · ${p.active ? "Faol" : "Nofaol"}</div>
                        </div>
                        <div class="row-actions">
                          <button class="btn btn-ghost btn-xs gb-toggle-promo" data-id="${p.id}" data-active="${p.active ? "0" : "1"}">${p.active ? "Pause" : "Yoqish"}</button>
                          <button class="btn btn-danger btn-xs hold-btn gb-del-promo" data-id="${p.id}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">Del</span></button>
                        </div>
                      </div>
                      ${p.max_uses ? `<div class="progress-track"><div class="progress-fill ${pct >= 100 ? "red" : "green"}" style="width:${pct}%"></div></div>` : ""}
                    </div>`;
                  })
                  .join("")
              : `<div class="surface-card empty-state">Promokodlar yo'q.</div>`
          }
        </div>`;
      $("gb-add-promo").addEventListener("click", openCreateGiftPromoModal);
      body.querySelectorAll(".gb-toggle-promo").forEach((b) => b.addEventListener("click", () => runBotAction("toggle_promo", { promo_id: Number(b.dataset.id), active: b.dataset.active === "1" })));
      body.querySelectorAll(".gb-del-promo").forEach((b) => bindHoldButton(b, () => runBotAction("delete_promo", { promo_id: Number(b.dataset.id) })));
      return;
    }

    if (modId === "gb_extras") {
      const userbots = ov.userbots || [];
      const contests = ov.contests || [];
      const badWords = ov.bad_words || [];
      const logs = ov.admin_logs || [];
      cta.innerHTML = `<button id="gb-add-bw" class="btn btn-primary btn-sm">+ So'z</button>`;
      body.innerHTML = `
        <div class="surface-card">
          <div class="card-head"><div class="card-title">Userbotlar</div><span class="pill-tag">${userbots.length}</span></div>
          <div class="item-list">
            ${
              userbots.length
                ? userbots
                    .map(
                      (ub) => `
                  <div class="item-row">
                    <div class="item-row-top">
                      <div>
                        <div class="item-title">${escapeHtml(ub.name)} ${ub.username ? `<span class="muted">@${escapeHtml(ub.username)}</span>` : ""}</div>
                        <div class="item-sub">ID #${ub.id} · ${ub.active ? "Faol" : "O'chirilgan"}</div>
                      </div>
                      <button class="btn btn-ghost btn-xs gb-toggle-ub" data-id="${ub.id}" data-active="${ub.active ? "0" : "1"}">${ub.active ? "O'chirish" : "Yoqish"}</button>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Userbotlar yo'q.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head"><div class="card-title">Konkurslar</div><span class="pill-tag">${contests.length}</span></div>
          <div class="item-list">
            ${
              contests.length
                ? contests
                    .map(
                      (ct) => `
                  <div class="item-row">
                    <div class="item-row-top">
                      <div><div class="item-title">#${ct.id} ${escapeHtml(ct.chat_title || "Konkurs")}</div><div class="item-sub">G'oliblar: ${ct.winners}</div></div>
                      <button class="btn btn-danger btn-xs hold-btn gb-del-ct" data-id="${ct.id}" data-hold-ms="750"><span class="hold-fill"></span><span class="hold-label">Del</span></button>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Konkurslar yo'q.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head"><div class="card-title">Taqiqlangan so'zlar</div><span class="pill-tag">${badWords.length}</span></div>
          <div class="pills-row">
            ${
              badWords.length
                ? badWords
                    .map((bw) => `<button class="pill-btn hold-btn gb-del-bw" data-id="${bw.id}" data-hold-ms="650"><span class="hold-fill"></span><span class="hold-label">${escapeHtml(bw.word)} ×</span></button>`)
                    .join("")
                : `<span class="muted small">Ro'yxat bo'sh.</span>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head"><div class="card-title">Admin loglari</div><span class="pill-tag">${logs.length}</span></div>
          <div class="item-list">
            ${
              logs.length
                ? logs
                    .map(
                      (l) => `
                  <div class="item-row">
                    <div class="item-title">${escapeHtml(l.action)} ${l.target ? `· ${escapeHtml(l.target)}` : ""}</div>
                    <div class="item-sub">Admin ${l.admin_id} · ${escapeHtml(l.details || "")}</div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Loglar yo'q.</div>`
            }
          </div>
        </div>`;

      $("gb-add-bw").addEventListener("click", () => {
        openModal(
          "Taqiqlangan so'z qo'shish",
          `<div class="form-field"><label class="field-label">So'z</label><input id="bw-word" class="input" placeholder="so'z" /></div>`,
          `<button id="bw-save" class="btn btn-primary">Qo'shish</button>`
        );
        $("bw-save").addEventListener("click", () => {
          runCraftButton($("bw-save"), async () => { await runBotAction("add_bad_word", { word: $("bw-word").value }); closeModal(); }).catch((e) => showToast(e.message));
        });
      });
      body.querySelectorAll(".gb-toggle-ub").forEach((b) => b.addEventListener("click", () => runBotAction("toggle_userbot", { id: Number(b.dataset.id), active: b.dataset.active === "1" })));
      body.querySelectorAll(".gb-del-ct").forEach((b) => bindHoldButton(b, () => runBotAction("delete_contest", { id: Number(b.dataset.id) })));
      body.querySelectorAll(".gb-del-bw").forEach((b) => bindHoldButton(b, () => runBotAction("delete_bad_word", { id: Number(b.dataset.id) })));
      return;
    }

    // ---------------- DEULXDUELBOT MODULES ----------------
    if (modId === "db_bosses") {
      const bosses = ov.bosses || [];
      cta.innerHTML = `<button id="db-spawn-boss" class="btn btn-primary btn-sm">+ Spawn</button>`;
      body.innerHTML = `
        <div class="item-list">
          ${
            bosses.length
              ? bosses
                  .map((b) => {
                    const pct = b.max_hp ? Math.max(0, Math.min(100, Math.round((b.current_hp / b.max_hp) * 100))) : 0;
                    const barTone = pct > 50 ? "green" : pct > 20 ? "amber" : "red";
                    return `
                    <div class="item-row">
                      <div class="item-row-top">
                        <div>
                          <div class="item-title">#${b.boss_id} ${escapeHtml(b.boss_name)}</div>
                          <div class="item-sub">HP: ${fmtNum(b.current_hp)} / ${fmtNum(b.max_hp)} (${pct}%) · Mukofot: ${fmtNum(b.reward_pool)}</div>
                        </div>
                        <span class="pill-tag ${b.status === "active" ? "green" : ""}">${escapeHtml(b.status)}</span>
                      </div>
                      <div class="progress-track"><div class="progress-fill ${barTone}" style="width:${pct}%"></div></div>
                      ${
                        b.status === "active"
                          ? `<div class="row-actions">
                              <button class="btn btn-danger btn-sm hold-btn db-finish-boss" data-id="${b.boss_id}" data-hold-ms="800"><span class="hold-fill"></span><span class="hold-label">Ushlab — Yakunlash</span></button>
                            </div>`
                          : ""
                      }
                    </div>`;
                  })
                  .join("")
              : `<div class="surface-card empty-state">World Bosslar topilmadi.</div>`
          }
        </div>`;
      $("db-spawn-boss").addEventListener("click", () => {
        openModal(
          "Yangi World Boss yaratish",
          `<div class="form-field"><label class="field-label">Boss turi</label>
             <select id="bs-key" class="input"><option value="cyber_dragon">KIBER AJDAR</option><option value="volcano_titan">VULQON TITANI</option><option value="void_emperor">BO'SHLIQ IMPERATORI</option></select>
           </div>
           <div class="form-field"><label class="field-label">Boss nomi</label><input id="bs-name" class="input" value="KIBER AJDAR" /></div>
           <div class="form-field"><label class="field-label">Max HP</label><input id="bs-hp" type="number" class="input" value="12000" /></div>
           <div class="form-field"><label class="field-label">Mukofot fondi</label><input id="bs-rew" type="number" class="input" value="300" /></div>`,
          `<button id="bs-save" class="btn btn-primary">Spawn qilish</button>`
        );
        $("bs-save").addEventListener("click", () => {
          runCraftButton($("bs-save"), async () => {
            await runBotAction("spawn_boss", {
              boss_key: $("bs-key").value,
              boss_name: $("bs-name").value,
              max_hp: Number($("bs-hp").value || 12000),
              reward_pool: Number($("bs-rew").value || 300),
            });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });
      body.querySelectorAll(".db-finish-boss").forEach((b) => bindHoldButton(b, () => runBotAction("finish_boss", { boss_id: Number(b.dataset.id) })));
      return;
    }

    if (modId === "db_global") {
      const toggles = ov.toggles || [];
      body.innerHTML = `
        <div class="surface-card">
          <div class="card-title" style="margin-bottom:6px">Tizim rejimlari (${toggles.length})</div>
          ${renderToggleRowsHtml(toggles)}
        </div>
        <div class="surface-card">
          <div class="card-head"><div class="card-title">Global mavsum va sovg'alar</div></div>
          <div class="item-list">
            <button id="db-gift-all-24" class="btn btn-success btn-full hold-btn" data-hold-ms="900">
              <span class="hold-fill"></span><span class="hold-label">Ushlab turing — Barchaga 24s 2x bonus</span>
            </button>
            <button id="db-season-reset" class="btn btn-danger btn-full hold-btn" data-hold-ms="1100">
              <span class="hold-fill"></span><span class="hold-label">Ushlab turing — Mavsum ballarini 0 ga tushirish</span>
            </button>
          </div>
        </div>`;
      bindToggleInputs(body);
      bindHoldButton($("db-gift-all-24"), () => runBotAction("gift_all_24h", {}));
      bindHoldButton($("db-season-reset"), () => runBotAction("season_reset", {}));
      return;
    }

    if (modId === "db_settings") {
      const allSettings = ov.settings || [];
      cta.innerHTML = `<button id="db-add-setting" class="btn btn-primary btn-sm">+ Kalit</button>`;
      body.innerHTML = `
        <div class="search-shell">
          <svg class="search-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input id="db-set-search" type="search" class="search-input" value="${escapeHtml(state.duelSettingQuery)}" placeholder="Kalit bo'yicha qidirish (vip, rob, qala, boss...)"/>
        </div>
        <div id="db-set-grid" class="settings-grid"></div>`;

      const renderFiltered = () => {
        const q = state.duelSettingQuery.trim().toLowerCase();
        const filtered = q ? allSettings.filter((s) => s.key.toLowerCase().includes(q)) : allSettings;
        $("db-set-grid").innerHTML = filtered
          .map(
            (s) => `
          <div class="setting-chip db-edit-setting" data-key="${escapeHtml(s.key)}" data-val="${escapeHtml(s.value)}">
            <span class="small truncate"><code>${escapeHtml(s.key)}</code></span>
            <b class="tabular">${escapeHtml(fmtNum(s.value))}</b>
          </div>`
          )
          .join("");
        $("db-set-grid").querySelectorAll(".db-edit-setting").forEach((chip) => {
          chip.addEventListener("click", () => {
            openModal(
              `Sozlama: ${chip.dataset.key}`,
              `<div class="form-field"><label class="field-label">Yangi qiymat (son)</label><input id="ds-val" type="number" class="input" value="${escapeHtml(chip.dataset.val)}" /></div>`,
              `<button id="ds-save" class="btn btn-primary">Saqlash</button>`
            );
            $("ds-save").addEventListener("click", () => {
              runCraftButton($("ds-save"), async () => {
                await runBotAction("set_setting", { key: chip.dataset.key, value: Number($("ds-val").value) });
                closeModal();
              }).catch((e) => showToast(e.message));
            });
          });
        });
      };

      renderFiltered();
      $("db-set-search").addEventListener("input", (e) => {
        state.duelSettingQuery = e.target.value;
        renderFiltered();
      });
      $("db-add-setting").addEventListener("click", () => {
        openModal(
          "Yangi bot_settings kaliti",
          `<div class="form-field"><label class="field-label">Key</label><input id="dns-key" class="input" placeholder="vip_boost" /></div>
           <div class="form-field"><label class="field-label">Qiymat (son)</label><input id="dns-val" type="number" class="input" value="0" /></div>`,
          `<button id="dns-save" class="btn btn-primary">Saqlash</button>`
        );
        $("dns-save").addEventListener("click", () => {
          runCraftButton($("dns-save"), async () => {
            await runBotAction("set_setting", { key: $("dns-key").value, value: Number($("dns-val").value) });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });
      return;
    }

    if (modId === "db_kv") {
      const kvList = ov.kv_settings || [];
      cta.innerHTML = `<button id="db-add-kv" class="btn btn-primary btn-sm">+ KV</button>`;
      body.innerHTML = `
        <div class="item-list">
          ${
            kvList.length
              ? kvList
                  .map(
                    (kv) => `
                <div class="item-row db-edit-kv" style="cursor:pointer" data-key="${escapeHtml(kv.key)}" data-val="${escapeHtml(kv.val)}">
                  <div class="item-title"><code>${escapeHtml(kv.key)}</code></div>
                  <div class="item-sub truncate">${escapeHtml(kv.val || "—")}</div>
                </div>`
                  )
                  .join("")
              : `<div class="surface-card empty-state">bot_kv bo'sh.</div>`
          }
        </div>`;
      const openKvModal = (k = "", v = "") => {
        openModal(
          k ? `KV: ${k}` : "Yangi bot_kv",
          `<div class="form-field"><label class="field-label">Key</label><input id="kv-k" class="input" value="${escapeHtml(k)}" ${k ? "readonly" : ""} placeholder="webapp_url" /></div>
           <div class="form-field"><label class="field-label">Qiymat</label><input id="kv-v" class="input" value="${escapeHtml(v)}" /></div>`,
          `<button id="kv-save" class="btn btn-primary">Saqlash</button>`
        );
        $("kv-save").addEventListener("click", () => {
          runCraftButton($("kv-save"), async () => {
            await runBotAction("set_kv", { key: $("kv-k").value, val: $("kv-v").value });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      };
      $("db-add-kv").addEventListener("click", () => openKvModal());
      body.querySelectorAll(".db-edit-kv").forEach((r) => r.addEventListener("click", () => openKvModal(r.dataset.key, r.dataset.val)));
      return;
    }

    if (modId === "db_fsub") {
      const channels = ov.channels || [];
      cta.innerHTML = `<button id="db-add-fsub" class="btn btn-primary btn-sm">+ Kanal</button>`;
      body.innerHTML = `
        <div class="item-list">
          ${
            channels.length
              ? channels
                  .map(
                    (ch) => `
                <div class="item-row">
                  <div class="item-row-top">
                    <div style="min-width:0">
                      <div class="item-title truncate">${escapeHtml(ch.title)}</div>
                      <div class="item-sub truncate">ID: ${ch.channel_id} ${ch.username ? "· @" + escapeHtml(ch.username) : ""}</div>
                    </div>
                    <button class="btn btn-danger btn-xs hold-btn db-del-fsub" data-id="${ch.channel_id}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">Del</span></button>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="surface-card empty-state">FSub kanallar yo'q.</div>`
          }
        </div>`;
      $("db-add-fsub").addEventListener("click", () => {
        openModal(
          "FSub kanal qo'shish",
          `<div class="form-field"><label class="field-label">Channel ID</label><input id="df-id" type="number" class="input" placeholder="-1001234567890" /></div>
           <div class="form-field"><label class="field-label">Nom</label><input id="df-title" class="input" placeholder="Kanal nomi" /></div>
           <div class="form-field"><label class="field-label">Username</label><input id="df-user" class="input" placeholder="channel" /></div>
           <div class="form-field"><label class="field-label">Invite link</label><input id="df-link" class="input" placeholder="https://t.me/..." /></div>`,
          `<button id="df-save" class="btn btn-primary">Qo'shish</button>`
        );
        $("df-save").addEventListener("click", () => {
          runCraftButton($("df-save"), async () => {
            await runBotAction("add_fsub", { channel_id: Number($("df-id").value), title: $("df-title").value, username: $("df-user").value, invite_link: $("df-link").value });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });
      body.querySelectorAll(".db-del-fsub").forEach((b) => bindHoldButton(b, () => runBotAction("delete_fsub", { channel_id: Number(b.dataset.id) })));
      return;
    }

    if (modId === "db_castles") {
      const castles = ov.top_castles || [];
      const teams = ov.top_teams || [];
      body.innerHTML = `
        <div class="surface-card">
          <div class="card-head"><div class="card-title">Top Qal'alar</div><span class="pill-tag">${castles.length}</span></div>
          <div class="item-list">
            ${
              castles.length
                ? castles
                    .map(
                      (c) => `
                  <div class="item-row">
                    <div class="item-row-top">
                      <div><div class="item-title">${escapeHtml(c.castle_name || "Qal'a #" + c.user_id)}</div><div class="item-sub">Lv.${c.castle_lv} · Shaxta ${c.mine_lv} · Devor ${c.wall_lv} · Armiya ${c.army_lv}</div></div>
                      <span class="pill-tag">${fmtNum(c.total_looted)} loot</span>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Qal'alar yo'q.</div>`
            }
          </div>
        </div>
        <div class="surface-card">
          <div class="card-head"><div class="card-title">Top Jamoalar</div><span class="pill-tag">${teams.length}</span></div>
          <div class="item-list">
            ${
              teams.length
                ? teams
                    .map(
                      (t) => `
                  <div class="item-row">
                    <div class="item-row-top">
                      <div><div class="item-title">${escapeHtml(t.name)}</div><div class="item-sub">${t.wins}W / ${t.losses}L · Leader ${t.leader_id}</div></div>
                      <span class="pill-tag green">${fmtNum(t.war_points)} pts</span>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Jamoalar yo'q.</div>`
            }
          </div>
        </div>`;
      return;
    }

    if (modId === "db_payments") {
      const pays = ov.recent_payments || [];
      body.innerHTML = `
        <div class="item-list">
          ${
            pays.length
              ? pays
                  .map(
                    (p) => `
                <div class="item-row">
                  <div class="item-row-top">
                    <div><div class="item-title">${escapeHtml(p.full_name)}</div><div class="item-sub">${escapeHtml(p.item_key)} · ID ${p.user_id}</div></div>
                    <span class="pill-tag green">${fmtNum(p.amount)} Stars</span>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="surface-card empty-state">To'lovlar yo'q.</div>`
          }
        </div>`;
    }
  }

  // ------------------------------------------------------------------
  // TAB 2: USERS / PLAYERS WITH AVATARS & QUICK FILTERS
  // ------------------------------------------------------------------

  function renderUserFilterPills(bot) {
    let filters = [{ id: "all", label: "Barchasi" }];
    if (bot.kind === "xon_mafia" || bot.kind === "duelbot") {
      filters.push({ id: "banned", label: "Ban qilingan" });
    } else if (bot.kind === "giftolishbot") {
      filters.push({ id: "vip", label: "VIP" }, { id: "banned", label: "Bloklangan" });
    } else if (bot.kind === "block_guide") {
      filters.push({ id: "instagram", label: "Instagram" }, { id: "telegram", label: "Telegram" });
    }

    $("user-filter-pills").innerHTML = filters
      .map((f) => `<button class="pill-btn ${state.userFilter === f.id ? "active" : ""}" data-uf="${f.id}">${f.label}</button>`)
      .join("");

    $("user-filter-pills").querySelectorAll(".pill-btn").forEach((b) => {
      b.addEventListener("click", () => {
        haptic("light");
        state.userFilter = b.dataset.uf;
        renderUserFilterPills(bot);
        renderOverviewUsers();
      });
    });
  }

  async function loadBotUsers(bot) {
    $("overview-users-list").innerHTML = `<div class="skel skel-card"></div><div class="skel skel-card"></div>`;
    const q = encodeURIComponent(state.overviewUserQuery);
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/users?q=${q}&limit=30`);
      state.overviewUsers = res.users || [];
      renderOverviewUsers();
    } catch (err) {
      $("overview-users-list").innerHTML = `<div class="surface-card empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  function renderOverviewUsers() {
    const bot = state.currentBot;
    let users = state.overviewUsers || [];
    const list = $("overview-users-list");

    if (state.userFilter === "banned") {
      users = users.filter((u) => u.is_banned || u.is_blocked);
    } else if (state.userFilter === "vip") {
      users = users.filter((u) => u.is_vip);
    } else if (state.userFilter === "instagram" || state.userFilter === "telegram") {
      users = users.filter((u) => u.last_choice === state.userFilter);
    }

    if (!users.length) {
      list.innerHTML = `<div class="surface-card empty-state">Foydalanuvchi topilmadi.</div>`;
      return;
    }

    if (bot.kind === "xon_mafia") {
      list.innerHTML = users
        .map(
          (u) => `
          <div class="item-row">
            <div class="item-row-top">
              <div class="user-row-ident">
                <div class="user-avatar ${u.is_banned ? "is-ban" : ""}">${escapeHtml(initials(u.full_name || u.username))}</div>
                <div style="min-width:0">
                  <div class="item-title truncate">${escapeHtml(u.full_name)} ${u.username ? `<span class="muted">@${escapeHtml(u.username)}</span>` : ""}</div>
                  <div class="item-sub">ID ${u.user_id} · Coin ${fmtNum(u.xon_coin)} · Olmos ${fmtNum(u.olmos)} · ${u.games_played} o'yin (${u.wins}W)${u.active_hero_id ? ` · ${escapeHtml(u.active_hero_id)}` : ""}</div>
                </div>
              </div>
              ${u.is_banned ? `<span class="pill-tag red">BAN</span>` : ""}
            </div>
            <div class="row-actions">
              <button class="btn btn-ghost btn-sm xm-bal-btn" data-uid="${u.user_id}" data-name="${escapeHtml(u.full_name)}" data-coin="${u.xon_coin}" data-olmos="${u.olmos}">Coin / Olmos</button>
              <button class="btn btn-ghost btn-sm xm-hero-btn" data-uid="${u.user_id}" data-name="${escapeHtml(u.full_name)}" data-hero="${escapeHtml(u.active_hero_id || "")}">Geroy</button>
              <button class="btn btn-ghost btn-sm hold-btn xm-reset-btn" data-uid="${u.user_id}" data-hold-ms="800"><span class="hold-fill"></span><span class="hold-label">Reset</span></button>
              <button class="btn ${u.is_banned ? "btn-success" : "btn-danger"} btn-sm hold-btn xm-ban-btn" data-uid="${u.user_id}" data-ban="${u.is_banned ? "0" : "1"}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">${u.is_banned ? "Unban" : "Ushlab — Ban"}</span></button>
            </div>
          </div>`
        )
        .join("");

      list.querySelectorAll(".xm-bal-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = Number(btn.dataset.uid);
          openModal(
            btn.dataset.name,
            `<div class="form-field"><label class="field-label">Rejim</label><select id="xm-mode" class="input"><option value="delta">Qo'shish / Ayirish (+ / -)</option><option value="set">Aniq qiymat</option></select></div>
             <div class="form-field"><label class="field-label">Xon Coin (hozir: ${fmtNum(btn.dataset.coin)})</label><input id="xm-coin-delta" type="number" class="input" value="0" /></div>
             <div class="form-field"><label class="field-label">Olmos (hozir: ${fmtNum(btn.dataset.olmos)})</label><input id="xm-olmos-delta" type="number" class="input" value="0" /></div>`,
            `<button id="xm-bal-save" class="btn btn-primary">Saqlash</button>`
          );
          $("xm-bal-save").addEventListener("click", () => {
            runCraftButton($("xm-bal-save"), async () => {
              await runBotAction("adjust_balance", { user_id: uid, mode: $("xm-mode").value, coin_delta: Number($("xm-coin-delta").value || 0), olmos_delta: Number($("xm-olmos-delta").value || 0) });
              closeModal();
            }).catch((e) => showToast(e.message));
          });
        });
      });

      list.querySelectorAll(".xm-hero-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = Number(btn.dataset.uid);
          openModal(
            `Geroy: ${btn.dataset.name}`,
            `<div class="form-field"><label class="field-label">Hero ID</label><input id="xm-hero-id" class="input" value="${escapeHtml(btn.dataset.hero)}" placeholder="buyuk_xon" /></div>`,
            `<button id="xm-hero-save" class="btn btn-primary">Berish</button>`
          );
          $("xm-hero-save").addEventListener("click", () => {
            runCraftButton($("xm-hero-save"), async () => { await runBotAction("give_hero", { user_id: uid, hero_id: $("xm-hero-id").value }); closeModal(); }).catch((e) => showToast(e.message));
          });
        });
      });

      list.querySelectorAll(".xm-reset-btn").forEach((b) => bindHoldButton(b, () => runBotAction("reset_user_stats", { user_id: Number(b.dataset.uid) })));
      list.querySelectorAll(".xm-ban-btn").forEach((b) => bindHoldButton(b, () => runBotAction("toggle_ban", { user_id: Number(b.dataset.uid), banned: b.dataset.ban === "1" })));
    } else if (bot.kind === "giftolishbot") {
      list.innerHTML = users
        .map(
          (u) => `
          <div class="item-row">
            <div class="item-row-top">
              <div class="user-row-ident">
                <div class="user-avatar ${u.is_blocked ? "is-ban" : u.is_vip ? "is-vip" : ""}">${escapeHtml(initials(u.username || String(u.tg_id)))}</div>
                <div style="min-width:0">
                  <div class="item-title truncate">${u.username ? `@${escapeHtml(u.username)}` : `User #${u.tg_id}`}</div>
                  <div class="item-sub">ID ${u.tg_id} · ${fmtNum(u.balance)} so'm · Ref ${u.ref_count} · Chegirma ${u.active_discount}%</div>
                </div>
              </div>
              <div class="row-actions">
                ${u.is_vip ? `<span class="pill-tag green">VIP</span>` : ""}
                ${u.is_blocked ? `<span class="pill-tag red">BLOCK</span>` : ""}
              </div>
            </div>
            <div class="row-actions">
              <button class="btn btn-ghost btn-sm gb-bal-btn" data-uid="${u.tg_id}" data-disc="${u.active_discount}">Balans / Chegirma</button>
              <button class="btn btn-ghost btn-sm gb-vip-btn" data-uid="${u.tg_id}" data-vip="${u.is_vip ? "0" : "1"}">${u.is_vip ? "VIP o'chirish" : "VIP berish"}</button>
              <button class="btn ${u.is_blocked ? "btn-success" : "btn-danger"} btn-sm hold-btn gb-blk-btn" data-uid="${u.tg_id}" data-blk="${u.is_blocked ? "0" : "1"}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">${u.is_blocked ? "Ochish" : "Ushlab — Blok"}</span></button>
            </div>
          </div>`
        )
        .join("");

      list.querySelectorAll(".gb-bal-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = Number(btn.dataset.uid);
          openModal(
            `User #${uid}`,
            `<div class="form-field"><label class="field-label">Balans o'zgarishi (+ / - so'm)</label><input id="gb-bal-delta" type="number" class="input" value="0" /></div>
             <div class="form-field"><label class="field-label">Faol chegirma (0-90%)</label><input id="gb-disc" type="number" class="input" value="${escapeHtml(btn.dataset.disc)}" /></div>`,
            `<button id="gb-bal-save" class="btn btn-primary">Saqlash</button>`
          );
          $("gb-bal-save").addEventListener("click", () => {
            runCraftButton($("gb-bal-save"), async () => {
              await runBotAction("adjust_balance", { tg_id: uid, delta: Number($("gb-bal-delta").value || 0), active_discount: $("gb-disc").value });
              closeModal();
            }).catch((e) => showToast(e.message));
          });
        });
      });

      list.querySelectorAll(".gb-vip-btn").forEach((b) => {
        b.addEventListener("click", () => runCraftButton(b, () => runBotAction("toggle_vip", { tg_id: Number(b.dataset.uid), is_vip: b.dataset.vip === "1" }), "OK").catch((e) => showToast(e.message)));
      });
      list.querySelectorAll(".gb-blk-btn").forEach((b) => bindHoldButton(b, () => runBotAction("toggle_block", { tg_id: Number(b.dataset.uid), blocked: b.dataset.blk === "1" })));
    } else if (bot.kind === "duelbot") {
      list.innerHTML = users
        .map(
          (u) => `
          <div class="item-row">
            <div class="item-row-top">
              <div class="user-row-ident">
                <div class="user-avatar ${u.is_banned ? "is-ban" : ""}">${escapeHtml(initials(u.name || u.username))}</div>
                <div style="min-width:0">
                  <div class="item-title truncate">${escapeHtml(u.name)} ${u.username ? `<span class="muted">@${escapeHtml(u.username)}</span>` : ""}</div>
                  <div class="item-sub">ID ${u.user_id} · Coin ${fmtNum(u.coins)} · Avg ${u.avg_score} · Pts ${fmtNum(u.season_points)} · Shield ${u.streak_shields}</div>
                </div>
              </div>
              ${u.is_banned ? `<span class="pill-tag red">BAN</span>` : ""}
            </div>
            <div class="row-actions">
              <button class="btn btn-ghost btn-sm db-pts-btn" data-uid="${u.user_id}" data-name="${escapeHtml(u.name)}" data-title="${escapeHtml(u.custom_title || "")}">Coin / Pts / Unvon</button>
              <button class="btn btn-ghost btn-sm db-gift-btn" data-uid="${u.user_id}" data-name="${escapeHtml(u.name)}">VIP / Boost</button>
              <button class="btn ${u.is_banned ? "btn-success" : "btn-danger"} btn-sm hold-btn db-ban-btn" data-uid="${u.user_id}" data-ban="${u.is_banned ? "0" : "1"}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">${u.is_banned ? "Unban" : "Ushlab — Ban"}</span></button>
            </div>
          </div>`
        )
        .join("");

      list.querySelectorAll(".db-pts-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = Number(btn.dataset.uid);
          openModal(
            btn.dataset.name,
            `<div class="form-field"><label class="field-label">Coins (+ / -)</label><input id="db-coin-delta" type="number" class="input" value="0" /></div>
             <div class="form-field"><label class="field-label">Season Points (+ / -)</label><input id="db-pts-delta" type="number" step="0.5" class="input" value="0" /></div>
             <div class="form-field"><label class="field-label">Streak Shields (+ / -)</label><input id="db-sh-delta" type="number" class="input" value="0" /></div>
             <div class="form-field"><label class="field-label">Custom Title (unvon)</label><input id="db-title" class="input" value="${escapeHtml(btn.dataset.title)}" placeholder="Masalan: AFSONA" /></div>`,
            `<button id="db-pts-save" class="btn btn-primary">Saqlash</button>`
          );
          $("db-pts-save").addEventListener("click", () => {
            runCraftButton($("db-pts-save"), async () => {
              await runBotAction("adjust_player", {
                user_id: uid,
                coins_delta: Number($("db-coin-delta").value || 0),
                season_points_delta: Number($("db-pts-delta").value || 0),
                shields_delta: Number($("db-sh-delta").value || 0),
                custom_title: $("db-title").value,
              });
              closeModal();
            }).catch((e) => showToast(e.message));
          });
        });
      });

      list.querySelectorAll(".db-gift-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = Number(btn.dataset.uid);
          openModal(
            `Sovg'a: ${btn.dataset.name}`,
            `<div class="form-field"><label class="field-label">Sovg'a turi</label>
               <select id="db-perk-kind" class="input"><option value="vip_boost">VIP Boost</option><option value="mega_boost">Mega Boost</option><option value="gold">Gold Status</option><option value="season_x2">Season 2x</option></select>
             </div>
             <div class="form-field"><label class="field-label">Muddat (kun)</label><input id="db-perk-days" type="number" class="input" value="7" /></div>`,
            `<button id="db-perk-save" class="btn btn-primary">Berish</button>`
          );
          $("db-perk-save").addEventListener("click", () => {
            runCraftButton($("db-perk-save"), async () => {
              await runBotAction("gift_perk", { user_id: uid, perk: $("db-perk-kind").value, days: Number($("db-perk-days").value || 7) });
              closeModal();
            }).catch((e) => showToast(e.message));
          });
        });
      });

      list.querySelectorAll(".db-ban-btn").forEach((b) => bindHoldButton(b, () => runBotAction("toggle_ban", { user_id: Number(b.dataset.uid), banned: b.dataset.ban === "1" })));
    } else {
      list.innerHTML = users
        .map(
          (u) => `
          <div class="item-row">
            <div class="item-row-top">
              <div class="user-row-ident">
                <div class="user-avatar">${escapeHtml(initials(u.full_name || u.username))}</div>
                <div style="min-width:0">
                  <div class="item-title truncate">${escapeHtml(u.full_name || "Noma'lum")} ${u.username ? `<span class="muted">@${escapeHtml(u.username)}</span>` : ""}</div>
                  <div class="item-sub">ID ${u.telegram_id} · ${u.start_count}x /start · ${escapeHtml(formatCellValue(u.last_started_at))}</div>
                </div>
              </div>
              <div class="row-actions">
                ${u.last_choice ? `<span class="pill-tag green">${escapeHtml(u.last_choice)}</span>` : ""}
                <button class="btn btn-danger btn-xs hold-btn bg-del-user" data-uid="${u.telegram_id}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">Del</span></button>
              </div>
            </div>
          </div>`
        )
        .join("");

      list.querySelectorAll(".bg-del-user").forEach((b) => bindHoldButton(b, () => runBotAction("delete_user", { telegram_id: Number(b.dataset.uid) })));
    }
  }

  function openCreateXmPromoModal() {
    openModal(
      "Yangi Xon Mafia Promokod",
      `<div class="form-field"><label class="field-label">Kod nomi</label><input id="xp-code" class="input" placeholder="XON2026" /></div>
       <div class="form-field"><label class="field-label">Xon Coin</label><input id="xp-coin" type="number" class="input" value="500" /></div>
       <div class="form-field"><label class="field-label">Olmos</label><input id="xp-olmos" type="number" class="input" value="5" /></div>
       <div class="form-field"><label class="field-label">Maksimal ishlatish</label><input id="xp-max" type="number" class="input" value="50" /></div>`,
      `<button id="xp-save" class="btn btn-primary">Yaratish</button>`
    );
    $("xp-save").addEventListener("click", () => {
      runCraftButton($("xp-save"), async () => {
        await runBotAction("create_promo", { code: $("xp-code").value, coin: Number($("xp-coin").value || 0), olmos: Number($("xp-olmos").value || 0), max_uses: Number($("xp-max").value || 1) });
        closeModal();
      }).catch((e) => showToast(e.message));
    });
  }

  function openCreateGiftPromoModal() {
    openModal(
      "Yangi GiftilOlishBot Promokod",
      `<div class="form-field"><label class="field-label">Kod nomi</label><input id="gp-code" class="input" placeholder="GIFT5000" /></div>
       <div class="form-field"><label class="field-label">Turi</label><select id="gp-kind" class="input"><option value="money">money (so'm)</option><option value="discount">discount (%)</option></select></div>
       <div class="form-field"><label class="field-label">Qiymati</label><input id="gp-val" type="number" class="input" value="5000" /></div>
       <div class="form-field"><label class="field-label">Maksimal ishlatish (0 = cheksiz)</label><input id="gp-max" type="number" class="input" value="50" /></div>`,
      `<button id="gp-save" class="btn btn-primary">Yaratish</button>`
    );
    $("gp-save").addEventListener("click", () => {
      runCraftButton($("gp-save"), async () => {
        await runBotAction("create_promo", { code: $("gp-code").value, kind: $("gp-kind").value, value: Number($("gp-val").value || 0), max_uses: Number($("gp-max").value || 0) });
        closeModal();
      }).catch((e) => showToast(e.message));
    });
  }

  // ------------------------------------------------------------------
  // Broadcast Studio
  // ------------------------------------------------------------------

  async function handleBroadcast(dryRun) {
    const bot = state.currentBot;
    if (!bot) return;
    const text = $("broadcast-text-input").value.trim();
    if (!dryRun && !text) return showToast("Avval xabar matnini yozing");

    const btn = dryRun ? $("broadcast-check-btn") : $("broadcast-send-btn");
    btn.disabled = true;
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/broadcast`, {
        method: "POST",
        body: { dry_run: dryRun, text },
      });
      if (dryRun) {
        $("broadcast-count-badge").textContent = `${fmtNum(res.recipients)} ta user`;
        showToast(`Auditoriya: ${fmtNum(res.recipients)} ta`);
      } else {
        haptic("success");
        showToast(`Yuborildi: ${res.sent}/${res.total} (xato: ${res.failed})`);
        $("broadcast-text-input").value = "";
        $("broadcast-preview-box").classList.add("hidden");
      }
    } catch (err) {
      haptic("error");
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  }

  // ------------------------------------------------------------------
  // DB Tables Studio (Full Neon CRUD)
  // ------------------------------------------------------------------

  async function loadBotTables(bot) {
    $("tables-pills").innerHTML = `<span class="muted small">Jadvallar yuklanmoqda…</span>`;
    $("db-table-wrap").innerHTML = `<div class="empty-state">Yuklanmoqda…</div>`;
    $("db-pagination").classList.add("hidden");

    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/tables`);
      state.tables = res.tables || [];
      if (!state.tables.length) {
        $("tables-pills").innerHTML = "";
        $("db-table-wrap").innerHTML = `<div class="empty-state">Jadvallar topilmadi.</div>`;
        return;
      }
      renderTablePills();
      selectDbTable(state.tables[0].name);
    } catch (err) {
      $("tables-pills").innerHTML = "";
      $("db-table-wrap").innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  function renderTablePills() {
    $("tables-pills").innerHTML = state.tables
      .map(
        (t) => `
        <button class="pill-btn ${t.name === state.currentTable ? "active" : ""}" data-table="${escapeHtml(t.name)}">
          <span>${escapeHtml(t.name)}</span>
          <span class="pill-tag">${fmtNum(t.row_count)}</span>
        </button>`
      )
      .join("");
    $("tables-pills").querySelectorAll(".pill-btn").forEach((btn) => {
      btn.addEventListener("click", () => { haptic("light"); selectDbTable(btn.dataset.table); });
    });
  }

  async function selectDbTable(tableName) {
    state.currentTable = tableName;
    state.dbOffset = 0;
    state.dbSortBy = "";
    state.dbSortDir = "desc";
    $("db-search-input").value = "";
    state.dbSearch = "";
    renderTablePills();
    await loadDbRows();
  }

  async function loadDbRows() {
    const bot = state.currentBot;
    if (!bot || !state.currentTable) return;

    $("db-table-wrap").innerHTML = `<div class="empty-state">Yuklanmoqda…</div>`;
    const params = new URLSearchParams({
      limit: String(state.dbLimit),
      offset: String(state.dbOffset),
      search: state.dbSearch,
      sort_by: state.dbSortBy,
      sort_dir: state.dbSortDir,
    });

    try {
      const data = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/tables/${encodeURIComponent(state.currentTable)}/rows?${params}`);
      state.tableData = data;
      renderDbTable(data);
    } catch (err) {
      $("db-table-wrap").innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  function renderDbTable(data) {
    const { columns, rows, total, limit, offset, sort_by, sort_dir, primary_key } = data;
    const from = total === 0 ? 0 : offset + 1;
    const to = Math.min(offset + rows.length, total);

    $("db-meta-bar").innerHTML = `
      <span>Jami <b>${fmtNum(total)}</b> (${from}–${to})</span>
      <span>${primary_key ? `PK: <code>${escapeHtml(primary_key)}</code>` : "Faqat o'qish"}</span>
    `;

    if (!rows.length) {
      $("db-table-wrap").innerHTML = `<div class="empty-state">Ma'lumot topilmadi.</div>`;
      $("db-pagination").classList.add("hidden");
      return;
    }

    const thead = columns.map((c) => `<th data-col="${escapeHtml(c.name)}">${escapeHtml(c.name)}${c.name === sort_by ? (sort_dir === "asc" ? " ▲" : " ▼") : ""}</th>`).join("");
    const tbody = rows.map((r, idx) => `<tr data-row-idx="${idx}">${columns.map((c) => `<td title="${escapeHtml(r[c.name])}">${escapeHtml(formatCellValue(r[c.name]))}</td>`).join("")}</tr>`).join("");

    $("db-table-wrap").innerHTML = `<table class="data-table"><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table>`;

    $("db-table-wrap").querySelectorAll("th[data-col]").forEach((th) => {
      th.addEventListener("click", () => {
        const col = th.dataset.col;
        state.dbSortDir = state.dbSortBy === col && state.dbSortDir === "desc" ? "asc" : "desc";
        state.dbSortBy = col;
        state.dbOffset = 0;
        loadDbRows();
      });
    });

    $("db-table-wrap").querySelectorAll("tbody tr").forEach((tr) => {
      tr.addEventListener("click", () => { haptic("light"); openDbRowModal(rows[Number(tr.dataset.rowIdx)], false); });
    });

    const totalPages = Math.max(1, Math.ceil(total / limit));
    const currentPage = Math.floor(offset / limit) + 1;
    $("db-page-info").textContent = `${currentPage} / ${totalPages}`;
    $("db-prev-btn").disabled = offset <= 0;
    $("db-next-btn").disabled = offset + limit >= total;
    $("db-pagination").classList.toggle("hidden", total <= limit);
  }

  function openDbRowModal(row, isCreate) {
    const data = state.tableData;
    const bot = state.currentBot;
    if (!data || !bot) return;

    const pkCol = data.primary_key;
    const pkVal = row ? row[pkCol] : null;
    const title = isCreate ? `Yangi qator: ${data.table}` : `${data.table} ${pkCol ? `#${pkVal}` : ""}`;

    const fieldsHtml = data.columns
      .map((col) => {
        const val = row ? row[col.name] : "";
        const isPk = col.is_primary_key;
        const readOnly = (!isCreate && isPk) || (!isCreate && !pkCol);
        const strVal = val === null || val === undefined ? "" : typeof val === "object" ? JSON.stringify(val) : String(val);
        return `
          <div class="form-field">
            <label class="field-label">${escapeHtml(col.name)} <span class="muted">(${escapeHtml(col.data_type)})</span></label>
            <input class="input modal-col-input" data-col="${escapeHtml(col.name)}" value="${escapeHtml(strVal)}" placeholder="${col.has_default ? "avtomatik" : escapeHtml(col.data_type)}" ${readOnly ? "readonly" : ""} />
          </div>`;
      })
      .join("");

    const footer = [
      !isCreate && pkCol ? `<button id="modal-delete-btn" class="btn btn-danger hold-btn" data-hold-ms="800"><span class="hold-fill"></span><span class="hold-label">Ushlab — O'chirish</span></button>` : "",
      isCreate || pkCol ? `<button id="modal-save-btn" class="btn btn-primary">${isCreate ? "Qo'shish" : "Saqlash"}</button>` : "",
    ].join("");

    openModal(title, fieldsHtml, footer);

    if ($("modal-save-btn")) {
      $("modal-save-btn").addEventListener("click", () => {
        const payload = {};
        document.querySelectorAll(".modal-col-input").forEach((input) => {
          if (input.readOnly) return;
          const v = input.value;
          if (isCreate && v === "") return;
          payload[input.dataset.col] = v === "" ? null : v;
        });
        runCraftButton($("modal-save-btn"), async () => {
          if (isCreate) {
            await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/tables/${encodeURIComponent(data.table)}/rows`, { method: "POST", body: payload });
          } else {
            await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/tables/${encodeURIComponent(data.table)}/rows/${encodeURIComponent(pkVal)}`, { method: "PATCH", body: payload });
          }
          closeModal();
          await loadDbRows();
        }).catch((e) => showToast(e.message));
      });
    }

    if ($("modal-delete-btn")) {
      bindHoldButton($("modal-delete-btn"), async () => {
        try {
          await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/tables/${encodeURIComponent(data.table)}/rows/${encodeURIComponent(pkVal)}`, { method: "DELETE" });
          showToast("Qator o'chirildi");
          closeModal();
          await loadDbRows();
        } catch (err) {
          showToast(err.message);
        }
      });
    }
  }

  function exportCurrentTableCsv() {
    const data = state.tableData;
    if (!data?.rows?.length) return showToast("Eksport uchun ma'lumot yo'q");
    const cols = data.columns.map((c) => c.name);
    const esc = (v) => `"${String(v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : v).replace(/"/g, '""')}"`;
    const csv = [cols.map(esc).join(","), ...data.rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${data.table}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`${data.table}.csv yuklab olindi`);
  }

  // Optional API / Embed / Setup
  function renderApiTab(bot) {
    const endpoints = bot.endpoints || [];
    $("api-endpoints-list").innerHTML = endpoints.map((ep, i) => `<button class="pill-btn" data-i="${i}">${escapeHtml(ep.method)} ${escapeHtml(ep.label)}</button>`).join("");
    $("api-endpoints-list").querySelectorAll(".pill-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const ep = endpoints[Number(b.dataset.i)];
        $("api-method-select").value = ep.method || "GET";
        $("api-path-input").value = ep.path || "/";
        updateApiBodyVisibility();
        if ((ep.method || "GET") === "GET") sendApiProxyRequest();
      });
    });
    updateApiBodyVisibility();
  }

  function updateApiBodyVisibility() {
    $("api-body-wrap").classList.toggle("hidden", !["POST", "PUT", "PATCH", "DELETE"].includes($("api-method-select").value));
  }

  async function sendApiProxyRequest() {
    const bot = state.currentBot;
    if (!bot) return;
    const method = $("api-method-select").value;
    const path = $("api-path-input").value.trim() || "/";
    let body = undefined;
    if (["POST", "PUT", "PATCH", "DELETE"].includes(method) && $("api-body-input").value.trim()) {
      try { body = JSON.parse($("api-body-input").value); } catch (_) { return showToast("JSON formati noto'g'ri"); }
    }
    try {
      state.apiLastResponse = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/proxy`, { method: "POST", body: { method, path, body } });
    } catch (err) {
      state.apiLastResponse = err.data || { ok: false, status: err.status || 500, error: err.message };
    }
    renderApiResult();
  }

  function renderApiResult() {
    const res = state.apiLastResponse;
    if (!res) return;
    $("api-result-card").classList.remove("hidden");
    $("api-status-badge").textContent = `HTTP ${res.status || "?"}`;
    $("api-status-badge").className = `pill-tag ${res.ok ? "green" : "red"}`;
    $("api-latency-badge").textContent = res.latency_ms != null ? `${res.latency_ms} ms` : "";
    $("api-view-table-btn").classList.toggle("active-chip", state.apiViewMode === "table");
    $("api-view-json-btn").classList.toggle("active-chip", state.apiViewMode === "json");
    const pretty = typeof res.data === "string" ? res.data : JSON.stringify(res.data ?? res.error, null, 2);
    $("api-result-body").innerHTML = `<pre class="json-view">${escapeHtml(pretty)}</pre>`;
  }

  function renderEmbedTab(bot) {
    $("embed-url-label").textContent = bot.admin_url || "";
    if ($("embed-iframe").src !== bot.admin_url) $("embed-iframe").src = bot.admin_url;
  }

  function renderSetupGuide(bot) {
    const p = bot.env_prefix;
    $("setup-guide-content").innerHTML = `
      <div class="card-title">${escapeHtml(bot.name)} — Northflank ulash</div>
      <p class="muted small" style="margin:6px 0 0">Northflank Environment Variables bo'limiga quyidagilarni kiriting:</p>
      <ul class="env-list">
        <li><code>${escapeHtml(p)}DATABASE_URL</code><span>${bot.has_db ? "Ulangan" : "Neon DB linki"}</span></li>
        <li><code>${escapeHtml(p)}TOKEN</code><span>${bot.has_broadcast ? "Ulangan" : "Broadcast (ixtiyoriy)"}</span></li>
        <li><code>${escapeHtml(p)}HEALTH_URL</code><span>${bot.has_health_url ? "Faol" : "Ixtiyoriy"}</span></li>
      </ul>`;
  }

  // Staged Focus Modal
  function openModal(title, bodyHtml, footerHtml) {
    $("modal-title").textContent = title;
    $("modal-body").innerHTML = bodyHtml;
    $("modal-footer").innerHTML = footerHtml || "";
    $("modal-footer").classList.toggle("hidden", !footerHtml);
    $("modal-backdrop").classList.remove("hidden");
    document.body.classList.add("modal-open");
  }

  function closeModal() {
    $("modal-backdrop").classList.add("hidden");
    document.body.classList.remove("modal-open");
  }

  function openGlobalConfigHelp() {
    const connected = state.bots.filter((b) => b.is_configured).length;
    const rows = state.bots
      .map(
        (b) => `
      <li>
        <span><b>${escapeHtml(b.name)}</b> <span class="muted">(${escapeHtml(b.env_prefix)}*)</span></span>
        <span class="pill-tag ${b.is_configured ? "green" : ""}">${b.is_configured ? "Ulangan" : "Sozlanmagan"}</span>
      </li>`
      )
      .join("");
    openModal(
      `Botlar holati (${connected}/${state.bots.length})`,
      `<p class="muted small" style="margin:0">Northflank Environment Variables orqali ulangan botlar:</p><ul class="env-list">${rows}</ul>`,
      ""
    );
  }

  // ------------------------------------------------------------------
  // Global Event Bindings
  // ------------------------------------------------------------------

  $("retry-btn").addEventListener("click", bootstrap);
  $("nav-back-btn").addEventListener("click", () => { haptic("light"); navigateBack(); });
  $("module-back-btn").addEventListener("click", () => { haptic("light"); state.currentModule = null; renderManageView(); });
  $("health-refresh-btn").addEventListener("click", () => {
    haptic("light");
    if (!state.currentBot && state.hubTab === "server") {
      loadServerMonitoring(true);
    } else {
      refreshHealth(true);
    }
  });
  $("config-help-btn").addEventListener("click", () => { haptic("light"); openGlobalConfigHelp(); });

  $("hub-dock").querySelectorAll(".dock-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      haptic("light");
      renderHub(btn.dataset.hubTab);
    });
  });

  $("monitor-auto-toggle").addEventListener("change", (e) => {
    state.monitorAuto = e.target.checked;
    haptic("light");
    startMonitorAutoRefresh();
  });

  $("hub-filter-bar").querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      haptic("light");
      state.hubFilter = btn.dataset.filter;
      $("hub-filter-bar").querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      positionSegmentIndicator("hub-filter-bar", "hub-filter-indicator");
      renderBotCards();
    });
  });

  if (tg?.BackButton) {
    tg.BackButton.onClick(navigateBack);
  }

  // User search
  let ovSearchTimer = null;
  $("overview-user-search").addEventListener("input", (e) => {
    const val = e.target.value;
    $("overview-user-clear").classList.toggle("hidden", !val);
    clearTimeout(ovSearchTimer);
    ovSearchTimer = setTimeout(() => {
      state.overviewUserQuery = val;
      if (state.currentBot) loadBotUsers(state.currentBot);
    }, 260);
  });
  $("overview-user-clear").addEventListener("click", () => {
    $("overview-user-search").value = "";
    $("overview-user-clear").classList.add("hidden");
    state.overviewUserQuery = "";
    if (state.currentBot) loadBotUsers(state.currentBot);
  });

  // Broadcast live preview & Hold-to-Send
  $("broadcast-text-input").addEventListener("input", (e) => {
    const val = e.target.value;
    const box = $("broadcast-preview-box");
    if (!val.trim()) {
      box.classList.add("hidden");
    } else {
      box.classList.remove("hidden");
      $("broadcast-preview-body").innerHTML = renderSafeTelegramPreview(val);
    }
  });
  $("broadcast-check-btn").addEventListener("click", () => handleBroadcast(true));
  bindHoldButton($("broadcast-send-btn"), () => handleBroadcast(false));

  // DB controls
  let dbSearchTimer = null;
  $("db-search-input").addEventListener("input", (e) => {
    clearTimeout(dbSearchTimer);
    dbSearchTimer = setTimeout(() => {
      state.dbSearch = e.target.value;
      state.dbOffset = 0;
      loadDbRows();
    }, 260);
  });
  $("db-prev-btn").addEventListener("click", () => { state.dbOffset = Math.max(0, state.dbOffset - state.dbLimit); loadDbRows(); });
  $("db-next-btn").addEventListener("click", () => { state.dbOffset += state.dbLimit; loadDbRows(); });
  $("db-add-btn").addEventListener("click", () => openDbRowModal(null, true));
  $("db-export-btn").addEventListener("click", exportCurrentTableCsv);

  // API & Embed
  $("api-method-select").addEventListener("change", updateApiBodyVisibility);
  $("api-send-btn").addEventListener("click", sendApiProxyRequest);
  $("api-view-table-btn").addEventListener("click", () => { state.apiViewMode = "table"; renderApiResult(); });
  $("api-view-json-btn").addEventListener("click", () => { state.apiViewMode = "json"; renderApiResult(); });
  $("embed-reload-btn").addEventListener("click", () => { if (state.currentBot?.admin_url) $("embed-iframe").src = state.currentBot.admin_url; });
  $("embed-open-btn").addEventListener("click", () => {
    const u = state.currentBot?.admin_url;
    if (!u) return;
    if (tg?.openLink) tg.openLink(u); else window.open(u, "_blank", "noopener,noreferrer");
  });

  $("modal-close-btn").addEventListener("click", closeModal);
  $("modal-backdrop").addEventListener("click", (e) => { if (e.target === $("modal-backdrop")) closeModal(); });
  window.addEventListener("resize", () => positionSegmentIndicator("hub-filter-bar", "hub-filter-indicator"));

  bootstrap();
})();
