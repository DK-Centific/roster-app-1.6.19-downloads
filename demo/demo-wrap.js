/**
 * Demo mode only: a short "Wrap" intro (five cards, about fourteen seconds) that
 * plays over the Manager dashboard and then hands off to it. Numbers come from
 * the same sample data the dashboard shows (demo-mode.js). Click, Space or →
 * to advance, Esc or Skip to go straight to the dashboard.
 */
(function (global) {
  "use strict";
  const doc = global.document;
  const demo = global.RosterDemo;
  if (!global.ROSTER_DEMO || !demo || !doc) return;
  const params = new URLSearchParams(global.location.search);
  if (params.get("wrap") === "0") return;

  const reduce = global.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Numbers ---------- */
  const weekId = params.get("week") || global.RosterWeek?.getWeekId?.() || "2026-10-19";
  const addDays = (id, n) => {
    const d = new Date(`${id}T12:00:00`);
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  };
  // The quarter so far: every week from the start of the quarter to this week.
  const wd = new Date(`${weekId}T12:00:00`);
  const qStart = new Date(wd.getFullYear(), Math.floor(wd.getMonth() / 3) * 3, 1, 12);
  while (qStart.getDay() !== 1) qStart.setDate(qStart.getDate() + 1);
  const weeks = [];
  for (let id = qStart.toISOString().slice(0, 10); id <= weekId; id = addDays(id, 7)) weeks.push(id);

  let total = 0, internal = 0;
  const byProject = {};
  weeks.forEach((w) => demo.teamWeek(w).people.forEach((p) => p.projects.forEach((r) => {
    total += r.weekTotal;
    if (demo.projectToClient[r.name] === "Internal") internal += r.weekTotal;
    byProject[r.name] = (byProject[r.name] || 0) + r.weekTotal;
  })));
  const thisWeek = demo.teamWeek(weekId).people;
  const submitted = thisWeek.filter((p) => p.total >= 40).length;
  const top = Object.entries(byProject).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const regions = demo.team.reduce((m, p) => ((m[p.region] = (m[p.region] || 0) + 1), m), {});
  const fmt = (n) => Math.round(n).toLocaleString("en-US");
  const quarter = `Q${Math.floor(wd.getMonth() / 3) + 1} ${wd.getFullYear()}`;

  /* ---------- Cards ---------- */
  const cards = [
    { kicker: `Roster App · ${quarter}`, big: "Your team's time,<br><em>wrapped.</em>", small: "Everything leadership needs, in one weekly view." },
    { kicker: "How the team uses it", big: "A few clicks<br>each <em>week.</em>", small: "Each person picks their name, sees their projects already filled in, adjusts the hours and saves. That's it.", img: "demo-weekly-entry.png", alt: "The Roster App weekly estimation screen: four projects with work-week hours adding up to 40" },
    { kicker: "Hours logged this quarter", count: total, big: "", small: `${fmt(internal)} of them on internal work, across ${weeks.length} weeks.` },
    { kicker: "One team, three countries", big: Object.entries(regions).map(([r, n]) => `<span class="w-pill"><b>${n}</b> ${r}</span>`).join(""), small: `${submitted} of ${thisWeek.length} people have already logged this week.` },
    { kicker: "Where the time went", big: top.map(([n, h], i) => `<span class="w-rank"><i>${i + 1}</i>${n}<small>${fmt(h)} h</small></span>`).join(""), small: "Opening this week's dashboard…" },
  ];

  const css = `
  .w-root{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:#0d0f14;color:#ECEFF4;
    font:16px/1.4 Inter,system-ui,-apple-system,sans-serif;overflow:hidden;cursor:pointer}
  .w-root::before{content:"";position:absolute;inset:-20%;background:
    radial-gradient(40% 35% at 25% 30%,rgba(212,175,55,.22),transparent 70%),
    radial-gradient(45% 40% at 78% 70%,rgba(143,163,184,.18),transparent 70%);}
  .w-card{position:absolute;inset:0;display:grid;align-content:center;justify-items:start;gap:22px;
    padding:0 clamp(28px,9vw,160px);opacity:0;transform:translateY(18px) scale(.98);
    transition:opacity 360ms cubic-bezier(.23,1,.32,1),transform 520ms cubic-bezier(.23,1,.32,1)}
  .w-card.is-on{opacity:1;transform:none}
  .w-card.is-off{opacity:0;transform:translateY(-14px) scale(1.01);transition-duration:240ms}
  .w-text{display:grid;gap:22px;justify-items:start}
  .w-card.has-shot{grid-template-columns:minmax(0,1fr) minmax(0,auto);align-content:center;align-items:center;column-gap:clamp(32px,5vw,96px)}
  .w-shot{width:min(46vw,560px);max-height:72vh;object-fit:contain;border-radius:18px;
    box-shadow:0 0 0 1px rgba(255,255,255,.1),0 40px 90px -30px rgba(0,0,0,.8);transform:translateY(16px);opacity:0;
    transition:transform 700ms cubic-bezier(.23,1,.32,1) 120ms,opacity 400ms ease 120ms}
  .w-card.is-on .w-shot{transform:none;opacity:1}
  .w-card.has-shot .w-big{display:block;font-size:clamp(40px,5vw,88px)}
  @media (max-width:900px){.w-card.has-shot{grid-template-columns:1fr}.w-shot{width:min(86vw,520px);max-height:46vh}}
  .w-kicker{font-size:clamp(14px,1.2vw,18px);letter-spacing:.16em;text-transform:uppercase;color:#E6C35C;font-weight:700}
  .w-big{font-size:clamp(44px,6.4vw,104px);font-weight:700;letter-spacing:-.035em;line-height:1.02;display:flex;flex-wrap:wrap;gap:14px 18px;max-width:18ch}
  .w-big em{font-style:normal;color:#E6C35C}
  .w-small{font-size:clamp(17px,1.5vw,24px);color:#A7ADB8;max-width:44ch}
  .w-count{font-variant-numeric:tabular-nums}
  .w-pill{font-size:clamp(28px,3.4vw,54px);padding:.18em .6em;border-radius:999px;background:rgba(255,255,255,.07);
    box-shadow:inset 0 0 0 1px rgba(255,255,255,.1);letter-spacing:-.02em}
  .w-pill b{color:#E6C35C}
  .w-rank{display:flex;align-items:baseline;gap:.5em;width:100%;font-size:clamp(28px,3.6vw,58px)}
  .w-rank i{font-style:normal;color:#E6C35C;width:1.1em}
  .w-rank small{font-size:.42em;color:#A7ADB8;font-weight:600;letter-spacing:0}
  .w-bar{position:absolute;top:22px;left:clamp(28px,9vw,160px);right:clamp(28px,9vw,160px);display:flex;gap:6px}
  .w-bar span{flex:1;height:3px;border-radius:3px;background:rgba(255,255,255,.14);overflow:hidden}
  .w-bar span i{display:block;height:100%;width:100%;background:#E6C35C;transform:scaleX(0);transform-origin:left}
  .w-skip{position:absolute;right:clamp(20px,3vw,40px);bottom:clamp(20px,3vh,36px);font:600 14px Inter,system-ui,sans-serif;
    color:#A7ADB8;background:rgba(255,255,255,.06);border:0;border-radius:999px;padding:10px 16px;cursor:pointer}
  .w-skip:hover{color:#fff;background:rgba(255,255,255,.12)}
  .w-skip:focus-visible{outline:2px solid #E6C35C;outline-offset:2px}
  .w-root.is-leaving{opacity:0;transition:opacity 420ms ease}
  @media (prefers-reduced-motion: reduce){.w-card,.w-card.is-off{transition:opacity 200ms linear;transform:none}.w-shot{transition:none;transform:none}}`;

  const DUR = [2300, 4200, 2600, 2600, 2600];

  function run() {
    const style = doc.createElement("style");
    style.textContent = css;
    doc.head.appendChild(style);

    const root = doc.createElement("div");
    root.className = "w-root";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Roster App wrap");
    root.innerHTML =
      `<div class="w-bar">${cards.map(() => "<span><i></i></span>").join("")}</div>` +
      cards.map((c) => `<section class="w-card${c.img ? " has-shot" : ""}" aria-hidden="true">
        <div class="w-text">
        <div class="w-kicker">${c.kicker}</div>
        <div class="w-big">${c.count != null ? '<span class="w-count">0</span>' : c.big}</div>
        <div class="w-small">${c.small}</div></div>
        ${c.img ? `<img class="w-shot" src="${c.img}" alt="${c.alt || ""}" />` : ""}</section>`).join("") +
      `<button type="button" class="w-skip">Skip to dashboard →</button>`;
    doc.body.appendChild(root);

    const els = [...root.querySelectorAll(".w-card")];
    const bars = [...root.querySelectorAll(".w-bar i")];
    let i = -1, timer = 0, done = false;

    function countUp(el, to) {
      if (reduce) { el.textContent = fmt(to); return; }
      const t0 = performance.now(), d = 1200;
      const step = (now) => {
        const u = Math.min(1, (now - t0) / d);
        el.textContent = fmt(to * (1 - Math.pow(1 - u, 4)));
        if (u < 1 && !done) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }

    function show(n) {
      clearTimeout(timer);
      if (n >= cards.length) return finish();
      if (i >= 0) { els[i].classList.remove("is-on"); els[i].classList.add("is-off"); els[i].setAttribute("aria-hidden", "true"); }
      bars.forEach((b, k) => { b.getAnimations().forEach((a) => a.cancel()); b.style.transform = k < n ? "scaleX(1)" : "scaleX(0)"; });
      i = n;
      els[i].classList.remove("is-off");
      els[i].classList.add("is-on");
      els[i].removeAttribute("aria-hidden");
      const counter = els[i].querySelector(".w-count");
      if (counter) countUp(counter, cards[i].count);
      if (!reduce) bars[i].animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: DUR[i], easing: "linear", fill: "forwards" });
      else bars[i].style.transform = "scaleX(1)";
      timer = setTimeout(() => show(i + 1), DUR[i]);
    }

    function finish() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      root.classList.add("is-leaving");
      setTimeout(() => { root.remove(); style.remove(); }, reduce ? 0 : 440);
      doc.removeEventListener("keydown", onKey, true);
    }
    function onKey(e) {
      if (e.key === "Escape") { e.preventDefault(); finish(); }
      else if (e.key === " " || e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); show(i + 1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); show(Math.max(0, i - 1)); }
    }

    root.addEventListener("click", (e) => { if (e.target.closest(".w-skip")) finish(); else show(i + 1); });
    doc.addEventListener("keydown", onKey, true);
    root.querySelector(".w-skip").focus({ preventScroll: true });
    requestAnimationFrame(() => show(0));
  }

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", run);
  else run();
})(globalThis);
