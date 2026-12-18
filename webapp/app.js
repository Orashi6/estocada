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
    hubFilter: "all",
    currentBot: null,
    currentTab: null,
    // Bot data
    overviewData: null,
    overviewUsers: [],
    overviewUserQuery: "",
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

  // Clean custom geometric SVG brand emblems (Zero AI emoji slop!)
  const BOT_SVGS = {
    xon_mafia: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 18h20"/><path d="M5 18l2-10 5 4 5-4 2 10"/><circle cx="12" cy="5" r="1.5"/></svg>`,
    giftolishbot: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5" rx="1"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>`,
    duelbot: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" y1="19" x2="19" y2="13"/><line x1="16" y1="16" x2="20" y2="20"/><polyline points="9.5 17.5 21 6 21 3 18 3 6.5 14.5"/><line x1="11" y1="19" x2="5" y2="13"/><line x1="8" y1="16" x2="4" y2="20"/></svg>`,
    block_guide: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>`,
    generic: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="18" x2="12" y2="21"/></svg>`,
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

  // Gliding Segmented Indicator (Video 3 #4)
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

  // Pulse-to-Confirm + Button-to-Progress Helper (Video 1 #1 & Video 3 #6)
  async function runCraftButton(btn, asyncFn, doneLabel = "Saqlandi") {
    if (!btn) return asyncFn();
    const originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span>Saqlanmoqda…</span>`;
    try {
      const result = await asyncFn();
      btn.classList.add("is-confirmed");
      btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg><span>${escapeHtml(doneLabel)}</span>`;
      haptic("success");
      await new Promise((r) => setTimeout(r, 650));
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

  // Hold-to-Confirm Binder (Video 3 #2) — drains cleanly if released early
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
    if (tg && tg.initData) {
      headers["X-Telegram-Init-Data"] = tg.initData;
    }
    if (devToken) {
      headers["X-Dev-Admin-Token"] = devToken;
    }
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

  // ------------------------------------------------------------------
  // Bootstrap & Hub
  // ------------------------------------------------------------------

  async function bootstrap() {
    $("loading-screen").classList.remove("hidden");
    $("error-screen").classList.add("hidden");
    $("main-shell").classList.add("hidden");

    try {
      const [meRes, botsRes] = await Promise.all([
        apiFetch("/api/me"),
        apiFetch("/api/bots"),
      ]);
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
      if (state.currentBot) renderBotBanner();

      if (animateBtn) {
        refreshBtn.classList.remove("is-loading");
        refreshBtn.classList.add("is-done");
        haptic("success");
        setTimeout(() => refreshBtn.classList.remove("is-done"), 1100);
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

  function renderHub() {
    state.currentBot = null;
    $("hub-view").classList.remove("hidden");
    $("bot-view").classList.add("hidden");
    $("nav-back-btn").classList.add("hidden");
    $("topbar-title").textContent = "Admin Hub";
    $("topbar-subtitle").textContent = `${state.bots.length} ta bot yagona boshqaruvda`;
    if (tg?.BackButton) tg.BackButton.hide();

    const adminName = state.admin?.username
      ? `@${state.admin.username}`
      : state.admin?.first_name || "Admin";
    $("admin-badge").textContent = adminName;

    updateHubSummaryStats();
    renderBotCards();
    requestAnimationFrame(() => positionSegmentIndicator("hub-filter-bar", "hub-filter-indicator"));
  }

  function statusBadgeHtml(botId, isConfigured) {
    const h = state.health[botId];
    if (!isConfigured) {
      return `<span class="status-pill status-unconfigured"><span class="status-dot"></span>Sozlanmagan</span>`;
    }
    if (!h || h.status === "checking") {
      return `<span class="status-pill status-checking"><span class="status-dot"></span>Tekshiruv</span>`;
    }
    if (h.status === "online") {
      const ms = h.latency_ms != null ? ` · ${h.latency_ms}ms` : "";
      return `<span class="status-pill status-online"><span class="status-dot"></span>Online${ms}</span>`;
    }
    return `<span class="status-pill status-offline"><span class="status-dot"></span>Offline</span>`;
  }

  function renderBotCards() {
    const grid = $("bots-grid");
    const visibleBots =
      state.hubFilter === "connected"
        ? state.bots.filter((b) => b.is_configured)
        : state.bots;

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

        const alertHtml = metrics.alert_label
          ? `<span class="alert-chip">${escapeHtml(metrics.alert_label)}</span>`
          : "";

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
  // Bot Workspace
  // ------------------------------------------------------------------

  function openBotWorkspace(bot) {
    state.currentBot = bot;
    state.overviewData = null;
    state.overviewUsers = [];
    state.overviewUserQuery = "";
    state.tables = [];
    state.currentTable = null;
    state.tableData = null;
    state.dbSearch = "";
    state.dbOffset = 0;
    state.dbSortBy = "";
    state.apiLastResponse = null;

    $("hub-view").classList.add("hidden");
    $("bot-view").classList.remove("hidden");
    $("nav-back-btn").classList.remove("hidden");
    $("topbar-title").textContent = bot.name;
    $("topbar-subtitle").textContent = bot.description || "Boshqaruv paneli";

    if (tg?.BackButton) tg.BackButton.show();

    renderBotBanner();
    renderBotTabs(bot);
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

  function renderBotTabs(bot) {
    const tabs = [];
    if (bot.has_adapter) {
      tabs.push({ id: "overview", label: "Umumiy" });
      tabs.push({ id: "users", label: bot.kind === "giftolishbot" || bot.kind === "block_guide" ? "Userlar" : "O'yinchilar" });
      if (bot.kind !== "block_guide") {
        tabs.push({ id: "manage", label: "Boshqaruv" });
      }
    }
    if (bot.has_db) tabs.push({ id: "db", label: "Jadvallar" });
    if (bot.has_adapter) tabs.push({ id: "broadcast", label: "Broadcast" });
    if (bot.has_api) tabs.push({ id: "api", label: "API" });
    if (bot.has_admin_url) tabs.push({ id: "embed", label: "Admin Link" });
    if (!bot.is_configured) tabs.push({ id: "setup", label: "Sozlash" });

    const container = $("bot-tabs");
    container.innerHTML =
      `<div class="seg-indicator" id="bot-tabs-indicator"></div>` +
      tabs.map((t) => `<button class="seg-btn" data-tab="${t.id}">${t.label}</button>`).join("");

    container.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        haptic("light");
        switchBotTab(btn.dataset.tab);
      });
    });

    switchBotTab(tabs[0].id);
  }

  function switchBotTab(tabId) {
    state.currentTab = tabId;
    $("bot-tabs")
      .querySelectorAll(".seg-btn")
      .forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tabId));
    requestAnimationFrame(() => positionSegmentIndicator("bot-tabs", "bot-tabs-indicator"));

    ["overview", "users", "manage", "db", "broadcast", "api", "embed", "setup"].forEach((id) => {
      $(`tab-${id}`).classList.toggle("hidden", id !== tabId);
    });

    const bot = state.currentBot;
    if (!bot) return;

    if (tabId === "overview") {
      loadBotOverview(bot);
    } else if (tabId === "users") {
      if (!state.overviewUsers.length) loadBotUsers(bot);
      else renderOverviewUsers();
    } else if (tabId === "manage") {
      if (!state.overviewData) loadBotOverview(bot);
      else renderManageTab();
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

  // ------------------------------------------------------------------
  // Overview, Manage & User Controls
  // ------------------------------------------------------------------

  async function loadBotOverview(bot) {
    $("overview-kpis").innerHTML = `
      <div class="skel skel-stat"></div>
      <div class="skel skel-stat"></div>
      <div class="skel skel-stat"></div>
      <div class="skel skel-stat"></div>
    `;
    $("overview-toggles").innerHTML = "";
    $("overview-queues").innerHTML = "";

    try {
      const ovRes = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/overview`);
      state.overviewData = ovRes;
      renderOverview();
      if (state.currentTab === "manage") renderManageTab();
    } catch (err) {
      $("overview-kpis").innerHTML = `<div class="surface-card" style="grid-column:1/-1">${escapeHtml(err.message)}</div>`;
    }
  }

  async function loadBotUsers(bot) {
    $("overview-users-list").innerHTML = `
      <div class="skel skel-card"></div>
      <div class="skel skel-card"></div>
    `;
    const q = encodeURIComponent(state.overviewUserQuery);
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/users?q=${q}&limit=25`);
      state.overviewUsers = res.users || [];
      renderOverviewUsers();
    } catch (err) {
      $("overview-users-list").innerHTML = `<div class="surface-card empty-state">${escapeHtml(err.message)}</div>`;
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
      if (state.currentTab === "manage") renderManageTab();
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

    // Toggle Squash Controls
    const toggles = ov.toggles || [];
    if (toggles.length) {
      $("overview-toggles").innerHTML = `
        <div class="surface-card">
          <div class="card-title" style="margin-bottom:6px">Tezkor boshqaruv</div>
          ${toggles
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
            .join("")}
        </div>
      `;
      $("overview-toggles").querySelectorAll(".bot-toggle-input").forEach((inp) => {
        inp.addEventListener("change", () => {
          haptic("light");
          runBotAction("toggle_setting", { key: inp.dataset.key, value: inp.checked }, false).catch((e) => {
            inp.checked = !inp.checked;
            showToast(e.message);
          });
        });
      });
    } else {
      $("overview-toggles").innerHTML = "";
    }

    // Queues / Highlights per bot
    const queues = $("overview-queues");
    if (bot.kind === "giftolishbot") {
      const topups = ov.pending_topups || [];
      const orders = ov.pending_orders || [];
      queues.innerHTML = `
        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Kutilayotgan topuplar</div>
            <span class="pill-tag ${topups.length ? "amber" : ""}">${topups.length}</span>
          </div>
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
                      <button class="btn btn-danger btn-sm hold-btn act-reject-topup" data-id="${tp.id}" data-hold-ms="750">
                        <span class="hold-fill"></span><span class="hold-label">Ushlab — Rad etish</span>
                      </button>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Kutilayotgan topup yo'q.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Kutilayotgan buyurtmalar</div>
            <span class="pill-tag ${orders.length ? "amber" : ""}">${orders.length}</span>
          </div>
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
                      <button class="btn btn-danger btn-sm hold-btn act-order-cancel" data-id="${o.id}" data-hold-ms="750">
                        <span class="hold-fill"></span><span class="hold-label">Ushlab — Bekor</span>
                      </button>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Kutilayotgan buyurtma yo'q.</div>`
            }
          </div>
        </div>
      `;

      queues.querySelectorAll(".act-approve-topup").forEach((btn) => {
        btn.addEventListener("click", () => {
          runCraftButton(btn, () => runBotAction("approve_topup", { topup_id: Number(btn.dataset.id) }), "Tasdiqlandi").catch((e) => showToast(e.message));
        });
      });
      queues.querySelectorAll(".act-reject-topup").forEach((btn) => {
        bindHoldButton(btn, () => runBotAction("reject_topup", { topup_id: Number(btn.dataset.id) }).catch((e) => showToast(e.message)));
      });
      queues.querySelectorAll(".act-order-done").forEach((btn) => {
        btn.addEventListener("click", () => {
          runCraftButton(btn, () => runBotAction("update_order_status", { order_id: Number(btn.dataset.id), status: "done" }), "Bajarildi").catch((e) => showToast(e.message));
        });
      });
      queues.querySelectorAll(".act-order-cancel").forEach((btn) => {
        bindHoldButton(btn, () => runBotAction("update_order_status", { order_id: Number(btn.dataset.id), status: "cancelled" }).catch((e) => showToast(e.message)));
      });
    } else if (bot.kind === "block_guide" && ov.choice_split) {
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
              .slice(0, 6)
              .map(
                (p) => `
              <div class="item-row">
                <div class="item-row-top">
                  <div>
                    <div class="item-title">${escapeHtml(p.full_name || "User #" + p.user_id)}</div>
                    <div class="item-sub">${escapeHtml(p.item_key ? p.item_key : `${p.olmos || 0} Olmos`)} · ID: ${p.user_id}</div>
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

  // ------------------------------------------------------------------
  // TAB 3: FULL BOT-SPECIFIC MANAGEMENT CONTROLS
  // ------------------------------------------------------------------

  function renderManageTab() {
    const bot = state.currentBot;
    const ov = state.overviewData;
    const el = $("manage-content");
    if (!bot || !ov) return;

    if (bot.kind === "xon_mafia") {
      const eco = ov.economy_settings || [];
      const promos = ov.promos || [];
      const channels = ov.channels || [];
      const subAdmins = ov.sub_admins || [];
      const clans = ov.clans || [];

      el.innerHTML = `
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
        </div>

        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Promokodlar (${promos.length})</div>
            <button id="xm-add-promo" class="btn btn-primary btn-sm">+ Yaratish</button>
          </div>
          <div class="item-list">
            ${
              promos.length
                ? promos
                    .map(
                      (p) => `
                  <div class="item-row">
                    <div class="item-row-top">
                      <div>
                        <div class="item-title"><code>${escapeHtml(p.code)}</code></div>
                        <div class="item-sub">Coin: ${fmtNum(p.coin)} · Olmos: ${fmtNum(p.olmos)} · ${p.used_count}/${p.max_uses}</div>
                      </div>
                      <button class="btn btn-danger btn-xs hold-btn xm-del-promo" data-code="${escapeHtml(p.code)}" data-hold-ms="700">
                        <span class="hold-fill"></span><span class="hold-label">O'chirish</span>
                      </button>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Promokodlar yo'q.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Majburiy kanallar (${channels.length})</div>
            <button id="xm-add-ch" class="btn btn-primary btn-sm">+ Kanal</button>
          </div>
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
                      <button class="btn btn-danger btn-xs hold-btn xm-del-ch" data-id="${escapeHtml(ch.channel_id)}" data-hold-ms="700">
                        <span class="hold-fill"></span><span class="hold-label">O'chirish</span>
                      </button>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Majburiy kanal ulanmagan.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Sub-adminlar (${subAdmins.length})</div>
            <button id="xm-add-sub" class="btn btn-primary btn-sm">+ Qo'shish</button>
          </div>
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
                      <button class="btn btn-danger btn-xs hold-btn xm-del-sub" data-uid="${sa.user_id}" data-hold-ms="700">
                        <span class="hold-fill"></span><span class="hold-label">O'chirish</span>
                      </button>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Sub-adminlar yo'q.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head"><div class="card-title">Klanlar (${clans.length})</div></div>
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
                      <button class="btn btn-danger btn-xs hold-btn xm-del-clan" data-id="${c.id}" data-hold-ms="800">
                        <span class="hold-fill"></span><span class="hold-label">O'chirish</span>
                      </button>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Klanlar yo'q.</div>`
            }
          </div>
        </div>
      `;

      el.querySelectorAll(".xm-edit-setting").forEach((chip) => {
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

      $("xm-add-promo").addEventListener("click", openCreateXmPromoModal);
      $("xm-add-ch").addEventListener("click", () => {
        openModal(
          "Majburiy kanal qo'shish",
          `<div class="form-field"><label class="field-label">Kanal ID yoki @username</label><input id="ch-id" class="input" placeholder="-1001234567890" /></div>
           <div class="form-field"><label class="field-label">Kanal nomi</label><input id="ch-title" class="input" placeholder="Rasmiy kanal" /></div>
           <div class="form-field"><label class="field-label">Taklif havolasi (https://t.me/...)</label><input id="ch-url" class="input" placeholder="https://t.me/..." /></div>`,
          `<button id="ch-save" class="btn btn-primary">Qo'shish</button>`
        );
        $("ch-save").addEventListener("click", () => {
          runCraftButton($("ch-save"), async () => {
            await runBotAction("add_channel", {
              channel_id: $("ch-id").value,
              title: $("ch-title").value,
              invite_url: $("ch-url").value,
            });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });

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

      el.querySelectorAll(".xm-del-promo").forEach((b) => bindHoldButton(b, () => runBotAction("delete_promo", { code: b.dataset.code })));
      el.querySelectorAll(".xm-del-ch").forEach((b) => bindHoldButton(b, () => runBotAction("delete_channel", { channel_id: b.dataset.id })));
      el.querySelectorAll(".xm-del-sub").forEach((b) => bindHoldButton(b, () => runBotAction("delete_sub_admin", { user_id: Number(b.dataset.uid) })));
      el.querySelectorAll(".xm-del-clan").forEach((b) => bindHoldButton(b, () => runBotAction("delete_clan", { clan_id: Number(b.dataset.id) })));
    } else if (bot.kind === "giftolishbot") {
      const prices = ov.prices || [];
      const cards = ov.cards || [];
      const channels = ov.channels || [];
      const promos = ov.promos || [];
      const badWords = ov.bad_words || [];

      el.innerHTML = `
        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Stars narxlari (${prices.length})</div>
            <button id="gb-add-price" class="btn btn-primary btn-sm">+ Narx</button>
          </div>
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
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">To'lov kartalari (${cards.length})</div>
            <button id="gb-add-card" class="btn btn-primary btn-sm">+ Karta</button>
          </div>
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
                : `<div class="muted small">Kartalar kiritilmagan.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Majburiy kanallar (${channels.length})</div>
            <button id="gb-add-fsub" class="btn btn-primary btn-sm">+ Kanal</button>
          </div>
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
                : `<div class="muted small">Majburiy kanallar yo'q.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Promokodlar (${promos.length})</div>
            <button id="gb-add-promo" class="btn btn-primary btn-sm">+ Promokod</button>
          </div>
          <div class="item-list">
            ${
              promos.length
                ? promos
                    .map(
                      (p) => `
                  <div class="item-row">
                    <div class="item-row-top">
                      <div>
                        <div class="item-title"><code>${escapeHtml(p.code)}</code> · ${escapeHtml(p.kind)}: ${fmtNum(p.value)}</div>
                        <div class="item-sub">${p.used_count}/${p.max_uses || "∞"} · ${p.active ? "Faol" : "Nofaol"}</div>
                      </div>
                      <button class="btn btn-danger btn-xs hold-btn gb-del-promo" data-id="${p.id}" data-hold-ms="700"><span class="hold-fill"></span><span class="hold-label">Del</span></button>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">Promokodlar yo'q.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Taqiqlangan so'zlar (${badWords.length})</div>
            <button id="gb-add-bw" class="btn btn-primary btn-sm">+ So'z</button>
          </div>
          <div class="pills-row">
            ${
              badWords.length
                ? badWords
                    .map(
                      (bw) =>
                        `<button class="pill-btn hold-btn gb-del-bw" data-id="${bw.id}" data-hold-ms="650"><span class="hold-fill"></span><span class="hold-label">${escapeHtml(bw.word)} ×</span></button>`
                    )
                    .join("")
                : `<span class="muted small">Ro'yxat bo'sh.</span>`
            }
          </div>
        </div>
      `;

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
            await runBotAction("upsert_price", {
              stars: Number($("pr-stars").value),
              price: Number($("pr-price").value),
              active: $("pr-active").checked,
            });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
        if ($("pr-del")) {
          bindHoldButton($("pr-del"), async () => {
            await runBotAction("delete_price", { stars: Number(stars) });
            closeModal();
          });
        }
      };

      $("gb-add-price").addEventListener("click", () => openPriceModal());
      el.querySelectorAll(".gb-edit-price").forEach((chip) => {
        chip.addEventListener("click", () => openPriceModal(chip.dataset.stars, chip.dataset.price, chip.dataset.active === "1"));
      });

      $("gb-add-card").addEventListener("click", () => {
        openModal(
          "To'lov kartasi qo'shish",
          `<div class="form-field"><label class="field-label">Karta raqami</label><input id="c-num" class="input" placeholder="8600 0000 0000 0000" /></div>`,
          `<button id="c-save" class="btn btn-primary">Qo'shish</button>`
        );
        $("c-save").addEventListener("click", () => {
          runCraftButton($("c-save"), async () => {
            await runBotAction("add_card", { number: $("c-num").value });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });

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
            await runBotAction("add_fsub", {
              chat_id: Number($("gf-id").value),
              title: $("gf-title").value,
              username: $("gf-user").value,
              invite_link: $("gf-link").value,
            });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });

      $("gb-add-promo").addEventListener("click", openCreateGiftPromoModal);
      $("gb-add-bw").addEventListener("click", () => {
        openModal(
          "Taqiqlangan so'z qo'shish",
          `<div class="form-field"><label class="field-label">So'z</label><input id="bw-word" class="input" placeholder="so'z" /></div>`,
          `<button id="bw-save" class="btn btn-primary">Qo'shish</button>`
        );
        $("bw-save").addEventListener("click", () => {
          runCraftButton($("bw-save"), async () => {
            await runBotAction("add_bad_word", { word: $("bw-word").value });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });

      el.querySelectorAll(".gb-toggle-card").forEach((b) => b.addEventListener("click", () => runBotAction("toggle_card", { card_id: Number(b.dataset.id), active: b.dataset.active === "1" })));
      el.querySelectorAll(".gb-del-card").forEach((b) => bindHoldButton(b, () => runBotAction("delete_card", { card_id: Number(b.dataset.id) })));
      el.querySelectorAll(".gb-toggle-fsub").forEach((b) => b.addEventListener("click", () => runBotAction("toggle_fsub", { id: Number(b.dataset.id), active: b.dataset.active === "1" })));
      el.querySelectorAll(".gb-del-fsub").forEach((b) => bindHoldButton(b, () => runBotAction("delete_fsub", { id: Number(b.dataset.id) })));
      el.querySelectorAll(".gb-del-promo").forEach((b) => bindHoldButton(b, () => runBotAction("delete_promo", { promo_id: Number(b.dataset.id) })));
      el.querySelectorAll(".gb-del-bw").forEach((b) => bindHoldButton(b, () => runBotAction("delete_bad_word", { id: Number(b.dataset.id) })));
    } else if (bot.kind === "duelbot") {
      const bosses = ov.bosses || [];
      const settings = ov.settings || [];
      const channels = ov.channels || [];
      const castles = ov.top_castles || [];
      const teams = ov.top_teams || [];

      el.innerHTML = `
        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">World Bosslar (${bosses.length})</div>
            <button id="db-spawn-boss" class="btn btn-primary btn-sm">+ Boss spawn</button>
          </div>
          <div class="item-list">
            ${
              bosses.length
                ? bosses
                    .map(
                      (b) => `
                  <div class="item-row">
                    <div class="item-row-top">
                      <div>
                        <div class="item-title">#${b.boss_id} ${escapeHtml(b.boss_name)}</div>
                        <div class="item-sub">HP: ${fmtNum(b.current_hp)} / ${fmtNum(b.max_hp)} · Mukofot: ${fmtNum(b.reward_pool)}</div>
                      </div>
                      <span class="pill-tag ${b.status === "active" ? "green" : ""}">${escapeHtml(b.status)}</span>
                    </div>
                    ${
                      b.status === "active"
                        ? `<div class="row-actions">
                            <button class="btn btn-danger btn-sm hold-btn db-finish-boss" data-id="${b.boss_id}" data-hold-ms="800">
                              <span class="hold-fill"></span><span class="hold-label">Ushlab turing — Yakunlash</span>
                            </button>
                          </div>`
                        : ""
                    }
                  </div>`
                    )
                    .join("")
                : `<div class="muted small">World Bosslar yo'q.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Bot sozlamalari (narx & tizim)</div>
            <span class="pill-tag">${settings.length}</span>
          </div>
          <div class="settings-grid">
            ${settings
              .map(
                (s) => `
              <div class="setting-chip db-edit-setting" data-key="${escapeHtml(s.key)}" data-val="${escapeHtml(s.value)}">
                <span class="small truncate"><code>${escapeHtml(s.key)}</code></span>
                <b class="tabular">${escapeHtml(fmtNum(s.value))}</b>
              </div>`
              )
              .join("")}
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head">
            <div class="card-title">Majburiy kanallar (${channels.length})</div>
            <button id="db-add-fsub" class="btn btn-primary btn-sm">+ Kanal</button>
          </div>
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
                : `<div class="muted small">FSub kanallar yo'q.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="card-head"><div class="card-title">Top Qal'alar va Jamoalar</div></div>
          <div class="item-list">
            ${castles
              .slice(0, 5)
              .map(
                (c) => `
              <div class="item-row">
                <div class="item-row-top">
                  <div>
                    <div class="item-title">${escapeHtml(c.castle_name || "Qal'a #" + c.user_id)}</div>
                    <div class="item-sub">Lv.${c.castle_lv} · Shaxta ${c.mine_lv} · Devor ${c.wall_lv} · Armiya ${c.army_lv}</div>
                  </div>
                  <span class="pill-tag">${fmtNum(c.total_looted)} loot</span>
                </div>
              </div>`
              )
              .join("")}
            ${teams
              .slice(0, 5)
              .map(
                (t) => `
              <div class="item-row">
                <div class="item-row-top">
                  <div>
                    <div class="item-title">Jamoa: ${escapeHtml(t.name)}</div>
                    <div class="item-sub">${t.wins}W / ${t.losses}L · Leader: ${t.leader_id}</div>
                  </div>
                  <span class="pill-tag green">${fmtNum(t.war_points)} pts</span>
                </div>
              </div>`
              )
              .join("")}
          </div>
        </div>
      `;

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
            await runBotAction("add_fsub", {
              channel_id: Number($("df-id").value),
              title: $("df-title").value,
              username: $("df-user").value,
              invite_link: $("df-link").value,
            });
            closeModal();
          }).catch((e) => showToast(e.message));
        });
      });

      el.querySelectorAll(".db-finish-boss").forEach((b) => bindHoldButton(b, () => runBotAction("finish_boss", { boss_id: Number(b.dataset.id) })));
      el.querySelectorAll(".db-del-fsub").forEach((b) => bindHoldButton(b, () => runBotAction("delete_fsub", { channel_id: Number(b.dataset.id) })));
      el.querySelectorAll(".db-edit-setting").forEach((chip) => {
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
    }
  }

  // ------------------------------------------------------------------
  // TAB 2: USERS / PLAYERS LIST
  // ------------------------------------------------------------------

  function renderOverviewUsers() {
    const bot = state.currentBot;
    const users = state.overviewUsers || [];
    const list = $("overview-users-list");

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
              <div>
                <div class="item-title">${escapeHtml(u.full_name)} ${u.username ? `<span class="muted">@${escapeHtml(u.username)}</span>` : ""}</div>
                <div class="item-sub">ID ${u.user_id} · Coin ${fmtNum(u.xon_coin)} · Olmos ${fmtNum(u.olmos)} · ${u.games_played} o'yin (${u.wins}W)</div>
              </div>
              ${u.is_banned ? `<span class="pill-tag red">BAN</span>` : ""}
            </div>
            <div class="row-actions">
              <button class="btn btn-ghost btn-sm xm-bal-btn" data-uid="${u.user_id}" data-name="${escapeHtml(u.full_name)}" data-coin="${u.xon_coin}" data-olmos="${u.olmos}">Coin / Olmos</button>
              <button class="btn ${u.is_banned ? "btn-success" : "btn-danger"} btn-sm hold-btn xm-ban-btn" data-uid="${u.user_id}" data-ban="${u.is_banned ? "0" : "1"}" data-hold-ms="700">
                <span class="hold-fill"></span><span class="hold-label">${u.is_banned ? "Unban" : "Ushlab — Ban"}</span>
              </button>
            </div>
          </div>`
        )
        .join("");

      list.querySelectorAll(".xm-bal-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = Number(btn.dataset.uid);
          openModal(
            btn.dataset.name,
            `<div class="form-field"><label class="field-label">Rejim</label>
               <select id="xm-mode" class="input"><option value="delta">Qo'shish / Ayirish (+ / -)</option><option value="set">Aniq qiymat o'rnatish</option></select>
             </div>
             <div class="form-field"><label class="field-label">Xon Coin (hozir: ${fmtNum(btn.dataset.coin)})</label><input id="xm-coin-delta" type="number" class="input" value="0" /></div>
             <div class="form-field"><label class="field-label">Olmos (hozir: ${fmtNum(btn.dataset.olmos)})</label><input id="xm-olmos-delta" type="number" class="input" value="0" /></div>`,
            `<button id="xm-bal-save" class="btn btn-primary">Saqlash</button>`
          );
          $("xm-bal-save").addEventListener("click", () => {
            runCraftButton($("xm-bal-save"), async () => {
              await runBotAction("adjust_balance", {
                user_id: uid,
                mode: $("xm-mode").value,
                coin_delta: Number($("xm-coin-delta").value || 0),
                olmos_delta: Number($("xm-olmos-delta").value || 0),
              });
              closeModal();
            }).catch((e) => showToast(e.message));
          });
        });
      });

      list.querySelectorAll(".xm-ban-btn").forEach((btn) => {
        bindHoldButton(btn, () => runBotAction("toggle_ban", { user_id: Number(btn.dataset.uid), banned: btn.dataset.ban === "1" }));
      });
    } else if (bot.kind === "giftolishbot") {
      list.innerHTML = users
        .map(
          (u) => `
          <div class="item-row">
            <div class="item-row-top">
              <div>
                <div class="item-title">${u.username ? `@${escapeHtml(u.username)}` : `User #${u.tg_id}`}</div>
                <div class="item-sub">ID ${u.tg_id} · ${fmtNum(u.balance)} so'm · Ref ${u.ref_count} · Chegirma ${u.active_discount}%</div>
              </div>
              <div class="row-actions">
                ${u.is_vip ? `<span class="pill-tag green">VIP</span>` : ""}
                ${u.is_blocked ? `<span class="pill-tag red">BLOCK</span>` : ""}
              </div>
            </div>
            <div class="row-actions">
              <button class="btn btn-ghost btn-sm gb-bal-btn" data-uid="${u.tg_id}" data-disc="${u.active_discount}">Balans / Chegirma</button>
              <button class="btn btn-ghost btn-sm gb-vip-btn" data-uid="${u.tg_id}" data-vip="${u.is_vip ? "0" : "1"}">${u.is_vip ? "VIP o'chirish" : "VIP berish"}</button>
              <button class="btn ${u.is_blocked ? "btn-success" : "btn-danger"} btn-sm hold-btn gb-blk-btn" data-uid="${u.tg_id}" data-blk="${u.is_blocked ? "0" : "1"}" data-hold-ms="700">
                <span class="hold-fill"></span><span class="hold-label">${u.is_blocked ? "Blokdan ochish" : "Ushlab — Blok"}</span>
              </button>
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
              await runBotAction("adjust_balance", {
                tg_id: uid,
                delta: Number($("gb-bal-delta").value || 0),
                active_discount: $("gb-disc").value,
              });
              closeModal();
            }).catch((e) => showToast(e.message));
          });
        });
      });

      list.querySelectorAll(".gb-vip-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          runCraftButton(btn, () => runBotAction("toggle_vip", { tg_id: Number(btn.dataset.uid), is_vip: btn.dataset.vip === "1" }), "OK").catch((e) => showToast(e.message));
        });
      });

      list.querySelectorAll(".gb-blk-btn").forEach((btn) => {
        bindHoldButton(btn, () => runBotAction("toggle_block", { tg_id: Number(btn.dataset.uid), blocked: btn.dataset.blk === "1" }));
      });
    } else if (bot.kind === "duelbot") {
      list.innerHTML = users
        .map(
          (u) => `
          <div class="item-row">
            <div class="item-row-top">
              <div>
                <div class="item-title">${escapeHtml(u.name)} ${u.username ? `<span class="muted">@${escapeHtml(u.username)}</span>` : ""}</div>
                <div class="item-sub">ID ${u.user_id} · Avg ${u.avg_score} · Pts ${fmtNum(u.season_points)} · Shield ${u.streak_shields} · ${u.wins}W/${u.losses}L</div>
              </div>
              ${u.is_banned ? `<span class="pill-tag red">BAN</span>` : ""}
            </div>
            <div class="row-actions">
              <button class="btn btn-ghost btn-sm db-pts-btn" data-uid="${u.user_id}" data-name="${escapeHtml(u.name)}" data-title="${escapeHtml(u.custom_title || "")}">Points / Unvon</button>
              <button class="btn ${u.is_banned ? "btn-success" : "btn-danger"} btn-sm hold-btn db-ban-btn" data-uid="${u.user_id}" data-ban="${u.is_banned ? "0" : "1"}" data-hold-ms="700">
                <span class="hold-fill"></span><span class="hold-label">${u.is_banned ? "Unban" : "Ushlab — Ban"}</span>
              </button>
            </div>
          </div>`
        )
        .join("");

      list.querySelectorAll(".db-pts-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = Number(btn.dataset.uid);
          openModal(
            btn.dataset.name,
            `<div class="form-field"><label class="field-label">Season Points (+ / -)</label><input id="db-pts-delta" type="number" step="0.5" class="input" value="0" /></div>
             <div class="form-field"><label class="field-label">Streak Shields (+ / -)</label><input id="db-sh-delta" type="number" class="input" value="0" /></div>
             <div class="form-field"><label class="field-label">Custom Title (unvon)</label><input id="db-title" class="input" value="${escapeHtml(btn.dataset.title)}" placeholder="Masalan: AFSONA" /></div>`,
            `<button id="db-pts-save" class="btn btn-primary">Saqlash</button>`
          );
          $("db-pts-save").addEventListener("click", () => {
            runCraftButton($("db-pts-save"), async () => {
              await runBotAction("adjust_player", {
                user_id: uid,
                season_points_delta: Number($("db-pts-delta").value || 0),
                shields_delta: Number($("db-sh-delta").value || 0),
                custom_title: $("db-title").value,
              });
              closeModal();
            }).catch((e) => showToast(e.message));
          });
        });
      });

      list.querySelectorAll(".db-ban-btn").forEach((btn) => {
        bindHoldButton(btn, () => runBotAction("toggle_ban", { user_id: Number(btn.dataset.uid), banned: btn.dataset.ban === "1" }));
      });
    } else {
      list.innerHTML = users
        .map(
          (u) => `
          <div class="item-row">
            <div class="item-row-top">
              <div>
                <div class="item-title">${escapeHtml(u.full_name || "Noma'lum")} ${u.username ? `<span class="muted">@${escapeHtml(u.username)}</span>` : ""}</div>
                <div class="item-sub">ID ${u.telegram_id} · ${u.start_count}x /start · ${escapeHtml(formatCellValue(u.last_started_at))}</div>
              </div>
              ${u.last_choice ? `<span class="pill-tag green">${escapeHtml(u.last_choice)}</span>` : ""}
            </div>
          </div>`
        )
        .join("");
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
        await runBotAction("create_promo", {
          code: $("xp-code").value,
          coin: Number($("xp-coin").value || 0),
          olmos: Number($("xp-olmos").value || 0),
          max_uses: Number($("xp-max").value || 1),
        });
        closeModal();
      }).catch((e) => showToast(e.message));
    });
  }

  function openCreateGiftPromoModal() {
    openModal(
      "Yangi GiftilOlishBot Promokod",
      `<div class="form-field"><label class="field-label">Kod nomi</label><input id="gp-code" class="input" placeholder="GIFT5000" /></div>
       <div class="form-field"><label class="field-label">Turi</label>
         <select id="gp-kind" class="input"><option value="balance">balance (so'm)</option><option value="discount">discount (%)</option></select>
       </div>
       <div class="form-field"><label class="field-label">Qiymati</label><input id="gp-val" type="number" class="input" value="5000" /></div>
       <div class="form-field"><label class="field-label">Maksimal ishlatish (0 = cheksiz)</label><input id="gp-max" type="number" class="input" value="50" /></div>`,
      `<button id="gp-save" class="btn btn-primary">Yaratish</button>`
    );
    $("gp-save").addEventListener("click", () => {
      runCraftButton($("gp-save"), async () => {
        await runBotAction("create_promo", {
          code: $("gp-code").value,
          kind: $("gp-kind").value,
          value: Number($("gp-val").value || 0),
          max_uses: Number($("gp-max").value || 0),
        });
        closeModal();
      }).catch((e) => showToast(e.message));
    });
  }

  // ------------------------------------------------------------------
  // Broadcast
  // ------------------------------------------------------------------

  async function handleBroadcast(dryRun) {
    const bot = state.currentBot;
    if (!bot) return;
    const text = $("broadcast-text-input").value.trim();
    if (!dryRun && !text) {
      showToast("Avval xabar matnini yozing");
      return;
    }

    const btn = dryRun ? $("broadcast-check-btn") : $("broadcast-send-btn");
    btn.disabled = true;
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/broadcast`, {
        method: "POST",
        body: { dry_run: dryRun, text },
      });
      if (dryRun) {
        $("broadcast-count-badge").textContent = `${fmtNum(res.recipients)} ta user`;
        showToast(`Qabul qiluvchilar: ${fmtNum(res.recipients)} ta`);
      } else {
        haptic("success");
        showToast(`Yuborildi: ${res.sent}/${res.total} (xato: ${res.failed})`);
        $("broadcast-text-input").value = "";
      }
    } catch (err) {
      haptic("error");
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  }

  // ------------------------------------------------------------------
  // DB Tables Explorer (Full Neon CRUD)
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
      btn.addEventListener("click", () => {
        haptic("light");
        selectDbTable(btn.dataset.table);
      });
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
      const data = await apiFetch(
        `/api/bots/${encodeURIComponent(bot.id)}/tables/${encodeURIComponent(state.currentTable)}/rows?${params}`
      );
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

    const thead = columns
      .map((c) => `<th data-col="${escapeHtml(c.name)}">${escapeHtml(c.name)}${c.name === sort_by ? (sort_dir === "asc" ? " ▲" : " ▼") : ""}</th>`)
      .join("");
    const tbody = rows
      .map((r, idx) => `<tr data-row-idx="${idx}">${columns.map((c) => `<td title="${escapeHtml(r[c.name])}">${escapeHtml(formatCellValue(r[c.name]))}</td>`).join("")}</tr>`)
      .join("");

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
      tr.addEventListener("click", () => {
        haptic("light");
        openDbRowModal(rows[Number(tr.dataset.rowIdx)], false);
      });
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
      !isCreate && pkCol
        ? `<button id="modal-delete-btn" class="btn btn-danger hold-btn" data-hold-ms="800"><span class="hold-fill"></span><span class="hold-label">Ushlab — O'chirish</span></button>`
        : "",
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

  // ------------------------------------------------------------------
  // Optional HTTP API & Embed & Setup
  // ------------------------------------------------------------------

  function renderApiTab(bot) {
    const endpoints = bot.endpoints || [];
    $("api-endpoints-list").innerHTML = endpoints
      .map((ep, i) => `<button class="pill-btn" data-i="${i}">${escapeHtml(ep.method)} ${escapeHtml(ep.label)}</button>`)
      .join("");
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
      </ul>
    `;
  }

  // ------------------------------------------------------------------
  // Staged Focus Modal
  // ------------------------------------------------------------------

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
  // Event Listeners
  // ------------------------------------------------------------------

  $("retry-btn").addEventListener("click", bootstrap);
  $("nav-back-btn").addEventListener("click", () => { haptic("light"); renderHub(); });
  $("health-refresh-btn").addEventListener("click", () => { haptic("light"); refreshHealth(true); });
  $("config-help-btn").addEventListener("click", () => { haptic("light"); openGlobalConfigHelp(); });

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
    tg.BackButton.onClick(() => {
      if (!$("modal-backdrop").classList.contains("hidden")) closeModal();
      else if (state.currentBot) renderHub();
    });
  }

  // Expandable User Search
  let ovSearchTimer = null;
  $("overview-user-search").addEventListener("input", (e) => {
    const val = e.target.value;
    $("overview-user-clear").classList.toggle("hidden", !val);
    clearTimeout(ovSearchTimer);
    ovSearchTimer = setTimeout(() => {
      state.overviewUserQuery = val;
      if (state.currentBot) loadBotUsers(state.currentBot);
    }, 280);
  });
  $("overview-user-clear").addEventListener("click", () => {
    $("overview-user-search").value = "";
    $("overview-user-clear").classList.add("hidden");
    state.overviewUserQuery = "";
    if (state.currentBot) loadBotUsers(state.currentBot);
  });

  // Broadcast Hold-to-Send
  $("broadcast-check-btn").addEventListener("click", () => handleBroadcast(true));
  bindHoldButton($("broadcast-send-btn"), () => handleBroadcast(false));

  // DB Controls
  let dbSearchTimer = null;
  $("db-search-input").addEventListener("input", (e) => {
    clearTimeout(dbSearchTimer);
    dbSearchTimer = setTimeout(() => {
      state.dbSearch = e.target.value;
      state.dbOffset = 0;
      loadDbRows();
    }, 280);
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
  window.addEventListener("resize", () => {
    positionSegmentIndicator("hub-filter-bar", "hub-filter-indicator");
    positionSegmentIndicator("bot-tabs", "bot-tabs-indicator");
  });

  bootstrap();
})();
