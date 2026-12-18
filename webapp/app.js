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
    currentBot: null,
    currentTab: null,
    // Overview state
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
    apiFilter: "",
  };

  const $ = (id) => document.getElementById(id);

  function haptic(type = "light") {
    try {
      tg?.HapticFeedback?.impactOccurred(type);
    } catch (_) {}
  }

  function showToast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add("hidden"), 2800);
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

      refreshHealth();
    } catch (err) {
      $("loading-screen").classList.add("hidden");
      $("error-screen").classList.remove("hidden");
      $("error-title").textContent = err.status === 403 ? "Kirish rad etildi" : "Ulanish xatosi";
      $("error-message").textContent = err.message || "Noma'lum xatolik yuz berdi.";
    }
  }

  async function refreshHealth() {
    $("stat-online").textContent = "…";
    for (const bot of state.bots) {
      state.health[bot.id] = { status: bot.is_configured ? "checking" : "unconfigured" };
    }
    renderBotCards();

    try {
      const res = await apiFetch("/api/bots/health");
      state.health = res.health || {};
      const onlineCount = Object.values(state.health).filter((h) => h.status === "online").length;
      $("stat-online").textContent = String(onlineCount);
      renderBotCards();
      if (state.currentBot) {
        renderBotBanner();
      }
    } catch (err) {
      $("stat-online").textContent = "!";
      showToast(err.message);
    }
  }

  function renderHub() {
    state.currentBot = null;
    $("hub-view").classList.remove("hidden");
    $("bot-view").classList.add("hidden");
    $("nav-back-btn").classList.add("hidden");
    $("topbar-title").textContent = "Bot Admin Hub";
    $("topbar-subtitle").textContent = "Xon Mafia · GiftilOlish · DuelBot · 5-Bot";
    if (tg?.BackButton) tg.BackButton.hide();

    const summary = state.summary || {};
    const stats = summary.block_users || {};
    $("stat-configured").textContent = `${summary.configured_bots || 0} / ${summary.total_bots || 5}`;
    $("stat-users").textContent = fmtNum(stats.total_users ?? 0);
    $("stat-active").textContent = fmtNum(stats.active_24h ?? 0);

    const adminName = state.admin?.username
      ? `@${state.admin.username}`
      : state.admin?.first_name || "Admin";
    $("admin-badge").textContent = adminName;

    renderBotCards();
  }

  function statusBadgeHtml(botId, isConfigured) {
    const h = state.health[botId];
    if (!isConfigured) {
      return `<span class="status-pill status-unconfigured"><span class="status-dot"></span>Sozlanmagan</span>`;
    }
    if (!h || h.status === "checking") {
      return `<span class="status-pill status-checking"><span class="status-dot"></span>Tekshirilmoqda</span>`;
    }
    if (h.status === "online") {
      const ms = h.latency_ms != null ? ` · ${h.latency_ms}ms` : "";
      return `<span class="status-pill status-online"><span class="status-dot"></span>Online${ms}</span>`;
    }
    return `<span class="status-pill status-offline"><span class="status-dot"></span>Offline</span>`;
  }

  function renderBotCards() {
    const grid = $("bots-grid");
    grid.innerHTML = state.bots
      .map((bot) => {
        const badges = [];
        if (bot.has_adapter) badges.push(`<span class="badge badge-green">📊 Admin Panel</span>`);
        if (bot.has_db) badges.push(`<span class="badge">🗄 Neon DB</span>`);
        if (bot.has_broadcast) badges.push(`<span class="badge">📢 Broadcast</span>`);
        if (bot.has_api) badges.push(`<span class="badge">🔌 HTTP API</span>`);
        if (bot.has_admin_url) badges.push(`<span class="badge">🖥 Link</span>`);
        if (!bot.is_configured) {
          badges.push(`<span class="badge badge-muted">⚙️ ${escapeHtml(bot.env_prefix)}DATABASE_URL kiritilmagan</span>`);
        }
        return `
          <article class="bot-card" data-bot-id="${escapeHtml(bot.id)}">
            <div class="bot-card-top">
              <div class="bot-identity">
                <div class="bot-avatar">${escapeHtml(bot.icon)}</div>
                <div>
                  <h3 class="bot-name">${escapeHtml(bot.name)}</h3>
                  <p class="bot-desc">${escapeHtml(bot.description)}</p>
                </div>
              </div>
              ${statusBadgeHtml(bot.id, bot.is_configured)}
            </div>
            <div class="tags-row">${badges.join("")}</div>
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
    $("topbar-title").textContent = `${bot.icon} ${bot.name}`;
    $("topbar-subtitle").textContent = bot.description || `${bot.slot}-bot boshqaruv paneli`;

    if (tg?.BackButton) tg.BackButton.show();

    renderBotBanner();
    renderBotTabs(bot);
  }

  function renderBotBanner() {
    const bot = state.currentBot;
    if (!bot) return;
    const h = state.health[bot.id];
    const detail = h?.detail ? ` · ${escapeHtml(h.detail)}` : "";
    $("bot-banner").innerHTML = `
      <div class="min-w-0">
        <div style="font-weight:700">${escapeHtml(bot.icon)} ${escapeHtml(bot.name)}</div>
        <div class="muted small">${escapeHtml(bot.kind.toUpperCase())}${detail}</div>
      </div>
      ${statusBadgeHtml(bot.id, bot.is_configured)}
    `;
  }

  function renderBotTabs(bot) {
    const tabs = [];
    if (bot.has_adapter) tabs.push({ id: "overview", label: "📊 Boshqaruv" });
    if (bot.has_db) tabs.push({ id: "db", label: "🗄 Jadvallar" });
    if (bot.has_api) tabs.push({ id: "api", label: "🔌 HTTP API" });
    if (bot.has_admin_url) tabs.push({ id: "embed", label: "🖥 Admin Link" });
    tabs.push({ id: "setup", label: "⚙️ Sozlamalar" });

    const container = $("bot-tabs");
    container.innerHTML = tabs
      .map((t) => `<button class="tab-btn" data-tab="${t.id}">${t.label}</button>`)
      .join("");

    container.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        haptic("light");
        switchBotTab(btn.dataset.tab);
      });
    });

    const initialTab = bot.is_configured ? tabs[0].id : "setup";
    switchBotTab(initialTab);
  }

  function switchBotTab(tabId) {
    state.currentTab = tabId;
    $("bot-tabs")
      .querySelectorAll(".tab-btn")
      .forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tabId));

    ["overview", "db", "api", "embed", "setup"].forEach((id) => {
      $(`tab-${id}`).classList.toggle("hidden", id !== tabId);
    });

    const bot = state.currentBot;
    if (!bot) return;

    if (tabId === "overview") {
      loadBotOverview(bot);
    } else if (tabId === "db") {
      loadBotTables(bot);
    } else if (tabId === "api") {
      renderApiTab(bot);
    } else if (tabId === "embed") {
      renderEmbedTab(bot);
    } else if (tabId === "setup") {
      renderSetupGuide(bot);
    }
  }

  // ------------------------------------------------------------------
  // Dedicated Bot Overview & Controls (Xon Mafia / GiftBot / DuelBot / 5-Bot)
  // ------------------------------------------------------------------

  async function loadBotOverview(bot) {
    $("overview-kpis").innerHTML = `<div class="stat-card"><span class="muted">Yuklanmoqda...</span></div>`;
    $("overview-toggles").innerHTML = "";
    $("overview-special").innerHTML = "";
    $("overview-user-search").value = "";
    state.overviewUserQuery = "";
    $("broadcast-count-badge").textContent = bot.has_broadcast ? "Tayyor" : `${bot.env_prefix}TOKEN yo'q`;

    try {
      const [ovRes, usersRes] = await Promise.all([
        apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/overview`),
        apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/users?limit=20`),
      ]);
      state.overviewData = ovRes;
      state.overviewUsers = usersRes.users || [];
      renderOverview();
      renderOverviewUsers();
    } catch (err) {
      $("overview-kpis").innerHTML = `<div class="card" style="grid-column:1/-1">${escapeHtml(err.message)}</div>`;
    }
  }

  async function refreshOverviewUsers() {
    const bot = state.currentBot;
    if (!bot) return;
    const q = encodeURIComponent(state.overviewUserQuery);
    $("overview-users-list").innerHTML = `<div class="muted small">Qidirilmoqda...</div>`;
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/users?q=${q}&limit=20`);
      state.overviewUsers = res.users || [];
      renderOverviewUsers();
    } catch (err) {
      $("overview-users-list").innerHTML = `<div class="muted small">${escapeHtml(err.message)}</div>`;
    }
  }

  async function runBotAction(action, payload, refreshAll = true) {
    const bot = state.currentBot;
    if (!bot) return;
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/action`, {
        method: "POST",
        body: { action, payload },
      });
      haptic("medium");
      showToast(res.message || "Bajarildi!");
      if (refreshAll) {
        await loadBotOverview(bot);
      } else {
        await refreshOverviewUsers();
      }
      return res;
    } catch (err) {
      showToast(err.message);
      throw err;
    }
  }

  function renderOverview() {
    const ov = state.overviewData;
    const bot = state.currentBot;
    if (!ov || !bot) return;

    // 1. KPI Cards
    const toneClass = { green: "text-green", red: "text-red", amber: "text-amber", accent: "text-accent" };
    $("overview-kpis").innerHTML = (ov.kpis || [])
      .map(
        (k) => `
        <div class="stat-card">
          <span class="stat-label">${escapeHtml(k.label)}</span>
          <strong class="stat-value ${toneClass[k.tone] || ""}">${escapeHtml(fmtNum(k.value))}</strong>
        </div>`
      )
      .join("");

    // 2. Quick Toggles
    const toggles = ov.toggles || [];
    if (toggles.length) {
      $("overview-toggles").innerHTML = `
        <div class="card">
          <div class="card-title">⚡ Tezkor sozlamalar</div>
          <div class="item-list">
            ${toggles
              .map(
                (t) => `
              <div class="toggle-row">
                <span>${escapeHtml(t.label)}</span>
                <label class="switch">
                  <input type="checkbox" class="bot-toggle-input" data-key="${escapeHtml(t.key)}" ${t.value ? "checked" : ""} />
                  <span class="slider"></span>
                </label>
              </div>`
              )
              .join("")}
          </div>
        </div>
      `;
      $("overview-toggles").querySelectorAll(".bot-toggle-input").forEach((inp) => {
        inp.addEventListener("change", () => {
          runBotAction("toggle_setting", { key: inp.dataset.key, value: inp.checked }, false);
        });
      });
    } else {
      $("overview-toggles").innerHTML = "";
    }

    // 3. Bot-Specific Special Panels
    const special = $("overview-special");
    if (bot.kind === "giftolishbot") {
      renderGiftBotSpecial(special, ov);
    } else if (bot.kind === "xon_mafia") {
      renderXonMafiaSpecial(special, ov);
    } else if (bot.kind === "duelbot") {
      renderDuelBotSpecial(special, ov);
    } else {
      special.innerHTML = "";
    }
  }

  function renderGiftBotSpecial(container, ov) {
    const topups = ov.pending_topups || [];
    const orders = ov.pending_orders || [];
    const promos = ov.promos || [];

    container.innerHTML = `
      <div class="card">
        <div class="card-title">💳 Kutilayotgan Topuplar (${topups.length})</div>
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
                      <div class="item-sub">User: ${escapeHtml(tp.username ? "@" + tp.username : tp.tg_id)} · Karta: ${escapeHtml(tp.card || "—")}</div>
                    </div>
                    <span class="badge">pending</span>
                  </div>
                  <div class="row-actions">
                    <button class="btn btn-success btn-sm act-approve-topup" data-id="${tp.id}">✅ Tasdiqlash (+Balans)</button>
                    <button class="btn btn-danger btn-sm act-reject-topup" data-id="${tp.id}">❌ Rad etish</button>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="muted small">Hozircha kutilayotgan topup yo'q.</div>`
          }
        </div>
      </div>

      <div class="card">
        <div class="card-title">🎁 Kutilayotgan Buyurtmalar (${orders.length})</div>
        <div class="item-list">
          ${
            orders.length
              ? orders
                  .map(
                    (o) => `
                <div class="item-row">
                  <div class="item-row-top">
                    <div>
                      <div class="item-title">#${o.id} · ⭐ ${fmtNum(o.stars)} (${fmtNum(o.price)} so'm)</div>
                      <div class="item-sub">Kimdan: ${escapeHtml(o.username ? "@" + o.username : o.tg_id)} → Kimga: ${escapeHtml(o.target)}</div>
                    </div>
                    <span class="badge">pending</span>
                  </div>
                  <div class="row-actions">
                    <button class="btn btn-success btn-sm act-order-status" data-id="${o.id}" data-status="done">✅ Bajarildi</button>
                    <button class="btn btn-danger btn-sm act-order-status" data-id="${o.id}" data-status="cancelled">❌ Bekor qilish</button>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="muted small">Kutilayotgan buyurtma yo'q.</div>`
          }
        </div>
      </div>

      <div class="card">
        <div class="section-header" style="margin-bottom:8px">
          <div class="card-title" style="margin:0">🎟 Promokodlar (${promos.length})</div>
          <button id="gift-new-promo-btn" class="btn btn-primary btn-sm">+ Promokod</button>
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
                      <div class="item-sub">Ishlatilgan: ${p.used_count}/${p.max_uses || "∞"} · ${p.active ? "Faol" : "Nofaol"}</div>
                    </div>
                    <button class="btn btn-danger btn-sm act-del-gift-promo" data-id="${p.id}">🗑</button>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="muted small">Promokodlar yo'q.</div>`
          }
        </div>
      </div>
    `;

    container.querySelectorAll(".act-approve-topup").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (window.confirm(`Topup #${btn.dataset.id} ni tasdiqlab balansga qo'shasizmi?`)) {
          runBotAction("approve_topup", { topup_id: Number(btn.dataset.id) });
        }
      });
    });
    container.querySelectorAll(".act-reject-topup").forEach((btn) => {
      btn.addEventListener("click", () => {
        runBotAction("reject_topup", { topup_id: Number(btn.dataset.id) });
      });
    });
    container.querySelectorAll(".act-order-status").forEach((btn) => {
      btn.addEventListener("click", () => {
        runBotAction("update_order_status", {
          order_id: Number(btn.dataset.id),
          status: btn.dataset.status,
        });
      });
    });
    container.querySelectorAll(".act-del-gift-promo").forEach((btn) => {
      btn.addEventListener("click", () => {
        runBotAction("delete_promo", { promo_id: Number(btn.dataset.id) });
      });
    });
    $("gift-new-promo-btn")?.addEventListener("click", openCreateGiftPromoModal);
  }

  function renderXonMafiaSpecial(container, ov) {
    const promos = ov.promos || [];
    const channels = ov.channels || [];

    container.innerHTML = `
      <div class="card">
        <div class="section-header" style="margin-bottom:8px">
          <div class="card-title" style="margin:0">🎟 Promokodlar (${promos.length})</div>
          <button id="xm-new-promo-btn" class="btn btn-primary btn-sm">+ Promokod</button>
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
                      <div class="item-title"><code>${escapeHtml(p.code)}</code> · 🪙 ${fmtNum(p.coin)} · 💎 ${fmtNum(p.olmos)}</div>
                      <div class="item-sub">Ishlatilgan: ${p.used_count} / ${p.max_uses}</div>
                    </div>
                    <button class="btn btn-danger btn-sm act-del-xm-promo" data-code="${escapeHtml(p.code)}">🗑</button>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div class="muted small">Promokodlar yo'q.</div>`
          }
        </div>
      </div>

      ${
        channels.length
          ? `<div class="card">
              <div class="card-title">📢 Majburiy kanallar (${channels.length})</div>
              <div class="item-list">
                ${channels
                  .map(
                    (ch) => `
                  <div class="item-row">
                    <div class="item-title">${escapeHtml(ch.title)}</div>
                    <div class="item-sub">${escapeHtml(ch.channel_id)} · ${escapeHtml(ch.invite_url)}</div>
                  </div>`
                  )
                  .join("")}
              </div>
            </div>`
          : ""
      }
    `;

    container.querySelectorAll(".act-del-xm-promo").forEach((btn) => {
      btn.addEventListener("click", () => {
        runBotAction("delete_promo", { code: btn.dataset.code });
      });
    });
    $("xm-new-promo-btn")?.addEventListener("click", openCreateXmPromoModal);
  }

  function renderDuelBotSpecial(container, ov) {
    const bosses = ov.bosses || [];
    const settings = ov.settings || [];

    container.innerHTML = `
      <div class="card">
        <div class="card-title">🐉 World Bosslar (${bosses.length})</div>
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
                    <span class="badge ${b.status === "active" ? "badge-green" : "badge-muted"}">${escapeHtml(b.status)}</span>
                  </div>
                  ${
                    b.status === "active"
                      ? `<div class="row-actions">
                          <button class="btn btn-danger btn-sm act-finish-boss" data-id="${b.boss_id}">🏁 Bossni yakunlash</button>
                        </div>`
                      : ""
                  }
                </div>`
                  )
                  .join("")
              : `<div class="muted small">World Bosslar topilmadi.</div>`
          }
        </div>
      </div>

      <div class="card">
        <div class="card-title">⚙️ Bot sozlamalari (tahrirlash uchun bosing)</div>
        <div class="settings-grid">
          ${settings
            .map(
              (s) => `
            <div class="setting-chip act-edit-duel-setting" data-key="${escapeHtml(s.key)}" data-val="${escapeHtml(s.value)}">
              <span class="small truncate"><code>${escapeHtml(s.key)}</code></span>
              <b>${escapeHtml(fmtNum(s.value))}</b>
            </div>`
            )
            .join("")}
        </div>
      </div>
    `;

    container.querySelectorAll(".act-finish-boss").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (window.confirm(`World Boss #${btn.dataset.id} ni yakunlaysizmi?`)) {
          runBotAction("finish_boss", { boss_id: Number(btn.dataset.id) });
        }
      });
    });
    container.querySelectorAll(".act-edit-duel-setting").forEach((el) => {
      el.addEventListener("click", () => {
        const key = el.dataset.key;
        const curVal = el.dataset.val;
        openModal(
          `Sozlama: ${key}`,
          `<div class="form-field">
            <label class="field-label">Yangi butun son qiymat</label>
            <input id="duel-setting-val" type="number" class="input" value="${escapeHtml(curVal)}" />
          </div>`,
          `<button id="duel-setting-save" class="btn btn-primary">Saqlash</button>`
        );
        $("duel-setting-save").addEventListener("click", async () => {
          const val = Number($("duel-setting-val").value);
          if (Number.isNaN(val)) return showToast("Raqam kiriting!");
          await runBotAction("set_setting", { key, value: val });
          closeModal();
        });
      });
    });
  }

  function renderOverviewUsers() {
    const bot = state.currentBot;
    const users = state.overviewUsers || [];
    const list = $("overview-users-list");

    if (!users.length) {
      list.innerHTML = `<div class="muted small">Hech qanday foydalanuvchi topilmadi.</div>`;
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
                <div class="item-sub">ID: ${u.user_id} · 🪙 ${fmtNum(u.xon_coin)} · 💎 ${fmtNum(u.olmos)} · 🎮 ${u.games_played} (${u.wins}W)</div>
              </div>
              ${u.is_banned ? `<span class="badge badge-red">BAN</span>` : ""}
            </div>
            <div class="row-actions">
              <button class="btn btn-primary btn-sm xm-bal-btn" data-uid="${u.user_id}" data-name="${escapeHtml(u.full_name)}">± Coin / Olmos</button>
              <button class="btn ${u.is_banned ? "btn-success" : "btn-danger"} btn-sm xm-ban-btn" data-uid="${u.user_id}" data-ban="${u.is_banned ? "0" : "1"}">${u.is_banned ? "Unban" : "Ban"}</button>
            </div>
          </div>`
        )
        .join("");

      list.querySelectorAll(".xm-bal-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = Number(btn.dataset.uid);
          openModal(
            `Balans: ${btn.dataset.name}`,
            `<div class="form-field">
              <label class="field-label">Xon Coin o'zgarishi (+ yoki -)</label>
              <input id="xm-coin-delta" type="number" class="input" value="0" />
            </div>
            <div class="form-field">
              <label class="field-label">Olmos o'zgarishi (+ yoki -)</label>
              <input id="xm-olmos-delta" type="number" class="input" value="0" />
            </div>`,
            `<button id="xm-bal-save" class="btn btn-primary">Saqlash</button>`
          );
          $("xm-bal-save").addEventListener("click", async () => {
            await runBotAction("adjust_balance", {
              user_id: uid,
              coin_delta: Number($("xm-coin-delta").value || 0),
              olmos_delta: Number($("xm-olmos-delta").value || 0),
            });
            closeModal();
          });
        });
      });

      list.querySelectorAll(".xm-ban-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          runBotAction("toggle_ban", {
            user_id: Number(btn.dataset.uid),
            banned: btn.dataset.ban === "1",
          });
        });
      });
    } else if (bot.kind === "giftolishbot") {
      list.innerHTML = users
        .map(
          (u) => `
          <div class="item-row">
            <div class="item-row-top">
              <div>
                <div class="item-title">${u.username ? `@${escapeHtml(u.username)}` : `User #${u.tg_id}`}</div>
                <div class="item-sub">ID: ${u.tg_id} · 💰 ${fmtNum(u.balance)} so'm · 👥 Ref: ${u.ref_count}</div>
              </div>
              <div class="row-actions">
                ${u.is_vip ? `<span class="badge">VIP</span>` : ""}
                ${u.is_blocked ? `<span class="badge badge-red">BLOCK</span>` : ""}
              </div>
            </div>
            <div class="row-actions">
              <button class="btn btn-primary btn-sm gb-bal-btn" data-uid="${u.tg_id}">± Balans</button>
              <button class="btn btn-secondary btn-sm gb-vip-btn" data-uid="${u.tg_id}" data-vip="${u.is_vip ? "0" : "1"}">${u.is_vip ? "VIP o'chirish" : "VIP berish"}</button>
              <button class="btn ${u.is_blocked ? "btn-success" : "btn-danger"} btn-sm gb-blk-btn" data-uid="${u.tg_id}" data-blk="${u.is_blocked ? "0" : "1"}">${u.is_blocked ? "Blokdan ochish" : "Bloklash"}</button>
            </div>
          </div>`
        )
        .join("");

      list.querySelectorAll(".gb-bal-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = Number(btn.dataset.uid);
          openModal(
            `Balans o'zgartirish (ID: ${uid})`,
            `<div class="form-field">
              <label class="field-label">Summa (+ qo'shish, - ayirish)</label>
              <input id="gb-bal-delta" type="number" class="input" value="10000" />
            </div>`,
            `<button id="gb-bal-save" class="btn btn-primary">Saqlash</button>`
          );
          $("gb-bal-save").addEventListener("click", async () => {
            await runBotAction("adjust_balance", {
              tg_id: uid,
              delta: Number($("gb-bal-delta").value || 0),
            });
            closeModal();
          });
        });
      });

      list.querySelectorAll(".gb-vip-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          runBotAction("toggle_vip", {
            tg_id: Number(btn.dataset.uid),
            is_vip: btn.dataset.vip === "1",
          });
        });
      });

      list.querySelectorAll(".gb-blk-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          runBotAction("toggle_block", {
            tg_id: Number(btn.dataset.uid),
            blocked: btn.dataset.blk === "1",
          });
        });
      });
    } else if (bot.kind === "duelbot") {
      list.innerHTML = users
        .map(
          (u) => `
          <div class="item-row">
            <div class="item-row-top">
              <div>
                <div class="item-title">${escapeHtml(u.name)} ${u.username ? `<span class="muted">@${escapeHtml(u.username)}</span>` : ""}</div>
                <div class="item-sub">ID: ${u.user_id} · ⭐ Avg: ${u.avg_score} · 🏆 Pts: ${fmtNum(u.season_points)} · 🛡 ${u.streak_shields} · ${u.wins}W/${u.losses}L</div>
              </div>
              ${u.is_banned ? `<span class="badge badge-red">BAN</span>` : ""}
            </div>
            <div class="row-actions">
              <button class="btn btn-primary btn-sm db-pts-btn" data-uid="${u.user_id}" data-name="${escapeHtml(u.name)}">± Points / Shield</button>
              <button class="btn ${u.is_banned ? "btn-success" : "btn-danger"} btn-sm db-ban-btn" data-uid="${u.user_id}" data-ban="${u.is_banned ? "0" : "1"}">${u.is_banned ? "Unban" : "Ban"}</button>
            </div>
          </div>`
        )
        .join("");

      list.querySelectorAll(".db-pts-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = Number(btn.dataset.uid);
          openModal(
            `O'yinchi: ${btn.dataset.name}`,
            `<div class="form-field">
              <label class="field-label">Season Points o'zgarishi (+ yoki -)</label>
              <input id="db-pts-delta" type="number" step="0.5" class="input" value="0" />
            </div>
            <div class="form-field">
              <label class="field-label">Streak Shields o'zgarishi (+ yoki -)</label>
              <input id="db-sh-delta" type="number" class="input" value="0" />
            </div>`,
            `<button id="db-pts-save" class="btn btn-primary">Saqlash</button>`
          );
          $("db-pts-save").addEventListener("click", async () => {
            await runBotAction("adjust_player", {
              user_id: uid,
              season_points_delta: Number($("db-pts-delta").value || 0),
              shields_delta: Number($("db-sh-delta").value || 0),
            });
            closeModal();
          });
        });
      });

      list.querySelectorAll(".db-ban-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          runBotAction("toggle_ban", {
            user_id: Number(btn.dataset.uid),
            banned: btn.dataset.ban === "1",
          });
        });
      });
    } else {
      // Block Guide Bot (5-Bot)
      list.innerHTML = users
        .map(
          (u) => `
          <div class="item-row">
            <div class="item-row-top">
              <div>
                <div class="item-title">${escapeHtml(u.full_name || "Noma'lum")} ${u.username ? `<span class="muted">@${escapeHtml(u.username)}</span>` : ""}</div>
                <div class="item-sub">ID: ${u.telegram_id} · /start: ${u.start_count}x · Oxirgi: ${escapeHtml(formatCellValue(u.last_started_at))}</div>
              </div>
              ${u.last_choice ? `<span class="badge">${escapeHtml(u.last_choice)}</span>` : ""}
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
       <div class="form-field"><label class="field-label">Maksimal ishlatish soni</label><input id="xp-max" type="number" class="input" value="50" /></div>`,
      `<button id="xp-save" class="btn btn-primary">Yaratish</button>`
    );
    $("xp-save").addEventListener("click", async () => {
      await runBotAction("create_promo", {
        code: $("xp-code").value,
        coin: Number($("xp-coin").value || 0),
        olmos: Number($("xp-olmos").value || 0),
        max_uses: Number($("xp-max").value || 1),
      });
      closeModal();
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
    $("gp-save").addEventListener("click", async () => {
      await runBotAction("create_promo", {
        code: $("gp-code").value,
        kind: $("gp-kind").value,
        value: Number($("gp-val").value || 0),
        max_uses: Number($("gp-max").value || 0),
      });
      closeModal();
    });
  }

  async function handleBroadcast(dryRun) {
    const bot = state.currentBot;
    if (!bot) return;
    const text = $("broadcast-text-input").value.trim();
    if (!dryRun && !text) {
      showToast("Avval xabar matnini yozing!");
      return;
    }
    if (!dryRun && !window.confirm(`${bot.name} foydalanuvchilariga ushbu xabarni yuborishni tasdiqlaysizmi?`)) {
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
        showToast(`Yuborildi: ${res.sent}/${res.total} (xato: ${res.failed})`);
        $("broadcast-text-input").value = "";
      }
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  }

  // ------------------------------------------------------------------
  // DB Tables Management (All 70+ Tables)
  // ------------------------------------------------------------------

  async function loadBotTables(bot) {
    $("tables-pills").innerHTML = `<span class="muted small">Jadvallar yuklanmoqda...</span>`;
    $("db-table-wrap").innerHTML = `<div class="empty-state">Yuklanmoqda...</div>`;
    $("db-pagination").classList.add("hidden");

    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/tables`);
      state.tables = res.tables || [];
      if (!state.tables.length) {
        $("tables-pills").innerHTML = "";
        $("db-table-wrap").innerHTML = `<div class="empty-state">Ushbu bazada public jadvallar topilmadi.</div>`;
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
          <span class="badge badge-muted">${t.row_count}</span>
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

    $("db-table-wrap").innerHTML = `<div class="empty-state">Ma'lumotlar yuklanmoqda...</div>`;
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
    const shownFrom = total === 0 ? 0 : offset + 1;
    const shownTo = Math.min(offset + rows.length, total);

    $("db-meta-bar").innerHTML = `
      <span>Jami: <b>${fmtNum(total)}</b> ta qator (${shownFrom}–${shownTo})</span>
      <span>${primary_key ? `PK: <code>${escapeHtml(primary_key)}</code>` : "Faqat o'qish"}</span>
    `;

    if (!rows.length) {
      $("db-table-wrap").innerHTML = `<div class="empty-state">Hech qanday ma'lumot topilmadi.</div>`;
      $("db-pagination").classList.add("hidden");
      return;
    }

    const headHtml = columns
      .map((col) => {
        const arrow = col.name === sort_by ? (sort_dir === "asc" ? " ▲" : " ▼") : "";
        return `<th data-col="${escapeHtml(col.name)}">${escapeHtml(col.name)}${arrow}</th>`;
      })
      .join("");

    const bodyHtml = rows
      .map((row, idx) => {
        const cells = columns
          .map((col) => `<td title="${escapeHtml(row[col.name])}">${escapeHtml(formatCellValue(row[col.name]))}</td>`)
          .join("");
        return `<tr data-row-idx="${idx}">${cells}</tr>`;
      })
      .join("");

    $("db-table-wrap").innerHTML = `
      <table class="data-table">
        <thead><tr>${headHtml}</tr></thead>
        <tbody>${bodyHtml}</tbody>
      </table>
    `;

    $("db-table-wrap").querySelectorAll("th[data-col]").forEach((th) => {
      th.addEventListener("click", () => {
        const col = th.dataset.col;
        if (state.dbSortBy === col) {
          state.dbSortDir = state.dbSortDir === "asc" ? "desc" : "asc";
        } else {
          state.dbSortBy = col;
          state.dbSortDir = "desc";
        }
        state.dbOffset = 0;
        loadDbRows();
      });
    });

    $("db-table-wrap").querySelectorAll("tbody tr").forEach((tr) => {
      tr.addEventListener("click", () => {
        haptic("light");
        const row = rows[Number(tr.dataset.rowIdx)];
        openDbRowModal(row, false);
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
    const title = isCreate
      ? `Yangi qator: ${data.table}`
      : `${data.table} ${pkCol ? `#${pkVal}` : ""}`;

    const fieldsHtml = data.columns
      .map((col) => {
        const val = row ? row[col.name] : "";
        const isPkField = col.is_primary_key;
        const readOnly = (!isCreate && isPkField) || (!isCreate && !pkCol);
        const placeholder = col.has_default ? "(avtomatik / default)" : col.data_type;
        const strVal = val === null || val === undefined
          ? ""
          : typeof val === "object"
            ? JSON.stringify(val)
            : String(val);

        return `
          <div class="form-field">
            <label class="field-label">
              ${escapeHtml(col.name)}
              <span class="muted">(${escapeHtml(col.data_type)}${isPkField ? ", PK" : ""})</span>
            </label>
            <input
              class="input modal-col-input"
              data-col="${escapeHtml(col.name)}"
              value="${escapeHtml(strVal)}"
              placeholder="${escapeHtml(placeholder)}"
              ${readOnly ? "readonly" : ""}
            />
          </div>
        `;
      })
      .join("");

    const footerButtons = [];
    if (!isCreate && pkCol) {
      footerButtons.push(`<button id="modal-delete-btn" class="btn btn-danger">O'chirish</button>`);
    }
    if (isCreate || pkCol) {
      footerButtons.push(
        `<button id="modal-save-btn" class="btn btn-primary">${isCreate ? "Qo'shish" : "Saqlash"}</button>`
      );
    }

    openModal(title, fieldsHtml, footerButtons.join(""));

    const saveBtn = $("modal-save-btn");
    if (saveBtn) {
      saveBtn.addEventListener("click", async () => {
        const payload = {};
        document.querySelectorAll(".modal-col-input").forEach((input) => {
          if (input.readOnly) return;
          const colName = input.dataset.col;
          const rawVal = input.value;
          if (isCreate && rawVal === "") return;
          payload[colName] = rawVal === "" ? null : rawVal;
        });

        saveBtn.disabled = true;
        try {
          if (isCreate) {
            await apiFetch(
              `/api/bots/${encodeURIComponent(bot.id)}/tables/${encodeURIComponent(data.table)}/rows`,
              { method: "POST", body: payload }
            );
            showToast("Yangi qator qo'shildi");
          } else {
            await apiFetch(
              `/api/bots/${encodeURIComponent(bot.id)}/tables/${encodeURIComponent(data.table)}/rows/${encodeURIComponent(pkVal)}`,
              { method: "PATCH", body: payload }
            );
            showToast("O'zgarishlar saqlandi");
          }
          closeModal();
          await loadDbRows();
        } catch (err) {
          showToast(err.message);
        } finally {
          saveBtn.disabled = false;
        }
      });
    }

    const delBtn = $("modal-delete-btn");
    if (delBtn) {
      delBtn.addEventListener("click", async () => {
        if (!window.confirm(`Ushbu qatorni (#${pkVal}) o'chirishni tasdiqlaysizmi?`)) return;
        delBtn.disabled = true;
        try {
          await apiFetch(
            `/api/bots/${encodeURIComponent(bot.id)}/tables/${encodeURIComponent(data.table)}/rows/${encodeURIComponent(pkVal)}`,
            { method: "DELETE" }
          );
          showToast("Qator o'chirildi");
          closeModal();
          await loadDbRows();
        } catch (err) {
          showToast(err.message);
        } finally {
          delBtn.disabled = false;
        }
      });
    }
  }

  function exportCurrentTableCsv() {
    const data = state.tableData;
    if (!data || !data.rows || !data.rows.length) {
      showToast("Eksport uchun ma'lumot yo'q");
      return;
    }
    const cols = data.columns.map((c) => c.name);
    const esc = (v) => {
      const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [
      cols.map(esc).join(","),
      ...data.rows.map((r) => cols.map((c) => esc(r[c])).join(",")),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${data.table}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`${data.table}.csv yuklab olindi`);
  }

  // ------------------------------------------------------------------
  // HTTP API Proxy Tab (optional)
  // ------------------------------------------------------------------

  function renderApiTab(bot) {
    const list = $("api-endpoints-list");
    const endpoints = bot.endpoints || [];

    if (!endpoints.length) {
      list.innerHTML = `<span class="muted small">Endpoint ro'yxati kiritilmagan — pastda istalgan path yozib yuboring.</span>`;
    } else {
      list.innerHTML = endpoints
        .map(
          (ep, idx) => `
          <button class="pill-btn" data-ep-idx="${idx}">
            <span class="badge badge-muted">${escapeHtml(ep.method)}</span>
            <span>${escapeHtml(ep.label)}</span>
          </button>`
        )
        .join("");

      list.querySelectorAll(".pill-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          haptic("light");
          const ep = endpoints[Number(btn.dataset.epIdx)];
          $("api-method-select").value = ep.method || "GET";
          $("api-path-input").value = ep.path || "/";
          updateApiBodyVisibility();
          if ((ep.method || "GET") === "GET") sendApiProxyRequest();
        });
      });

      $("api-method-select").value = endpoints[0].method || "GET";
      $("api-path-input").value = endpoints[0].path || "/";
    }

    updateApiBodyVisibility();
    $("api-result-card").classList.add("hidden");
  }

  function updateApiBodyVisibility() {
    const method = $("api-method-select").value;
    $("api-body-wrap").classList.toggle("hidden", !["POST", "PUT", "PATCH", "DELETE"].includes(method));
  }

  async function sendApiProxyRequest() {
    const bot = state.currentBot;
    if (!bot) return;

    const method = $("api-method-select").value;
    const path = $("api-path-input").value.trim() || "/";
    let body = undefined;

    if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
      const rawBody = $("api-body-input").value.trim();
      if (rawBody) {
        try {
          body = JSON.parse(rawBody);
        } catch (_) {
          showToast("JSON body formati noto'g'ri!");
          return;
        }
      }
    }

    $("api-send-btn").disabled = true;
    $("api-send-btn").textContent = "…";

    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/proxy`, {
        method: "POST",
        body: { method, path, body },
      });
      state.apiLastResponse = res;
      state.apiFilter = "";
      $("api-filter-input").value = "";
      renderApiResult();
    } catch (err) {
      state.apiLastResponse = err.data || { ok: false, status: err.status || 500, error: err.message };
      renderApiResult();
    } finally {
      $("api-send-btn").disabled = false;
      $("api-send-btn").textContent = "Yuborish";
    }
  }

  function extractTabularArray(payload) {
    if (Array.isArray(payload) && payload.length > 0 && typeof payload[0] === "object" && payload[0] !== null) {
      return payload;
    }
    if (payload && typeof payload === "object") {
      for (const key of ["rows", "data", "items", "users", "records", "results", "tables", "list"]) {
        const candidate = payload[key];
        if (Array.isArray(candidate) && candidate.length > 0 && typeof candidate[0] === "object" && candidate[0] !== null) {
          return candidate;
        }
      }
    }
    return null;
  }

  function renderApiResult() {
    const res = state.apiLastResponse;
    if (!res) return;

    $("api-result-card").classList.remove("hidden");
    const statusBadge = $("api-status-badge");
    statusBadge.textContent = `HTTP ${res.status || "?"}`;
    statusBadge.className = `badge ${res.ok ? "badge-green" : "badge-red"}`;
    $("api-latency-badge").textContent = res.latency_ms != null ? `${res.latency_ms} ms` : "";

    const bodyEl = $("api-result-body");
    const filterEl = $("api-filter-input");

    if (res.error && !res.data) {
      filterEl.classList.add("hidden");
      bodyEl.innerHTML = `<pre class="json-view">${escapeHtml(res.error)}</pre>`;
      return;
    }

    const rows = extractTabularArray(res.data);
    $("api-view-table-btn").classList.toggle("active", state.apiViewMode === "table");
    $("api-view-json-btn").classList.toggle("active", state.apiViewMode === "json");

    if (state.apiViewMode === "table" && rows) {
      filterEl.classList.remove("hidden");
      const q = state.apiFilter.trim().toLowerCase();
      const filtered = q ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q)) : rows;
      const colSet = new Set();
      filtered.slice(0, 30).forEach((r) => Object.keys(r).forEach((k) => colSet.add(k)));
      const cols = Array.from(colSet);

      if (!filtered.length) {
        bodyEl.innerHTML = `<div class="empty-state">Mos yozuv topilmadi.</div>`;
        return;
      }

      const thead = cols.map((c) => `<th>${escapeHtml(c)}</th>`).join("");
      const tbody = filtered
        .slice(0, 100)
        .map((r, idx) => {
          const tds = cols
            .map((c) => `<td title="${escapeHtml(r[c])}">${escapeHtml(formatCellValue(r[c]))}</td>`)
            .join("");
          return `<tr data-api-row="${idx}">${tds}</tr>`;
        })
        .join("");

      bodyEl.innerHTML = `
        <div class="meta-bar" style="margin-top:8px">
          <span>Topildi: <b>${filtered.length}</b> ta yozuv</span>
          <span>Batafsil ko'rish uchun qatorni bosing</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr>${thead}</tr></thead>
            <tbody>${tbody}</tbody>
          </table>
        </div>
      `;

      bodyEl.querySelectorAll("tbody tr").forEach((tr) => {
        tr.addEventListener("click", () => {
          const item = filtered[Number(tr.dataset.apiRow)];
          openModal("API Yozuv tafsilotlari", `<pre class="json-view">${escapeHtml(JSON.stringify(item, null, 2))}</pre>`, "");
        });
      });
    } else if (state.apiViewMode === "table" && res.data && typeof res.data === "object" && !Array.isArray(res.data)) {
      filterEl.classList.add("hidden");
      const rowsHtml = Object.entries(res.data)
        .map(
          ([k, v]) => `<tr><td><b>${escapeHtml(k)}</b></td><td>${escapeHtml(typeof v === "object" ? JSON.stringify(v) : formatCellValue(v))}</td></tr>`
        )
        .join("");
      bodyEl.innerHTML = `<div class="table-wrap" style="margin-top:8px"><table class="data-table"><thead><tr><th>Maydon</th><th>Qiymat</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
    } else {
      filterEl.classList.add("hidden");
      const pretty = typeof res.data === "string" ? res.data : JSON.stringify(res.data, null, 2);
      bodyEl.innerHTML = `<pre class="json-view">${escapeHtml(pretty)}</pre>`;
    }
  }

  // ------------------------------------------------------------------
  // Embedded Admin Link Tab & Setup Guide
  // ------------------------------------------------------------------

  function renderEmbedTab(bot) {
    $("embed-url-label").textContent = bot.admin_url || "";
    const iframe = $("embed-iframe");
    if (iframe.src !== bot.admin_url) iframe.src = bot.admin_url;
  }

  function renderSetupGuide(bot) {
    const p = bot.env_prefix;
    const rows = [
      [`${p}DATABASE_URL`, bot.has_db ? "✅ Ulangan (Neon DB)" : "⚪ Neon DB URL ni kiriting"],
      [`${p}TOKEN`, bot.has_broadcast ? "✅ Ulangan (Broadcast)" : "⚪ Ixtiyoriy (Broadcast uchun)"],
      [`${p}HEALTH_URL`, bot.has_health_url ? "✅ Faol" : "⚪ Ixtiyoriy (https://.../health)"],
      [`${p}ADMIN_URL`, bot.has_admin_url ? "✅ Ulangan" : "⚪ Ixtiyoriy"],
      [`${p}API_URL`, bot.has_api ? "✅ Ulangan" : "⚪ Ixtiyoriy"],
    ];

    $("setup-guide-content").innerHTML = `
      <div class="card-title">${escapeHtml(bot.icon)} ${escapeHtml(bot.name)} — Northflank / .env sozlamalari</div>
      <p class="muted small" style="margin:0">
        <b>${escapeHtml(bot.name)}</b> ni ushbu yagona Admin Mini App'ga to'liq ulash uchun
        Northflank <b>Environment Variables</b> bo'limiga uning Neon PostgreSQL bazasini
        (<code>${escapeHtml(p)}DATABASE_URL</code>) va broadcast uchun tokenini (<code>${escapeHtml(p)}TOKEN</code>) kiriting:
      </p>
      <ul class="env-list">
        ${rows.map(([k, v]) => `<li><code>${escapeHtml(k)}</code><span>${escapeHtml(v)}</span></li>`).join("")}
      </ul>
    `;
  }

  // ------------------------------------------------------------------
  // Modal Helpers
  // ------------------------------------------------------------------

  function openModal(title, bodyHtml, footerHtml) {
    $("modal-title").textContent = title;
    $("modal-body").innerHTML = bodyHtml;
    $("modal-footer").innerHTML = footerHtml || "";
    $("modal-footer").classList.toggle("hidden", !footerHtml);
    $("modal-backdrop").classList.remove("hidden");
  }

  function closeModal() {
    $("modal-backdrop").classList.add("hidden");
  }

  function openGlobalConfigHelp() {
    const html = `
      <p class="muted small" style="margin:0">
        Barcha botlar (<b>Xon Mafia</b>, <b>GiftilOlishBot</b>, <b>DeulxDuelBot</b>, <b>5-Bot</b>)
        Neon PostgreSQL bazalari orqali yagona Mini App'da boshqariladi:
      </p>
      <ul class="env-list">
        <li><code>BOT1_DATABASE_URL</code><span>Xon Mafia Neon DB</span></li>
        <li><code>BOT2_DATABASE_URL</code><span>GiftilOlishBot Neon DB</span></li>
        <li><code>BOT3_DATABASE_URL</code><span>DeulxDuelBot Neon DB</span></li>
        <li><code>BOT1_TOKEN .. BOT3_TOKEN</code><span>Broadcast uchun (ixtiyoriy)</span></li>
        <li><code>ADMIN_IDS</code><span>Admin Telegram ID'lari</span></li>
        <li><code>MINI_APP_URL</code><span>https://...northflank.app/admin</span></li>
      </ul>
    `;
    openModal("Yagona Admin Hub sozlamalari", html, "");
  }

  // ------------------------------------------------------------------
  // Event Bindings
  // ------------------------------------------------------------------

  $("retry-btn").addEventListener("click", bootstrap);
  $("nav-back-btn").addEventListener("click", () => {
    haptic("light");
    renderHub();
  });
  $("health-refresh-btn").addEventListener("click", () => {
    haptic("light");
    refreshHealth();
  });
  $("config-help-btn").addEventListener("click", () => {
    haptic("light");
    openGlobalConfigHelp();
  });

  if (tg?.BackButton) {
    tg.BackButton.onClick(() => {
      if (!$("modal-backdrop").classList.contains("hidden")) {
        closeModal();
      } else if (state.currentBot) {
        renderHub();
      }
    });
  }

  // Overview user search & broadcast
  let ovSearchTimer = null;
  $("overview-user-search").addEventListener("input", (e) => {
    clearTimeout(ovSearchTimer);
    ovSearchTimer = setTimeout(() => {
      state.overviewUserQuery = e.target.value;
      refreshOverviewUsers();
    }, 320);
  });
  $("overview-users-refresh").addEventListener("click", refreshOverviewUsers);
  $("broadcast-check-btn").addEventListener("click", () => handleBroadcast(true));
  $("broadcast-send-btn").addEventListener("click", () => handleBroadcast(false));

  // DB controls
  let searchTimer = null;
  $("db-search-input").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.dbSearch = e.target.value;
      state.dbOffset = 0;
      loadDbRows();
    }, 320);
  });
  $("db-prev-btn").addEventListener("click", () => {
    state.dbOffset = Math.max(0, state.dbOffset - state.dbLimit);
    loadDbRows();
  });
  $("db-next-btn").addEventListener("click", () => {
    state.dbOffset += state.dbLimit;
    loadDbRows();
  });
  $("db-add-btn").addEventListener("click", () => openDbRowModal(null, true));
  $("db-export-btn").addEventListener("click", exportCurrentTableCsv);

  // API controls
  $("api-method-select").addEventListener("change", updateApiBodyVisibility);
  $("api-send-btn").addEventListener("click", sendApiProxyRequest);
  $("api-view-table-btn").addEventListener("click", () => {
    state.apiViewMode = "table";
    renderApiResult();
  });
  $("api-view-json-btn").addEventListener("click", () => {
    state.apiViewMode = "json";
    renderApiResult();
  });
  $("api-filter-input").addEventListener("input", (e) => {
    state.apiFilter = e.target.value;
    renderApiResult();
  });

  // Embed controls
  $("embed-reload-btn").addEventListener("click", () => {
    if (state.currentBot?.admin_url) $("embed-iframe").src = state.currentBot.admin_url;
  });
  $("embed-open-btn").addEventListener("click", () => {
    const url = state.currentBot?.admin_url;
    if (!url) return;
    if (tg?.openLink) tg.openLink(url);
    else window.open(url, "_blank", "noopener,noreferrer");
  });

  $("modal-close-btn").addEventListener("click", closeModal);
  $("modal-backdrop").addEventListener("click", (e) => {
    if (e.target === $("modal-backdrop")) closeModal();
  });

  bootstrap();
})();
