/**
 * Demo mode for the Manager view (manager-app.html?demo=1).
 *
 * For presentations: no sign-in, no Google Sheet. Every Apps Script call the
 * Manager makes is answered here with made-up sample data, so the real
 * dashboard code paints exactly as it does in production. Load this file
 * BEFORE config.js / manager-data.js. Without ?demo=1 (and without
 * globalThis.ROSTER_DEMO = true) it does nothing.
 *
 * Also provides a tiny chrome.* stand-in so the page runs as a plain web page.
 */
(function (global) {
  "use strict";

  const params = new URLSearchParams(global.location?.search || "");
  const on = global.ROSTER_DEMO === true || params.get("demo") === "1";
  if (!on) return;
  global.ROSTER_DEMO = true;

  const DEMO_API = "https://demo.roster.invalid/exec";
  const API_VERSION = "demo-1";

  /* ---------- chrome.* stand-in (web page, not an extension) ---------- */
  if (!global.chrome?.storage?.local) {
    const mem = new Map();
    const pick = (keys) => {
      const out = {};
      if (keys == null) mem.forEach((v, k) => (out[k] = v));
      else (Array.isArray(keys) ? keys : typeof keys === "object" ? Object.keys(keys) : [keys])
        .forEach((k) => { if (mem.has(k)) out[k] = mem.get(k); });
      return out;
    };
    global.chrome = Object.assign(global.chrome || {}, {
      storage: { local: {
        get: async (keys) => pick(keys),
        set: async (obj) => { Object.entries(obj || {}).forEach(([k, v]) => mem.set(k, v)); },
        remove: async (keys) => { [].concat(keys).forEach((k) => mem.delete(k)); },
      } },
      runtime: { getURL: (p) => p, onMessage: { addListener() {} }, sendMessage: async () => ({}) },
      tabs: { create: ({ url }) => { if (url && !/^https?:\/\/docs\.google/.test(url)) global.open(url, "_blank", "noopener"); } },
    });
  }

  // Config.js is frozen; define it first so the demo endpoint wins.
  global.RosterConfig = Object.freeze({
    apiUrl: DEMO_API,
    sheetUrl: "",
    user: { firstName: "Demo", lastName: "Manager" },
    demo: true,
  });
  Object.defineProperty(global, "RosterConfig", { writable: false, configurable: false });

  /* ---------- Sample team (fictional people, internal project codenames) ---------- */
  const CLIENTS = {
    Sesame:   ["Sesame Collection", "Sesame QA", "Sesame Delivery"],
    Twilight: ["Twilight Sessions", "Twilight Moderation"],
    Atlas:    ["Atlas Setup", "Atlas Sessions"],
    Lotus:    ["Lotus Onsite"],
    Kilo:     ["Kilo Sessions", "Kilo Survey"],
    Orbit:    ["Orbit Sessions"],
    Internal: ["Admin", "Training", "Recruiting", "Tooling"],
  };
  const PROJECT_TO_CLIENT = {};
  Object.entries(CLIENTS).forEach(([c, ps]) => ps.forEach((p) => (PROJECT_TO_CLIENT[p] = c)));

  // [first, last, region, main projects]
  const TEAM = [
    ["Maya", "Thompson", "US", ["Sesame Collection", "Admin"]],
    ["Jordan", "Reyes", "US", ["Twilight Sessions", "Training"]],
    ["Priya", "Nair", "US", ["Sesame QA", "Tooling"]],
    ["Ethan", "Brooks", "US", ["Atlas Setup", "Atlas Sessions"]],
    ["Sofia", "Alvarez", "US", ["Twilight Moderation", "Recruiting"]],
    ["Marcus", "Bell", "US", ["Lotus Onsite"]],
    ["Hannah", "Cole", "US", ["Kilo Sessions", "Admin"]],
    ["Daniel", "Park", "US", ["Orbit Sessions", "Tooling"]],
    ["Grace", "Kim", "US", ["Sesame Delivery", "Training"]],
    ["Noah", "Fischer", "US", ["Atlas Sessions", "Admin"]],
    ["Wei", "Zhang", "China", ["Sesame QA", "Sesame Delivery"]],
    ["Lin", "Chen", "China", ["Kilo Survey", "Admin"]],
    ["Hao", "Liu", "China", ["Orbit Sessions"]],
    ["Mei", "Wang", "China", ["Twilight Moderation", "Training"]],
    ["Jun", "Zhao", "China", ["Sesame Collection", "Tooling"]],
    ["Yan", "Huang", "China", ["Kilo Sessions"]],
    ["Aisyah", "Rahman", "Malaysia", ["Sesame QA", "Admin"]],
    ["Farid", "Ismail", "Malaysia", ["Lotus Onsite", "Training"]],
    ["Mei Ling", "Tan", "Malaysia", ["Atlas Setup"]],
    ["Arjun", "Kumar", "Malaysia", ["Orbit Sessions", "Recruiting"]],
    ["Nurul", "Hassan", "Malaysia", ["Kilo Survey", "Tooling"]],
    ["Kevin", "Lim", "Malaysia", ["Twilight Sessions"]],
  ];

  // Deterministic per person + week so the same week always looks the same.
  function seeded(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return () => {
      h += 0x6d2b79f5;
      let t = h;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const half = (n) => Math.round(n * 2) / 2;

  function teamWeek(weekStart) {
    const people = TEAM.map(([firstName, lastName, , projects], idx) => {
      const rnd = seeded(`${firstName}${lastName}${weekStart}`);
      const roll = rnd();
      // Most of the team submits a full week; a few are partial, one or two missing.
      let target = roll < 0.07 ? 0 : roll < 0.2 ? half(16 + rnd() * 18) : half(38 + rnd() * 6);
      if (idx === 0) target = 40; // keep the first row tidy
      const rows = [];
      if (target > 0) {
        const split = projects.length > 1 ? 0.55 + rnd() * 0.3 : 1;
        projects.forEach((name, i) => {
          const share = projects.length === 1 ? 1 : i === 0 ? split : (1 - split) / (projects.length - 1);
          const hours = half(target * share);
          if (hours > 0) rows.push({ name, client: PROJECT_TO_CLIENT[name], weekTotal: hours });
        });
      }
      const total = rows.reduce((a, r) => a + r.weekTotal, 0);
      return { firstName, lastName, total, projects: rows };
    });
    return { ok: true, weekStart, people, cached: false, timingMs: 42, version: API_VERSION };
  }

  function catalog() {
    const clients = Object.keys(CLIENTS);
    return {
      ok: true,
      clients,
      projectsByClient: CLIENTS,
      allProjects: Object.keys(PROJECT_TO_CLIENT).sort(),
      displayByClient: Object.fromEntries(clients.map((c) => [c, c === "Internal" ? "Internal time" : `Project ${c}`])),
      activeClients: clients,
      projectToClient: PROJECT_TO_CLIENT,
      cached: false,
      version: API_VERSION,
    };
  }

  function metaRows() {
    const rows = [];
    Object.entries(CLIENTS).forEach(([c, ps]) => ps.forEach((p) => rows.push({
      clientName: c === "Internal" ? "Internal time" : `Project ${c}`,
      clientCode: c,
      projectCode: p,
      notes: "",
      status: "Active",
    })));
    return { ok: true, rows, version: API_VERSION };
  }

  /* ---------- Answer Apps Script calls locally ---------- */
  const realFetch = global.fetch?.bind(global);
  const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  global.fetch = async function demoFetch(input, init) {
    const url = String(input?.url || input || "");
    if (!url.startsWith(DEMO_API)) return realFetch(input, init);
    await wait(160); // feels like a fast network, keeps loaders honest
    const q = new URL(url).searchParams;
    let action = q.get("action");
    if (!action && init?.body) { try { action = JSON.parse(init.body).action; } catch (_) {} }
    switch (action) {
      case "listTeamWeek": return json(teamWeek(q.get("weekStart")));
      case "listTeamWeekBatch":
        return json({ ok: true, weeks: String(q.get("weekStarts") || "").split(",").filter(Boolean).map(teamWeek), version: API_VERSION });
      case "listClientCatalog": return json(catalog());
      case "listMetaData": return json(metaRows());
      case "saveMetaData": return json({ ok: true, catalog: catalog(), version: API_VERSION });
      default: return json({ ok: true, demo: true, version: API_VERSION });
    }
  };

  // For the Wrap intro: the same numbers the dashboard will show.
  global.RosterDemo = {
    teamWeek,
    team: TEAM.map(([firstName, lastName, region]) => ({ firstName, lastName, region })),
    clients: CLIENTS,
    projectToClient: PROJECT_TO_CLIENT,
  };
})(globalThis);
