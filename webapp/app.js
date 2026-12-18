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
    showToast._timer = setTimeout(() => el.classList.add("hidden"), 2600);
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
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

      // Load live health statuses in background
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
    $("topbar-subtitle").textContent = "Barcha 5 ta bot yagona panelda";
    if (tg?.BackButton) {
      tg.BackButton.hide();
    }

    const summary = state.summary || {};
    const stats = summary.block_users || {};
    $("stat-configured").textContent = `${summary.configured_bots || 0} / ${summary.total_bots || 5}`;
    $("stat-users").textContent = String(stats.total_users ?? 0);
    $("stat-active").textContent = String(stats.active_24h ?? 0);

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
        if (bot.has_db) badges.push(`<span class="badge">🗄 Neon DB</span>`);
        if (bot.has_api) badges.push(`<span class="badge">🔌 HTTP API</span>`);
        if (bot.has_admin_url) badges.push(`<span class="badge">🖥 Admin Link</span>`);
        if (!bot.is_configured) {
          badges.push(`<span class="badge badge-muted">⚙️ ${escapeHtml(bot.env_prefix)}* kiritilmagan</span>`);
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

    if (tg?.BackButton) {
      tg.BackButton.show();
    }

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
        <div class="muted small">${escapeHtml(bot.id.toUpperCase())}${detail}</div>
      </div>
      ${statusBadgeHtml(bot.id, bot.is_configured)}
    `;
  }

  function renderBotTabs(bot) {
    const tabs = [];
    if (bot.has_db) tabs.push({ id: "db", label: "🗄 Jadvallar (DB)" });
    if (bot.has_api) tabs.push({ id: "api", label: "🔌 HTTP API" });
    if (bot.has_admin_url) tabs.push({ id: "embed", label: "🖥 Admin Panel" });
    tabs.push({ id: "setup", label: "⚙️ Sozlamalar" });

    const container = $("bot-tabs");
    container.innerHTML = tabs
      .map(
        (t) =>
          `<button class="tab-btn" data-tab="${t.id}">${t.label}</button>`
      )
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

    ["db", "api", "embed", "setup"].forEach((id) => {
      $(`tab-${id}`).classList.toggle("hidden", id !== tabId);
    });

    const bot = state.currentBot;
    if (!bot) return;

    if (tabId === "db") {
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
  // DB Tables Management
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
      const firstTable = state.tables[0].name;
      selectDbTable(firstTable);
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
      <span>Jami: <b>${total}</b> ta qator (${shownFrom}–${shownTo})</span>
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
        const ok = window.confirm(`Ushbu qatorni (#${pkVal}) o'chirishni tasdiqlaysizmi?`);
        if (!ok) return;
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
  // HTTP API Proxy Tab (Remote Bots 1..4)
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
          if ((ep.method || "GET") === "GET") {
            sendApiProxyRequest();
          }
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
    const needsBody = ["POST", "PUT", "PATCH", "DELETE"].includes(method);
    $("api-body-wrap").classList.toggle("hidden", !needsBody);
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
      const filtered = q
        ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q))
        : rows;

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
          openModal(
            "API Yozuv tafsilotlari",
            `<pre class="json-view">${escapeHtml(JSON.stringify(item, null, 2))}</pre>`,
            ""
          );
        });
      });
    } else if (state.apiViewMode === "table" && res.data && typeof res.data === "object" && !Array.isArray(res.data)) {
      // Key-value summary table for stats objects
      filterEl.classList.add("hidden");
      const entries = Object.entries(res.data);
      const rowsHtml = entries
        .map(
          ([k, v]) => `
          <tr>
            <td><b>${escapeHtml(k)}</b></td>
            <td>${escapeHtml(typeof v === "object" ? JSON.stringify(v) : formatCellValue(v))}</td>
          </tr>`
        )
        .join("");
      bodyEl.innerHTML = `
        <div class="table-wrap" style="margin-top:8px">
          <table class="data-table">
            <thead><tr><th>Maydon</th><th>Qiymat</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      `;
    } else {
      filterEl.classList.add("hidden");
      const pretty =
        typeof res.data === "string" ? res.data : JSON.stringify(res.data, null, 2);
      bodyEl.innerHTML = `<pre class="json-view">${escapeHtml(pretty)}</pre>`;
    }
  }

  // ------------------------------------------------------------------
  // Embedded Admin Link Tab
  // ------------------------------------------------------------------

  function renderEmbedTab(bot) {
    $("embed-url-label").textContent = bot.admin_url || "";
    const iframe = $("embed-iframe");
    if (iframe.src !== bot.admin_url) {
      iframe.src = bot.admin_url;
    }
  }

  // ------------------------------------------------------------------
  // Setup Guide Tab (per bot)
  // ------------------------------------------------------------------

  function renderSetupGuide(bot) {
    const p = bot.env_prefix;
    const rows = [
      [`${p}NAME`, bot.name ? `✅ ${bot.name}` : "⚪ Standart"],
      [`${p}ADMIN_URL`, bot.has_admin_url ? "✅ Ulangan" : "⚪ Kiritilmagan"],
      [`${p}API_URL`, bot.has_api ? "✅ Ulangan" : "⚪ Kiritilmagan"],
      [`${p}API_KEY`, bot.has_api_key ? "✅ Himoyalangan (serverda)" : "⚪ Ixtiyoriy"],
      [`${p}DATABASE_URL`, bot.has_db ? "✅ Ulangan" : "⚪ Ixtiyoriy"],
      [`${p}ENDPOINTS`, bot.endpoints?.length ? `✅ ${bot.endpoints.length} ta` : "⚪ Ixtiyoriy"],
    ];

    $("setup-guide-content").innerHTML = `
      <div class="card-title">${escapeHtml(bot.icon)} ${escapeHtml(bot.name)} — Northflank / .env sozlamalari</div>
      <p class="muted small" style="margin:0">
        Ushbu botni yagona Admin Mini App'ga ulash uchun Northflank <b>Environment Variables</b>
        bo'limida quyidagi o'zgaruvchilarni kiriting:
      </p>
      <ul class="env-list">
        ${rows
          .map(
            ([k, v]) =>
              `<li><code>${escapeHtml(k)}</code><span>${escapeHtml(v)}</span></li>`
          )
          .join("")}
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
        Yagona Admin Mini App <b>5 ta bot</b> uchun tayyor shablon bilan ishlaydi.
        Har bir botni <b>HTTP Admin Link</b>, <b>HTTP API</b> yoki <b>Neon/PostgreSQL DB</b>
        orqali ulashingiz mumkin:
      </p>
      <ul class="env-list">
        <li><code>ADMIN_IDS</code><span>Admin Telegram ID'lari</span></li>
        <li><code>MINI_APP_URL</code><span>https://...northflank.app/admin</span></li>
        <li><code>BOT1_ADMIN_URL .. BOT4_ADMIN_URL</code><span>Tashqi admin panellar</span></li>
        <li><code>BOT1_API_URL .. BOT4_API_URL</code><span>Bot HTTP API bazasi</span></li>
        <li><code>BOT1_API_KEY .. BOT4_API_KEY</code><span>Bearer / API kalit</span></li>
        <li><code>BOT1_ENDPOINTS .. BOT4_ENDPOINTS</code><span>Users:/api/users,...</span></li>
      </ul>
    `;
    openModal("Yagona Admin Panel sozlamalari", html, "");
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
    if (state.currentBot?.admin_url) {
      $("embed-iframe").src = state.currentBot.admin_url;
    }
  });
  $("embed-open-btn").addEventListener("click", () => {
    const url = state.currentBot?.admin_url;
    if (!url) return;
    if (tg?.openLink) {
      tg.openLink(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  });

  // Modal close
  $("modal-close-btn").addEventListener("click", closeModal);
  $("modal-backdrop").addEventListener("click", (e) => {
    if (e.target === $("modal-backdrop")) closeModal();
  });

  bootstrap();
})();
