#!/usr/bin/env node
/**
 * Delicious · GitHub profile art generator
 *
 * 用真实 GitHub 数据 + Chrome 官方 T-Rex 精灵绘制 6 组游戏化 SVG：
 *   stats-arcade          街机计分板
 *   dino-run              Chrome 小恐龙 × 贡献图跑酷
 *   tech-loadout          本机技术栈装备栏
 *   player-card           角色面板 + 六维雷达
 *   contribution-kingdom  等距 3D 贡献大陆
 *   contribution-snake    贡献贪吃蛇
 *
 * 用法：
 *   node scripts/generate.mjs --data data/github-data.json
 *   GITHUB_TOKEN=xxx node scripts/generate.mjs          # CI / 实时数据
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.resolve(ROOT, 'assets');
fs.mkdirSync(OUT, { recursive: true });

const SPRITES = JSON.parse(fs.readFileSync(path.join(__dirname, 'sprites.json'), 'utf8'));
const TECH = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'tech-stack.json'), 'utf8'));

const arg = (name, def = null) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : def;
};
const USER = arg('--user', 'byan33372-rgb');
const FONT = "'Cascadia Mono','SFMono-Regular',Consolas,'Liberation Mono',monospace";

const QUERY = `query($login:String!){
  user(login:$login){
    login name createdAt followers{totalCount} following{totalCount}
    contributionsCollection{
      totalCommitContributions totalPullRequestContributions totalIssueContributions
      totalPullRequestReviewContributions totalRepositoriesWithContributedCommits
      contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount color weekday } } }
    }
    repositories(first:100, ownerAffiliations:OWNER, isFork:false, privacy:PUBLIC, orderBy:{field:PUSHED_AT,direction:DESC}){
      totalCount
      nodes{
        name description url stargazerCount forkCount isFork createdAt pushedAt
        primaryLanguage{name color}
        languages(first:10){ edges{ size node{name color} } }
      }
    }
  }
}`;

// ---------------------------------------------------------------- utilities

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pad = (n, len = 5) => String(n).padStart(len, '0');

function mergeRuns(runs) {
  const byKey = new Map();
  for (const [x, y, w] of runs) {
    const k = `${x},${w}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(y);
  }
  const out = [];
  for (const [k, ys] of byKey) {
    const [x, w] = k.split(',').map(Number);
    ys.sort((a, b) => a - b);
    let start = ys[0], prev = ys[0];
    for (let i = 1; i <= ys.length; i++) {
      const y = ys[i];
      if (y !== prev + 1) {
        out.push([x, start, w, prev - start + 1]);
        start = y;
      }
      prev = y;
    }
  }
  return out;
}

const RUN_CACHE = new Map();
function spriteRuns(s) {
  if (!RUN_CACHE.has(s)) RUN_CACHE.set(s, mergeRuns(s.runs));
  return RUN_CACHE.get(s);
}

function runsPath(runs) {
  let d = '';
  for (const [x, y, w, h] of runs) d += `M${x} ${y}h${w}v${h}h-${w}z`;
  return d;
}

function sprite(s, x, y, { fill, scale = 1, flip = false } = {}) {
  if (!s) return '';
  const t = flip ? `translate(${x + s.w * scale} ${y}) scale(${-scale} ${scale})` : `translate(${x} ${y}) scale(${scale})`;
  return `<g transform="${t}" shape-rendering="crispEdges"><path d="${runsPath(spriteRuns(s))}" fill="${fill}"/></g>`;
}

function fontText(str, x, y, { fill, scale = 1, gap = 4, space = 10, anchor = 'left' } = {}) {
  const chars = [...str].map(ch => (ch === ' ' ? { w: space, space: true } : SPRITES.font[ch]));
  if (chars.some(c => !c)) return '';
  const total = chars.reduce((s, c) => s + c.w * scale, 0) + gap * scale * Math.max(0, chars.length - 1);
  let sx = anchor === 'right' ? x - total : anchor === 'center' ? x - total / 2 : x;
  let out = '';
  for (const c of chars) {
    if (!c.space) {
      out += `<g transform="translate(${sx} ${y}) scale(${scale})" shape-rendering="crispEdges"><path d="${runsPath(spriteRuns(c))}" fill="${fill}"/></g>`;
    }
    sx += (c.w + gap) * scale;
  }
  return out;
}

function txt(x, y, str, { size = 10, fill = '#000', anchor = 'start', weight = 400, ls = 0, opacity = 1 } = {}) {
  return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" letter-spacing="${ls}" fill="${fill}" text-anchor="${anchor}" opacity="${opacity}">${esc(str)}</text>`;
}

function panel(W, H, p) {
  return `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="${p.bg}" stroke="${p.border}"/>
<path d="M0 14V0h14M${W - 14} 0h14v14M0 ${H - 14}v14h14M${W - 14} ${H}h14v-14" fill="none" stroke="${p.green}" stroke-width="2" opacity="0.8"/>`;
}

function scanlines(W, H, p) {
  return `<defs><pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="1" fill="${p.ink}" opacity="0.035"/></pattern></defs><rect width="${W}" height="${H}" fill="url(#scan)" pointer-events="none"/>`;
}

function gem(x, y, color, size = 7) {
  return `<rect x="${x}" y="${y}" width="${size}" height="${size}" fill="${color}"/><rect x="${x + 2}" y="${y + 2}" width="${size - 4}" height="${size - 4}" fill="${color}" opacity="0.45"/>`;
}

function monthName(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase();
}

function palette(dark) {
  return dark ? {
    bg: '#0d1117', panel: '#0d1117', panel2: '#161b22',
    border: '#30363d', borderSoft: '#21262d',
    ink: '#f0f6fc', sub: '#8b949e', dim: '#6e7681',
    green: '#39d353', green2: '#26a641', green3: '#006d32', green4: '#0e4429',
    amber: '#f0b429', red: '#f85149', blue: '#58a6ff', purple: '#bc8cff',
    sprite: '#f0f6fc', cactus: '#7d8590', cloud: '#30363d', ground: '#30363d', speckle: '#21262d',
    gridEmpty: '#161b22', gridLine: '#21262d',
    gridLevels: ['#0e4429', '#006d32', '#26a641', '#39d353'],
    land0: '#142b1c', side0: '#0f2416',
    land: ['#0e4429', '#006d32', '#26a641', '#39d353'],
    side: ['#092e1c', '#004a22', '#1b7830', '#2a9d3f'],
  } : {
    bg: '#ffffff', panel: '#ffffff', panel2: '#f6f8fa',
    border: '#d0d7de', borderSoft: '#d8dee4',
    ink: '#1f2328', sub: '#57606a', dim: '#8c959f',
    green: '#1a7f37', green2: '#2da44e', green3: '#40c463', green4: '#9be9a8',
    amber: '#9a6700', red: '#cf222e', blue: '#0969da', purple: '#8250df',
    sprite: '#535353', cactus: '#535353', cloud: '#b6c2cf', ground: '#c3c9cf', speckle: '#d6dbdf',
    gridEmpty: '#ebedf0', gridLine: '#d8dee4',
    gridLevels: ['#9be9a8', '#40c463', '#30a14e', '#216e39'],
    land0: '#d7efdd', side0: '#b7dfc2',
    land: ['#9be9a8', '#40c463', '#30a14e', '#216e39'],
    side: ['#7fd18f', '#35a854', '#268a42', '#1b5e31'],
  };
}

// ---------------------------------------------------------------- data

async function loadUser() {
  const dataArg = arg('--data');
  if (dataArg) {
    const j = JSON.parse(fs.readFileSync(path.resolve(ROOT, dataArg), 'utf8'));
    return j.data?.user ?? j.user ?? j;
  }
  if (process.env.GITHUB_TOKEN) {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { authorization: `bearer ${process.env.GITHUB_TOKEN}`, 'user-agent': 'delicious-profile-art' },
      body: JSON.stringify({ query: QUERY, variables: { login: USER } }),
    });
    if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
    const j = await res.json();
    if (j.errors) throw new Error(JSON.stringify(j.errors));
    return j.data.user;
  }
  const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'github-data.json'), 'utf8'));
  return j.data?.user ?? j.user ?? j;
}

function summarize(user) {
  const cc = user.contributionsCollection;
  const cal = cc.contributionCalendar;
  const days = cal.weeks.flatMap(w => w.contributionDays);
  let best = 0, bestEnd = '';
  let run = 0;
  for (const day of days) {
    if (day.contributionCount > 0) {
      run++;
      if (run > best) { best = run; bestEnd = day.date; }
    } else run = 0;
  }
  let cur = 0, i = days.length - 1;
  if (days[i] && days[i].contributionCount === 0) i--;
  while (i >= 0 && days[i].contributionCount > 0) { cur++; i--; }

  const repos = user.repositories.nodes;
  const langMap = {};
  for (const r of repos) {
    for (const e of r.languages.edges) {
      const n = e.node.name;
      langMap[n] ??= { name: n, bytes: 0, color: e.node.color };
      langMap[n].bytes += e.size;
      if (e.node.color) langMap[n].color = e.node.color;
    }
  }
  const langTotal = Object.values(langMap).reduce((s, l) => s + l.bytes, 0) || 1;
  const langs = Object.values(langMap).sort((a, b) => b.bytes - a.bytes);
  const total = cal.totalContributions;

  return {
    user, cal, days, total,
    commits: cc.totalCommitContributions,
    prs: cc.totalPullRequestContributions,
    issues: cc.totalIssueContributions,
    reviews: cc.totalPullRequestReviewContributions,
    stars: repos.reduce((s, r) => s + r.stargazerCount, 0),
    repos: repos.length,
    followers: user.followers.totalCount,
    following: user.following.totalCount,
    streak: cur, best, bestEnd,
    langs, langTotal,
    level: Math.max(1, Math.floor(total / 100) + 1),
    xp: total % 100,
    rank: total >= 800 ? 'S' : total >= 400 ? 'A' : total >= 150 ? 'B' : total >= 50 ? 'C' : 'D',
    maxDay: Math.max(1, ...days.map(d => d.contributionCount)),
    today: days[days.length - 1],
  };
}

function langColor(name, dark) {
  const map = {
    Kotlin: dark ? '#b392ff' : '#A97BFF',
    'C#': dark ? '#9b7bff' : '#7355dd',
    TypeScript: dark ? '#58a6ff' : '#3178c6',
    Dart: dark ? '#2dd4bf' : '#00B4AB',
    JavaScript: '#f1e05a',
    CSS: dark ? '#bc8cff' : '#663399',
    PowerShell: '#58a6ff',
    HTML: '#e34c26',
    Shell: '#89e051',
    'C++': '#f34b7d',
    Python: '#3572A5',
    CMake: '#DA3434',
    C: '#8b949e',
  };
  return map[name] || '#8b949e';
}

function langPct(bytes, total) {
  const p = (bytes / total) * 100;
  return p >= 10 ? `${Math.round(p)}%` : p >= 1 ? `${p.toFixed(1)}%` : `${p.toFixed(2)}%`;
}

function levelOf(n, max) {
  if (!n) return 0;
  if (n <= max / 4) return 1;
  if (n <= max / 2) return 2;
  if (n <= (max * 3) / 4) return 3;
  return 4;
}

// ---------------------------------------------------------------- 01 stats arcade

function buildStats(d, p, dark) {
  const W = 920, H = 280;
  const barX = 100, barY = 208, barW = 744, barH = 8;
  const topLangs = d.langs.slice(0, 5);
  const other = d.langs.slice(5).reduce((s, l) => s + l.bytes, 0);
  const segs = [...topLangs, ...(other > 0 ? [{ name: 'Other', bytes: other }] : [])];
  const langLabel = segs.map(l => `${l.name === 'JavaScript' ? 'JS' : l.name.toUpperCase()} ${langPct(l.bytes, d.langTotal)}`).join('  ·  ');

  let bx = barX;
  const bars = segs.map(l => {
    const w = (l.bytes / d.langTotal) * barW;
    const color = l.name === 'Other' ? p.dim : langColor(l.name, dark);
    const r = `<rect x="${bx.toFixed(1)}" y="${barY}" width="${Math.max(1, w).toFixed(1)}" height="${barH}" fill="${color}"/>`;
    bx += w;
    return r;
  }).join('');

  const stat = (x, y, label, value, color) => `
    ${gem(x, y - 9, color)}
    ${txt(x + 15, y, label, { size: 12, fill: p.sub, ls: 2, weight: 700 })}
    ${txt(x + 132, y + 1, pad(value), { size: 19, fill: p.ink, ls: 2, weight: 700 })}`;

  const xpW = Math.max(4, (barW * d.xp) / 100);
  const dashGap = 47;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(USER)} arcade game stats">
<title>${esc(USER)} — GAME STATS</title>
<desc>Arcade scoreboard generated from live GitHub data.</desc>
${panel(W, H, p)}

${txt(38, 38, `DELICIOUS — GAME STATS`, { size: 17, fill: p.ink, ls: 3, weight: 700 })}
${fontText(`HI ${pad(d.total)}`, 882, 14, { fill: p.sub, anchor: 'right' })}

<line x1="38" y1="50" x2="882" y2="50" stroke="${p.borderSoft}" stroke-width="1"/>
${txt(38, 70, `LV.${pad(d.level, 2)}`, { size: 12, fill: p.green, ls: 2, weight: 700 })}
<rect x="100" y="62" width="${barW}" height="6" fill="${p.borderSoft}"/>
<rect x="100" y="62" width="${xpW.toFixed(1)}" height="6" fill="${p.green}"/>
${txt(882, 70, `EXP ${pad(d.xp, 3)} / 100 · RANK ${d.rank}`, { size: 9, fill: p.sub, anchor: 'end', ls: 1 })}
${txt(882, 88, `REPOS ${pad(d.repos, 2)} · FOLLOWERS ${pad(d.followers, 2)}`, { size: 9, fill: p.dim, anchor: 'end', ls: 1 })}

${stat(38, 112, 'COMMITS', d.commits, p.green)}
${stat(480, 112, 'PRS', d.prs, p.blue)}
${stat(38, 148, 'ISSUES', d.issues, p.red)}
${stat(480, 148, 'STARS', d.stars, p.amber)}
${stat(38, 184, 'STREAK', d.streak, p.purple)}
${stat(480, 184, 'BEST', d.best, p.amber)}

${txt(100, 200, 'LANGUAGES', { size: 10, fill: p.sub, ls: 3, weight: 700 })}
<rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" fill="${p.borderSoft}"/>
${bars}
${txt(W / 2, 236, langLabel, { size: 10, fill: p.dim, anchor: 'middle', ls: 0.5 })}

<line x1="0" y1="258" x2="${W}" y2="258" stroke="${p.ground}" stroke-width="2"/>
<g transform="translate(0,264)"><g>${Array.from({ length: 22 }, (_, i) => `<rect x="${i * dashGap}" y="0" width="${7 + (i % 3)}" height="2" fill="${p.speckle}"/>`).join('')}<animateTransform attributeName="transform" type="translate" from="0 0" to="${-dashGap} 0" dur="1.4s" repeatCount="indefinite"/></g></g>

<g transform="translate(38,258)">
  <ellipse cx="22" cy="1" rx="22" ry="3" fill="${p.ink}" opacity="0.12"/>
  <g transform="scale(0.5)">
    <g transform="translate(0,-94)">
      <g><animate attributeName="opacity" values="1;0" calcMode="discrete" dur="0.16s" repeatCount="indefinite"/>${sprite(SPRITES.dino.run1, 0, 0, { fill: p.sprite })}</g>
      <g><animate attributeName="opacity" values="0;1" calcMode="discrete" dur="0.16s" repeatCount="indefinite"/>${sprite(SPRITES.dino.run2, 0, 0, { fill: p.sprite })}</g>
    </g>
  </g>
</g>
<g transform="translate(850,258) scale(0.5)">${sprite(SPRITES.cactus[2], 0, -98, { fill: p.sprite })}</g>
${txt(882, 274, 'INSERT COIN', { size: 8, fill: p.dim, anchor: 'end', ls: 2 })}
${scanlines(W, H, p)}
</svg>`;
}

// ---------------------------------------------------------------- 02 dino run

function mergeIntervals(list) {
  const sorted = list.map(x => [...x]).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [s, e] of sorted) {
    if (!out.length || s > out[out.length - 1][1] + 0.001) out.push([s, e]);
    else out[out.length - 1][1] = Math.max(out[out.length - 1][1], e);
  }
  return out;
}

function visibilityAnim(intervals, T, initial) {
  const merged = mergeIntervals(intervals);
  const map = new Map();
  map.set(0, initial);
  for (const [s, e] of merged) {
    map.set(+s.toFixed(4), initial ? 0 : 1);
    map.set(+e.toFixed(4), initial ? 1 : 0);
  }
  map.set(0, initial);
  if (merged.some(([s]) => s <= 0.0001)) map.set(0, initial ? 0 : 1);
  const lastVal = map.get(0);
  map.set(+T.toFixed(4), lastVal);
  const times = [...map.keys()].sort((a, b) => a - b);
  const values = times.map(t => map.get(t));
  return `<animate attributeName="opacity" values="${values.join(';')}" keyTimes="${times.map(t => (t / T).toFixed(4)).join(';')}" calcMode="discrete" dur="${T}s" repeatCount="indefinite"/>`;
}

function buildDinoRun(d, p, dark) {
  const W = 900, H = 370, G = 225;
  const nW = d.cal.weeks.length;
  const STEP = 14, CELL = 12;
  const gridW = nW * STEP - 2;
  const gridX = (W - gridW) / 2;
  const gridY = G + 14;
  const gridH = 7 * STEP - 2;
  const gridBottom = gridY + gridH;
  const dinoX = 72;
  const L = 1400, T = 8, v = L / T;

  // obstacles: x, kind, sprite index
  const obstacles = [
    { x: 320, kind: 'cactus', idx: 2 },
    { x: 700, kind: 'cactus', idx: 0 },
    { x: 980, kind: 'bird', idx: 0 },
    { x: 1300, kind: 'cactus', idx: 1 },
  ];

  // collision windows: obstacle left edge reaches the dino front,
  // obstacle right edge leaves the dino back
  const dinoFront = dinoX + 88;
  const events = obstacles.map(o => {
    const s = o.kind === 'bird' ? SPRITES.bird[o.idx] : SPRITES.cactus[o.idx];
    const tStart = ((o.x - dinoFront) / v + T) % T;
    const tEnd = ((o.x + s.w - dinoX) / v + T) % T;
    return { ...o, tStart, tEnd, width: s.w };
  }).sort((a, b) => a.tStart - b.tStart);

  const jumps = [];
  const ducks = [];
  let lastEnd = -10;
  for (const e of events) {
    // jump 0.35s before the cactus reaches the head, hold until it fully passes;
    // duck 0.3s before the bird reaches the head, hold until it fully passes
    const start = e.kind === 'bird' ? e.tStart - 0.3 : e.tStart - 0.35;
    const end = e.kind === 'bird' ? e.tEnd + 0.2 : e.tEnd + 0.15;
    if (start > lastEnd + 0.04) {
      if (e.kind === 'bird') ducks.push([start, end]);
      else jumps.push([start, end]);
      lastEnd = end;
    }
  }

  // jump height timeline (parabolic-ish keyframes)
  const jumpH = 118;
  const jumpKeys = new Map([[0, 0]]);
  for (const [s, e] of jumps) {
    const dur = e - s;
    jumpKeys.set(+s.toFixed(3), 0);
    jumpKeys.set(+(s + dur * 0.18).toFixed(3), -jumpH * 0.88);
    jumpKeys.set(+(s + dur * 0.5).toFixed(3), -jumpH);
    jumpKeys.set(+(s + dur * 0.82).toFixed(3), -jumpH * 0.88);
    jumpKeys.set(+e.toFixed(3), 0);
  }
  jumpKeys.set(T, 0);
  const jumpTimes = [...jumpKeys.keys()].sort((a, b) => a - b);
  const jumpValues = jumpTimes.map(t => `0 ${jumpKeys.get(t)}`).join(';');

  // contribution grid
  let cells = '';
  const monthLabels = [];
  let lastMonth = '';
  d.cal.weeks.forEach((week, wi) => {
    const first = week.contributionDays[0]?.date;
    if (first) {
      const m = monthName(first);
      if (m !== lastMonth && (monthLabels.length === 0 || wi - monthLabels[monthLabels.length - 1].wi >= 3)) {
        monthLabels.push({ wi, label: m });
        lastMonth = m;
      }
    }
    week.contributionDays.forEach((day, di) => {
      const n = day.contributionCount;
      const lv = levelOf(n, d.maxDay);
      const color = lv === 0 ? p.gridEmpty : p.gridLevels[lv - 1];
      cells += `<rect x="${gridX + wi * STEP}" y="${gridY + di * STEP}" width="${CELL}" height="${CELL}" rx="2" fill="${color}"><title>${day.date}: ${n}</title></rect>`;
    });
  });
  const todayX = gridX + (nW - 1) * STEP;
  const todayDi = d.cal.weeks[nW - 1].contributionDays.findIndex(x => x.date === d.today?.date);
  const todayY = gridY + Math.max(0, todayDi) * STEP;

  const monthText = monthLabels.map(m => {
    const x = gridX + m.wi * STEP;
    return txt(x, gridBottom + 16, m.label, { size: 8, fill: p.dim, anchor: x > W - 40 ? 'end' : 'start', ls: 0.5 });
  }).join('');

  // clouds
  const cloud = (x, y, dur) => {
    const S = W + 200;
    return `<g opacity="${dark ? 0.6 : 0.9}"><g><animateTransform attributeName="transform" type="translate" from="0 0" to="-${S} 0" dur="${dur}s" repeatCount="indefinite"/>${sprite(SPRITES.cloud, x, y, { fill: p.cloud, scale: 0.8 })}${sprite(SPRITES.cloud, x + S, y, { fill: p.cloud, scale: 0.8 })}</g></g>`;
  };

  // stars / moon / sun
  let sky = '';
  if (dark) {
    sky += `<mask id="moonMask"><rect width="${W}" height="${H}" fill="#fff"/><circle cx="842" cy="48" r="20" fill="#000"/></mask>
<circle cx="832" cy="56" r="17" fill="#e6edf3" mask="url(#moonMask)"/>`;
    const stars = [[180, 58], [340, 92], [520, 56], [680, 78], [760, 40], [90, 100]];
    sky += stars.map(([x, y], i) => `<rect x="${x}" y="${y}" width="2" height="2" fill="${p.sub}"><animate attributeName="opacity" values="0.15;0.9;0.15" dur="${3 + i * 0.7}s" repeatCount="indefinite"/></rect>`).join('');
  } else {
    sky += `<circle cx="832" cy="54" r="15" fill="${p.amber}"/>` +
      Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        return `<line x1="${832 + Math.cos(a) * 19}" y1="${54 + Math.sin(a) * 19}" x2="${832 + Math.cos(a) * 26}" y2="${54 + Math.sin(a) * 26}" stroke="${p.amber}" stroke-width="2"/>`;
      }).join('');
  }

  const bird = (x, y) => `<g transform="translate(${x} ${y}) scale(-1 1) translate(-92 0)">
    <g><animate attributeName="opacity" values="1;0" calcMode="discrete" dur="0.14s" repeatCount="indefinite"/>${sprite(SPRITES.bird[0], 0, 0, { fill: p.sprite })}</g>
    <g><animate attributeName="opacity" values="0;1" calcMode="discrete" dur="0.14s" repeatCount="indefinite"/>${sprite(SPRITES.bird[1], 0, 0, { fill: p.sprite })}</g>
  </g>`;

  const obstacleGroup = `<g><animateTransform attributeName="transform" type="translate" from="0 0" to="${-L} 0" dur="${T}s" repeatCount="indefinite"/>
${obstacles.map(o => {
    const copies = [o.x - L, o.x, o.x + L, o.x + 2 * L];
    return copies.map(x => {
      if (o.kind === 'bird') return bird(x, G - 145);
      const s = SPRITES.cactus[o.idx];
      return `<g transform="translate(${x} ${G - s.h})">${sprite(s, 0, 0, { fill: p.sprite })}</g>`;
    }).join('');
  }).join('')}
</g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Chrome dino running across ${esc(USER)}'s contribution graph">
<title>Chrome Dino · Contribution Run</title>
<desc>Official T-Rex sprites running over a ${nW}-week GitHub contribution grid. ${d.total} contributions.</desc>
${panel(W, H, p)}
${sky}
${cloud(700, 92, 24)}${cloud(960, 70, 32)}${cloud(500, 112, 42)}

${fontText(`HI ${pad(d.total)}`, 878, 16, { fill: p.sub, anchor: 'right' })}

<line x1="0" y1="${G}" x2="${W}" y2="${G}" stroke="${p.ground}" stroke-width="2"/>
<g transform="translate(0,${G + 6})"><g>${Array.from({ length: 21 }, (_, i) => `<rect x="${i * 47}" y="0" width="${7 + (i % 3)}" height="2" fill="${p.speckle}"/>`).join('')}<animateTransform attributeName="transform" type="translate" from="0 0" to="-47 0" dur="0.27s" repeatCount="indefinite"/></g></g>

${obstacleGroup}

<g transform="translate(${dinoX},${G})">
  <ellipse cx="44" cy="2" rx="38" ry="4" fill="${p.ink}" opacity="0.1"/>
  <g>
    <animateTransform attributeName="transform" type="translate" values="${jumpValues}" keyTimes="${jumpTimes.map(t => (t / T).toFixed(4)).join(';')}" calcMode="linear" dur="${T}s" repeatCount="indefinite"/>
    <g>${visibilityAnim(jumps.concat(ducks), T, 1)}
      <g transform="translate(0,-94)">
        <g><animate attributeName="opacity" values="1;0" calcMode="discrete" dur="0.16s" repeatCount="indefinite"/>${sprite(SPRITES.dino.run1, 0, 0, { fill: p.sprite })}</g>
        <g><animate attributeName="opacity" values="0;1" calcMode="discrete" dur="0.16s" repeatCount="indefinite"/>${sprite(SPRITES.dino.run2, 0, 0, { fill: p.sprite })}</g>
      </g>
    </g>
    <g>${visibilityAnim(jumps, T, 0)}
      <g transform="translate(0,-94)">${sprite(SPRITES.dino.idle, 0, 0, { fill: p.sprite })}</g>
    </g>
    <g>${visibilityAnim(ducks, T, 0)}
      <g transform="translate(0,-60)">
        <g><animate attributeName="opacity" values="1;0" calcMode="discrete" dur="0.16s" repeatCount="indefinite"/>${sprite(SPRITES.dino.duck1, 0, 0, { fill: p.sprite })}</g>
        <g><animate attributeName="opacity" values="0;1" calcMode="discrete" dur="0.16s" repeatCount="indefinite"/>${sprite(SPRITES.dino.duck2, 0, 0, { fill: p.sprite })}</g>
      </g>
    </g>
  </g>
</g>

${cells}
${monthText}
<rect x="${todayX - 1}" y="${todayY - 1}" width="${CELL + 2}" height="${CELL + 2}" fill="none" stroke="${p.amber}" stroke-width="1"><animate attributeName="opacity" values="1;0.2;1" dur="2.4s" repeatCount="indefinite"/></rect>

${txt(22, 364, `${d.days[0]?.date || ''} — ${d.today?.date || ''}`, { size: 8, fill: p.dim, ls: 0.5 })}
${txt(878, 364, 'INSERT COIN', { size: 8, fill: p.dim, anchor: 'end', ls: 2 })}
${scanlines(W, H, p)}
</svg>`;
}

// ---------------------------------------------------------------- 03 tech loadout

const RARITY = {
  LEGENDARY: { pips: 4, color: 'amber' },
  EPIC: { pips: 3, color: 'purple' },
  RARE: { pips: 2, color: 'blue' },
  UNCOMMON: { pips: 1, color: 'green' },
  COMMON: { pips: 1, color: 'dim' },
};

function techIcon(kind, x, y, color) {
  const box = `<rect x="${x}" y="${y}" width="38" height="38" rx="8" fill="${color}"/>`;
  const cx = x + 19, cy = y + 20;
  const white = '#ffffff';
  switch (kind) {
    case 'dotnet':
      return `${box}${txt(cx, cy + 5, 'C#', { size: 14, fill: white, anchor: 'middle', weight: 700 })}`;
    case 'kotlin':
      return `${box}${txt(cx, cy + 6, 'K', { size: 18, fill: white, anchor: 'middle', weight: 700 })}`;
    case 'typescript':
      return `${box}${txt(cx, cy + 5, 'TS', { size: 13, fill: white, anchor: 'middle', weight: 700 })}`;
    case 'python':
      return `${box}<rect x="${x + 8}" y="${y + 8}" width="13" height="13" rx="6" fill="#FFD43B"/><rect x="${x + 17}" y="${y + 17}" width="13" height="13" rx="6" fill="#4B8BBE"/><circle cx="${x + 12}" cy="${y + 13}" r="1.4" fill="#3776AB"/><circle cx="${x + 26}" cy="${y + 24}" r="1.4" fill="#FFD43B"/>`;
    case 'flutter':
      return `${box}<path d="M${x + 10} ${y + 9} L${x + 22} ${y + 21} L${x + 16} ${y + 27} L${x + 10} ${y + 21} Z" fill="#47C5FB"/><path d="M${x + 18} ${y + 21} L${x + 28} ${y + 31} L${x + 16} ${y + 31} L${x + 10} ${y + 25} Z" fill="#47C5FB"/><path d="M${x + 16} ${y + 27} L${x + 21} ${y + 32} L${x + 28} ${y + 25} L${x + 23} ${y + 20} Z" fill="#00B4AB"/>`;
    case 'git':
      return `${box}<path d="M${x + 19} ${y + 7} L${x + 31} ${y + 19} L${x + 19} ${y + 31} L${x + 7} ${y + 19} Z" fill="none" stroke="${white}" stroke-width="1.5"/><circle cx="${x + 19}" cy="${y + 13}" r="2.4" fill="${white}"/><circle cx="${x + 14}" cy="${y + 23}" r="2.4" fill="${white}"/><circle cx="${x + 24}" cy="${y + 23}" r="2.4" fill="${white}"/><path d="M${x + 19} ${y + 15} V${y + 21} M${x + 14} ${y + 23} H${x + 24}" stroke="${white}" stroke-width="1.5"/>`;
    case 'vscode':
      return `${box}${txt(cx, cy + 5, '</>', { size: 11, fill: white, anchor: 'middle', weight: 700 })}`;
    case 'cpp':
      return `${box}${txt(cx, cy + 5, 'C++', { size: 12, fill: white, anchor: 'middle', weight: 700 })}`;
    default:
      return `${box}${txt(cx, cy + 5, '?', { size: 14, fill: white, anchor: 'middle', weight: 700 })}`;
  }
}

function buildTech(d, p) {
  const W = 920, H = 480;
  const slots = TECH.slots;
  const slotX = 280, slotY = 64, slotW = 300, slotH = 76, gapX = 14, gapY = 12;

  const slot = (s, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = slotX + col * (slotW + gapX);
    const y = slotY + row * (slotH + gapY);
    const r = RARITY[s.rarity] || RARITY.COMMON;
    const rc = p[r.color] || p.dim;
    const pips = Array.from({ length: 4 }, (_, k) => `<rect x="${x + slotW - 18 - k * 9}" y="${y + 12}" width="5" height="5" fill="${k < r.pips ? rc : p.borderSoft}"/>`).join('');
    return `<g>
      <rect x="${x}" y="${y}" width="${slotW}" height="${slotH}" fill="${p.panel2}" stroke="${p.border}"/>
      <rect x="${x}" y="${y}" width="3" height="${slotH}" fill="${s.color}"/>
      ${techIcon(s.icon, x + 12, y + 24, s.color)}
      ${txt(x + 60, y + 18, s.slot, { size: 8, fill: p.sub, ls: 2, weight: 700 })}
      ${txt(x + 60, y + 38, s.name, { size: 14, fill: p.ink, weight: 700 })}
      ${txt(x + 60, y + 54, s.version, { size: 10, fill: s.color, weight: 700 })}
      ${txt(x + 60, y + 67, s.detail, { size: 8.5, fill: p.dim })}
      ${pips}
      ${txt(x + slotW - 12, y + 27, s.rarity, { size: 6.5, fill: rc, anchor: 'end', ls: 1 })}
    </g>`;
  };

  const extras = TECH.extras;
  const half = Math.ceil(extras.length / 2);
  const line1 = extras.slice(0, half).join('  ·  ');
  const line2 = extras.slice(half).join('  ·  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Local tech stack equipment screen">
<title>TECH LOADOUT · 装备栏</title>
<desc>Actual development environments installed on this Windows machine.</desc>
${panel(W, H, p)}

${txt(28, 40, 'TECH LOADOUT', { size: 20, fill: p.ink, ls: 3, weight: 700 })}
${txt(254, 40, '· 装备栏', { size: 11, fill: p.sub, ls: 1 })}
${txt(892, 40, 'PLAYER 01 · DELICIOUS', { size: 10, fill: p.sub, anchor: 'end', ls: 1.5 })}
<line x1="28" y1="52" x2="892" y2="52" stroke="${p.borderSoft}" stroke-width="1"/>

<rect x="28" y="64" width="232" height="340" fill="${p.panel2}" stroke="${p.border}"/>
${txt(44, 88, 'DELICIOUS', { size: 16, fill: p.ink, ls: 2, weight: 700 })}
${txt(44, 104, 'DESKTOP ARTISAN', { size: 8, fill: p.sub, ls: 2 })}
<rect x="44" y="116" width="200" height="190" fill="${p.bg}" stroke="${p.border}"/>
${sprite(SPRITES.dino.idle, 56, 117, { fill: p.sprite, scale: 2 })}
${txt(44, 328, `LV.${pad(d.level, 2)}`, { size: 19, fill: p.green, ls: 2, weight: 700 })}
${txt(44, 344, `RANK ${d.rank} · ROOKIE`, { size: 8, fill: p.sub, ls: 1.5 })}
<rect x="44" y="354" width="200" height="6" fill="${p.borderSoft}"/>
<rect x="44" y="354" width="${(200 * d.xp) / 100}" height="6" fill="${p.green}"/>
${txt(44, 373, `EXP ${pad(d.xp, 3)} / 100`, { size: 8, fill: p.dim, ls: 1 })}
${txt(44, 390, `${d.repos} PUBLIC QUESTS · ${d.total} EXP`, { size: 8, fill: p.dim, ls: 1 })}

${slots.map(slot).join('')}

<line x1="28" y1="418" x2="892" y2="418" stroke="${p.borderSoft}" stroke-width="1"/>
${txt(28, 434, 'TOOLCHAIN', { size: 8, fill: p.green, ls: 3, weight: 700 })}
${txt(108, 434, line1, { size: 8.5, fill: p.dim })}
${txt(108, 447, line2, { size: 8.5, fill: p.dim })}
${txt(28, 461, `AI CLI  ${TECH.ai.join('  ·  ')}`, { size: 8.5, fill: p.purple })}
${txt(28, 474, `OS  ${TECH.os.name} ${TECH.os.version} ${TECH.os.arch}  ·  SHELL  ${TECH.os.shell}`, { size: 8, fill: p.dim })}
${scanlines(W, H, p)}
</svg>`;
}

// ---------------------------------------------------------------- 04 player card

function radar(cx, cy, R, axes, values, p) {
  const pt = (i, r) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 3;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  };
  let rings = '';
  for (const f of [0.25, 0.5, 0.75, 1]) {
    const pts = axes.map((_, i) => pt(i, R * f).map(n => n.toFixed(1)).join(',')).join(' ');
    rings += `<polygon points="${pts}" fill="none" stroke="${p.borderSoft}" stroke-width="1"/>`;
  }
  let spokes = '';
  axes.forEach((_, i) => {
    const [x, y] = pt(i, R);
    spokes += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${p.borderSoft}" stroke-width="1"/>`;
  });
  const vpts = values.map((v, i) => pt(i, R * Math.max(0.055, Math.min(1, v))).map(n => n.toFixed(1)).join(',')).join(' ');
  let labels = '';
  axes.forEach((label, i) => {
    const [x, y] = pt(i, R + 24);
    const anchor = Math.abs(x - cx) < 8 ? 'middle' : x > cx ? 'start' : 'end';
    labels += txt(x.toFixed(1), (y + 3).toFixed(1), label, { size: 8.5, fill: p.sub, anchor, ls: 1 });
  });
  let dots = '';
  values.forEach((v, i) => {
    const [x, y] = pt(i, R * Math.max(0.055, Math.min(1, v)));
    dots += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="${p.green}"/>`;
  });
  return `${rings}${spokes}<polygon points="${vpts}" fill="${p.green}" fill-opacity="0.16" stroke="${p.green}" stroke-width="2"/>${dots}${labels}`;
}

function buildPlayerCard(d, p, dark) {
  const W = 920, H = 380;
  const axes = ['COMMIT', 'PR', 'ISSUE', 'STAR', 'REPO', 'STREAK'];
  const vals = [d.commits / 100, d.prs / 10, d.issues / 5, d.stars / 5, d.repos / 10, d.best / 10];
  const rows = [
    ['CONTRIBUTIONS', d.total, p.green],
    ['TOTAL STARS', d.stars, p.amber],
    ['PUBLIC REPOS', d.repos, p.blue],
    ['FOLLOWERS', d.followers, p.purple],
    ['LONGEST STREAK', d.best, p.amber],
    ['CURRENT STREAK', d.streak, p.red],
  ];
  const topLangs = d.langs.slice(0, 5);
  const other = d.langs.slice(5).reduce((s, l) => s + l.bytes, 0);
  const segs = [...topLangs, ...(other ? [{ name: 'Other', bytes: other }] : [])];
  let bx = 28;
  const bars = segs.map(l => {
    const w = (l.bytes / d.langTotal) * 864;
    const color = l.name === 'Other' ? p.dim : langColor(l.name, dark);
    const r = `<rect x="${bx.toFixed(1)}" y="338" width="${Math.max(1, w).toFixed(1)}" height="7" fill="${color}"/>`;
    bx += w;
    return r;
  }).join('');
  const langLine = segs.map(l => `${l.name === 'JavaScript' ? 'JS' : l.name.toUpperCase()} ${langPct(l.bytes, d.langTotal)}`).join('   ·   ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Delicious player card with radar chart">
<title>PLAYER CARD · 角色面板</title>
<desc>GitHub character sheet: level ${d.level}, rank ${d.rank}, ${d.total} contributions.</desc>
${panel(W, H, p)}

${txt(28, 40, 'PLAYER CARD', { size: 20, fill: p.ink, ls: 3, weight: 700 })}
${txt(246, 40, '· 角色面板', { size: 11, fill: p.sub, ls: 1 })}
${txt(892, 40, 'SAVE 01 · DELICIOUS', { size: 10, fill: p.sub, anchor: 'end', ls: 1.5 })}
<line x1="28" y1="52" x2="892" y2="52" stroke="${p.borderSoft}" stroke-width="1"/>

<rect x="28" y="64" width="230" height="262" fill="${p.panel2}" stroke="${p.border}"/>
${txt(46, 100, `LV.${pad(d.level, 2)}`, { size: 36, fill: p.green, ls: 2, weight: 700 })}
${txt(46, 120, `RANK ${d.rank} · ROOKIE`, { size: 9, fill: p.sub, ls: 2 })}
<rect x="46" y="134" width="194" height="6" fill="${p.borderSoft}"/>
<rect x="46" y="134" width="${(194 * d.xp) / 100}" height="6" fill="${p.green}"/>
${txt(46, 152, `EXP ${pad(d.xp, 3)} / 100`, { size: 8, fill: p.dim, ls: 1 })}
${sprite(SPRITES.dino.idle, 46, 168, { fill: p.sprite, scale: 0.72 })}
${txt(128, 190, 'CONTRIBUTIONS', { size: 7.5, fill: p.sub, ls: 1.5 })}
${txt(128, 214, pad(d.total), { size: 24, fill: p.ink, ls: 2, weight: 700 })}
${txt(128, 232, `SINCE ${d.user.createdAt?.slice(0, 7) || '2026-06'}`, { size: 8, fill: p.dim, ls: 1 })}
${txt(46, 306, 'SAVE SLOT 01 · 2026', { size: 7, fill: p.dim, ls: 1.5 })}

${radar(472, 180, 88, axes, vals, p)}

<line x1="636" y1="76" x2="636" y2="316" stroke="${p.borderSoft}" stroke-width="1"/>
${rows.map(([label, value, color], i) => {
    const y = 104 + i * 36;
    return `${gem(652, y - 8, color)}${txt(666, y, label, { size: 9.5, fill: p.sub, ls: 1.5 })}${txt(892, y + 2, pad(value, 2), { size: 20, fill: p.ink, anchor: 'end', ls: 2, weight: 700 })}`;
  }).join('\n')}

<line x1="28" y1="330" x2="892" y2="330" stroke="${p.borderSoft}" stroke-width="1"/>
${txt(28, 358, 'LANGUAGES', { size: 8, fill: p.sub, ls: 2, weight: 700 })}
<rect x="28" y="338" width="864" height="7" fill="${p.borderSoft}"/>
${bars}
${txt(892, 358, langLine, { size: 8.5, fill: p.dim, anchor: 'end' })}
${scanlines(W, H, p)}
</svg>`;
}

// ---------------------------------------------------------------- 05 contribution kingdom

function buildKingdom(d, p, dark) {
  const W = 920, H = 440;
  const weeks = d.cal.weeks.slice(-26);
  const nW = weeks.length;
  const tw = 34, th = 15, OX = 300, OY = 130, DEPTH = 30;
  const maxDay = Math.max(1, ...weeks.flatMap(w => w.contributionDays.map(x => x.contributionCount)));
  const corner = (w, di) => [OX + (w - di) * (tw / 2), OY + (w + di) * (th / 2)];

  const cells = [];
  weeks.forEach((week, wi) => week.contributionDays.forEach((day, di) => {
    const [x, y] = corner(wi, di);
    const lv = levelOf(day.contributionCount, maxDay);
    const h = 4 + (day.contributionCount > 0 ? Math.min(28, 6 + day.contributionCount * 1.3) : 0);
    cells.push({ wi, di, day, x, y, lv, h, order: wi + di });
  }));
  cells.sort((a, b) => a.order - b.order || a.wi - b.wi);

  const A = corner(0, 0), B = corner(nW - 1, 0), C = corner(nW - 1, 6), D = corner(0, 6);
  const pts = arr => arr.map(([x, y]) => `${x},${y}`).join(' ');
  const platform = `
<polygon points="${pts([D, C, [C[0], C[1] + DEPTH], [D[0], D[1] + DEPTH]])}" fill="${p.side0}"/>
<polygon points="${pts([B, C, [C[0], C[1] + DEPTH], [B[0], B[1] + DEPTH]])}" fill="${p.side0}" opacity="0.82"/>
<polygon points="${pts([A, B, C, D])}" fill="${p.land0}"/>
<line x1="${B[0]}" y1="${B[1]}" x2="${C[0]}" y2="${C[1]}" stroke="${p.green2}" stroke-width="1.6" opacity="0.55"/>
<line x1="${D[0]}" y1="${D[1]}" x2="${C[0]}" y2="${C[1]}" stroke="${p.green2}" stroke-width="1.6" opacity="0.45"/>`;
  const hang = [0.22, 0.5, 0.78].map(f => {
    const x = D[0] + (C[0] - D[0]) * f;
    const y = D[1] + (C[1] - D[1]) * f + DEPTH;
    return `<rect x="${x - 3}" y="${y}" width="6" height="${5 + Math.round(f * 8)}" fill="${p.side0}"/>`;
  }).join('');

  let terrain = '';
  for (const c of cells) {
    const { x, y, h, lv } = c;
    const top = lv ? p.land[lv - 1] : p.land0;
    const side = lv ? p.side[lv - 1] : p.side0;
    terrain += `<polygon points="${x - tw / 2},${y - h} ${x},${y - h + th / 2} ${x},${y + th / 2} ${x - tw / 2},${y}" fill="${side}" opacity="0.92"/>`;
    terrain += `<polygon points="${x},${y - h + th / 2} ${x + tw / 2},${y - h} ${x + tw / 2},${y} ${x},${y + th / 2}" fill="${side}" opacity="0.78"/>`;
    terrain += `<polygon points="${x},${y - h - th / 2} ${x + tw / 2},${y - h} ${x},${y - h + th / 2} ${x - tw / 2},${y - h}" fill="${top}" stroke="${p.borderSoft}" stroke-width="0.4" stroke-opacity="0.45"><title>${c.day.date}: ${c.day.contributionCount}</title></polygon>`;
  }

  const todayCell = cells.find(c => c.day.date === d.today?.date) || cells[cells.length - 1];
  const flagTop = todayCell.y - todayCell.h;
  const flag = `<g>
    <line x1="${todayCell.x}" y1="${flagTop}" x2="${todayCell.x}" y2="${flagTop - 38}" stroke="${p.amber}" stroke-width="1.5"/>
    <path d="M${todayCell.x} ${flagTop - 38} l20 5 l-20 5 z" fill="${p.amber}"/>
    <rect x="${todayCell.x - 4}" y="${flagTop - 47}" width="46" height="11" fill="${p.bg}" opacity="0.7"/>
    ${txt(todayCell.x + 19, flagTop - 39, 'TODAY', { size: 7, fill: p.amber, anchor: 'middle', ls: 1 })}
    <polygon points="${todayCell.x},${flagTop - th / 2} ${todayCell.x + tw / 2},${flagTop} ${todayCell.x},${flagTop + th / 2} ${todayCell.x - tw / 2},${flagTop}" fill="none" stroke="${p.amber}" stroke-width="1.2"><animate attributeName="opacity" values="1;0.2;1" dur="2.6s" repeatCount="indefinite"/></polygon>
  </g>`;

  const maxCell = cells.reduce((a, b) => (b.day.contributionCount > a.day.contributionCount ? b : a), cells[0]);
  const dinoCell = cells.find(c => c.wi === nW - 9 && c.di === 5) || todayCell;
  const ds = 0.9;
  const dinoX = dinoCell.x - (88 * ds) / 2;
  const dinoY = dinoCell.y - dinoCell.h - 94 * ds;
  const dino = `<g>
    <ellipse cx="${dinoCell.x}" cy="${dinoCell.y - dinoCell.h + 2}" rx="${(88 * ds) / 2.4}" ry="4" fill="${p.ink}" opacity="0.18"/>
    <g><animateTransform attributeName="transform" type="translate" values="0 0;0 -2;0 0" dur="2.2s" repeatCount="indefinite"/>${sprite(SPRITES.dino.idle, dinoX, dinoY, { fill: p.sprite, scale: ds })}</g>
  </g>`;

  let cacti = '';
  const empties = cells.filter(c => c.day.contributionCount === 0 && c.wi > 2 && c.wi < nW - 8).filter((_, i) => i % 23 === 0).slice(0, 3);
  for (const c of empties) {
    const s = SPRITES.cactus[2], cs = 0.5;
    cacti += sprite(s, c.x - (s.w * cs) / 2, c.y - c.h - s.h * cs, { fill: p.cactus, scale: cs });
  }

  let sky = '';
  if (dark) {
    sky += `<mask id="moonMask"><rect width="${W}" height="${H}" fill="#fff"/><circle cx="788" cy="80" r="16" fill="#000"/></mask><circle cx="780" cy="86" r="14" fill="#e6edf3" mask="url(#moonMask)"/>`;
    sky += [[320, 32], [430, 62], [540, 38], [650, 58], [720, 28]].map(([x, y], i) => `<rect x="${x}" y="${y}" width="2" height="2" fill="${p.sub}"><animate attributeName="opacity" values="0.15;0.85;0.15" dur="${3 + i * 0.8}s" repeatCount="indefinite"/></rect>`).join('');
  } else {
    sky += `<circle cx="780" cy="82" r="13" fill="${p.amber}"/>` + Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      return `<line x1="${780 + Math.cos(a) * 17}" y1="${82 + Math.sin(a) * 17}" x2="${780 + Math.cos(a) * 23}" y2="${82 + Math.sin(a) * 23}" stroke="${p.amber}" stroke-width="2"/>`;
    }).join('');
  }
  const clouds = `<g opacity="${dark ? 0.42 : 0.6}">${sprite(SPRITES.cloud, 560, 74, { fill: p.cloud, scale: 0.7 })}${sprite(SPRITES.cloud, 300, 48, { fill: p.cloud, scale: 0.55 })}</g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Isometric 3D contribution kingdom">
<title>CONTRIBUTION KINGDOM · 贡献大陆</title>
<desc>Recent 44 weeks of GitHub contributions rendered as a floating isometric world: ${d.total} contributions.</desc>
${panel(W, H, p)}
${sky}
${clouds}
<path d="M34 30 l4 -12 l7 7 l7 -11 l7 11 l7 -7 l4 12 z" fill="${p.amber}"/>
${txt(76, 34, 'CONTRIBUTION KINGDOM', { size: 17, fill: p.ink, ls: 3, weight: 700 })}
${txt(34, 52, `${nW} WEEKS × 7 DAYS · ISOMETRIC SAVE WORLD`, { size: 8.5, fill: p.sub, ls: 1.5 })}
${txt(892, 22, 'TOTAL', { size: 8, fill: p.sub, anchor: 'end', ls: 2 })}
${fontText(pad(d.total), 892, 26, { fill: p.green, anchor: 'right', scale: 1.15 })}

${platform}
${hang}
${terrain}
<g opacity="0.55">
  ${[0, 1].map(k => {
    const [px, py] = corner(nW - 19 + k, 2);
    return `<polygon points="${px},${py - 6 - th / 2} ${px + tw / 2},${py - 6} ${px},${py - 6 + th / 2} ${px - tw / 2},${py - 6}" fill="${p.blue}" stroke="${p.blue}" stroke-width="1"/>`;
  }).join('')}
</g>
${cacti}
<g transform="translate(${maxCell.x - 22} ${maxCell.y - maxCell.h - 38})" shape-rendering="crispEdges">
  <rect x="2" y="18" width="40" height="20" fill="${p.borderSoft}" stroke="${p.sub}" stroke-width="1.2"/>
  <rect x="6" y="8" width="10" height="30" fill="${p.borderSoft}" stroke="${p.sub}" stroke-width="1.2"/>
  <rect x="28" y="8" width="10" height="30" fill="${p.borderSoft}" stroke="${p.sub}" stroke-width="1.2"/>
  <rect x="6" y="4" width="3" height="5" fill="${p.sub}"/><rect x="11" y="4" width="3" height="5" fill="${p.sub}"/>
  <rect x="28" y="4" width="3" height="5" fill="${p.sub}"/><rect x="33" y="4" width="3" height="5" fill="${p.sub}"/>
  <rect x="17" y="26" width="10" height="12" fill="${p.bg}"/>
  <path d="M10 8 l11 -7 l11 7 z" fill="${p.amber}"/>
  <rect x="20" y="0" width="2" height="4" fill="${p.amber}"/>
</g>
${dino}
${flag}

<g transform="translate(700,426)">
  ${txt(0, 8, 'LESS', { size: 7, fill: p.dim, ls: 1 })}
  ${[0, 1, 2, 3].map(i => `<rect x="${34 + i * 11}" y="0" width="8" height="8" fill="${p.gridLevels[i]}"/>`).join('')}
  ${txt(82, 8, 'MORE', { size: 7, fill: p.dim, ls: 1 })}
</g>
${txt(34, 432, `${d.best} DAY BEST STREAK · SINCE ${d.user.createdAt?.slice(0, 10) || ''}`, { size: 7.5, fill: p.dim, ls: 1 })}
${scanlines(W, H, p)}
</svg>`;
}

// ---------------------------------------------------------------- 06 contribution snake

function buildSnake(d, p, dark) {
  const W = 920, H = 240;
  const nW = d.cal.weeks.length;
  const STEP = 14, CELL = 12;
  const gridW = nW * STEP - 2;
  const gridX = (W - gridW) / 2;
  const gridY = 84;
  const gridH = 7 * STEP - 2;

  let cells = '';
  d.cal.weeks.forEach((week, wi) => {
    week.contributionDays.forEach((day, di) => {
      const lv = levelOf(day.contributionCount, d.maxDay);
      const color = lv === 0 ? p.gridEmpty : p.gridLevels[lv - 1];
      cells += `<rect x="${gridX + wi * STEP}" y="${gridY + di * STEP}" width="${CELL}" height="${CELL}" rx="2" fill="${color}"><title>${day.date}: ${day.contributionCount}</title></rect>`;
    });
  });

  // rectangular snake circuit inside the grid
  const c0 = 22, c1 = 50, r0 = 1, r1 = 5;
  let pathCells = [];
  for (let c = c0; c <= c1; c++) pathCells.push([c, r0]);
  for (let r = r0 + 1; r <= r1; r++) pathCells.push([c1, r]);
  for (let c = c1 - 1; c >= c0; c--) pathCells.push([c, r1]);
  for (let r = r1 - 1; r > r0; r--) pathCells.push([c0, r]);
  const startIdx = pathCells.findIndex(([c, r]) => c === 50 && r === 3);
  if (startIdx > 0) pathCells = pathCells.slice(startIdx).concat(pathCells.slice(0, startIdx));
  const N = pathCells.length;
  const stepTime = 0.42;
  const dur = N * stepTime;

  const posOf = idx => {
    const [c, r] = pathCells[((idx % N) + N) % N];
    return [gridX + c * STEP, gridY + r * STEP];
  };

  let snake = '';
  for (let seg = 7; seg >= 0; seg--) {
    const start = -seg;
    const values = Array.from({ length: N }, (_, k) => {
      const [x, y] = posOf(start + k);
      return `${x} ${y}`;
    }).join(';');
    const [ix, iy] = posOf(start);
    const head = seg === 0;
    const size = head ? 14 : seg === 7 ? 10 : 12;
    const off = head ? -1 : (12 - size) / 2;
    const body = head
      ? `<rect x="-1" y="-1" width="14" height="14" fill="${p.bg}"/><rect x="0" y="0" width="12" height="12" fill="${p.green}"/><rect x="8" y="3" width="2" height="2" fill="${p.bg}"/><rect x="8" y="8" width="2" height="2" fill="${p.bg}"/><rect x="12" y="5" width="4" height="1" fill="${p.red}"/>`
      : `<rect x="${off}" y="${off}" width="${size}" height="${size}" fill="${p.bg}"/><rect x="${off + 1}" y="${off + 1}" width="${size - 2}" height="${size - 2}" fill="${seg === 7 ? p.green2 : p.green}" opacity="${seg === 7 ? 0.75 : 1}"/>`;
    snake += `<g transform="translate(${ix} ${iy})"><animateTransform attributeName="transform" type="translate" values="${values}" calcMode="discrete" dur="${dur}s" repeatCount="indefinite"/>${body}</g>`;
  }

  const appleIdx = 30;
  const [ax, ay] = posOf(appleIdx);
  const apple = `<g transform="translate(${ax + 2} ${ay + 2})"><rect width="8" height="8" fill="${p.red}"/><rect x="3" y="-3" width="2" height="4" fill="${p.green}"/><rect x="5" y="-3" width="3" height="2" fill="${p.green}"/></g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Contribution snake bonus stage">
<title>CONTRIBUTION SNAKE · 贡献贪吃蛇</title>
<desc>A pixel snake patrolling ${esc(USER)}'s contribution grid.</desc>
${panel(W, H, p)}
${txt(24, 38, 'CONTRIBUTION SNAKE', { size: 17, fill: p.ink, ls: 3, weight: 700 })}
${txt(24, 52, 'BONUS STAGE · 贡献贪吃蛇', { size: 8.5, fill: p.amber, ls: 2 })}
<rect x="744" y="12" width="26" height="14" fill="${p.amber}"/>
${txt(757, 22, 'x2', { size: 9, fill: p.bg, anchor: 'middle', weight: 700 })}
${txt(892, 16, 'SCORE', { size: 8, fill: p.sub, anchor: 'end', ls: 2 })}
${fontText(pad(d.total), 892, 20, { fill: p.green, anchor: 'right', scale: 0.95 })}
<line x1="24" y1="64" x2="896" y2="64" stroke="${p.borderSoft}" stroke-width="1"/>

${cells}
${apple}
${snake}

<line x1="0" y1="196" x2="${W}" y2="196" stroke="${p.ground}" stroke-width="2"/>
${txt(24, 218, `${nW} WEEKS · ${nW * 7} CELLS · 1 SNAKE`, { size: 8, fill: p.dim, ls: 1.5 })}
${txt(680, 218, 'LESS', { size: 7, fill: p.dim, ls: 1 })}
${[0, 1, 2, 3].map(i => `<rect x="${700 + i * 11}" y="210" width="8" height="8" fill="${p.gridLevels[i]}"/>`).join('')}
${txt(752, 218, 'MORE', { size: 7, fill: p.dim, ls: 1 })}
${scanlines(W, H, p)}
</svg>`;
}

// ---------------------------------------------------------------- main

const user = await loadUser();
const d = summarize(user);
if (!d.cal?.weeks?.length) throw new Error('Contribution calendar is empty');

const outputs = [];
function emit(name, dark, svg) {
  const file = path.join(OUT, `${name}${dark ? '-dark' : ''}.svg`);
  fs.writeFileSync(file, svg);
  outputs.push([file, svg.length]);
}

for (const dark of [false, true]) {
  const p = palette(dark);
  emit('stats-arcade', dark, buildStats(d, p, dark));
  emit('dino-run', dark, buildDinoRun(d, p, dark));
  emit('tech-loadout', dark, buildTech(d, p));
  emit('player-card', dark, buildPlayerCard(d, p, dark));
  emit('contribution-kingdom', dark, buildKingdom(d, p, dark));
  emit('contribution-snake', dark, buildSnake(d, p, dark));
}

console.log(`✔ ${USER} · ${d.total} contributions · ${d.repos} public repos · ${d.langs.length} languages`);
for (const [f, size] of outputs) console.log(`  ${path.basename(f).padEnd(36)} ${(size / 1024).toFixed(1)} KB`);
