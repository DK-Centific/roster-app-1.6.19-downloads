/**
 * Shared Manager View data helpers.
 * getTeamWeekData() calls Apps Script listTeamWeek; mock fallback if live fails.
 *
 * Status heuristic (documented):
 * - Missing: total hours == 0
 * - Incomplete: total > 0 but below EXPECTED_WEEK_HOURS (40), OR work-week hours set
 *   while both Sat and Sun are zero with an inconsistent partial weekend pattern
 *   (WW > 0 and exactly one of Sat/Sun > 0 with total still below threshold is OK;
 *   Incomplete also when WW > 0 but weekend hours look unfinished: WW set and
 *   (Sat+Sun) == 0 is NOT incomplete by itself — only under-hours or zero total.
 *   Practical rule used below: Missing if total==0; Incomplete if 0 < total < 40
 *   OR (ww > 0 && (sat+sun) == 0 && total < 40) — latter collapses into under-hours;
 *   Incomplete if 0 < total < EXPECTED_WEEK_HOURS OR (total >= EXPECTED and ww==0
 *   while sat+sun dominate — treated as submitted if total >= threshold).
 * - Submitted: otherwise (total >= EXPECTED_WEEK_HOURS)
 */
(function (global) {
  const EXPECTED_WEEK_HOURS = 40;

  const MOCK_PEOPLE = [
    {
      id: "u-alex-chen",
      firstName: "Alex",
      lastName: "Chen",
      projects: [
        { name: "Platform Core", ww: 32, sat: 0, sun: 0 },
        { name: "On-call", ww: 8, sat: 0, sun: 0 },
      ],
    },
    {
      id: "u-brianna-okonkwo",
      firstName: "Brianna",
      lastName: "Okonkwo",
      projects: [
        { name: "Client Alpha", ww: 24, sat: 4, sun: 0 },
        { name: "Internal tools", ww: 12, sat: 0, sun: 0 },
      ],
    },
    {
      id: "u-carlos-mendez",
      firstName: "Carlos",
      lastName: "Mendez",
      projects: [
        { name: "Data Pipeline", ww: 20, sat: 0, sun: 0 },
      ],
    },
    {
      id: "u-diana-park",
      firstName: "Diana",
      lastName: "Park",
      projects: [],
    },
    {
      id: "u-evan-singh",
      firstName: "Evan",
      lastName: "Singh",
      projects: [
        { name: "Mobile App", ww: 36, sat: 2, sun: 2 },
      ],
    },
    {
      id: "u-fatima-hassan",
      firstName: "Fatima",
      lastName: "Hassan",
      projects: [
        { name: "QA Automation", ww: 16, sat: 0, sun: 0 },
        { name: "Release Support", ww: 8, sat: 4, sun: 0 },
      ],
    },
    {
      id: "u-gabriel-rossi",
      firstName: "Gabriel",
      lastName: "Rossi",
      projects: [
        { name: "Design Systems", ww: 0, sat: 0, sun: 0 },
      ],
    },
    {
      id: "u-hana-kim",
      firstName: "Hana",
      lastName: "Kim",
      projects: [
        { name: "Client Beta", ww: 40, sat: 0, sun: 0 },
      ],
    },
    {
      id: "u-isaac-blake",
      firstName: "Isaac",
      lastName: "Blake",
      projects: [
        { name: "Infra Migrations", ww: 28, sat: 6, sun: 4 },
      ],
    },
    {
      id: "u-jordan-lee",
      firstName: "Jordan",
      lastName: "Lee",
      projects: [
        { name: "Support Queue", ww: 12, sat: 0, sun: 0 },
      ],
    },
  ];

  function sumProjects(projects) {
    return (projects || []).reduce(
      (acc, p) => {
        const ww = Number(p.ww) || 0;
        const sat = Number(p.sat) || 0;
        const sun = Number(p.sun) || 0;
        acc.ww += ww;
        acc.sat += sat;
        acc.sun += sun;
        acc.total += ww + sat + sun;
        return acc;
      },
      { ww: 0, sat: 0, sun: 0, total: 0 }
    );
  }

  /**
   * Classify submission status for a person-week.
   * Missing: total == 0
   * Incomplete: total > 0 && total < EXPECTED_WEEK_HOURS, OR ww > 0 with one weekend
   *   day filled and the other empty while still under expected (inconsistent weekend)
   * Submitted: total >= EXPECTED_WEEK_HOURS
   */
  function classifyStatus(hours) {
    const ww = Number(hours?.ww) || 0;
    const sat = Number(hours?.sat) || 0;
    const sun = Number(hours?.sun) || 0;
    const total = Number(hours?.total) || ww + sat + sun;

    if (total <= 0) return "missing";

    const inconsistentWeekend =
      ww > 0 && ((sat > 0 && sun === 0) || (sun > 0 && sat === 0)) && total < EXPECTED_WEEK_HOURS;

    if (total < EXPECTED_WEEK_HOURS || inconsistentWeekend) return "incomplete";
    return "submitted";
  }

  function initials(firstName, lastName) {
    const a = (firstName || "").trim().charAt(0);
    const b = (lastName || "").trim().charAt(0);
    return `${a}${b}`.toUpperCase() || "?";
  }

  function buildPersonRecord(raw, weekId) {
    const hours = sumProjects(raw.projects);
    const status = classifyStatus(hours);
    return {
      id: raw.id,
      firstName: raw.firstName,
      lastName: raw.lastName,
      displayName: `${raw.firstName} ${raw.lastName}`.trim(),
      initials: initials(raw.firstName, raw.lastName),
      weekId,
      hours,
      status,
      projects: (raw.projects || []).map((p) => ({
        name: p.name,
        client: p.client || p.clientName || null,
        ww: Number(p.ww) || 0,
        sat: Number(p.sat) || 0,
        sun: Number(p.sun) || 0,
        total: (Number(p.ww) || 0) + (Number(p.sat) || 0) + (Number(p.sun) || 0),
      })),
    };
  }

  /** Deterministic week-offset variation so prev/next weeks feel different. */
  function varyForWeekOffset(people, weekOffset) {
    if (!weekOffset) return people;
    return people.map((person, index) => {
      const projects = (person.projects || []).map((p) => {
        const bump = ((weekOffset + index) % 3) - 1;
        const ww = Math.max(0, (Number(p.ww) || 0) + bump * 4);
        return { ...p, ww };
      });
      // Rotate a couple people into missing/incomplete on offset weeks
      if (weekOffset % 2 !== 0 && index === 3) {
        return { ...person, projects: [] };
      }
      if (weekOffset % 2 !== 0 && index === 2) {
        return {
          ...person,
          projects: [{ name: "Partial week", ww: 10, sat: 0, sun: 0 }],
        };
      }
      return { ...person, projects };
    });
  }

  function getWeekOffsetFromId(weekId) {
    try {
      const current = global.RosterWeek?.getWeekId?.() || weekId;
      if (!weekId || weekId === current) return 0;
      const [y1, m1, d1] = weekId.split("-").map(Number);
      const [y2, m2, d2] = current.split("-").map(Number);
      const a = Date.UTC(y1, m1 - 1, d1);
      const b = Date.UTC(y2, m2 - 1, d2);
      return Math.round((a - b) / (7 * 24 * 60 * 60 * 1000));
    } catch (_) {
      return 0;
    }
  }

  const TEAM_WEEK_CACHE_PREFIX = "rm-manager-team-week:";
  const TEAM_WEEK_CACHE_TTL_MS = 15 * 60 * 1000; // stay warm; soft-refresh after this
  const CLIENT_CATALOG_CACHE_KEY = "rm-manager-client-catalog";
  const CLIENT_CATALOG_CACHE_TTL_MS = 60 * 60 * 1000; // 1h fresh; stale still OK for paint

  function mondayWeekId(weekId) {
    const raw = String(weekId || "").trim();
    const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return raw;
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
    if (Number.isNaN(dt.getTime())) return raw;
    const day = dt.getDay();
    const toMon = day === 0 ? -6 : 1 - day;
    dt.setDate(dt.getDate() + toMon);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  }

  function teamWeekCacheKey(weekId) {
    return TEAM_WEEK_CACHE_PREFIX + weekId;
  }

  async function readTeamWeekCache(weekId, options = {}) {
    try {
      const key = teamWeekCacheKey(weekId);
      const bag = await chrome.storage.local.get(key);
      const entry = bag?.[key];
      if (!entry?.savedAt || !entry?.payload) return null;
      const age = Date.now() - entry.savedAt;
      const stale = age > TEAM_WEEK_CACHE_TTL_MS;
      if (stale && !options.allowStale) return null;
      const payload = entry.payload;
      if (payload && typeof payload === "object") {
        payload._cacheSavedAt = entry.savedAt;
        payload._cacheStale = stale;
      }
      return payload;
    } catch (_) {
      return null;
    }
  }

  async function writeTeamWeekCache(weekId, payload) {
    try {
      const key = teamWeekCacheKey(weekId);
      const { _cacheSavedAt, _cacheStale, ...clean } = payload || {};
      await chrome.storage.local.set({
        [key]: { savedAt: Date.now(), payload: clean },
      });
    } catch (_) {
      /* ignore quota */
    }
  }

  async function readClientCatalogCache(options = {}) {
    try {
      const bag = await chrome.storage.local.get(CLIENT_CATALOG_CACHE_KEY);
      const entry = bag?.[CLIENT_CATALOG_CACHE_KEY];
      if (!entry?.savedAt || !entry?.payload) return null;
      const age = Date.now() - entry.savedAt;
      const stale = age > CLIENT_CATALOG_CACHE_TTL_MS;
      if (stale && !options.allowStale) return null;
      return { ...entry.payload, _cacheSavedAt: entry.savedAt, _cacheStale: stale };
    } catch (_) {
      return null;
    }
  }

  async function writeClientCatalogCache(payload) {
    try {
      const { _cacheSavedAt, _cacheStale, ...clean } = payload || {};
      await chrome.storage.local.set({
        [CLIENT_CATALOG_CACHE_KEY]: { savedAt: Date.now(), payload: clean },
      });
    } catch (_) {
      /* ignore quota */
    }
  }

    function apiWeekToMondayId(weekStart) {
    const raw = String(weekStart || "").trim();
    const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) return mondayWeekId(raw);
    const us = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (us) {
      const yyyy = us[3];
      const mm = String(us[1]).padStart(2, "0");
      const dd = String(us[2]).padStart(2, "0");
      return mondayWeekId(`${yyyy}-${mm}-${dd}`);
    }
    return mondayWeekId(raw);
  }

  async function fetchListTeamWeek(weekId) {
    const apiUrl = global.RosterConfig?.apiUrl;
    if (!apiUrl) throw new Error("Missing RosterConfig.apiUrl");
    const url = new URL(apiUrl);
    url.searchParams.set("action", "listTeamWeek");
    url.searchParams.set("weekStart", weekId);
    const res = await fetch(url.toString(), { method: "GET", redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (_) {
      throw new Error("Apps Script returned non-JSON");
    }
    if (!data?.ok || !Array.isArray(data.people)) {
      throw new Error(data?.error || "listTeamWeek failed");
    }
    return data;
  }

  async function fetchListTeamWeekBatch(weekIds) {
    const apiUrl = global.RosterConfig?.apiUrl;
    if (!apiUrl) throw new Error("Missing RosterConfig.apiUrl");
    const ids = (weekIds || []).filter(Boolean);
    if (!ids.length) return [];
    const url = new URL(apiUrl);
    url.searchParams.set("action", "listTeamWeekBatch");
    url.searchParams.set("weekStarts", ids.join(","));
    const res = await fetch(url.toString(), { method: "GET", redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (_) {
      throw new Error("Apps Script returned non-JSON");
    }
    if (!data?.ok || !Array.isArray(data.weeks)) {
      throw new Error(data?.error || "listTeamWeekBatch failed");
    }
    return data.weeks;
  }

  function payloadFromTeamWeek(team, weekId, t0, path) {
    const people = peopleFromTeamWeek(team, weekId).sort((a, b) =>
      a.displayName.localeCompare(b.displayName)
    );
    return {
      weekId,
      people,
      summary: summarizePeople(people),
      source: team.cached ? "live-cache" : "live",
      version: team.version || null,
      timing: {
        ms: Math.round((global.performance?.now?.() || Date.now()) - t0),
        path,
        scriptCached: !!team.cached,
        timingMs: team.timingMs,
      },
    };
  }

  /** Map listTeamWeek rows → manager person records (weekTotal → WW; Sat/Sun 0). */
  function peopleFromTeamWeek(team, weekId) {
    return (team.people || []).map((row) => {
      const projects = (row.projects || []).map((proj) => {
        const ww = Number(proj.weekTotal) || 0;
        const client = proj.client || proj.clientName || null;
        return { name: proj.name || "Project", client, ww, sat: 0, sun: 0 };
      });
      // If API gave a person total but no projects, keep a single WW bucket
      if (!projects.length && Number(row.total) > 0) {
        projects.push({ name: "Week total", ww: Number(row.total) || 0, sat: 0, sun: 0 });
      }
      return buildPersonRecord(
        {
          id: `u-${String(row.firstName || "").toLowerCase()}-${String(row.lastName || "").toLowerCase()}`,
          firstName: row.firstName || "",
          lastName: row.lastName || "",
          projects,
        },
        weekId
      );
    });
  }

  /**
   * Returns { weekId, people[], summary, source, timing }.
   * Live path: Apps Script listTeamWeek (1 request).
   * Local chrome.storage cache paints instantly; optional background refresh.
   */
  async function getTeamWeekData(weekId, options = {}) {
    const resolvedWeekId = mondayWeekId(
      weekId || global.RosterWeek?.getWeekId?.() || mondayWeekId(new Date().toISOString().slice(0, 10))
    );
    const t0 = performance.now();

    if (!options.force && !options.forceMock) {
      const cached = await readTeamWeekCache(resolvedWeekId);
      if (cached?.people && cached.source !== "mock") {
        return {
          ...cached,
          weekId: resolvedWeekId,
          source: "local-cache",
          timing: { ms: Math.round(performance.now() - t0), path: "local-cache" },
        };
      }
    }

    if (!options.forceMock) {
      try {
        const team = await fetchListTeamWeek(resolvedWeekId);
        const payload = payloadFromTeamWeek(
          team,
          resolvedWeekId,
          t0,
          team.cached ? "listTeamWeek-cached" : "listTeamWeek-live"
        );
        await writeTeamWeekCache(resolvedWeekId, payload);
        return payload;
      } catch (err) {
        console.warn("listTeamWeek failed", err);
        options._lastError = err;
        if (options.liveOnly || options.allowMock === false) {
          // Prefer stale *real* cache (never mock) before failing
          const stale = await readTeamWeekCache(resolvedWeekId, { allowStale: true });
          if (stale?.people && stale.source !== "mock") {
            return {
              ...stale,
              weekId: resolvedWeekId,
              source: "local-cache-stale",
              timing: { ms: Math.round(performance.now() - t0), path: "stale-cache" },
            };
          }
          throw err;
        }
        const stale = await readTeamWeekCache(resolvedWeekId, { allowStale: true });
        if (stale?.people && stale.source !== "mock") {
          return {
            ...stale,
            weekId: resolvedWeekId,
            source: "local-cache-stale",
            timing: { ms: Math.round(performance.now() - t0), path: "stale-cache" },
          };
        }
      }
    }

    // Mock only when explicitly allowed (dev). Production Manager never paints demo rows.
    if (options.allowMock === false || options.liveOnly) {
      throw new Error(
        options._lastError?.message ||
          "Live team data unavailable (sheet/network). Demo data is disabled."
      );
    }
    const offset = getWeekOffsetFromId(resolvedWeekId);
    const sourceRows = varyForWeekOffset(MOCK_PEOPLE, offset);
    const people = sourceRows.map((p) => buildPersonRecord(p, resolvedWeekId));
    const summary = summarizePeople(people);
    return {
      weekId: resolvedWeekId,
      people,
      summary,
      source: "mock",
      timing: { ms: Math.round(performance.now() - t0), path: "mock" },
    };
  }

  /**
   * Fetch several weeks in one Apps Script execution (listTeamWeekBatch).
   * Falls back to per-week listTeamWeek if the deployed /exec is older than 1.6.24.
   * liveOnly / allowMock:false never paints demo rows.
   */
  async function getTeamWeekBatch(weekIds, options = {}) {
    const resolved = (weekIds || [])
      .map((id) =>
        mondayWeekId(
          id ||
            global.RosterWeek?.getWeekId?.() ||
            mondayWeekId(new Date().toISOString().slice(0, 10))
        )
      )
      .filter(Boolean);
    const unique = [...new Set(resolved)];
    const t0 = global.performance?.now?.() || Date.now();
    const out = [];
    const need = [];

    if (!options.force) {
      for (const weekId of unique) {
        const cached = await readTeamWeekCache(weekId);
        if (cached?.people && cached.source !== "mock") {
          out.push({
            ...cached,
            weekId,
            source: "local-cache",
            timing: {
              ms: Math.round((global.performance?.now?.() || Date.now()) - t0),
              path: "local-cache",
            },
          });
        } else {
          need.push(weekId);
        }
      }
    } else {
      need.push(...unique);
    }

    if (!need.length) return out;

    try {
      const weeks = await fetchListTeamWeekBatch(need);
      const byId = new Map();
      for (const team of weeks || []) {
        byId.set(apiWeekToMondayId(team.weekStart), team);
      }
      for (let i = 0; i < need.length; i++) {
        const weekId = need[i];
        const team = byId.get(weekId) || weeks[i];
        if (!team?.people) continue;
        const payload = payloadFromTeamWeek(
          team,
          weekId,
          t0,
          team.cached ? "listTeamWeekBatch-cached" : "listTeamWeekBatch-live"
        );
        await writeTeamWeekCache(weekId, payload);
        out.push(payload);
      }
      return out;
    } catch (err) {
      console.warn("listTeamWeekBatch failed; falling back to per-week", err);
      for (const weekId of need) {
        out.push(await getTeamWeekData(weekId, options));
      }
      return out;
    }
  }

  /** Peek cache without network (for optimistic UI). Allows stale beyond TTL. */
  async function peekTeamWeekCache(weekId) {
    const resolvedWeekId = mondayWeekId(
      weekId || global.RosterWeek?.getWeekId?.() || mondayWeekId(new Date().toISOString().slice(0, 10))
    );
    return readTeamWeekCache(resolvedWeekId, { allowStale: true });
  }

  /** Peek last-known client catalog (stale OK) for By Project tiles. */
  async function peekClientCatalog() {
    return readClientCatalogCache({ allowStale: true });
  }

  function summarizePeople(people) {
    const summary = { submitted: 0, incomplete: 0, missing: 0, teamHours: 0, total: people.length };
    for (const person of people) {
      summary[person.status] = (summary[person.status] || 0) + 1;
      summary.teamHours += person.hours.total;
    }
    return summary;
  }

  function filterPeople(people, { query = "", segment = "all" } = {}) {
    const q = String(query || "").trim().toLowerCase();
    return (people || []).filter((person) => {
      if (segment === "missing" && person.status !== "missing") return false;
      if (segment === "incomplete" && person.status !== "incomplete") return false;
      if (!q) return true;
      const hay = `${person.displayName} ${person.projects.map((p) => p.name).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function statusLabel(status) {
    if (status === "submitted") return "Submitted";
    if (status === "incomplete") return "Incomplete";
    return "Missing";
  }

  /**
   * Excel-friendly CSV (UTF-8 BOM) — labeled Export Excel in UI.
   * Filename: roster-manager-YYYY-MM-DD.csv
   */
  function exportVisibleCsv(people, weekId) {
    const headers = ["Name", "WW", "Sat", "Sun", "Total", "Status"];
    const rows = (people || []).map((p) => [
      p.displayName,
      p.hours.ww,
      p.hours.sat,
      p.hours.sun,
      p.hours.total,
      statusLabel(p.status),
    ]);
    const escape = (cell) => {
      const s = String(cell ?? "");
      if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const lines = [headers, ...rows].map((row) => row.map(escape).join(","));
    const bom = "\uFEFF";
    const blob = new Blob([bom + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const stamp = (weekId || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const filename = `roster-manager-${stamp}.csv`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return filename;
  }

  function sheetUrlForPerson(baseUrl, person) {
    if (!baseUrl) return "";
    try {
      const url = new URL(baseUrl);
      if (person?.displayName) {
        url.hash = encodeURIComponent(person.displayName);
      }
      return url.toString();
    } catch (_) {
      const sep = baseUrl.includes("#") ? "" : "#";
      return `${baseUrl}${sep}${encodeURIComponent(person?.displayName || "")}`;
    }
  }

  async function fetchClientCatalog(forceFresh) {
    if (!forceFresh) {
      const cached = await readClientCatalogCache({ allowStale: false });
      if (cached?.ok) return { ...cached, source: "local-cache" };
    }
    const apiUrl = global.RosterConfig?.apiUrl;
    if (!apiUrl) throw new Error("Missing RosterConfig.apiUrl");
    try {
      const url = new URL(apiUrl);
      url.searchParams.set("action", "listClientCatalog");
      if (forceFresh) url.searchParams.set("fresh", "1");
      const res = await fetch(url.toString(), { method: "GET", redirect: "follow" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const textBody = await res.text();
      let data;
      try {
        data = JSON.parse(textBody);
      } catch (_) {
        throw new Error("Apps Script returned non-JSON");
      }
      if (!data?.ok) throw new Error(data?.error || "listClientCatalog failed");
      await writeClientCatalogCache(data);
      return { ...data, source: "live" };
    } catch (err) {
      const stale = await readClientCatalogCache({ allowStale: true });
      if (stale?.ok) {
        return { ...stale, source: "local-cache-stale", error: err?.message || String(err) };
      }
      throw err;
    }
  }


  async function fetchMetaData(forceFresh = false) {
    const apiUrl = global.RosterConfig?.apiUrl;
    if (!apiUrl) throw new Error("Missing RosterConfig.apiUrl");
    const url = new URL(apiUrl);
    url.searchParams.set("action", "listMetaData");
    if (forceFresh) url.searchParams.set("fresh", "1");
    const res = await fetch(url.toString(), { method: "GET", redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const textBody = await res.text();
    let data;
    try {
      data = JSON.parse(textBody);
    } catch (_) {
      throw new Error("Apps Script returned non-JSON");
    }
    if (!data?.ok || !Array.isArray(data.rows)) {
      throw new Error(data?.error || "listMetaData failed");
    }
    return data;
  }

  async function saveMetaData(rows) {
    const apiUrl = global.RosterConfig?.apiUrl;
    if (!apiUrl) throw new Error("Missing RosterConfig.apiUrl");
    const res = await fetch(apiUrl, {
      method: "POST",
      redirect: "follow",
      // text/plain avoids CORS preflight on Apps Script web apps
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "saveMetaData", rows }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const textBody = await res.text();
    let data;
    try {
      data = JSON.parse(textBody);
    } catch (_) {
      throw new Error("Apps Script returned non-JSON");
    }
    if (!data?.ok) throw new Error(data?.error || "saveMetaData failed");
    if (data.catalog?.ok) {
      await writeClientCatalogCache(data.catalog);
    }
    return data;
  }

  function isTeamWeekCacheFresh(weekId) {
    // sync peek via cached payload markers only works after read; expose TTL for UI
    return TEAM_WEEK_CACHE_TTL_MS;
  }

  if (!global.RosterManagerLoadPolicy) {
    global.RosterManagerLoadPolicy = {
      WARM_DELAY_MS: 400,
      MONTH_CONCURRENCY: 2,
      WEEK_WARM_RADIUS: 1,
      TEAM_WEEK_CACHE_TTL_MS,
      neighborWeekIds(weekId, shiftWeekId) {
        if (!shiftWeekId || !weekId) return [];
        const prev = shiftWeekId(weekId, -1);
        const next = shiftWeekId(weekId, 1);
        return [prev, next].filter((id) => id && id !== weekId);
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
        const count = Math.min(n, list.length);
        for (let i = 0; i < count; i++) runners.push(run());
        await Promise.all(runners);
        return results;
      },
    };
  }

  global.RosterManagerData = {
    EXPECTED_WEEK_HOURS,
    TEAM_WEEK_CACHE_TTL_MS,
    getTeamWeekData,
    getTeamWeekBatch,
    peekTeamWeekCache,
    peekClientCatalog,
    fetchClientCatalog,
    fetchMetaData,
    saveMetaData,
    classifyStatus,
    summarizePeople,
    filterPeople,
    statusLabel,
    exportVisibleCsv,
    sheetUrlForPerson,
    initials,
  };
})(globalThis);
