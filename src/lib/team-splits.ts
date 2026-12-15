export interface WinLoss {
  w: number;
  l: number;
}

export interface SeasonSample {
  home: number;
  away: number;
  games: number[][];
  lastDay: number;
  omitted: number;
  /** Every final score, including games left out of the sample for missing play-by-play. */
  record: { home: WinLoss; away: WinLoss };
}

export interface TeamSample {
  id: string;
  currentSeason: number;
  seasons: Record<number, SeasonSample>;
}

interface SplitValue {
  h: number | null;
  a: number | null;
  vis: number | null;
  delta: number | null;
  hn: number;
  hd: number;
  an: number;
  ad: number;
  p: number | null;
  limit: number | null;
  flag: boolean;
}

export type Split = NonNullable<ReturnType<typeof testSplits>>;

// First six per side are PA, R, on base, HR, BB and K.
// Each side adds chases, outside pitches, ground-ball hits, ground balls,
// doubles, successful steals, attempts, advances on singles and opportunities.
const width = 30;
const minGames = 6, testCutoff = .05, glowCutoff = .01, draws = 49999;
function totals(games: number[][]) {
  const sums = Array(width).fill(0);
  for (const row of games) {
    for (let j = 0; j < sums.length; j++) sums[j] += row[j];
  }
  return sums;
}
// Count the exact whole-game permutations by pooled numerator and denominator.
// A group and its complement have the same absolute gap, so count the smaller group.
function randomization(games: number[][], k: number, num: number, den: number, totalNum: number, totalDen: number, observed: number) {
  const n = games.length;
  // Bound the table by the largest k contributions above the per-game minimum.
  // This keeps pitch counts compact, including for 28-game samples.
  function bounds(column: number) {
    const values = games.map(row => column < 0 ? 1 : row[column]).sort((a, b) => b - a);
    const min = values[n - 1];
    return [min, 1 + values.slice(0, k).reduce((sum, v) => sum + v - min, 0)];
  }
  const [origin, stride] = bounds(num), [base, height] = bounds(den);
  const length = height * stride;
  const counts = Array.from({ length: k + 1 }, () => new Uint32Array(length));
  const active: number[][] = Array.from({ length: k + 1 }, () => []);
  counts[0][0] = 1;
  active[0].push(0);
  for (let g = 0; g < n; g++) {
    const add = games[g][num] - origin + stride * ((den < 0 ? 1 : games[g][den]) - base);
    for (let size = Math.min(k, g + 1); size >= Math.max(1, k - (n - g - 1)); size--) {
      const prev = counts[size - 1], dest = counts[size], states = active[size - 1];
      for (let j = 0; j < states.length; j++) {
        const key = states[j], next = key + add;
        if (!dest[next]) active[size].push(next);
        dest[next] += prev[key];
      }
    }
  }
  let extreme = 0, ways = 0;
  const distribution = [];
  for (const key of active[k]) {
    const top = k * origin + key % stride, bottom = k * base + Math.floor(key / stride);
    // A rate needs an opportunity on both sides, including in a shuffle.
    if (!bottom || bottom === totalDen) continue;
    const gap = Math.abs(top / bottom - (totalNum - top) / (totalDen - bottom));
    const weight = counts[k][key];
    if (gap + 1e-12 >= observed) extreme += weight;
    ways += weight;
    distribution.push({ gap, weight });
  }
  distribution.sort((a, b) => b.gap - a.gap);
  let remaining = Math.floor(ways * testCutoff);
  for (const item of distribution) {
    remaining -= item.weight;
    if (remaining < 0) return { p: extreme / ways, limit: item.gap, ways, extreme, flag: extreme / ways <= testCutoff };
  }
}

// For larger samples shuffle whole games within each season. A fixed seed keeps the preview reproducible.
// Include the observed layout once in both the tail probability and the randomization band.
function simulate(
  parts: SeasonSample[], all: number[], values: SplitValue[], home: number, away: number,
  seed: number, numerators: number[], denominators: number[],
) {
  const buckets = parts.map(s => ({ games: s.games, indices: Uint16Array.from(s.games, (_, i) => i), size: s.home }));
  function uniform() {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let z = Math.imul(seed ^ (seed >>> 15), seed | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  }
  const samples = values.map(v => {
    const a = new Float64Array(draws + 1);
    a[0] = Math.abs(v.delta ?? 0);
    return a;
  });
  const extreme = Array(10).fill(1);
  const ways = Array(10).fill(1);
  const sums = new Int32Array(width);
  for (let draw = 1; draw <= draws; draw++) {
    sums.fill(0);
    for (const { indices, games, size } of buckets) {
      for (let j = 0; j < size; j++) {
        const r = j + Math.floor(uniform() * (games.length - j)), k = indices[r], g = games[k];
        indices[r] = indices[j];
        indices[j] = k;
        for (let c = 0; c < width; c++) sums[c] += g[c];
      }
    }
    for (let i = 0; i < 10; i++) {
      const n = numerators[i], d = denominators[i];
      const hd = d < 0 ? home : sums[d], ad = d < 0 ? away : all[d] - sums[d];
      if (!hd || !ad || values[i].delta === null) continue;
      const gap = Math.abs(sums[n] / hd - (all[n] - sums[n]) / ad);
      const dist = samples[i];
      dist[ways[i]++] = gap;
      if (gap + 1e-12 >= dist[0]) extreme[i]++;
    }
  }
  return samples.map((dist, i) => {
    if (values[i].delta === null || ways[i] < 2) return null;
    const p = extreme[i] / ways[i];
    const limit = dist.subarray(0, ways[i]).sort()[ways[i] - 1 - Math.floor(ways[i] * testCutoff)];
    return { p, limit, ways: ways[i], extreme: extreme[i], flag: p <= testCutoff };
  });
}

function testSplits(team: TeamSample, seasons: number[], expanded: boolean) {
  const numerators = expanded ? [12, 14, 16, 17, 19, 21, 23, 25, 26, 28] : [1, 2, 3, 4, 5, 7, 8, 9, 10, 11];
  const denominators = expanded ? [13, 15, 0, 18, 20, 22, 24, 6, 27, 29] : [-1, 0, 0, 0, 0, -1, 6, 6, 6, 6];
  const parts = seasons.map(y => team.seasons[y]).filter(s => s.games.length);
  const home = parts.reduce((n, s) => n + s.home, 0), away = parts.reduce((n, s) => n + s.away, 0);
  if (!home || !away) return null;
  const games = parts.flatMap(s => s.games);
  const base = totals(parts.flatMap(s => s.games.slice(0, s.home)));
  const all = totals(games), road = all.map((x, j) => x - base[j]);
  const values: SplitValue[] = numerators.map((num, i) => {
    const den = denominators[i];
    const hd = den < 0 ? home : base[den], ad = den < 0 ? away : road[den];
    const h = hd ? base[num] / hd : null, a = ad ? road[num] / ad : null;
    return {
      h, a, vis: null, delta: h !== null && a !== null ? h - a : null,
      hn: base[num], hd, an: road[num], ad, p: null, limit: null, flag: false,
    };
  });
  // The visitors' batting line is the home pitching line, and vice versa.
  values.forEach((v, i) => { v.vis = values[(i + 5) % 10].h; });
  const k = Math.min(home, away);
  let method: "short" | "exact" | "sampled" = "short";
  if (k >= minGames && parts.some(s => s.home && s.away)) {
    // 28 choose 14 is 40,116,600, well within Uint32 counts.
    const exact = parts.length === 1 && games.length <= 28;
    method = exact ? 'exact' : 'sampled';
    const tests = exact ? numerators.map((num, i) => {
      const den = denominators[i];
      const delta = values[i].delta;
      if (delta === null) return null;
      return randomization(games, k, num, den, all[num], den < 0 ? games.length : all[den], Math.abs(delta));
    }) : simulate(parts, all, values, home, away, parseInt(team.id.slice(-8), 16) || 0, numerators, denominators);
    values.forEach((v, i) => Object.assign(v, tests[i]));
  }
  return { home, away, expanded, values, stats: expanded ? expandedStats : stats, pa: [base[0], road[0]], bf: [base[6], road[6]], method };
}

const stats = [
  ['R/G', 'Runs per game', 'Total runs scored divided by games.'],
  ['OBP', 'On-base percentage', 'Hits, walks and hit batters divided by plate appearances.'],
  ['HR%', 'Home run rate', 'Home runs per plate appearance.'],
  ['BB%', 'Walk rate', 'Walks drawn per plate appearance.'],
  ['SO%', 'Batter strikeout rate', 'Strikeouts per plate appearance.'],
  ['RA/G', 'Runs allowed per game', 'All runs allowed, including unearned runs, divided by games.'],
  ['OBP', 'On-base percentage allowed', 'Hits, walks and hit batters allowed divided by batters faced.'],
  ['HR%', 'Home run rate allowed', 'Home runs allowed per batter faced.'],
  ['BB%', 'Walk rate allowed', 'Walks issued per batter faced.'],
  ['K%', 'Pitcher strikeout rate', 'Strikeouts per batter faced.']
];
// Keep these five fixed for every club until the S19 or S20 park review.
const expandedStats = [
  ['Chase%', 'Chase rate', 'Swings at pitches outside the strike zone divided by pitches seen outside the zone.'],
  ['GBH%', 'Ground-ball hit rate', 'Hits on ground balls divided by all ground balls hit.'],
  ['2B%', 'Doubles rate', 'Doubles per plate appearance.'],
  ['SB%', 'Stolen base success', 'Successful steals divided by all steal attempts, including times caught stealing.'],
  ['1→3+', 'First to third or home', 'Of runners on first when a single was hit, the share who reached third or scored on the play.'],
  ['Chase%', 'Chase rate induced', 'Opponents’ swings at pitches outside the strike zone divided by pitches thrown outside the zone.'],
  ['GBH%', 'Ground-ball hit rate allowed', 'Hits allowed on ground balls divided by opponents’ ground balls.'],
  ['2B%', 'Doubles rate allowed', 'Doubles allowed per batter faced.'],
  ['SB%', 'Stolen base success allowed', 'Successful steals by opponents divided by their steal attempts against this team.'],
  ['1→3+', 'First to third or home allowed', 'Of opposing runners on first when a single was hit, the share who reached third or scored on the play.']
];
export { testSplits, minGames, glowCutoff, testCutoff };
