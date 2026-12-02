/**
 * Manager load-path policy (1.7.31).
 * Pure helpers — safe to require() in Node tests and load in the extension.
 *
 * Week mode warm = prev + next only (never full-month Mondays).
 * Warm starts after first paint (WARM_DELAY_MS).
 * Month remaining weeks use concurrency 2.
 * Soft 15-min timer refreshes the visible week only — no neighborhood warm.
 */
(function (root) {
  const WARM_DELAY_MS = 400;
  const MONTH_CONCURRENCY = 2;
  const WEEK_WARM_RADIUS = 1;
  const TEAM_WEEK_CACHE_TTL_MS = 15 * 60 * 1000;

  function neighborWeekIds(weekId, shiftWeekId) {
    if (!shiftWeekId || !weekId) return [];
    const ids = [];
    const seen = Object.create(null);
    for (let offset = -WEEK_WARM_RADIUS; offset <= WEEK_WARM_RADIUS; offset++) {
      if (offset === 0) continue;
      const id = shiftWeekId(weekId, offset);
      if (!id || seen[id] || id === weekId) continue;
      seen[id] = true;
      ids.push(id);
    }
    return ids;
  }

  function shouldWarmNeighbors({ fromTimer, mode } = {}) {
    if (fromTimer) return false;
    return mode !== "month";
  }

  function shouldForceMonthAggregate({ fromTimer, force } = {}) {
    if (fromTimer) return false;
    return !!force;
  }

  async function mapWithConcurrency(items, limit, worker) {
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
  }

  const api = {
    WARM_DELAY_MS,
    MONTH_CONCURRENCY,
    WEEK_WARM_RADIUS,
    TEAM_WEEK_CACHE_TTL_MS,
    neighborWeekIds,
    shouldWarmNeighbors,
    shouldForceMonthAggregate,
    mapWithConcurrency,
  };

  root.RosterManagerLoadPolicy = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
