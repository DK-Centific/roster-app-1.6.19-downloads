/**
 * In-popup Warm Whisper Manager — Screen B (density) + Screen C (attention).
 * Data: RosterManagerData.getTeamWeekData / peekTeamWeekCache (listTeamWeek + local cache).
 *
 * 1.7.34:
 * - Week capacity is people in the current scope × 40h (6 people → 240, not always 240)
 * - Month capacity stays people × (40h × Mondays). Client tiles use the same rule.
 *
 * 1.7.33:
 * - Browser "View in browser" boots from this file. Chrome blocks the inline
 *   script in manager-app.html, so Screen B used to open with no team hours.
 *
 * 1.7.32:
 * - Client + Admin (and other shared tasks) stay on the selected client tile
 * - Month utilization uses 40h × Mondays in the month (typically 160), not 40h
 *
 * 1.7.31 load path:
 * - Week-mode first paint never waits on neighbor warm
 * - Neighbor warm is prev + next only (max 2), starts ≥400ms after paint
 * - Month remaining weeks fetch with concurrency 2
 * - 15-min timer refreshes the visible week only (no month/neighbor force-warm)
 * - liveOnly / allowMock:false — no demo rows
 */

const SHARED_SUBCATEGORY_NAMES = [
  "admin",
  "training",
  "internal work",
  "internalwork",
  "pto",
  "holiday",
  "meeting",
  "meetings",
];

function isSharedSubcategoryName(projectName) {
  return SHARED_SUBCATEGORY_NAMES.includes(String(projectName || "").trim().toLowerCase());
}

function normalizeClientAliasName(clientCode) {
  const raw = String(clientCode || "").trim();
  if (!raw) return "";
  const compact = raw.replace(/\s+/g, "").toLowerCase();
  const aliases = {
    figureai: "FigureAI",
    issac: "Isaac",
    isaac: "Isaac",
    openai: "OpenAI - Oslo",
    oslo: "OpenAI - Oslo",
    "openai-oslo": "OpenAI - Oslo",
    openaioslo: "OpenAI - Oslo",
  };
  if (aliases[compact]) return aliases[compact];
  return raw;
}

function coerceActiveClientName(clientCode, activeBuckets) {
  if (!clientCode) return null;
  const active = Array.isArray(activeBuckets) ? activeBuckets : [];
  const activeLower = new Map(active.map((b) => [String(b).toLowerCase(), b]));
  const normalized = normalizeClientAliasName(clientCode);
  const direct = activeLower.get(String(normalized).toLowerCase());
  if (direct) return direct;
  const want = String(normalized).replace(/\s+/g, "").toLowerCase();
  for (const [k, v] of activeLower) {
    if (String(k).replace(/\s+/g, "") === want) return v;
  }
  const wantTokens = String(normalized)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  if (wantTokens.length) {
    for (const [k, v] of activeLower) {
      const kTokens = String(k)
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3);
      if (wantTokens.some((t) => kTokens.includes(t) || String(k).toLowerCase().includes(t))) {
        return v;
      }
      if (kTokens.some((t) => want.includes(t))) return v;
    }
  }
  return null;
}

/**
 * Client tile for a project row.
 * Returns a bucket name, or null when the caller should keep matching MetaData.
 * Shared tasks (Admin, Training, …) never fall through MetaData: a saved client
 * stays on that client, and a missing client stays Other.
 */
function bucketClientName(projectName, clientHint, activeBuckets) {
  const hint = String(clientHint || "").trim();
  if (hint) {
    const coerced = coerceActiveClientName(hint, activeBuckets);
    if (coerced) return coerced;
    if (isSharedSubcategoryName(projectName)) return normalizeClientAliasName(hint) || hint;
    return "Other";
  }
  if (isSharedSubcategoryName(projectName)) return "Other";
  return null;
}

/** Per person: week is 40h. Month is 40h × Mondays (default 4 → 160). */
function expectedCapacityHours({ mode, weekHours, monthWeeks, mondayCount } = {}) {
  const week = Number(weekHours) > 0 ? Number(weekHours) : 40;
  if (mode !== "month") return week;
  const fromSummary = Number(monthWeeks);
  if (fromSummary > 0) return week * fromSummary;
  const n = Number(mondayCount);
  if (n > 0) return week * n;
  return week * 4;
}

/**
 * Team or client-tile capacity. Week: people × 40. Month: people × (40 × Mondays).
 * 240 is only the week total when that scope has 6 people — never a fixed stand-in.
 */
function scopedTotalCapacityHours({
  mode,
  peopleCount,
  weekHours,
  monthWeeks,
  mondayCount,
} = {}) {
  const perPerson = expectedCapacityHours({ mode, weekHours, monthWeeks, mondayCount });
  const n = Number(peopleCount);
  const people = Number.isFinite(n) && n > 0 ? n : 0;
  return perPerson * people;
}

(function (global) {
  const EXPECTED = () =>
    Number(global.RosterManagerData?.EXPECTED_WEEK_HOURS) ||
    Number(global.RosterConfig?.expectedWeekHours) ||
    40;
  /** Inputs shared by per-person capacity and headcount × that figure. */
  function capacityInputs() {
    let mondayCount = 0;
    try {
      mondayCount = mondaysInMonth(state.weekId)?.length || 0;
    } catch (_) {
      /* mondaysInMonth may be unavailable during early calls */
    }
    return {
      mode: state.mode,
      weekHours: EXPECTED(),
      monthWeeks: state.data?.summary?.monthWeeks,
      mondayCount,
    };
  }
  /** One person: 40h week, or 40×Mondays-in-month (default 160) in month mode. */
  function expectedCapacity() {
    return expectedCapacityHours(capacityInputs());
  }
  /** Team KPI or one client tile: people in that scope × per-person capacity. */
  function scopeCapacity(peopleCount) {
    return scopedTotalCapacityHours({ ...capacityInputs(), peopleCount });
  }
  function utilAgainstCapacity(hours, capacity) {
    const cap = Number(capacity) || 0;
    if (cap <= 0) return 0;
    return Math.round(((Number(hours) || 0) / cap) * 100);
  }
  const FALLBACK_BUCKETS = ["Benjamin", "Isaac", "Augmodo"];
  /** Brand marks for By Project tiles (Internal Client Code → asset). */
  const CLIENT_LOGO_MAP = {
    Augmodo: "assets/client-logos/augmodo.png",
    Verdi: "assets/client-logos/verdi.png",
    Ocean: "assets/client-logos/ocean.png",
    Isaac: "assets/client-logos/isaac.png",
    FigureAI: "assets/client-logos/figureai.png",
    Benjamin: "assets/client-logos/benjamin.png",
    "OpenAI - Oslo": "assets/client-logos/openai-oslo.png",
    OpenAI: "assets/client-logos/openai-oslo.png",
    Oslo: "assets/client-logos/openai-oslo.png",
  };
  function clientLogoUrl(name) {
    const key = String(name || "")
      .trim()
      .replace(/[–—]/g, "-");
    if (CLIENT_LOGO_MAP[key]) return CLIENT_LOGO_MAP[key];
    // case-insensitive exact match
    const lower = key.toLowerCase();
    for (const [k, url] of Object.entries(CLIENT_LOGO_MAP)) {
      if (k.toLowerCase() === lower) return url;
    }
    // OpenAI Oslo aliases after exact matches so Augmodo/Verdi/etc. stay put.
    if (lower.includes("openai") || lower === "oslo" || lower.startsWith("oslo")) {
      return CLIENT_LOGO_MAP["OpenAI - Oslo"];
    }
    return null;
  }
  const BUCKETS = () => {
    const fromCatalog = state.catalogActiveClients;
    if (Array.isArray(fromCatalog) && fromCatalog.length) return fromCatalog.slice();
    const cfg = global.RosterConfig?.projectBuckets;
    if (Array.isArray(cfg) && cfg.length) return cfg.slice();
    return FALLBACK_BUCKETS.slice();
  };

  const state = {
    screen: "b",
    mode: "week",
    weekId: null,
    data: null,
    loading: false,
    error: null,
    filterStatus: "all",
    filterProject: null,
    search: "",
    highlightId: null,
    expandedPersonId: null,
    loadToken: 0,
    bound: false,
    catalogActiveClients: null,
    catalogProjectToClient: null,
    catalogProjectsByClient: null,
    catalogLoaded: false,
    _metaClickDelegated: false,
    warming: false,
    warmToken: 0,
    refreshTimer: null,
    lastWarmAnchor: null,
  };

  const CACHE_TTL_MS = () =>
    Number(global.RosterManagerData?.TEAM_WEEK_CACHE_TTL_MS) || 15 * 60 * 1000;

  const $ = (sel, root = document) => root.querySelector(sel);

  /** Snap any YYYY-MM-DD to that week's Monday (sheet columns are Monday-keyed). */
  function normalizeWeekId(weekId) {
    const raw = String(weekId || "").trim();
    const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      const dt = new Date(y, mo - 1, d, 12, 0, 0, 0);
      if (!Number.isNaN(dt.getTime())) {
        const day = dt.getDay(); // 0 Sun .. 6 Sat
        const toMon = day === 0 ? -6 : 1 - day;
        dt.setDate(dt.getDate() + toMon);
        const yy = dt.getFullYear();
        const mm = String(dt.getMonth() + 1).padStart(2, "0");
        const dd = String(dt.getDate()).padStart(2, "0");
        return `${yy}-${mm}-${dd}`;
      }
    }
    return (
      global.RosterWeek?.getWeekId?.() ||
      (() => {
        const n = new Date();
        const day = n.getDay();
        const toMon = day === 0 ? -6 : 1 - day;
        n.setDate(n.getDate() + toMon);
        return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
      })()
    );
  }

  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  function hoursBand(total) {
    const t = Number(total) || 0;
    const cap = expectedCapacity();
    // Scale week thresholds (29 / 40) to current capacity (month → ~116 / 160).
    const roseMax = Math.round((29 / 40) * cap);
    if (t < roseMax) return "rose";
    if (t < cap) return "blue";
    return "gold";
  }

  function personTotal(p) {
    return Number(p?.hours?.total ?? p?.total) || 0;
  }

  function personUtil(p) {
    return Math.round((personTotal(p) / expectedCapacity()) * 100);
  }

  function enrichSummary(people, summary) {
    const s = {
      submitted: 0,
      incomplete: 0,
      missing: 0,
      teamHours: 0,
      total: (people || []).length,
      ...(summary || {}),
    };
    if (!summary) {
      for (const p of people || []) {
        s[p.status] = (s[p.status] || 0) + 1;
        s.teamHours += personTotal(p);
      }
      s.total = (people || []).length;
    } else if (s.teamHours == null) {
      s.teamHours = (people || []).reduce((acc, p) => acc + personTotal(p), 0);
    }
    s.teamUtil = utilAgainstCapacity(s.teamHours, scopeCapacity(s.total));
    return s;
  }

  /** Normalize for fuzzy project matching: lower, strip punct, collapse space. */
  function normalizeMatchKey(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function compactMatchKey(s) {
    return normalizeMatchKey(s).replace(/\s+/g, "");
  }

  function levenshtein(a, b) {
    const s = String(a || "");
    const t = String(b || "");
    const n = s.length;
    const m = t.length;
    if (!n) return m;
    if (!m) return n;
    const row = new Array(m + 1);
    for (let j = 0; j <= m; j++) row[j] = j;
    for (let i = 1; i <= n; i++) {
      let prev = row[0];
      row[0] = i;
      for (let j = 1; j <= m; j++) {
        const tmp = row[j];
        const cost = s[i - 1] === t[j - 1] ? 0 : 1;
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + cost);
        prev = tmp;
      }
    }
    return row[m];
  }

  function similarityRatio(a, b) {
    const s = String(a || "");
    const t = String(b || "");
    const maxLen = Math.max(s.length, t.length);
    if (!maxLen) return 1;
    return 1 - levenshtein(s, t) / maxLen;
  }

  /** Normalize roster/MetaData client codes to Active tile labels. */
  function normalizeClientAlias(clientCode) {
    return normalizeClientAliasName(clientCode);
  }

  /**
   * Map a project row → active Internal Client Code tile (or Other).
   * Order:
   *   0) explicit Roster client (col F) when present — wins over MetaData C→B
   *      (Admin/Internal Work/Training are often under Verdi/Ocean/etc. on Roster)
   *   1) exact/CI MetaData project→client
   *   2) fuzzy project keys
   *   3) client substring in project name
   *   4) Other
   * Closed/inactive clients never create tiles (coerced to Other).
   */
  function bucketName(projectName, clientHint) {
    const active = BUCKETS();
    const early = bucketClientName(projectName, clientHint, active);
    if (early) return early;

    const coerceActive = (clientCode) => coerceActiveClientName(clientCode, active);

    const raw = String(projectName || "").trim();
    if (!raw) return "Other";
    const map = state.catalogProjectToClient || {};

    // 1) Exact / case-insensitive hit in projectToClient → active tile or Other
    if (map[raw]) {
      return coerceActive(map[raw]) || "Other";
    }
    const lower = raw.toLowerCase();
    for (const [proj, client] of Object.entries(map)) {
      if (String(proj).toLowerCase() === lower) {
        return coerceActive(client) || "Other";
      }
    }

    // 2) Fuzzy match against MetaData project codes (+ optional projectsByClient)
    const rawNorm = normalizeMatchKey(raw);
    const rawCompact = compactMatchKey(raw);
    const rawTokens = new Set(rawNorm.split(" ").filter((t) => t.length >= 2));
    const candidates = new Map(); // projectKey → client
    for (const [proj, client] of Object.entries(map)) {
      if (proj) candidates.set(String(proj), client);
    }
    const byClient = state.catalogProjectsByClient;
    if (byClient && typeof byClient === "object") {
      for (const [client, list] of Object.entries(byClient)) {
        if (!coerceActive(client)) continue;
        for (const proj of list || []) {
          if (proj && !candidates.has(String(proj))) {
            candidates.set(String(proj), client);
          }
        }
      }
    }

    let best = null; // { score, len, client }
    for (const [proj, client] of candidates) {
      const activeClient = coerceActive(client);
      if (!activeClient) continue; // closed clients must not win fuzzy
      const pNorm = normalizeMatchKey(proj);
      const pCompact = compactMatchKey(proj);
      if (!pNorm && !pCompact) continue;
      let score = 0;
      if (rawNorm && pNorm && rawNorm === pNorm) score = 1;
      else if (rawCompact && pCompact && rawCompact === pCompact) score = 0.98;
      else {
        const minLen = Math.min(rawNorm.length, pNorm.length);
        if (minLen >= 3 && rawNorm && pNorm && (rawNorm.includes(pNorm) || pNorm.includes(rawNorm))) {
          score = Math.max(score, 0.9 + Math.min(0.08, minLen / 100));
        }
        if (rawCompact && pCompact) {
          const cMin = Math.min(rawCompact.length, pCompact.length);
          if (cMin >= 3 && (rawCompact.includes(pCompact) || pCompact.includes(rawCompact))) {
            score = Math.max(score, 0.88 + Math.min(0.08, cMin / 100));
          }
        }
        // Shared significant tokens
        if (rawTokens.size && pNorm) {
          const pTokens = pNorm.split(" ").filter((t) => t.length >= 2);
          const shared = pTokens.filter((t) => rawTokens.has(t));
          if (shared.length) {
            const tokenScore = shared.length / Math.max(rawTokens.size, pTokens.length);
            if (tokenScore >= 0.5) score = Math.max(score, 0.8 + 0.15 * tokenScore);
          }
        }
        // Levenshtein for short codes
        const shortA = rawCompact || rawNorm;
        const shortB = pCompact || pNorm;
        if (shortA && shortB && Math.max(shortA.length, shortB.length) <= 24) {
          const sim = similarityRatio(shortA, shortB);
          if (sim >= 0.78) score = Math.max(score, sim);
        }
      }
      if (score < 0.78) continue;
      const len = Math.max(pNorm.length, pCompact.length);
      if (
        !best ||
        score > best.score + 1e-9 ||
        (Math.abs(score - best.score) < 1e-9 && len > best.len)
      ) {
        best = { score, len, client: activeClient };
      }
    }
    if (best) return best.client;

    // 3) Legacy: project name includes an active client code as substring
    for (const b of active) {
      if (lower.includes(String(b).toLowerCase())) return b;
    }
    return "Other";
  }


  function scrollPeopleIntoView() {
    const target = $("#people-section") || $("#people-body");
    if (!target) return;
    const scroller =
      target.closest(".manager-view") ||
      target.closest("[data-view]") ||
      document.scrollingElement;
    // Prefer scrolling the in-popup manager shell (overflow:auto), not the window.
    if (scroller && scroller !== document.body && scroller !== document.documentElement && scroller.scrollHeight > scroller.clientHeight) {
      const top =
        target.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop -
        8;
      scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    } else {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function projectRollup(people) {
    const names = [...BUCKETS()];
    if (!names.some((n) => String(n).toLowerCase() === "other")) names.push("Other");
    const map = Object.fromEntries(
      names.map((n) => [n, { name: n, hours: 0, people: new Set() }])
    );
    for (const person of people || []) {
      const seen = new Set();
      for (const proj of person.projects || []) {
        const b = bucketName(proj.name, proj.client || proj.clientName);
        const hrs =
          Number(proj.weekTotal) ||
          Number(proj.total) ||
          (Number(proj.ww) || 0) + (Number(proj.sat) || 0) + (Number(proj.sun) || 0);
        if (!map[b]) continue;
        map[b].hours += hrs;
        if (hrs > 0) seen.add(b);
      }
      for (const b of seen) map[b].people.add(person.id);
    }
    const teamSum = (people || []).reduce((s, p) => s + personTotal(p), 0) || 1;
    // Always include Other tile (even at 0h) per David 2026-09-15.
    // Capacity is people who logged hours on that client × this period's per-person hours.
    return names
      .map((n) => {
        const row = map[n];
        const hours = Math.round(row.hours * 10) / 10;
        const peopleCount = row.people.size;
        const cap = scopeCapacity(peopleCount);
        return {
          name: n,
          hours,
          capacity: cap,
          peopleCount,
          sharePct: Math.round((hours / teamSum) * 100),
          util: utilAgainstCapacity(hours, cap),
          band: "cyan",
        };
      });
  }

  function normalizePayload(payload) {
    const people = (payload.people || []).map((p) => {
      const total = personTotal(p);
      return {
        ...p,
        total,
        util: personUtil(p),
      };
    });
    const summary = enrichSummary(people, payload.summary);
    const projects = payload.projects || projectRollup(people);
    return { ...payload, people, summary, projects };
  }

  function formatMonthLabel(weekId) {
    try {
      const [y, m, d] = String(weekId).split("-").map(Number);
      const date = new Date(y, m - 1, d);
      return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(date);
    } catch {
      return weekId || "—";
    }
  }

  function shiftMonth(weekId, months) {
    const [y, m] = String(weekId).split("-").map(Number);
    const target = new Date(y, m - 1 + months, 1);
    const day = target.getDay();
    const diff = day === 0 ? 1 : day === 1 ? 0 : 8 - day;
    target.setDate(target.getDate() + diff);
    const yy = target.getFullYear();
    const mm = String(target.getMonth() + 1).padStart(2, "0");
    const dd = String(target.getDate()).padStart(2, "0");
    return `${yy}-${mm}-${dd}`;
  }

  function currentLabel() {
    if (!state.weekId) return "—";
    if (state.mode === "month") return formatMonthLabel(state.weekId);
    return global.RosterWeek?.formatWeekRange?.(state.weekId) || state.weekId;
  }

  function setStatus(which, html, cls) {
    const el = $(which === "c" ? "#c-status" : "#b-status");
    if (!el) return;
    el.innerHTML = html || "";
    el.className = "status-bar" + (cls ? ` ${cls}` : "");
  }

  function loadingMarkup(label) {
    return `<span class="loader-inline"><span class="loader-spin" aria-hidden="true"></span><span class="loader-label">${label}</span></span>`;
  }

  function setLoadingVisual(on, label) {
    const text = label || "Loading team…";
    ["b-loader", "c-loader"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const lab = el.querySelector(".loader-label");
      if (lab) lab.textContent = text;
      el.classList.toggle("is-on", !!on);
      if (on) el.removeAttribute("hidden");
      else el.setAttribute("hidden", "");
    });
    if (on) {
      setStatus("b", loadingMarkup(text), "");
      setStatus("c", loadingMarkup(text), "");
    }
  }

  /** Soft header indicator only — never blocks interaction / no overlay. */
  function setLoadProgress(parts) {
    // parts: { team?: 'loading'|'done'|'error', catalog?: ..., warm?: ... }
    const bits = [];
    if (parts.team === "loading") bits.push("Team week…");
    else if (parts.team === "done") bits.push("Team week ✓");
    else if (parts.team === "error") bits.push("Team week failed");
    if (parts.catalog === "loading") bits.push("Client catalog…");
    else if (parts.catalog === "done") bits.push("Catalog ✓");
    else if (parts.catalog === "error") bits.push("Catalog failed");
    if (parts.warm === "loading") bits.push("Warming nearby weeks…");
    else if (parts.warm === "done") bits.push("Nearby weeks ready");
    const msg = bits.length ? `Loading: ${bits.join(" · ")}` : "";
    if (msg) setSoftRefreshing(true, msg);
    return msg;
  }

  function setSoftRefreshing(on, label) {
    const text = label || "Refreshing…";
    // Ensure overlays stay off during soft refresh
    ["b-loader", "c-loader"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.remove("is-on");
      el.setAttribute("hidden", "");
    });
    if (on) {
      setStatus("b", loadingMarkup(text), "");
      setStatus("c", loadingMarkup(text), "");
    }
  }

  function renderSkeleton() {
    const body = $("#people-body");
    if (body && !state.data) {
      body.innerHTML = Array.from({ length: 6 })
        .map(
          () =>
            `<tr><td colspan="5"><div class="skeleton" style="height:28px;margin:4px 0"></div></td></tr>`
        )
        .join("");
    }
  }

  function formatAsOf(date = new Date()) {
    try {
      return `As of ${new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      })
        .format(date)
        .toLowerCase()}`;
    } catch {
      const h = date.getHours();
      const m = String(date.getMinutes()).padStart(2, "0");
      const ap = h >= 12 ? "pm" : "am";
      const hh = ((h + 11) % 12) + 1;
      return `As of ${hh}:${m} ${ap}`;
    }
  }

  function touchAsOf(date) {
    const stamp = formatAsOf(date || new Date());
    const el = $("#kpis-asof");
    if (el) el.textContent = stamp;
    const c = $("#c-asof");
    if (c) c.textContent = stamp;
  }

  /** Watchdog/Twilight easeOutCubic — used if CSS @property --pct isn't available. */
  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function prefersReducedMotion() {
    try {
      return !!global.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    } catch (_) {
      return false;
    }
  }

  function supportsPctProperty() {
    try {
      return typeof CSS !== "undefined" && CSS.registerProperty && CSS.supports?.("color", "red");
    } catch (_) {
      return false;
    }
  }

  // Prefer CSS @property animation when the stylesheet registered --pct (Jimmy / Helios).
  const RING_USE_CSS =
    !prefersReducedMotion() &&
    (() => {
      try {
        return !!global.CSS?.supports?.("(color: red)"); // feature-detect CSS broadly; @property checked via computed transition
      } catch (_) {
        return true;
      }
    })();

  function applyRingBand(el, band) {
    el.classList.remove(
      "band-teal",
      "band-cyan",
      "band-amber",
      "band-rose",
      "band-blue",
      "band-gold",
      "util-accent"
    );
    const b = band || "cyan";
    el.classList.add(`band-${b}`);
    if (b === "gold") el.classList.add("util-accent");
  }

  function readRingPct(el) {
    let v = parseFloat(el.style.getPropertyValue("--pct"));
    if (!Number.isFinite(v)) {
      v = parseFloat(getComputedStyle(el).getPropertyValue("--pct"));
    }
    return Number.isFinite(v) ? v : 0;
  }

  /**
   * Smooth ring fill.
   * Primary: Jimmy — @property --pct + 0.5s cubic-bezier(0.23, 1, 0.32, 1).
   * Fallback: Watchdog/Twilight — rAF lerp 700ms easeOutCubic on --pct + label.
   */
  function animateRing(el, pct, band, opts = {}) {
    if (!el) return;
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    applyRingBand(el, band);
    const span = el.querySelector(".pct");
    const fromZero = !!opts.fromZero;
    const staggerMs = Number(opts.staggerMs) || 0;

    const applyFinal = () => {
      el.style.setProperty("--pct", clamped);
      if (span) span.textContent = `${Math.round(clamped)}%`;
    };

    if (prefersReducedMotion()) {
      applyFinal();
      return;
    }

    if (el._ringRaf) {
      cancelAnimationFrame(el._ringRaf);
      el._ringRaf = null;
    }
    if (el._ringTimer) {
      clearTimeout(el._ringTimer);
      el._ringTimer = null;
    }

    const startPct = fromZero ? 0 : readRingPct(el);
    const startLabel = fromZero
      ? 0
      : span
        ? parseFloat(span.textContent) || startPct
        : startPct;

    const run = () => {
      // CSS path: snap to start, then next frames set target so transition runs
      el.style.setProperty("--pct", startPct);
      if (span) span.textContent = `${Math.round(startLabel)}%`;

      const kick = () => {
        el.style.setProperty("--pct", clamped);
        // Label: short rAF tween so % isn't a hard cut (Watchdog center-text pattern)
        const t0 = performance.now();
        const dur = 500;
        const tick = (now) => {
          const u = Math.min(1, (now - t0) / dur);
          const e = easeOutCubic(u);
          if (span) {
            span.textContent = `${Math.round(startLabel + (clamped - startLabel) * e)}%`;
          }
          if (u < 1) el._ringRaf = requestAnimationFrame(tick);
          else {
            el._ringRaf = null;
            if (span) span.textContent = `${Math.round(clamped)}%`;
          }
        };
        el._ringRaf = requestAnimationFrame(tick);
      };

      // Double rAF so first paint at 0 (or prior) commits before target (Jimmy)
      requestAnimationFrame(() => requestAnimationFrame(kick));
    };

    if (staggerMs > 0) {
      el._ringTimer = setTimeout(run, staggerMs);
    } else {
      run();
    }
  }

  function setRing(el, pct, band) {
    animateRing(el, pct, band);
  }

  function sheetBase() {
    return global.RosterConfig?.sheetUrl || "";
  }

  function openUrl(url) {
    if (!url) return;
    if (global.chrome?.tabs?.create) {
      chrome.tabs.create({ url });
    } else {
      window.open(url, "_blank", "noopener");
    }
  }


  function applySurfaceSize(screen) {
    const full = isManagerAppSurface();
    const html = document.documentElement;
    const body = document.body;
    if (!body) return;
    if (full) {
      // manager-app browser tab: always full viewport, clear any leftover inline sizes
      html.style.width = "";
      html.style.maxWidth = "";
      html.style.minWidth = "";
      html.style.height = "";
      body.style.width = "";
      body.style.maxWidth = "";
      body.style.minWidth = "";
      body.style.height = "";
      body.style.overflowX = "";
      const metaView = $("#manager-meta-view");
      const bView = $("#manager-b-view");
      const cView = $("#manager-c-view");
      [metaView, bView, cView].forEach((el) => {
        if (!el) return;
        if (screen === "meta" && el.id === "manager-meta-view") {
          el.style.width = "100%";
          el.style.maxWidth = "none";
          el.style.minWidth = "0";
          el.style.height = "100vh";
          el.style.minHeight = "100vh";
        } else if (el.id === "manager-meta-view") {
          el.style.width = "";
          el.style.maxWidth = "";
          el.style.height = "";
          el.style.minHeight = "";
        }
      });
      return;
    }
    // Popup: ask popup.js to apply intended chrome size when available
    if (typeof global.applyPopupSurfaceSize === "function") {
      const map = { b: "manager-b", c: "manager-c", meta: "manager-meta" };
      global.applyPopupSurfaceSize(map[screen] || screen);
    } else if (typeof global.clearMetaPopupLock === "function" && screen !== "meta") {
      global.clearMetaPopupLock();
    }
    // Fallback inline for popup when setView was skipped (meta-cancel → showScreen("b"))
    if (screen === "meta") {
      html.style.width = "560px";
      html.style.maxWidth = "560px";
      body.style.width = "560px";
      body.style.maxWidth = "560px";
      body.style.minWidth = "360px";
      body.style.overflowX = "hidden";
    } else {
      html.style.width = "";
      html.style.maxWidth = "";
      body.style.width = "";
      body.style.maxWidth = "";
      body.style.minWidth = "";
      body.style.overflowX = "";
      const metaView = $("#manager-meta-view");
      if (metaView) {
        metaView.style.width = "";
        metaView.style.maxWidth = "";
        metaView.style.height = "";
        metaView.style.minHeight = "";
        metaView.style.display = "none";
      }
    }
    try {
      // Force Chrome to remeasure popup
      body.style.display = "none";
      void body.offsetHeight;
      body.style.display = "";
    } catch (_) {}
  }

  function isManagerAppSurface() {
    return (
      document.body?.dataset?.surface === "manager-app" ||
      document.documentElement?.dataset?.surface === "manager-app"
    );
  }

  function openEditClientsSurface() {
    // Always stay inside the extension UI (popup or manager-app page) — never open a tab.
    try {
      if (isManagerAppSurface()) {
        showScreen("meta");
        applySurfaceSize("meta");
        return;
      }
      if (typeof global.RosterPopupSetView === "function") {
        global.RosterPopupSetView("manager-meta");
        return;
      }
      showScreen("meta");
      applySurfaceSize("meta");
    } catch (err) {
      console.warn("Edit clients open failed", err);
      showScreen("meta");
      applySurfaceSize("meta");
    }
  }

  function persistLastScreen(screen) {
    if (screen !== "b" && screen !== "c") return;
    try {
      chrome.storage?.local?.set?.({ rosterManagerLastScreen: screen });
    } catch (_) {
      /* ignore */
    }
  }

  function goView(name) {
    const isNudgeish =
      name === "nudge" || name === "planner" || name === "reminder";
    if (isNudgeish && isManagerAppSurface()) {
      try {
        window.close();
      } catch (_) {
        /* ignore */
      }
      return;
    }
    if (name === "manager-b" || name === "b") persistLastScreen("b");
    if (name === "manager-c" || name === "c") persistLastScreen("c");
    if (typeof global.RosterPopupSetView === "function") {
      global.RosterPopupSetView(name);
    } else {
      showScreen(
        name === "manager-b" || name === "b"
          ? "b"
          : name === "manager-c" || name === "c"
            ? "c"
            : name === "manager-meta" || name === "meta"
              ? "meta"
              : name
      );
    }
  }

  function showScreen(name) {
    try {
      bind();
    } catch (err) {
      console.warn("Manager bind failed", err);
    }
    const next =
      name === "c" || name === "manager-c"
        ? "c"
        : name === "meta" || name === "manager-meta"
          ? "meta"
          : name === "b" || name === "manager-b"
            ? "b"
            : name;
    state.screen = next;
    if (next === "b" || next === "c") persistLastScreen(next);
    const cView = $("#manager-c-view");
    const bView = $("#manager-b-view");
    const metaView = $("#manager-meta-view");
    if (cView) {
      cView.hidden = next !== "c";
      cView.classList.toggle("active", next === "c");
    }
    if (bView) {
      bView.hidden = next !== "b";
      bView.classList.toggle("active", next === "b");
    }
    if (metaView) {
      const on = next === "meta";
      metaView.hidden = !on;
      metaView.classList.toggle("active", on);
      // Beat any CSS specificity fights (dead-click symptom: click OK, view never paints)
      metaView.style.display = on ? "flex" : "none";
      if (on) {
        const full = isManagerAppSurface();
        metaView.style.flexDirection = "column";
        metaView.style.minHeight = full ? "100vh" : "0";
        metaView.style.height = full ? "100vh" : "100%";
        metaView.style.width = full ? "100%" : "560px";
        metaView.style.maxWidth = full ? "none" : "560px";
        metaView.style.minWidth = "0";
        metaView.style.overflow = "hidden";
        metaView.style.overflowX = "hidden";
        metaView.style.boxSizing = "border-box";
      } else {
        metaView.style.minHeight = "";
        metaView.style.height = "";
        metaView.style.width = "";
        metaView.style.maxWidth = "";
        metaView.style.minWidth = "";
        metaView.style.overflow = "";
        metaView.style.boxSizing = "";
      }
    }
    // Per-screen display: never leave B/C stuck at display:none after leaving meta
    if (bView) {
      if (next === "b") {
        bView.style.display = "";
        bView.hidden = false;
      } else if (next === "meta") {
        bView.style.display = "none";
        bView.hidden = true;
      } else {
        bView.style.display = "none";
        bView.hidden = true;
      }
    }
    if (cView) {
      if (next === "c") {
        cView.style.display = "";
        cView.hidden = false;
      } else if (next === "meta") {
        cView.style.display = "none";
        cView.hidden = true;
      } else {
        cView.style.display = "none";
        cView.hidden = true;
      }
    }

    if (document.body) {
      document.body.dataset.view =
        next === "c"
          ? "manager-c"
          : next === "meta"
            ? "manager-meta"
            : next === "b"
              ? "manager-b"
              : document.body.dataset.view;
      document.documentElement.dataset.view = document.body.dataset.view;
    }
    applySurfaceSize(next);
    if (typeof global.RosterPopupSetView === "function" && !isManagerAppSurface()) {
      // Keep popup.js size helpers in sync when showScreen is called directly (Back from meta)
      try {
        if (next === "b" || next === "c" || next === "meta") {
          global.applyPopupSurfaceSize?.(
            next === "meta" ? "manager-meta" : next === "c" ? "manager-c" : "manager-b"
          );
        }
      } catch (_) {}
    }
    if (next === "b" || next === "c") {
      ensureData(false);
      render();
    }
    if (next === "meta") {
      state.loading = false;
      setLoadingVisual(false);
      setSoftRefreshing(false);
      state.loadToken += 1;
      state.warmToken += 1;
      try {
        openMetaEditor();
      } catch (err) {
        console.warn("openMetaEditor failed", err);
        setMetaStatus(err?.message || String(err), true);
      }
    }
  }

  function applyClientCatalog(catalog, { rerender = true } = {}) {
    if (!catalog?.ok) return false;
    const active = Array.isArray(catalog.activeClients)
      ? catalog.activeClients.filter(Boolean)
      : [];
    state.catalogActiveClients = active.length ? active : null;
    state.catalogProjectToClient =
      catalog.projectToClient && typeof catalog.projectToClient === "object"
        ? catalog.projectToClient
        : {};
    state.catalogProjectsByClient =
      catalog.projectsByClient && typeof catalog.projectsByClient === "object"
        ? catalog.projectsByClient
        : null;
    if (rerender && state.data && Array.isArray(state.data.people)) {
      state.data = {
        ...state.data,
        projects: projectRollup(state.data.people),
      };
      render();
    }
    return true;
  }

  async function ensureClientCatalog(force = false) {
    if (state.catalogLoaded && !force) return;
    // Prefer last-known local catalog immediately for By Project tiles
    try {
      const peeked = await global.RosterManagerData?.peekClientCatalog?.();
      if (peeked?.ok) {
        applyClientCatalog(peeked, { rerender: true });
      }
    } catch (_) {
      /* ignore */
    }
    try {
      const catalog =
        (await global.RosterManagerData?.fetchClientCatalog?.(force)) || null;
      if (catalog?.ok) {
        applyClientCatalog(catalog, { rerender: true });
      }
    } catch (err) {
      console.warn("Manager client catalog load failed", err);
    } finally {
      state.catalogLoaded = true;
    }
  }


  function mondaysInMonth(weekId) {
    const [y, m] = String(weekId).split("-").map(Number);
    const mondays = [];
    const first = new Date(y, m - 1, 1);
    let monday = new Date(first);
    const day = monday.getDay();
    const diff = day === 0 ? 1 : day === 1 ? 0 : 8 - day;
    monday.setDate(monday.getDate() + diff);
    if (monday.getMonth() !== m - 1) monday.setDate(monday.getDate() + 7);
    while (monday.getMonth() === m - 1) {
      mondays.push(monday.toISOString().slice(0, 10));
      monday = new Date(monday);
      monday.setDate(monday.getDate() + 7);
    }
    return mondays;
  }

  function loadPolicy() {
    return global.RosterManagerLoadPolicy || {
      WARM_DELAY_MS: 400,
      MONTH_CONCURRENCY: 2,
      neighborWeekIds(weekId, shiftWeekId) {
        if (!shiftWeekId || !weekId) return [];
        return [shiftWeekId(weekId, -1), shiftWeekId(weekId, 1)].filter(
          (id) => id && id !== weekId
        );
      },
      shouldWarmNeighbors({ fromTimer, mode } = {}) {
        return !fromTimer && mode !== "month";
      },
      shouldForceMonthAggregate({ fromTimer, force } = {}) {
        return !fromTimer && !!force;
      },
      async mapWithConcurrency(items, limit, worker) {
        const list = Array.isArray(items) ? items : [];
        const n = Math.max(1, Number(limit) || 1);
        const results = new Array(list.length);
        let next = 0;
        async function run() {
          while (next < list.length) {
            const i = next++;
            results[i] = await worker(list[i], i);
          }
        }
        const runners = [];
        for (let i = 0; i < Math.min(n, list.length); i++) runners.push(run());
        await Promise.all(runners);
        return results;
      },
    };
  }

  /** Week-mode warm targets: previous and next Monday only (never full-month). */
  function neighborWeekIds(weekId) {
    return loadPolicy().neighborWeekIds(weekId, global.RosterWeek?.shiftWeekId);
  }

  function cacheIsFresh(payload) {
    if (!payload) return false;
    const saved = Number(payload._cacheSavedAt) || 0;
    if (!saved) return false;
    return Date.now() - saved < CACHE_TTL_MS();
  }

  /**
   * Background warm: previous + next week only (max 2).
   * Starts after first paint. Never blocks Screen B.
   */
  async function warmNeighborhood(anchorWeekId, { force = false } = {}) {
    if (!global.RosterManagerData?.getTeamWeekData || !anchorWeekId) return;
    const token = ++state.warmToken;
    state.warming = true;
    setLoadProgress({
      team: state.data?.people?.length ? "done" : "loading",
      catalog: state.catalogLoaded ? "done" : "loading",
      warm: "loading",
    });
    state.lastWarmAnchor = anchorWeekId;
    const targets = neighborWeekIds(anchorWeekId).slice(0, 2);
    let warmed = 0;
    try {
      const need = [];
      for (const wid of targets) {
        if (token !== state.warmToken) return;
        if (state.screen === "meta") return;
        if (!force) {
          const peek = await global.RosterManagerData.peekTeamWeekCache(wid);
          if (peek?.people && cacheIsFresh(peek)) continue;
        }
        need.push(wid);
      }
      if (need.length && global.RosterManagerData.getTeamWeekBatch) {
        try {
          await global.RosterManagerData.getTeamWeekBatch(need, {
            force: !!force,
            liveOnly: true,
            allowMock: false,
          });
          warmed += need.length;
        } catch (err) {
          console.warn("warm batch failed", err);
        }
      } else {
        for (const wid of need) {
          if (token !== state.warmToken) return;
          if (state.screen === "meta") return;
          try {
            await global.RosterManagerData.getTeamWeekData(wid, {
              force: !!force,
              liveOnly: true,
              allowMock: false,
            });
            warmed += 1;
          } catch (err) {
            console.warn("warm week failed", wid, err);
          }
        }
      }
      if (token === state.warmToken && warmed && state.mode === "week" && !state.loading) {
        const el = $("#b-status");
        if (el && !el.textContent.includes("neighbors ready")) {
          const tip = document.createElement("span");
          tip.className = "muted";
          tip.style.marginLeft = "8px";
          tip.textContent = "· neighbors ready";
          el.appendChild(tip);
        }
      }
    } finally {
      if (token === state.warmToken) {
        state.warming = false;
        setLoadProgress({
          team: "done",
          catalog: state.catalogLoaded ? "done" : "loading",
          warm: "done",
        });
        // Clear soft status after a beat if nothing else loading
        setTimeout(() => {
          if (token === state.warmToken && !state.loading && state.catalogLoaded) {
            setSoftRefreshing(false);
          }
        }, 1200);
      }
    }
  }

  function scheduleWarm(anchorWeekId, opts) {
    const delay = Number(loadPolicy().WARM_DELAY_MS) || 400;
    setTimeout(() => {
      warmNeighborhood(anchorWeekId, opts).catch((e) =>
        console.warn("warmNeighborhood", e)
      );
    }, delay);
  }

  function ensureRefreshTimer() {
    if (state.refreshTimer) return;
    const ms = CACHE_TTL_MS();
    state.refreshTimer = setInterval(() => {
      if (document.hidden) return;
      if (!state.weekId || state.loading) return;
      // Soft refresh of the visible week only — do not force-warm neighbors.
      ensureData(true, { fromTimer: true });
    }, ms);
  }

  async function peekMonthFromCache(weekId) {
    if (!global.RosterManagerData?.peekTeamWeekCache) return null;
    const [y, m] = String(weekId).split("-").map(Number);
    const mondays = [];
    const first = new Date(y, m - 1, 1);
    let monday = new Date(first);
    const day = monday.getDay();
    const diff = day === 0 ? 1 : day === 1 ? 0 : 8 - day;
    monday.setDate(monday.getDate() + diff);
    if (monday.getMonth() !== m - 1) monday.setDate(monday.getDate() + 7);
    while (monday.getMonth() === m - 1) {
      mondays.push(monday.toISOString().slice(0, 10));
      monday = new Date(monday);
      monday.setDate(monday.getDate() + 7);
    }
    const byId = new Map();
    let any = false;
    for (const wid of mondays) {
      const week = await global.RosterManagerData.peekTeamWeekCache(wid);
      if (!week?.people?.length) continue;
      any = true;
      for (const p of week.people) {
        const prev = byId.get(p.id);
        if (!prev) {
          byId.set(p.id, {
            ...p,
            hours: { ...p.hours },
            projects: (p.projects || []).map((x) => ({ ...x })),
          });
        } else {
          prev.hours.ww = (Number(prev.hours?.ww) || 0) + (Number(p.hours?.ww) || 0);
          prev.hours.sat = (Number(prev.hours?.sat) || 0) + (Number(p.hours?.sat) || 0);
          prev.hours.sun = (Number(prev.hours?.sun) || 0) + (Number(p.hours?.sun) || 0);
          prev.hours.total =
            (Number(prev.hours?.total) || 0) + (Number(p.hours?.total) || 0);
          const projMap = new Map((prev.projects || []).map((x) => [x.name, x]));
          for (const proj of p.projects || []) {
            const cur = projMap.get(proj.name);
            if (!cur) {
              projMap.set(proj.name, { ...proj });
            } else {
              cur.ww = (Number(cur.ww) || 0) + (Number(proj.ww) || 0);
              cur.sat = (Number(cur.sat) || 0) + (Number(proj.sat) || 0);
              cur.sun = (Number(cur.sun) || 0) + (Number(proj.sun) || 0);
            }
          }
          prev.projects = [...projMap.values()];
        }
      }
    }
    if (!any) return null;
    const people = [...byId.values()];
    return {
      weekId,
      people,
      summary: enrichSummary(people),
      source: "cache",
      timing: { path: "month-cache-peek" },
    };
  }

  async function ensureData(force = false, opts = {}) {
    if (state.screen === "meta" && !opts.allowOnMeta) return;
    state.weekId = normalizeWeekId(state.weekId || global.RosterWeek?.getWeekId?.());
    if (state.loading && !opts.fromTimer) return;
    const token = ++state.loadToken;
    state.loading = true;
    state.error = null;
    ensureRefreshTimer();

    // Catalog never blocks first paint — apply when ready
    let catalogState = "loading";
    const catalogPromise = ensureClientCatalog(!!force)
      .then(() => {
        catalogState = "done";
        if (token === state.loadToken) {
          setLoadProgress({
            team: state.data?.people?.length ? "done" : state.loading ? "loading" : "done",
            catalog: "done",
            warm: state.warming ? "loading" : undefined,
          });
        }
      })
      .catch((err) => {
        catalogState = "error";
        console.warn("Manager client catalog load failed", err);
        if (token === state.loadToken) {
          setLoadProgress({
            team: state.data?.people?.length ? "done" : "loading",
            catalog: "error",
          });
        }
      });

    let paintedFromCache = false;
    try {
      if (state.mode === "week" && global.RosterManagerData?.peekTeamWeekCache) {
        const stale = await global.RosterManagerData.peekTeamWeekCache(state.weekId);
        if (token !== state.loadToken) return;
        if (stale && Array.isArray(stale.people) && stale.source !== "mock") {
          state.data = normalizePayload({ ...stale, source: "cache", weekId: state.weekId });
          paintedFromCache = true;
          setLoadProgress({ team: "done", catalog: "loading" });
          render();
        }
      } else if (state.mode === "month") {
        const monthPeek = await peekMonthFromCache(state.weekId);
        if (token !== state.loadToken) return;
        if (monthPeek?.people?.length) {
          state.data = normalizePayload(monthPeek);
          paintedFromCache = true;
          render();
        }
      }
    } catch (_) {
      /* ignore peek errors */
    }

    const cacheFresh = paintedFromCache && cacheIsFresh(state.data) && !force;

    if (!paintedFromCache) {
      setLoadingVisual(true, "Loading team week from sheet…");
      setLoadProgress({ team: "loading", catalog: "loading" });
      renderSkeleton();
    } else {
      // Interactive immediately from cache — soft refresh in background
      state.loading = false;
      setLoadingVisual(false);
      if (!cacheFresh) {
        setSoftRefreshing(true, opts.fromTimer ? "Updating…" : "Refreshing…");
      }
      // Warm neighbors without waiting — week mode only, never on the 15-min timer
      if (loadPolicy().shouldWarmNeighbors({ fromTimer: !!opts.fromTimer, mode: state.mode })) {
        scheduleWarm(state.weekId, { force: false });
      }
      if (cacheFresh) {
        // Still refresh catalog quietly; skip network week fetch
        catalogPromise.finally(() => {
          if (token === state.loadToken) setSoftRefreshing(false);
        });
        return;
      }
    }

    try {
      const t0 = performance.now();
      let payload;
      if (state.mode === "month") {
        if (opts.fromTimer) {
          const currentWeek =
            global.RosterWeek?.getWeekId?.() ||
            state.weekId ||
            new Date().toISOString().slice(0, 10);
          const monthIds = mondaysInMonth(state.weekId);
          const visible = monthIds.includes(currentWeek)
            ? currentWeek
            : monthIds[0] || state.weekId;
          await global.RosterManagerData.getTeamWeekData(visible, {
            force: true,
            liveOnly: true,
            allowMock: false,
          });
          payload =
            (await peekMonthFromCache(state.weekId)) ||
            (await global.RosterManagerData.getTeamWeekData(visible, {
              liveOnly: true,
              allowMock: false,
            }));
        } else if (paintedFromCache && !force) {
          payload = await peekMonthFromCache(state.weekId);
          if (!payload?.people?.length) {
            payload = await loadMonthAggregate(state.weekId, false);
          }
        } else {
          const currentWeek =
            global.RosterWeek?.getWeekId?.() ||
            state.weekId ||
            new Date().toISOString().slice(0, 10);
          const monthIds = mondaysInMonth(state.weekId);
          const priority =
            monthIds.includes(currentWeek) ? currentWeek : monthIds[0] || state.weekId;
          payload = await global.RosterManagerData.getTeamWeekData(priority, {
            force: !!force,
            liveOnly: true,
            allowMock: false,
          });
          if (token !== state.loadToken) return;
          if (payload) {
            // Paint priority week ASAP (month aggregate continues after unlock)
            const earlyPeople = payload.people || [];
            if (earlyPeople.length) {
              state.data = normalizePayload({
                ...payload,
                weekId: state.weekId,
                summary: enrichSummary(earlyPeople),
              });
              render();
              state.loading = false;
              setLoadingVisual(false);
              setSoftRefreshing(true, "Loading rest of month…");
            }
          }
          const rest = await loadMonthAggregate(
            state.weekId,
            loadPolicy().shouldForceMonthAggregate({
              fromTimer: !!opts.fromTimer,
              force: !!force,
            })
          );
          payload = rest || payload;
        }
      } else {
        // Prefer local cache (even if we'll soft-refresh). Only force network when
        // no usable cache or explicit force/timer.
        setLoadProgress({
          team: paintedFromCache ? "done" : "loading",
          catalog: state.catalogLoaded ? "done" : "loading",
        });
        payload = await global.RosterManagerData.getTeamWeekData(state.weekId, {
          force: !!force || !paintedFromCache,
          liveOnly: true,
          allowMock: false,
        });
        if (payload?.source === "mock") {
          throw new Error("Refusing mock/demo team data — live sheet required");
        }
      }
      if (token !== state.loadToken) return;

      if (payload) {
        state.data = normalizePayload(payload);
      }
      // Unlock UI as soon as week payload is ready — do NOT wait on catalog
      state.loading = false;
      setLoadingVisual(false);
      render();

      const wall = Math.round(performance.now() - t0);
      const timing = (payload && payload.timing) || {};
      const src =
        !payload
          ? "cache"
          : payload.source === "local-cache" || payload.source === "cache"
            ? "cached"
            : payload.source === "mock"
              ? "mock fallback"
              : timing.scriptCached || String(payload.source || "").includes("cache")
                ? "Apps Script cache"
                : "live sheet";
      const n = (payload && payload.people?.length) || state.data?.people?.length || 0;
      const msPart = timing.ms != null ? `${timing.ms}ms` : `${wall}ms`;
      const path = timing.path ? ` · ${timing.path}` : "";
      const still = [];
      if (catalogState === "loading") still.push("client catalog");
      if (state.warming) still.push("nearby weeks");
      const stillMsg = still.length
        ? ` · <span class="muted">Still loading: ${still.join(", ")}</span>`
        : "";
      setStatus(
        "b",
        `<span class="ok">Loaded ${n} people · ${src} · ${msPart}${path}</span>${stillMsg}`,
        ""
      );
      setStatus(
        "c",
        `<span class="ok">${n} people · ${src} · ${msPart}</span>${stillMsg}`,
        ""
      );
      setLoadProgress({
        team: "done",
        catalog: catalogState === "done" ? "done" : catalogState === "error" ? "error" : "loading",
        warm: state.warming ? "loading" : undefined,
      });

      if (
        loadPolicy().shouldWarmNeighbors({ fromTimer: !!opts.fromTimer, mode: state.mode })
      ) {
        scheduleWarm(state.weekId, { force: false });
      }

      // Catalog finishes in background; re-render tiles when it lands
      catalogPromise.finally(() => {
        if (token !== state.loadToken) return;
        if (state.screen === "meta") return;
        setSoftRefreshing(false);
        if (state.data?.people) render();
      });
    } catch (err) {
      console.warn("Manager popup load failed", err);
      if (token !== state.loadToken) return;
      state.error = err?.message || String(err);
      // Never paint mock/demo people (10-row SAMPLE). Keep prior real cache or empty + retry.
      if (!paintedFromCache || !state.data?.people?.length || state.data?.source === "mock") {
        state.data = normalizePayload({ people: [], summary: enrichSummary([]), source: "error" });
      }
      setStatus(
        "b",
        `<span class="err">Could not load live team data (${escapeHtml(state.error)}). No demo data shown.</span>
         <button type="button" class="btn ghost" id="retry-load" style="height:28px">Retry</button>`,
        ""
      );
      setStatus(
        "c",
        `<span class="err">Live fetch failed. <button type="button" class="btn ghost" id="retry-load-c" style="height:28px">Retry</button></span>`,
        ""
      );
      $("#retry-load")?.addEventListener("click", () => ensureData(true));
      $("#retry-load-c")?.addEventListener("click", () => ensureData(true));
    } finally {
      if (token === state.loadToken) {
        state.loading = false;
        setLoadingVisual(false);
        if (state.screen !== "meta") {
          setSoftRefreshing(false);
          render();
        }
      }
    }
  }

  async function loadMonthAggregate(weekId, force) {
    const [y, m] = String(weekId).split("-").map(Number);
    const mondays = [];
    const first = new Date(y, m - 1, 1);
    let monday = new Date(first);
    const day = monday.getDay();
    const diff = day === 0 ? 1 : day === 1 ? 0 : 8 - day;
    monday.setDate(monday.getDate() + diff);
    if (monday.getMonth() !== m - 1) monday.setDate(monday.getDate() + 7);
    while (monday.getMonth() === m - 1) {
      const id = monday.toISOString().slice(0, 10);
      mondays.push(id);
      monday = new Date(monday);
      monday.setDate(monday.getDate() + 7);
    }
    const byId = new Map();
    let source = "live";
    const t0 = performance.now();
    const limit = Number(loadPolicy().MONTH_CONCURRENCY) || 2;
    const weeks = await loadPolicy().mapWithConcurrency(mondays, limit, (wid) =>
      global.RosterManagerData.getTeamWeekData(wid, {
        force: !!force,
        liveOnly: true,
        allowMock: false,
      })
    );
    for (const week of weeks) {
      if (!week) continue;
      if (week.source === "mock") {
        throw new Error("Refusing mock/demo team data — live sheet required");
      }
      for (const p of week.people || []) {
        const prev = byId.get(p.id);
        if (!prev) {
          byId.set(p.id, {
            ...p,
            hours: { ...p.hours },
            projects: (p.projects || []).map((x) => ({ ...x })),
          });
        } else {
          prev.hours.ww += Number(p.hours?.ww) || 0;
          prev.hours.sat += Number(p.hours?.sat) || 0;
          prev.hours.sun += Number(p.hours?.sun) || 0;
          prev.hours.total += Number(p.hours?.total) || 0;
          const projMap = new Map(prev.projects.map((x) => [x.name, x]));
          for (const pr of p.projects || []) {
            const cur = projMap.get(pr.name);
            if (cur) {
              cur.ww += Number(pr.ww) || 0;
              cur.sat += Number(pr.sat) || 0;
              cur.sun += Number(pr.sun) || 0;
              cur.total += Number(pr.total) || 0;
            } else {
              prev.projects.push({ ...pr });
            }
          }
        }
      }
    }
    const people = [...byId.values()].map((p) => {
      const status = global.RosterManagerData.classifyStatus(p.hours);
      return { ...p, status };
    });
    const summary = enrichSummary(people);
    summary.monthWeeks = mondays.length;
    return {
      weekId,
      people,
      summary,
      projects: projectRollup(people),
      source,
      timing: { ms: Math.round(performance.now() - t0), path: `month-${mondays.length}w` },
    };
  }


  function projectHours(pr) {
    return (
      Number(pr?.weekTotal) ||
      Number(pr?.total) ||
      (Number(pr?.ww) || 0) + (Number(pr?.sat) || 0) + (Number(pr?.sun) || 0)
    );
  }

  /** Hours for one person that roll into a By Project tile (active client / Other). */
  function personProjectBucketHours(person, bucket) {
    if (!bucket) return personTotal(person);
    let sum = 0;
    for (const pr of person?.projects || []) {
      const hrs = projectHours(pr);
      if (hrs <= 0) continue;
      if (bucketName(pr.name, pr.client || pr.clientName) === bucket) sum += hrs;
    }
    return Math.round(sum * 10) / 10;
  }

  function personDisplayHours(person) {
    if (state.filterProject) return personProjectBucketHours(person, state.filterProject);
    return personTotal(person);
  }

  function personDisplayUtil(person) {
    return Math.round((personDisplayHours(person) / expectedCapacity()) * 100);
  }

  /** KPI (status) is the main filter → scopes project tiles and people. */
  function statusScopedPeople(people) {
    const list = people || [];
    if (state.filterStatus === "all") return list.slice();
    return list.filter((p) => p.status === state.filterStatus);
  }

  /** Project tile filter → scopes people (and KPI numbers when active). */
  function projectScopedPeople(people) {
    const list = people || [];
    if (!state.filterProject) return list.slice();
    return list.filter(
      (p) => personProjectBucketHours(p, state.filterProject) > 0
    );
  }

  /**
   * Cascade: KPI → Projects → People.
   * KPIs + util recalculate for the same scoped pool (status then project).
   * Hours in util/teamHours use project-bucket hours when a project tile is active.
   */
  function scopedSummary(people) {
    const s = {
      submitted: 0,
      incomplete: 0,
      missing: 0,
      teamHours: 0,
      total: 0,
    };
    for (const p of people || []) {
      s[p.status] = (s[p.status] || 0) + 1;
      s.teamHours += personDisplayHours(p);
      s.total += 1;
    }
    s.teamUtil = utilAgainstCapacity(s.teamHours, scopeCapacity(s.total));
    return s;
  }

  function cascadePools() {
    const all = state.data?.people || [];
    const afterKpi = statusScopedPeople(all);
    const afterProject = projectScopedPeople(afterKpi);
    return { all, afterKpi, afterProject };
  }

  function visiblePeople() {
    const { afterProject } = cascadePools();
    const q = state.search.trim().toLowerCase();
    if (!q) return afterProject;
    return afterProject.filter((p) =>
      String(p.displayName || "").toLowerCase().includes(q)
    );
  }

  function personDetailHours(pr) {
    return projectHours(pr);
  }

  /** Expandable project-hours breakdown for a person (full split, even if By Project filter is on). */
  function resolveProjectClient(pr) {
    const direct = pr?.client || pr?.clientName;
    if (direct) {
      const bucket = bucketName(pr?.name, direct);
      return bucket !== "Other" ? bucket : String(direct);
    }
    const name = String(pr?.name || "").trim();
    if (!name) return "";
    if (isSharedSubcategoryName(name)) return "";
    const map = state.catalogProjectToClient;
    if (map && typeof map === "object") {
      const hit = map[name] || map[name.toLowerCase()];
      if (hit) return String(hit);
      // case-insensitive fallback
      const lower = name.toLowerCase();
      for (const key of Object.keys(map)) {
        if (String(key).toLowerCase() === lower) return String(map[key]);
      }
    }
    return "";
  }

  function renderPersonDetailRow(p) {
    const projects = [...(p.projects || [])]
      .map((pr) => ({
        name: pr.name || "Untitled",
        client: resolveProjectClient(pr),
        hours: personDetailHours(pr),
      }))
      .filter((pr) => pr.hours > 0)
      .sort((a, b) => b.hours - a.hours);
    let listHtml;
    if (!projects.length) {
      listHtml = `<div class="person-detail-empty">No project hours this week</div>`;
    } else {
      listHtml = `<div class="person-detail-list">${projects
        .map((pr) => {
          const clientBit = pr.client
            ? `<span class="pd-client">${escapeHtml(pr.client)}</span><span class="pd-sep">·</span>`
            : "";
          return `<div class="person-detail-item">
            <span class="pd-name">${clientBit}<span class="pd-project">${escapeHtml(pr.name)}</span></span>
            <span class="pd-hours">${fmtHours(pr.hours)}h</span>
          </div>`;
        })
        .join("")}</div>`;
    }
    const note = state.filterProject
      ? `<div class="person-detail-note">Full split · row total shows ${escapeHtml(state.filterProject)} only</div>`
      : "";
    return `<tr class="person-detail" data-for="${escapeAttr(p.id)}">
      <td colspan="5">
        <div class="person-detail-inner">
          <div class="person-detail-card">
            <div class="person-detail-head">Project hours</div>
            ${note}
            ${listHtml}
          </div>
        </div>
      </td>
    </tr>`;
  }

  function togglePersonExpand(id) {
    state.expandedPersonId = state.expandedPersonId === id ? null : id;
    renderB();
  }

  function renderB() {
    const dateLabel = $("#b-date-label");
    if (dateLabel) dateLabel.textContent = currentLabel();
    $$("#manager-b-view .seg button").forEach((b) =>
      b.classList.toggle("active", b.dataset.mode === state.mode)
    );

    const pools = cascadePools();
    const setText = (id, val) => {
      const el = $(id);
      if (el) el.textContent = val;
    };

    // KPI tile VALUES never change on status click — always show full-team counts.
    // (Status click only highlights + filters Projects → People below.)
    // Project tile filter may still scope counts/util for that client.
    const countPool = state.filterProject
      ? projectScopedPeople(pools.all)
      : pools.all;
    const full = scopedSummary(countPool);

    setText("#kpi-submitted-val", Number(full.submitted) || 0);
    setText("#kpi-incomplete-val", Number(full.incomplete) || 0);
    setText("#kpi-missing-val", Number(full.missing) || 0);

    let hint = `of ${full.total} people`;
    if (state.filterProject) hint = `on ${state.filterProject}`;
    setText("#kpi-submitted-hint", hint);
    const incHint = $("#kpi-incomplete-hint");
    if (incHint) incHint.textContent = "reported under 40";
    const misHint = $("#kpi-missing-hint");
    if (misHint) misHint.textContent = "no entry yet";

    // Util matches the same stable count pool (not zeroed by status filter)
    const s = full;
    setRing($("#team-ring"), s.teamUtil, "gold");

    const ring = $("#team-ring");
    if (ring) {
      ring.classList.remove(
        "band-teal",
        "band-cyan",
        "band-amber",
        "band-rose",
        "band-blue",
        "band-gold"
      );
      ring.classList.add("util-accent", "band-gold");
    }
    const big = $("#team-util-big");
    if (big) {
      big.textContent = `${s.teamUtil || 0}%`;
      big.className = "big";
    }
    touchAsOf(s.refreshedAt ? new Date(s.refreshedAt) : new Date());
    const utilHint = $("#kpi-util .hint");
    if (utilHint) {
      const expected = EXPECTED();
      const people = Number(s.total) || 0;
      const cap = scopeCapacity(people);
      if (state.mode === "month") {
        const per = expectedCapacity();
        const weeks = expected > 0 ? per / expected : 0;
        utilHint.textContent = `of ${cap}h by month capacity (${people} × ${weeks} × ${expected}h)`;
      } else {
        utilHint.textContent = `of ${cap}h by WW capacity (${people} × ${expected}h)`;
      }
    }

    const tiles = $("#project-tiles");
    if (tiles) {
      // Project tiles from KPI-scoped people (not full team when a status KPI is active)
      const projects = projectRollup(pools.afterKpi);
      const order = [...BUCKETS()];
      if (!order.some((n) => String(n).toLowerCase() === "other")) order.push("Other");
      // Always show Other (muted) even at 0h
      tiles.classList.add("has-other");
      const byName = Object.fromEntries(projects.map((p) => [p.name, p]));
      const renderList = order.map(
          (n) =>
            byName[n] || {
              name: n,
              hours: 0,
              capacity: scopeCapacity(0),
              peopleCount: 0,
              util: 0,
              band: "cyan",
            }
        );

      tiles.innerHTML = renderList
        .map((p) => {
          const active = state.filterProject === p.name ? "active" : "";
          const muted = p.name === "Other" ? "muted-tile" : "";
          const initial = p.name.charAt(0);
          const logo = clientLogoUrl(p.name);
          const brand = logo
            ? `<div class="proj-brand">
                <img class="proj-logo" src="${escapeAttr(logo)}" alt="" width="40" height="40" decoding="async" />
                <div class="proj-name">${escapeHtml(p.name)}</div>
              </div>`
            : `<div class="proj-brand">
                <span class="pic proj-logo-fallback">${escapeHtml(initial)}</span>
                <div class="proj-name">${escapeHtml(p.name)}</div>
              </div>`;
          return `<div class="proj ${muted} ${active}" data-project="${escapeAttr(p.name)}" role="button" tabindex="0">
          <div class="left">
            ${brand}
            <div class="phours">${fmtHours(p.hours)}<span>/ ${fmtHours(p.capacity)}</span></div>
            <div class="pmeta">${p.peopleCount} people</div>
          </div>
          <div class="pright">
            <div class="ring ${p.util < 70 ? "band-gold" : "band-blue"}" style="--pct:0" data-target-pct="${Math.min(100, p.util)}"><span class="pct">0%</span></div>
          </div>
        </div>`;
        })
        .join("");

      tiles.dataset.count = String(renderList.length);
      // Project rings: 0 → target with Helios ease; +40ms stagger (Jimmy)
      tiles.querySelectorAll(".proj .ring[data-target-pct]").forEach((ring, i) => {
        const target = Number(ring.dataset.targetPct) || 0;
        const band = ring.classList.contains("band-gold") ? "gold" : "blue";
        animateRing(ring, target, band, { fromZero: true, staggerMs: i * 40 });
      });
      tiles.querySelectorAll(".proj").forEach((el) => {
        const activate = () => {
          const name = el.dataset.project;
          state.filterProject = state.filterProject === name ? null : name;
          renderB();
          // After re-render, scroll People into view inside the popup shell.
          requestAnimationFrame(() => {
            requestAnimationFrame(scrollPeopleIntoView);
          });
        };
        el.addEventListener("click", activate);
        el.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            activate();
          }
        });
      });
    }

    const peopleHead = $("#people-section h2");
    if (peopleHead) {
      peopleHead.textContent = state.filterProject
        ? `People · ${state.filterProject} hours`
        : "People";
    }

    $$("#status-chips .chip").forEach((c) =>
      c.classList.toggle("active", c.dataset.filter === state.filterStatus)
    );
    $$(".kpi[data-filter]").forEach((k) =>
      k.classList.toggle("active", k.dataset.filter === state.filterStatus)
    );

    const rows = visiblePeople();
    const body = $("#people-body");
    if (!body) return;
    if (!state.data && state.loading) {
      renderSkeleton();
      return;
    }
    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="5" style="color:var(--muted);padding:20px;text-align:center">No people match</td></tr>`;
      return;
    }
    // Drop expansion if that person is no longer in the visible list
    if (
      state.expandedPersonId &&
      !rows.some((p) => p.id === state.expandedPersonId)
    ) {
      state.expandedPersonId = null;
    }

    body.innerHTML = rows
      .map((p) => {
        const pill =
          p.status === "submitted" ? "sub" : p.status === "incomplete" ? "inc" : "mis";
        const label = global.RosterManagerData.statusLabel(p.status);
        // When a By Project tile is active, Total/Util are that bucket's hours only
        const total = personDisplayHours(p);
        const util = personDisplayUtil(p);
        const hBand = hoursBand(total);
        const avClass =
          p.status === "missing"
            ? "rose"
            : p.status === "incomplete"
              ? hBand === "rose"
                ? "rose"
                : "teal"
              : "teal";
        const hl = state.highlightId === p.id ? "highlight" : "";
        const expanded = state.expandedPersonId === p.id ? "expanded" : "";
        const barW = Math.min(100, util);
        const hrsClass =
          p.status === "incomplete" && hBand === "rose" ? "num band-rose" : "num";
        const chevron = `<span class="person-chevron" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M3.2 1.5L6.8 5 3.2 8.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
        const main = `<tr class="person-row ${p.status} ${hl} ${expanded}" data-id="${escapeAttr(p.id)}" role="button" tabindex="0" aria-expanded="${expanded ? "true" : "false"}">
          <td><div class="person">${chevron}<div class="av ${avClass}">${escapeHtml(p.initials)}</div><div class="name">${escapeHtml(p.displayName)}</div></div></td>
          <td class="${hrsClass}">${fmtHours(total)}h</td>
          <td>
            <div class="util-col">
              <div class="ubar"><div class="fill band-${hBand}" style="width:${barW}%"></div></div>
              <span class="upct band-${hBand}">${util}%</span>
            </div>
          </td>
          <td><span class="pill ${pill}">${label}</span></td>
          <td><button type="button" class="row-open" data-open="${escapeAttr(p.id)}" title="Open sheet">Open</button></td>
        </tr>`;
        const detail =
          state.expandedPersonId === p.id ? renderPersonDetailRow(p) : "";
        return main + detail;
      })
      .join("");

    body.querySelectorAll("[data-open]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openPerson(btn.dataset.open);
      });
    });

    body.querySelectorAll("tr.person-row").forEach((row) => {
      const go = () => togglePersonExpand(row.dataset.id);
      row.addEventListener("click", (e) => {
        if (e.target.closest("[data-open], .row-open, a, button")) return;
        go();
      });
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          if (e.target.closest("[data-open], .row-open, a, button")) return;
          e.preventDefault();
          go();
        }
      });
    });

    // Light expand animation
    requestAnimationFrame(() => {
      body.querySelectorAll(".person-detail-card").forEach((card) => {
        card.classList.add("open");
      });
    });
  }

  function renderC() {
    touchAsOf();
    const dateLabel = $("#c-date-label");
    if (dateLabel) dateLabel.textContent = currentLabel();
    const people = state.data?.people || [];
    const s = state.data?.summary || enrichSummary([]);
    const submittedEl = $("#c-submitted");
    const denEl = $("#c-total-den");
    if (submittedEl) submittedEl.textContent = String(s.submitted || 0);
    if (denEl) denEl.textContent = ` / ${s.total || 0}`;
    const pct = s.total ? Math.round((s.submitted / s.total) * 100) : 0;
    const fill = $("#c-progress-fill");
    if (fill) fill.style.width = `${pct}%`;

    const missing = people.filter((p) => p.status === "missing");
    const incomplete = people.filter((p) => p.status === "incomplete");
    const missTitle = $("#c-missing-title");
    const incTitle = $("#c-incomplete-title");
    if (missTitle) missTitle.textContent = `Missing (${missing.length})`;
    if (incTitle) incTitle.textContent = `Incomplete (${incomplete.length})`;

    const missList = $("#c-missing-list");
    const incList = $("#c-incomplete-list");
    if (missList) {
      missList.innerHTML = missing.length
        ? missing.map((p) => cCard(p, "missing")).join("")
        : `<div class="c-empty">No missing timesheets</div>`;
    }
    if (incList) {
      incList.innerHTML = incomplete.length
        ? incomplete.map((p) => cCard(p, "incomplete")).join("")
        : `<div class="c-empty">No incomplete timesheets</div>`;
    }

    const cols = $("#manager-c-view .c-columns");
    if (cols) {
      cols.hidden = false;
      cols.setAttribute("aria-hidden", "false");
    }

    const attn = missing.length + incomplete.length;
    const note = $("#c-footer-note");
    if (note) {
      note.textContent = attn === 0 ? "Everyone is submitted." : "Everyone else is submitted.";
    }

    $$("#c-missing-list [data-open], #c-incomplete-list [data-open]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.open;
        state.highlightId = id;
        state.filterStatus = "all";
        state.filterProject = null;
        goView("manager-b");
        requestAnimationFrame(() => {
          const row = $(`#people-body tr[data-id="${CSS.escape(id)}"]`);
          row?.scrollIntoView({ behavior: "smooth", block: "center" });
        });
      });
    });
  }

  function cCard(p, kind) {
    const total = personTotal(p);
    const hBand = hoursBand(total);
    let detail;
    if (kind === "missing") {
      detail = "No hours yet";
    } else {
      const note =
        hBand === "blue" ? "nearly there" : Number(total) < 20 ? "partial week" : "needs follow-up";
      detail = `<span class="hrs band-${hBand}">${fmtHours(total)}h</span> · ${escapeHtml(note)}`;
    }
    const av = kind === "missing" ? "rose" : hBand === "rose" ? "rose" : "teal";
    return `<div class="c-card">
      <div class="av ${av}">${escapeHtml(p.initials)}</div>
      <div class="meta">
        <div class="name">${escapeHtml(p.displayName)}</div>
        <div class="detail">${detail}</div>
      </div>
      <button type="button" class="open-link" data-open="${escapeAttr(p.id)}">
        Open
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 3H3v10h10V10M9 3h4v4M7 9l6-6"/></svg>
      </button>
    </div>`;
  }

  function render() {
    if (state.screen === "b") renderB();
    if (state.screen === "c") renderC();
  }

  function openPerson(id) {
    const person = (state.data?.people || []).find((p) => p.id === id);
    const url =
      global.RosterManagerData.sheetUrlForPerson(sheetBase(), person) || sheetBase();
    if (url && !url.includes("PLACEHOLDER")) {
      openUrl(url);
    } else {
      state.highlightId = id;
      if (state.screen !== "b") goView("manager-b");
      else renderB();
      setStatus(
        "b",
        `<span class="err">sheetUrl is PLACEHOLDER in config.js — highlighted ${escapeHtml(person?.displayName || id)}.</span>`,
        ""
      );
    }
  }

  function openSheet() {
    const url = sheetBase();
    if (!url || url.includes("PLACEHOLDER")) {
      alert("Set RosterConfig.sheetUrl in config.js to your Google Sheet URL.");
      return;
    }
    openUrl(url);
  }

  function doExport() {
    const people =
      state.screen === "c"
        ? (state.data?.people || []).filter(
            (p) => p.status === "missing" || p.status === "incomplete"
          )
        : visiblePeople();
    const list = people.length ? people : state.data?.people || [];
    global.RosterManagerData.exportVisibleCsv(list, state.weekId);
  }

  async function followUp() {
    const people = state.data?.people || [];
    const names = people
      .filter((p) => p.status === "missing" || p.status === "incomplete")
      .map((p) => p.displayName);
    const text = names.join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setStatus("c", `<span class="ok">Copied ${names.length} names to clipboard</span>`, "");
    } catch {
      prompt("Copy these names:", text);
    }
  }

  function shiftPeriod(dir) {
    if (!state.weekId) return;
    state.weekId =
      state.mode === "month"
        ? shiftMonth(state.weekId, dir)
        : global.RosterWeek.shiftWeekId(state.weekId, dir);
    // Keep UI; ensureData paints from cache for the new period if warm
    ensureData(false);
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function escapeAttr(s) {
    return escapeHtml(s).replace(/'/g, "&#39;");
  }
  function fmtHours(n) {
    const x = Number(n) || 0;
    return Number.isInteger(x) ? String(x) : x.toFixed(1);
  }


  let metaRows = []; // working copy for editor

  function setMetaStatus(msg, isErr) {
    const el = $("#meta-status");
    if (!el) return;
    el.textContent = msg || "";
    el.style.color = isErr ? "var(--rose, #f07178)" : "";
  }

  function renderMetaTable() {
    const body = $("#meta-body");
    if (!body) return;
    body.innerHTML = metaRows
      .map((row, i) => {
        const st = row.status === "Closed" ? "Closed" : row.status === "Active" ? "Active" : row.status || "";
        return `<tr data-i="${i}">
          <td><input type="text" data-f="clientName" value="${escapeAttr(row.clientName || "")}" /></td>
          <td><input type="text" data-f="clientCode" value="${escapeAttr(row.clientCode || "")}" /></td>
          <td><input type="text" data-f="projectCode" value="${escapeAttr(row.projectCode || "")}" /></td>
          <td>
            <select data-f="status">
              <option value="Active"${st === "Active" ? " selected" : ""}>Active</option>
              <option value="Closed"${st === "Closed" ? " selected" : ""}>Closed</option>
              <option value=""${st !== "Active" && st !== "Closed" ? " selected" : ""}>—</option>
            </select>
          </td>
          <td><button type="button" class="btn ghost meta-del" data-i="${i}" title="Remove row">✕</button></td>
        </tr>`;
      })
      .join("");

    body.querySelectorAll("input, select").forEach((el) => {
      el.addEventListener("change", () => {
        const tr = el.closest("tr");
        const i = Number(tr?.dataset?.i);
        if (!Number.isFinite(i) || !metaRows[i]) return;
        const f = el.dataset.f;
        metaRows[i][f] = el.value;
      });
      el.addEventListener("input", () => {
        const tr = el.closest("tr");
        const i = Number(tr?.dataset?.i);
        if (!Number.isFinite(i) || !metaRows[i]) return;
        const f = el.dataset.f;
        if (el.tagName === "INPUT") metaRows[i][f] = el.value;
      });
    });
    body.querySelectorAll(".meta-del").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.i);
        metaRows.splice(i, 1);
        renderMetaTable();
      });
    });
  }

  async function openMetaEditor() {
    setMetaStatus("Loading MetaData…");
    try {
      const data = await global.RosterManagerData.fetchMetaData(true);
      metaRows = (data.rows || []).map((r) => ({
        clientName: r.clientName || "",
        clientCode: r.clientCode || "",
        projectCode: r.projectCode || "",
        notes: r.notes || "",
        status: r.status || "",
      }));
      renderMetaTable();
      setMetaStatus(`${metaRows.length} rows · sheet ${data.sheetName || "MetaData"}`);
    } catch (err) {
      setMetaStatus(err?.message || String(err), true);
    }
  }

  async function saveMetaEditor() {
    // sync from DOM
    const body = $("#meta-body");
    if (body) {
      body.querySelectorAll("tr[data-i]").forEach((tr) => {
        const i = Number(tr.dataset.i);
        if (!metaRows[i]) return;
        tr.querySelectorAll("[data-f]").forEach((el) => {
          metaRows[i][el.dataset.f] = el.value;
        });
      });
    }
    setMetaStatus("Saving to sheet…");
    const btn = $("#meta-save");
    if (btn) btn.disabled = true;
    try {
      const result = await global.RosterManagerData.saveMetaData(metaRows);
      if (result.catalog?.ok) {
        applyClientCatalog(result.catalog, { rerender: true });
      } else {
        await ensureClientCatalog(true);
      }
      const active = result.activeClients || result.catalog?.activeClients || [];
      setMetaStatus(
        `Saved ${result.written || metaRows.length} rows · Active: ${active.length ? active.join(", ") : "(none)"}`
      );
      // refresh team week so buckets update
      ensureData(true);
    } catch (err) {
      setMetaStatus(err?.message || String(err), true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function managerBrowserUrl(week, view) {
    const params = new URLSearchParams();
    params.set("week", week);
    params.set("view", view || "b");
    params.set("mode", state.mode === "month" ? "month" : "week");
    // Keep the query off getURL's path so Chrome does not treat "?week=" as the filename.
    const base = chrome.runtime.getURL("manager-app.html");
    return `${base}?${params.toString()}`;
  }

  function bind() {
    if (state.bound) return;
    state.bound = true;

    $("#b-mode-week")?.addEventListener("click", () => {
      if (state.mode === "week") return;
      state.mode = "week";
      state.data = null;
      ensureData();
    });
    $("#b-mode-month")?.addEventListener("click", () => {
      if (state.mode === "month") return;
      state.mode = "month";
      state.data = null;
      ensureData();
    });
    $("#b-prev")?.addEventListener("click", () => shiftPeriod(-1));
    $("#b-next")?.addEventListener("click", () => shiftPeriod(1));
    $("#c-prev")?.addEventListener("click", () => shiftPeriod(-1));
    $("#c-next")?.addEventListener("click", () => shiftPeriod(1));

    $("#b-to-c")?.addEventListener("click", () => goView("manager-c"));
    $("#c-back-nudge")?.addEventListener("click", () => goView("nudge"));
    $("#c-to-b")?.addEventListener("click", () => {
      state.filterStatus = "all";
      state.filterProject = null;
      goView("manager-b");
      requestAnimationFrame(() =>
        scrollPeopleIntoView()
      );
    });

    $("#b-export")?.addEventListener("click", doExport);
    $("#c-export")?.addEventListener("click", doExport);
    $("#b-open-sheet")?.addEventListener("click", openSheet);
    $("#c-open-sheet")?.addEventListener("click", openSheet);
    $("#c-followup")?.addEventListener("click", followUp);
    $("#b-view-browser")?.addEventListener("click", () => {
      const week = normalizeWeekId(state.weekId || global.RosterWeek?.getWeekId?.());
      state.weekId = week;
      const url = managerBrowserUrl(week, "b");
      try {
        chrome.tabs.create({ url });
      } catch (err) {
        window.open(url, "_blank", "noopener");
      }
    });
    $("#c-view-browser")?.addEventListener("click", () => {
      const week = normalizeWeekId(state.weekId || global.RosterWeek?.getWeekId?.());
      state.weekId = week;
      const url = managerBrowserUrl(week, "b");
      try {
        chrome.tabs.create({ url });
      } catch (err) {
        window.open(url, "_blank", "noopener");
      }
    });

    $("#b-search")?.addEventListener("input", (e) => {
      state.search = e.target.value;
      renderB();
    });

    $$("#status-chips .chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.filterStatus = chip.dataset.filter || "all";
        state.filterProject = null;
        renderB();
      });
    });

    $$(".kpi[data-filter]").forEach((kpi) => {
      const go = () => {
        const next =
          state.filterStatus === kpi.dataset.filter ? "all" : kpi.dataset.filter;
        state.filterStatus = next;
        // KPI is main filter — reset project when status changes
        state.filterProject = null;
        renderB();
      };
      kpi.addEventListener("click", go);
      kpi.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          go();
        }
      });
    });

    $("#b-edit-clients")?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openEditClientsSurface();
    });
    $("#meta-cancel")?.addEventListener("click", () => {
      if (!isManagerAppSurface() && typeof global.RosterPopupSetView === "function") {
        global.RosterPopupSetView("manager-b");
      } else {
        showScreen("b");
        applySurfaceSize("b");
      }
    });
    $("#meta-add-row")?.addEventListener("click", () => {
      metaRows.push({
        clientName: "",
        clientCode: "",
        projectCode: "",
        notes: "",
        status: "Active",
      });
      renderMetaTable();
    });
    $("#meta-save")?.addEventListener("click", () => saveMetaEditor());

    // Delegation backup (survives bind() abort / late DOM)
    if (!state._metaClickDelegated) {
      state._metaClickDelegated = true;
      document.addEventListener(
        "click",
        (e) => {
          const btn = e.target?.closest?.("#b-edit-clients");
          if (!btn) return;
          e.preventDefault();
          e.stopPropagation();
          openEditClientsSurface();
        },
        true
      );
    }
  }

  function activate(screen) {
    // Honor ?week= / ?view= before paint (browser tab entry).
    try {
      const params = new URLSearchParams(location.search || "");
      const weekParam = params.get("week");
      if (weekParam) state.weekId = normalizeWeekId(weekParam);
      const modeParam = String(params.get("mode") || "").toLowerCase();
      if (modeParam === "month" || modeParam === "week") state.mode = modeParam;
      const viewParam = String(params.get("view") || "").toLowerCase();
      if (screen == null || screen === "") {
        screen =
          viewParam === "c" || viewParam === "manager-c"
            ? "c"
            : viewParam === "meta" || viewParam === "manager-meta"
              ? "meta"
              : "b";
      }
    } catch (_) {
      /* ignore */
    }
    state.weekId = normalizeWeekId(state.weekId || global.RosterWeek?.getWeekId?.());
    // Unhide the target screen FIRST so a later bind/data error never leaves a blank page.
    const next =
      screen === "c" || screen === "manager-c"
        ? "c"
        : screen === "meta" || screen === "manager-meta"
          ? "meta"
          : "b";
    const switching = state.screen !== next && state.data;
    state.screen = next;
    persistLastScreen(next);
    const cView = $("#manager-c-view");
    const bView = $("#manager-b-view");
    const metaView = $("#manager-meta-view");
    if (cView) {
      cView.hidden = next !== "c";
      cView.classList.toggle("active", next === "c");
      cView.style.display = next === "c" ? "" : "none";
    }
    if (bView) {
      bView.hidden = next !== "b";
      bView.classList.toggle("active", next === "b");
      bView.style.display = next === "b" ? "" : "none";
    }
    if (metaView) {
      metaView.hidden = next !== "meta";
      metaView.classList.toggle("active", next === "meta");
      metaView.style.display = next === "meta" ? "flex" : "none";
    }
    if (document.body) {
      document.body.dataset.view =
        next === "c" ? "manager-c" : next === "meta" ? "manager-meta" : "manager-b";
      document.documentElement.dataset.view = document.body.dataset.view;
    }
    try { applySurfaceSize(next); } catch (_) {}
    try {
      bind();
    } catch (err) {
      console.warn("Manager bind failed", err);
    }
    try {
      ensureClientCatalog(false);
    } catch (err) {
      console.warn("Manager catalog bootstrap failed", err);
    }
    try {
      if (next === "meta") {
        openMetaEditor();
      } else {
        if (state.data) render();
        else if (switching) render();
        ensureData(false);
      }
    } catch (err) {
      console.warn("Manager activate data failed", err);
    }
  }

  function bootBrowserSurface() {
    if (typeof document === "undefined" || !isManagerAppSurface()) return;
    const run = () => {
      if (state._browserBooted) return;
      state._browserBooted = true;
      try {
        activate();
      } catch (err) {
        console.warn("Manager browser boot failed", err);
      }
    };
    // Classic scripts at the end of <body> run while readyState is still "loading".
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", run);
    } else {
      run();
    }
  }

  global.RosterManagerPopup = {
    activate,
    showScreen,
    ensureData,
  };

  try {
    bootBrowserSurface();
  } catch (err) {
    console.warn("Manager browser boot failed", err);
  }
})(globalThis);
