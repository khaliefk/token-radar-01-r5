/* Token Radar dashboard (radar-6). Static page, no network: everything renders
   from window.RADAR (data.js, written by main.ts beside this page). The model
   view refits radar-6, radar-5, radar-4 and radar-3 in the page from the
   shipped priced set and checks the leave-one-out numbers against the board's,
   and the sandbox refits radar-6 under moved constants. */
const R = window.RADAR;
const $ = (id) => document.getElementById(id);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
const r4 = (x) => Math.round(x * 1e4) / 1e4;
function median(v) { const s = [...v].sort((a, b) => a - b); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }
function percentile(v, q) { const s = [...v].sort((a, b) => a - b); const at = (s.length - 1) * q; const lo = Math.floor(at); const hi = Math.min(lo + 1, s.length - 1); return s[lo] + (s[hi] - s[lo]) * (at - lo); }
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function money(n) {
  if (n === null || n === undefined) return '—';
  const a = Math.abs(n);
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'k';
  return '$' + Math.round(n);
}
function moneyFull(n) { return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function pct7(v) { if (v === null) return '<span class="pslug">n/r</span>'; const cls = v > 0 ? 'pos' : v < 0 ? 'neg' : ''; return `<span class="${cls}">${v > 0 ? '+' : ''}${v.toFixed(2)}%</span>`; }
function ageText(days) { if (days === null) return '<span class="pslug">unknown</span>'; if (days < 365) return days + 'd'; return (days / 365).toFixed(1) + 'y'; }
$('snapshotNote').textContent = `Snapshot ${R.as_of} · ${R.source} · floor ${money(R.floor_usd)}`;

/* ---------- model fits (mirror lib/model.ts) ---------- */
const AGE_KNOTS = { up_from: Math.log(150), up_to: Math.log(210), down_from: Math.log(395), down_to: Math.log(570) };
function ageWeight(age) {
  if (age === null) return 0;
  const x = Math.log(age + 30);
  const up = clamp((x - AGE_KNOTS.up_from) / (AGE_KNOTS.up_to - AGE_KNOTS.up_from), 0, 1);
  const down = clamp((AGE_KNOTS.down_to - x) / (AGE_KNOTS.down_to - AGE_KNOTS.down_from), 0, 1);
  return Math.min(up, down);
}
function chainBand(n) { if (n <= 1) return '1 chain'; if (n === 2) return '2 chains'; if (n <= 5) return '3-5 chains'; if (n <= 15) return '6-15 chains'; return '16+ chains'; }
const CHAIN_BANDS = ['1 chain', '2 chains', '3-5 chains', '6-15 chains', '16+ chains'];
function ebOffsets(pairs, cap, winsor, tauFloor) {
  const byKey = {};
  for (const { key, residual } of pairs) (byKey[key] ??= []).push(clamp(residual, -winsor, winsor));
  const stats = Object.entries(byKey).map(([key, v]) => { const mu = mean(v); const s2 = v.length > 1 ? mean(v.map((x) => (x - mu) ** 2)) : 1; return { key, n: v.length, mu, s2 }; });
  const tau2 = Math.max(tauFloor, mean(stats.map((c) => c.mu ** 2)) - mean(stats.map((c) => c.s2 / c.n)));
  const offsets = {};
  for (const c of stats) offsets[c.key] = clamp((c.mu * c.n) / (c.n + c.s2 / tau2), -cap, cap);
  return { offsets, tau2 };
}
function wolsSlope(xs, ys) {
  const mx = mean(xs), my = mean(ys);
  const ys2 = ys.map((y) => clamp(y, my - 2.5, my + 2.5));
  const my2 = mean(ys2);
  const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  return den === 0 ? 0 : xs.reduce((s, x, i) => s + (x - mx) * (ys2[i] - my2), 0) / den;
}
function fitRadar6(priced, M) {
  const ltOf = (p) => Math.log(p.tvl_usd);
  const lrOf = (p) => Math.log(p.mcap_usd / p.tvl_usd);
  const ltRef = median(priced.map(ltOf));
  const baseOf = (p) => (M.alpha - 1) * (ltOf(p) - ltRef);
  const wOf = (p) => ageWeight(p.age_days);
  const gxOf = (p) => clamp(p.change_7d ?? 0, M.growth_floor, M.growth_cap) / 100;
  const feOf = (p) => p.chains.length > 0 && p.chains[0] === 'Ethereum';
  const bandOf = (p) => chainBand(p.chains.length);
  let intercept = median(priced.map((p) => lrOf(p) - baseOf(p)));
  let catOff = {}, chainOff = {}, amp = 0, growthCoef = 0, feOff = 0;
  const partial = (p, skip) => {
    let v = lrOf(p) - intercept - baseOf(p);
    if (skip !== 'cat') v -= catOff[p.category] ?? 0;
    if (skip !== 'age') v -= amp * wOf(p);
    if (skip !== 'chain') v -= chainOff[bandOf(p)] ?? 0;
    if (skip !== 'growth') v -= growthCoef * gxOf(p) + (feOf(p) ? feOff : 0);
    return v;
  };
  for (let pass = 0; pass < M.passes; pass++) {
    intercept = median(priced.map((p) => lrOf(p) - baseOf(p) - (catOff[p.category] ?? 0) - amp * wOf(p) - (chainOff[bandOf(p)] ?? 0) - growthCoef * gxOf(p) - (feOf(p) ? feOff : 0)));
    catOff = ebOffsets(priced.map((p) => ({ key: p.category, residual: partial(p, 'cat') })), M.offset_cap, M.winsor, M.tau2_floor).offsets;
    const inside = [], outside = [];
    for (const p of priced) { const w = wOf(p); if (w >= 0.99) inside.push(partial(p, 'age')); else if (w === 0) outside.push(partial(p, 'age')); }
    amp = inside.length === 0 ? 0 : clamp(((median(inside) - median(outside)) * inside.length) / (inside.length + M.age_k), -M.age_cap, M.age_cap);
    chainOff = ebOffsets(priced.map((p) => ({ key: bandOf(p), residual: partial(p, 'chain') })), M.chain_cap, M.winsor, M.tau2_floor).offsets;
    growthCoef = clamp(wolsSlope(priced.map(gxOf), priced.map((p) => partial(p, 'growth'))) * M.growth_shrink, -M.growth_clamp, M.growth_clamp);
    const feResid = [], otherResid = [];
    for (const p of priced) { const r = partial(p, 'growth') - growthCoef * gxOf(p); if (feOf(p)) feResid.push(r); else otherResid.push(r); }
    feOff = feResid.length === 0 || otherResid.length === 0 ? 0 : clamp(((median(feResid) - median(otherResid)) * feResid.length) / (feResid.length + M.first_eth_k), -M.first_eth_cap, M.first_eth_cap);
  }
  const resid = priced.map((p) => partial(p, 'none'));
  const bandLo = percentile(resid, M.band_lo_q), bandHi = percentile(resid, M.band_hi_q);
  const byC = {}; priced.forEach((p, i) => { (byC[p.category] ??= []).push(resid[i]); });
  const catBand = {}, offsets = {};
  for (const [c, v] of Object.entries(byC)) {
    const w = v.length / (v.length + M.band_k);
    catBand[c] = { lo: r4(bandLo * (1 - w) + percentile(v, M.band_lo_q) * w), hi: r4(bandHi * (1 - w) + percentile(v, M.band_hi_q) * w) };
    offsets[c] = r4(catOff[c] ?? 0);
  }
  const chainOffsets = {};
  for (const b of CHAIN_BANDS) chainOffsets[b] = r4(chainOff[b] ?? 0);
  return { ltRef: r4(ltRef), baseMultiple: r4(Math.exp(intercept)), intercept, amp: r4(amp), growthCoef: r4(growthCoef), feOff: r4(feOff), offsets, chainOffsets, bandLo: r4(bandLo), bandHi: r4(bandHi), catBand };
}
function predictRadar6(p, fit, M) {
  const growthMult = Math.exp(fit.growthCoef * (clamp(p.change_7d ?? 0, M.growth_floor, M.growth_cap) / 100));
  const scaleFactor = Math.exp((M.alpha - 1) * (Math.log(Math.max(p.tvl_usd, 1)) - fit.ltRef));
  const feMult = p.chains.length > 0 && p.chains[0] === 'Ethereum' ? Math.exp(fit.feOff) : 1;
  const multiple = fit.baseMultiple * scaleFactor * Math.exp(fit.offsets[p.category] ?? 0) * Math.exp(fit.amp * ageWeight(p.age_days)) * Math.exp(fit.chainOffsets[chainBand(p.chains.length)] ?? 0) * feMult * growthMult;
  const value = Math.max(1, Math.round(p.tvl_usd * multiple));
  const cb = fit.catBand[p.category];
  const lo = Math.min(value, Math.max(1, Math.round(value * Math.exp(cb ? cb.lo : fit.bandLo))));
  const hi = Math.max(value, Math.round(value * Math.exp(cb ? cb.hi : fit.bandHi)));
  return { value, band: [lo, hi] };
}
function fitRadar5(priced) {
  const ltOf = (p) => Math.log(p.tvl_usd);
  const lrOf = (p) => Math.log(p.mcap_usd / p.tvl_usd);
  const ltRef = median(priced.map(ltOf));
  const baseOf = (p) => (0.5 - 1) * (ltOf(p) - ltRef);
  const wOf = (p) => ageWeight(p.age_days);
  let intercept = median(priced.map((p) => lrOf(p) - baseOf(p)));
  let offsets = {}, amp = 0;
  for (let pass = 0; pass < 3; pass++) {
    intercept = median(priced.map((p) => lrOf(p) - baseOf(p) - (offsets[p.category] ?? 0) - amp * wOf(p)));
    offsets = ebOffsets(priced.map((p) => ({ key: p.category, residual: lrOf(p) - intercept - baseOf(p) - amp * wOf(p) })), 0.25, 2.5, 0.02).offsets;
    const inside = [], outside = [];
    for (const p of priced) { const r = lrOf(p) - intercept - baseOf(p) - (offsets[p.category] ?? 0); const w = wOf(p); if (w >= 0.99) inside.push(r); else if (w === 0) outside.push(r); }
    amp = inside.length === 0 ? 0 : clamp(((median(inside) - median(outside)) * inside.length) / (inside.length + 4), -0.65, 0.65);
  }
  const growthLogOf = (p) => Math.log(1 + (clamp(p.change_7d ?? 0, -60, 120) / 100) * 0.1);
  const resid = priced.map((p) => lrOf(p) - (intercept + baseOf(p) + (offsets[p.category] ?? 0) + amp * wOf(p) + growthLogOf(p)));
  const bandLo = percentile(resid, 0.08), bandHi = percentile(resid, 0.92);
  const byC = {}; priced.forEach((p, i) => { (byC[p.category] ??= []).push(resid[i]); });
  const catBand = {}, rounded = {};
  for (const [c, v] of Object.entries(byC)) { const w = v.length / (v.length + 5); catBand[c] = { lo: r4(bandLo * (1 - w) + percentile(v, 0.08) * w), hi: r4(bandHi * (1 - w) + percentile(v, 0.92) * w) }; rounded[c] = r4(offsets[c] ?? 0); }
  return { ltRef: r4(ltRef), baseMultiple: r4(Math.exp(intercept)), amp: r4(amp), offsets: rounded, bandLo: r4(bandLo), bandHi: r4(bandHi), catBand };
}
function predictRadar5(p, fit) {
  const g = 1 + (clamp(p.change_7d ?? 0, -60, 120) / 100) * 0.1;
  const value = Math.max(1, Math.round(p.tvl_usd * fit.baseMultiple * Math.exp((0.5 - 1) * (Math.log(Math.max(p.tvl_usd, 1)) - fit.ltRef)) * Math.exp(fit.offsets[p.category] ?? 0) * Math.exp(fit.amp * ageWeight(p.age_days)) * g));
  const cb = fit.catBand[p.category];
  const lo = Math.min(value, Math.max(1, Math.round(value * Math.exp(cb ? cb.lo : fit.bandLo))));
  const hi = Math.max(value, Math.round(value * Math.exp(cb ? cb.hi : fit.bandHi)));
  return { value, band: [lo, hi] };
}
function fitRadar4(priced) {
  const ltOf = (p) => Math.log(p.tvl_usd), lrOf = (p) => Math.log(p.mcap_usd / p.tvl_usd);
  const ltRef = median(priced.map(ltOf));
  const intercept = median(priced.map((p) => lrOf(p) + 0.4 * (ltOf(p) - ltRef)));
  const byCat = {};
  for (const p of priced) { (byCat[p.category] ??= []).push(lrOf(p) - (intercept - 0.4 * (ltOf(p) - ltRef))); }
  const offsets = {};
  for (const [c, v] of Object.entries(byCat)) offsets[c] = clamp(median(v) * (v.length / (v.length + 3)), -0.3, 0.3);
  const resid = priced.map((p) => lrOf(p) - (intercept - 0.4 * (ltOf(p) - ltRef) + (offsets[p.category] ?? 0)));
  const bandLo = percentile(resid, 0.09), bandHi = percentile(resid, 0.91);
  const catBand = {};
  for (const [c, v] of Object.entries(byCat)) { const centred = v.map((r) => r - (offsets[c] ?? 0)); const w = v.length / (v.length + 5); catBand[c] = { lo: bandLo * (1 - w) + percentile(centred, 0.09) * w, hi: bandHi * (1 - w) + percentile(centred, 0.91) * w }; }
  return { ltRef, intercept, offsets, bandLo, bandHi, catBand };
}
function predictRadar4(p, fit) {
  const g = 1 + (clamp(p.change_7d ?? 0, -60, 120) / 100) * 0.2;
  const mat = (Math.log((p.age_days ?? 365) + 30) / Math.log(395)) ** 0.3;
  const value = Math.max(1, p.tvl_usd * Math.exp(fit.intercept - 0.4 * (Math.log(p.tvl_usd) - fit.ltRef) + (fit.offsets[p.category] ?? 0)) * g * mat);
  const cb = fit.catBand[p.category];
  return { value, band: [value * Math.exp(cb ? cb.lo : fit.bandLo), value * Math.exp(cb ? cb.hi : fit.bandHi)] };
}
function averageRanks(values) {
  const order = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array(values.length); let at = 0;
  while (at < order.length) { let end = at; while (end + 1 < order.length && order[end + 1].v === order[at].v) end++; const m = (at + end) / 2; for (let j = at; j <= end; j++) ranks[order[j].i] = m; at = end + 1; }
  return ranks;
}
function spearman(a, b) {
  const ra = averageRanks(a), rb = averageRanks(b), n = a.length;
  const ma = mean(ra), mb = mean(rb); let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (ra[i] - ma) * (rb[i] - mb); da += (ra[i] - ma) ** 2; db += (rb[i] - mb) ** 2; }
  return da === 0 || db === 0 ? 0 : num / Math.sqrt(da * db);
}
function kendall(a, b) { let c = 0, d = 0; const n = a.length; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const s = (a[i] - a[j]) * (b[i] - b[j]); if (s > 0) c++; else if (s < 0) d++; } return (c - d) / ((n * (n - 1)) / 2); }
function summarize(preds, actual, bands) {
  return {
    n: actual.length,
    spearman: r4(spearman(preds, actual)),
    kendall: r4(kendall(preds, actual)),
    median_ape: r4(median(preds.map((v, i) => Math.abs(v - actual[i]) / actual[i]))),
    mean_log_error: r4(mean(preds.map((v, i) => Math.abs(Math.log(v / actual[i]))))),
    band_coverage: r4(bands.filter(([lo, hi], i) => lo <= actual[i] && actual[i] <= hi).length / actual.length),
    band_median_width: r4(median(bands.map(([lo, hi]) => hi / Math.max(lo, 1)))),
  };
}
function looRadar6(M) {
  const priced = R.priced, preds = [], bands = [], actual = priced.map((p) => p.mcap_usd);
  for (const p of priced) { const train = priced.filter((q) => q.slug !== p.slug); const out = predictRadar6(p, fitRadar6(train, M), M); preds.push(out.value); bands.push(out.band); }
  return summarize(preds, actual, bands);
}
function looRadar5() {
  const priced = R.priced, preds = [], bands = [], actual = priced.map((p) => p.mcap_usd);
  for (const p of priced) { const train = priced.filter((q) => q.slug !== p.slug); const out = predictRadar5(p, fitRadar5(train)); preds.push(out.value); bands.push(out.band); }
  return summarize(preds, actual, bands);
}
function looRadar4() {
  const priced = R.priced, preds = [], bands = [], actual = priced.map((p) => p.mcap_usd);
  for (const p of priced) { const train = priced.filter((q) => q.slug !== p.slug); const out = predictRadar4(p, fitRadar4(train)); preds.push(out.value); bands.push(out.band); }
  return summarize(preds, actual, bands);
}
function looRadar3() {
  const priced = R.priced, preds = [], bands = [], actual = priced.map((p) => p.mcap_usd);
  const geomean = (v) => Math.exp(mean(v.map((x) => Math.log(x))));
  const shrinkLog = (own, n, target, k) => Math.exp((n * Math.log(own) + k * Math.log(target)) / (n + k));
  for (const p of priced) {
    const others = priced.filter((q) => q.category === p.category && q.slug !== p.slug).map((q) => q.mcap_usd / q.tvl_usd);
    const glob = priced.filter((q) => q.slug !== p.slug).map((q) => q.mcap_usd / q.tvl_usd);
    const gg = geomean(glob);
    const mult = others.length === 0 ? clamp(gg, 0.05, 1.5) : clamp(shrinkLog(geomean(others), others.length, gg, 5), 0.05, 1.5);
    const g = 1 + (clamp(p.change_7d ?? 0, -60, 120) / 100) * 0.5;
    const mat = 0.6 + (clamp(p.age_days ?? 365, 0, 1095) / 1095) * 0.4;
    preds.push(p.tvl_usd * mult * g * mat);
    const lowM = others.length === 0 ? clamp(percentile(glob, 0.1), 0.01, 1.5) : clamp(shrinkLog(percentile(others, 0.1), others.length, percentile(glob, 0.1), 5), 0.01, 1.5);
    const highM = others.length === 0 ? clamp(percentile(glob, 0.9), lowM, 3) : clamp(shrinkLog(percentile(others, 0.9), others.length, percentile(glob, 0.9), 5), lowM, 3);
    bands.push([p.tvl_usd * lowM * g * mat, p.tvl_usd * highM * g * mat]);
  }
  return summarize(preds, actual, bands);
}

/* ---------- accounting ---------- */
(function renderAccounting() {
  const c = R.counts;
  const cards = [
    [c.protocols, 'protocols accounted for', `${c.ranked} + ${c.live} + ${c.set_aside} = ${c.protocols}`],
    [c.ranked, 'ranked pre-token', `${c.watchlist} watchlist · ${c.early} early · ${c.adjacent} adjacent`],
    [c.live, 'live (token trades)', `${c.live_priced} priced: the model fits these`],
    [c.set_aside, 'set aside', 'wrapped, staked, bridged, versioned, exchange products'],
    [c.ranked_watchlist_violations, 'ranked watchlist violations', 'every ranked row passes the watchlist tests'],
    [R.validation.radar6.spearman, 'radar-6 Spearman (LOO)', `radar-5 ${R.validation.radar5.spearman} · radar-4 ${R.validation.radar4.spearman}`],
  ];
  $('accounting').innerHTML = cards.map(([big, lbl, sub]) => `<div class="acct-card"><div class="big">${big}</div><div class="lbl">${lbl}</div><div class="sub">${sub}</div></div>`).join('');
})();

/* ---------- board ---------- */
const state = { q: '', tier: 'all', cat: 'all', sort: 'rank', premiumOnly: false, ethFirstOnly: false };
const cats = [...new Set(R.rows.map((r) => r.category ?? 'Other'))].sort();
$('catSel').innerHTML = '<option value="all">All categories</option>' + cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
const logMin = Math.log(Math.min(...R.rows.map((r) => r.implied_low_usd)));
const logMax = Math.log(Math.max(...R.rows.map((r) => r.implied_high_usd)));
function bandBar(r) {
  const x = (v) => ((Math.log(v) - logMin) / (logMax - logMin) * 100).toFixed(1);
  return `<div class="bandbar"><div class="track"></div><div class="span" style="left:${x(r.implied_low_usd)}%;width:${(x(r.implied_high_usd) - x(r.implied_low_usd)).toFixed(1)}%"></div><div class="point" style="left:${x(r.implied_value_usd)}%"></div></div><div class="bandrange">${money(r.implied_low_usd)} – ${money(r.implied_high_usd)}</div>`;
}
function filteredRows() {
  const q = state.q.trim().toLowerCase();
  let rows = R.rows.filter((r) => {
    if (state.tier !== 'all' && r.tier !== state.tier) return false;
    if (state.cat !== 'all' && (r.category ?? 'Other') !== state.cat) return false;
    if (state.premiumOnly && r.age_weight <= 0) return false;
    if (state.ethFirstOnly && !r.first_eth) return false;
    if (q && !(r.name.toLowerCase().includes(q) || r.slug.includes(q) || (r.category ?? '').toLowerCase().includes(q) || r.chains.join(' ').toLowerCase().includes(q))) return false;
    return true;
  });
  const by = {
    rank: (a, b) => a.rank - b.rank,
    implied: (a, b) => b.implied_value_usd - a.implied_value_usd,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    growth: (a, b) => (b.change_7d ?? -999) - (a.change_7d ?? -999),
    age: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1),
    multiple: (a, b) => b.multiple - a.multiple,
  };
  return rows.sort(by[state.sort] ?? by.rank);
}
function renderBoard() {
  const rows = filteredRows();
  $('boardNote').textContent = `${rows.length} of ${R.rows.length} ranked protocols shown. Rank 1 is the board's most valuable protocol; click a row for its detail and farm plan.`;
  $('boardBody').innerHTML = rows.map((r) => `<tr data-slug="${esc(r.slug)}">
    <td class="num">${r.rank}</td>
    <td><div class="pname">${esc(r.name)}${r.age_weight > 0 ? `<span class="prem-chip">age ×${r.age_premium_multiplier.toFixed(2)}</span>` : ''}${r.first_eth ? `<span class="eth-chip">ETH-first ×${r.first_eth_multiplier.toFixed(2)}</span>` : ''}</div><div class="pslug">${esc(r.slug)}</div></td>
    <td><span class="tier ${r.tier}">${r.tier}</span></td>
    <td>${esc(r.category ?? 'Other')}</td>
    <td class="num">${money(r.tvl_usd)}</td>
    <td class="num">${pct7(r.change_7d)}</td>
    <td class="num">${ageText(r.age_days)}</td>
    <td><div class="bandval">${money(r.implied_value_usd)}</div>${bandBar(r)}</td>
    <td class="num">${r.multiple.toFixed(3)}×</td>
  </tr>`).join('');
  for (const tr of $('boardBody').querySelectorAll('tr')) tr.addEventListener('click', () => openDetail(tr.dataset.slug));
}
$('q').addEventListener('input', (e) => { state.q = e.target.value; renderBoard(); });
$('catSel').addEventListener('change', (e) => { state.cat = e.target.value; renderBoard(); });
$('sortSel').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });
$('premiumOnly').addEventListener('change', (e) => { state.premiumOnly = e.target.checked; renderBoard(); });
$('ethFirstOnly').addEventListener('change', (e) => { state.ethFirstOnly = e.target.checked; renderBoard(); });
for (const chip of $('tierChips').querySelectorAll('.chip')) chip.addEventListener('click', () => {
  for (const c of $('tierChips').querySelectorAll('.chip')) c.classList.remove('active');
  chip.classList.add('active'); state.tier = chip.dataset.tier; renderBoard();
});
for (const th of document.querySelectorAll('th.sortable')) th.addEventListener('click', () => { state.sort = th.dataset.sort; $('sortSel').value = state.sort; renderBoard(); });

/* ---------- live + set aside ---------- */
$('liveNote').textContent = `${R.live.length} protocols record a token and trade; ${R.counts.live_priced} of them carry a market cap and a category and price the model.`;
$('liveBody').innerHTML = R.live.map((r) => `<tr><td><div class="pname">${esc(r.name)}</div><div class="pslug">${esc(r.slug)}</div></td><td>${esc(r.symbol ?? '—')}</td><td>${esc(r.category ?? 'Other')}</td><td class="num">${money(r.tvl_usd)}</td><td class="num">${money(r.mcap_usd)}</td><td class="num">${r.mcap_tvl_ratio === null ? '—' : r.mcap_tvl_ratio.toFixed(3) + '×'}</td><td class="num">${pct7(r.change_7d)}</td><td class="num">${ageText(r.age_days)}</td></tr>`).join('');
$('asideNote').textContent = `${R.set_aside.length} protocols record no token of their own but fail the watchlist tests; each row names the rule that sets it aside.`;
$('asideBody').innerHTML = R.set_aside.map((r) => `<tr><td><div class="pname">${esc(r.name)}</div><div class="pslug">${esc(r.slug)}</div></td><td>${esc(r.category ?? 'Other')}</td><td class="num">${money(r.tvl_usd)}</td><td class="num">${pct7(r.change_7d)}</td><td>${esc(r.reason)}</td></tr>`).join('');

/* ---------- detail drawer ---------- */
function shippedFit() {
  const f = R.fit;
  const offsets = {}, catBand = {}, chainOffsets = {};
  for (const [c, v] of Object.entries(f.categories)) { offsets[c] = v.offset; catBand[c] = { lo: v.band_lo, hi: v.band_hi }; }
  for (const b of f.chain_bands) chainOffsets[b.band] = b.offset;
  return { ltRef: f.lt_ref, baseMultiple: f.base_multiple, amp: f.age_amp, growthCoef: f.growth_coef, feOff: f.first_eth_offset, offsets, chainOffsets, bandLo: f.band_lo, bandHi: f.band_hi, catBand };
}
function recompute(r) {
  const p = { tvl_usd: r.tvl_usd, category: r.category, chains: r.chains, age_days: r.age_days, change_7d: r.change_7d };
  return predictRadar6(p, shippedFit(), R.model).value;
}
function openDetail(slug) {
  const r = R.rows.find((x) => x.slug === slug);
  if (!r) return;
  const f = R.fit;
  const recomputed = recompute(r);
  const agrees = Math.abs(recomputed - r.implied_value_usd) <= Math.max(2, r.implied_value_usd * 0.0005);
  const drivers = [];
  drivers.push(`Scale: TVL ${money(r.tvl_usd)} against the priced median ${money(f.tvl_ref)} gives a scale factor of ${r.scale_factor.toFixed(3)} at exponent ${R.model.alpha}.`);
  drivers.push(r.category_n > 0
    ? `Category: ${r.category ?? 'Other'} carries offset ${r.category_offset >= 0 ? '+' : ''}${r.category_offset.toFixed(3)} in log space from ${r.category_n} priced protocols, shrunk by its own variance.`
    : `Category: ${r.category ?? 'Other'} has no priced protocol in the snapshot, so its offset is 0 and the global band applies.`);
  drivers.push(r.age_weight > 0
    ? `Age: tracked ${r.age_days} days, inside the premium window at weight ${r.age_weight.toFixed(2)}, worth ×${r.age_premium_multiplier.toFixed(2)}.`
    : r.age_known
      ? `Age: tracked ${r.age_days} days, outside the 180 to 365 day premium window, so no age premium applies.`
      : 'Age: the snapshot carries no listing date, so the premium weight is 0 and the age is flagged unknown.');
  drivers.push(`Chains: listed on ${r.chains.length} chain${r.chains.length === 1 ? '' : 's'} (${r.chain_band} band, offset ${r.chain_offset >= 0 ? '+' : ''}${r.chain_offset.toFixed(3)})${r.first_eth ? `, and its first listed chain is Ethereum, which carries the fitted ×${r.first_eth_multiplier.toFixed(2)} home-chain offset` : `, first listed on ${r.chains[0] ?? 'no chain'}, so no Ethereum-first offset applies`}.`);
  drivers.push(r.growth_reported
    ? `Week move: seven-day TVL change ${r.change_7d > 0 ? '+' : ''}${r.change_7d.toFixed(2)}% enters at the fitted coefficient ${f.growth_coef}, a ×${r.growth_multiplier.toFixed(3)} adjustment: the price folds the week back toward the week-ago TVL (${money(r.smoothed_tvl_usd)} smoothed against ${money(r.tvl_usd)} recorded).`
    : 'Week move: no seven-day change is reported, so the adjustment is flat and flagged.');
  drivers.push(`Peers: one of ${r.category_ranked} ranked in its category; TVL at the ${r.tvl_percentile}th percentile of them${r.growth_percentile === null ? '' : `, growth at the ${r.growth_percentile}th`}.`);
  const fm = r.farm_meta;
  $('drawerBody').innerHTML = `
    <h2>#${r.rank} ${esc(r.name)}</h2>
    <p class="sub">${esc(r.slug)} · ${esc(r.category ?? 'Other')} · ${r.chains.map(esc).join(', ')}</p>
    <span class="tier ${r.tier}">${r.tier}</span>${r.age_weight > 0 ? `<span class="prem-chip">age premium ×${r.age_premium_multiplier.toFixed(2)}</span>` : ''}${r.first_eth ? `<span class="eth-chip">Ethereum-first ×${r.first_eth_multiplier.toFixed(2)}</span>` : ''}
    <dl class="kv">
      <dt>Implied launch value</dt><dd>${moneyFull(r.implied_value_usd)}</dd>
      <dt>Band (priced residuals)</dt><dd>${money(r.implied_low_usd)} – ${money(r.implied_high_usd)}</dd>
      <dt>TVL</dt><dd>${moneyFull(r.tvl_usd)}</dd>
      <dt>Smoothed TVL (week folded back)</dt><dd>${moneyFull(r.smoothed_tvl_usd)}</dd>
      <dt>Seven-day change</dt><dd>${r.change_7d === null ? 'not reported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(2) + '%'}</dd>
      <dt>Age in snapshot</dt><dd>${r.age_known ? r.age_days + ' days (listed ' + esc(r.listed_at) + ')' : 'unknown'}</dd>
      <dt>Token record</dt><dd>records no token</dd>
    </dl>
    <div class="section-label">Value build-up</div>
    <table class="buildup">
      <tr><td>Scale value (TVL × base multiple ${f.base_multiple.toFixed(4)} × scale factor ${r.scale_factor.toFixed(3)})</td><td>${money(r.base_value_usd)}</td></tr>
      <tr><td>Category offset (${r.category_offset >= 0 ? '+' : ''}${r.category_offset.toFixed(3)} log, n=${r.category_n})</td><td>×${Math.exp(r.category_offset).toFixed(3)}</td></tr>
      <tr><td>Age premium (weight ${r.age_weight.toFixed(2)})</td><td>×${r.age_premium_multiplier.toFixed(3)}</td></tr>
      <tr><td>Chain breadth (${esc(r.chain_band)}, ${r.chain_offset >= 0 ? '+' : ''}${r.chain_offset.toFixed(3)} log)</td><td>×${r.chain_multiplier.toFixed(3)}</td></tr>
      <tr><td>Ethereum-first home chain</td><td>×${r.first_eth_multiplier.toFixed(3)}</td></tr>
      <tr><td>Week-move adjustment (coefficient ${f.growth_coef})</td><td>×${r.growth_multiplier.toFixed(3)}</td></tr>
      <tr class="total"><td>Implied value (multiple ${r.multiple.toFixed(3)}× TVL)</td><td>${money(r.implied_value_usd)}</td></tr>
    </table>
    <p class="check-line">${agrees ? `Recomputed in this page from the shipped fit: ${money(recomputed)}. It agrees with the board.` : `Recomputed in this page: ${money(recomputed)}. The board says ${money(r.implied_value_usd)}.`}</p>
    <div class="section-label">Farm plan</div>
    <div class="farm-total">Estimated all-in outlay <strong>${moneyFull(fm.est_outlay_usd)}</strong>: ${moneyFull(fm.capital_usd)} capital, about ${moneyFull(fm.est_gas_usd)} of gas over ${fm.weeks} weeks, hold ${fm.hold_days} days. Capital stays yours unless the protocol fails; gas does not come back.</div>
    <ol class="farm-steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    <div class="section-label">Why this rank</div>
    <ul class="drivers">${drivers.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
    <p class="fineprint">Implied value prices a launch as if this record stayed as the snapshot shows it. It is the radar's own claim, not a promise that a token is issued.</p>`;
  $('drawer').classList.remove('hidden');
  $('scrim').classList.remove('hidden');
}
function closeDetail() { $('drawer').classList.add('hidden'); $('scrim').classList.add('hidden'); }
$('drawerClose').addEventListener('click', closeDetail);
$('scrim').addEventListener('click', closeDetail);

/* ---------- tabs ---------- */
function showView(view) {
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('active', t.dataset.view === view);
  for (const v of ['board', 'live', 'aside', 'model']) $('view-' + v).classList.toggle('hidden', v !== view);
  if (view === 'model') renderModel();
}
for (const t of document.querySelectorAll('.tab')) t.addEventListener('click', () => showView(t.dataset.view));

/* ---------- model view ---------- */
let modelRendered = false;
function renderModel() {
  if (modelRendered) return;
  modelRendered = true;
  const f = R.fit, M = R.model;
  $('formulaBox').textContent =
`lt        = ln(tvl);  ltRef = median lt over the priced set (${money(f.tvl_ref)})
base      = (alpha-1)*(lt - ltRef),  alpha = ${M.alpha}
intercept = median( ln(mcap/tvl) - base - offset - amp*w - chainOff - feOff - b*g ) = ${f.intercept}
offset(c) = clamp( mean winsorized resid(c) * n/(n + s2/tau2), -${M.offset_cap}, +${M.offset_cap} ), winsor ${M.winsor}
w(age)    = trapezoid: 0 below 120d, 1 at 180-365d, 0 past 540d
amp       = clamp( (median resid w=1 - median resid w=0) * n1/(n1+${M.age_k}), -${M.age_cap}, +${M.age_cap} ) = ${f.age_amp}
chainOff  = EB offset of the chain-count band (1, 2, 3-5, 6-15, 16+), cap ${M.chain_cap}
feOff     = Ethereum-first offset, shrunk n/(n+${M.first_eth_k}), cap ${M.first_eth_cap} = ${f.first_eth_offset}
b         = fitted growth coefficient (winsorized LS, shrunk ${M.growth_shrink}, cap ${M.growth_clamp}) = ${f.growth_coef}
g         = clamp(change_7d, ${M.growth_floor}, ${M.growth_cap})/100
implied   = round( tvl * exp(intercept + base + offset + amp*w + chainOff + feOff + b*g) )
band      = implied * exp( residual p${Math.round(M.band_lo_q * 100)}..p${Math.round(M.band_hi_q * 100)}, category-blended by n/(n+${M.band_k}) )`;
  $('fitFacts').innerHTML = `<table class="fact-table">
    <tr><td>Priced protocols fitted</td><td>${f.priced_n}</td></tr>
    <tr><td>Reference TVL (priced median)</td><td>${money(f.tvl_ref)}</td></tr>
    <tr><td>Base multiple at reference TVL</td><td>${f.base_multiple.toFixed(4)}×</td></tr>
    <tr><td>Slope evidence: least squares</td><td>${f.slope_evidence.ols_slope} (exponent ${(1 + f.slope_evidence.ols_slope).toFixed(4)})</td></tr>
    <tr><td>Slope evidence: grouped median</td><td>${f.slope_evidence.grouped_median_slope} (exponent ${(1 + f.slope_evidence.grouped_median_slope).toFixed(4)})</td></tr>
    <tr><td>Between-category variance τ²</td><td>${f.tau2}</td></tr>
    <tr><td>Age premium height</td><td>${f.age_amp} log (×${Math.exp(f.age_amp).toFixed(2)}), from ${f.age_window_n} priced protocols in the window</td></tr>
    <tr><td>Growth coefficient (fitted)</td><td>${f.growth_coef}: a -10% week lifts value ×${Math.exp(f.growth_coef * -0.1).toFixed(3)}, a +10% week cuts it to ×${Math.exp(f.growth_coef * 0.1).toFixed(3)}</td></tr>
    <tr><td>Snapshot week, priced set</td><td>median change ${f.growth_evidence.median_change_7d}%, ${(f.growth_evidence.share_falling * 100).toFixed(0)}% falling</td></tr>
    <tr><td>Ethereum-first offset</td><td>${f.first_eth_offset} log (×${Math.exp(f.first_eth_offset).toFixed(2)}), from ${f.first_eth_n} priced protocols</td></tr>
    <tr><td>Global band (log residuals)</td><td>${f.band_lo} … ${f.band_hi}</td></tr>
  </table>`;
  const v6 = looRadar6(M), v5 = looRadar5(), v4 = looRadar4(), v3 = looRadar3();
  const rows = [
    ['Spearman rank correlation', 'spearman', true],
    ['Kendall tau', 'kendall', true],
    ['Median absolute % error', 'median_ape', false],
    ['Mean |log error|', 'mean_log_error', false],
    ['Band coverage', 'band_coverage', true],
    ['Band median width', 'band_median_width', false],
  ];
  $('backtestBox').innerHTML = `<table class="bt-table"><tr><th>Metric (n=${v6.n})</th><th>radar-6</th><th>radar-5</th><th>radar-4</th><th>radar-3</th></tr>` +
    rows.map(([label, key, higher]) => {
      const vals = [v6[key], v5[key], v4[key], v3[key]];
      const best = higher ? Math.max(...vals) : Math.min(...vals);
      return `<tr><td>${label}</td>${vals.map((v) => `<td class="${v === best ? 'best' : ''}">${key === 'band_median_width' ? v.toFixed(2) + '×' : v.toFixed(4)}</td>`).join('')}</tr>`;
    }).join('') + '</table>';
  const b6 = R.validation.radar6, b5 = R.validation.radar5, b4 = R.validation.radar4, b3 = R.validation.radar3;
  const match = Math.abs(v6.spearman - b6.spearman) < 0.0002 && Math.abs(v5.spearman - b5.spearman) < 0.0002 && Math.abs(v4.spearman - b4.spearman) < 0.0002 && Math.abs(v3.spearman - b3.spearman) < 0.0002;
  $('backtestCheck').textContent = match
    ? `Page recomputation agrees with the board: radar-6 ${v6.spearman}, radar-5 ${v5.spearman}, radar-4 ${v4.spearman}, radar-3 ${v3.spearman}.`
    : `Page recomputation: radar-6 ${v6.spearman}, radar-5 ${v5.spearman}, radar-4 ${v4.spearman}, radar-3 ${v3.spearman}; board: ${b6.spearman}, ${b5.spearman}, ${b4.spearman}, ${b3.spearman}.`;
  renderScatter();
  renderOffsets();
  renderChains();
  renderGrowth();
  renderAgeCurve();
  renderSandbox();
}
function renderScatter() {
  const W = 920, H = 380, pad = 46;
  const xs = [...R.rows.map((r) => r.tvl_usd), ...R.priced.map((p) => p.tvl_usd)];
  const ys = [...R.rows.map((r) => r.implied_value_usd), ...R.priced.map((p) => p.mcap_usd)];
  const x0 = Math.log(Math.min(...xs)), x1 = Math.log(Math.max(...xs)), y0 = Math.log(Math.min(...ys)), y1 = Math.log(Math.max(...ys));
  const X = (v) => pad + ((Math.log(v) - x0) / (x1 - x0)) * (W - pad - 12);
  const Y = (v) => H - pad - ((Math.log(v) - y0) / (y1 - y0)) * (H - pad - 12);
  const tierColor = { watchlist: '#f5b84c', early: '#2dd4bf', adjacent: '#fb7185' };
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Scatter of TVL against value">`;
  for (const gx of [1e7, 1e8, 1e9, 1e10]) s += `<line x1="${X(gx)}" y1="10" x2="${X(gx)}" y2="${H - pad}" stroke="#24304d"/><text x="${X(gx) - 14}" y="${H - pad + 18}">${money(gx)}</text>`;
  for (const gy of [1e6, 1e7, 1e8, 1e9, 1e10]) s += `<line x1="${pad}" y1="${Y(gy)}" x2="${W - 12}" y2="${Y(gy)}" stroke="#24304d"/><text x="4" y="${Y(gy) + 4}">${money(gy)}</text>`;
  s += `<line x1="${X(1e7)}" y1="${Y(1e7)}" x2="${X(1e10)}" y2="${Y(1e10)}" stroke="#6b7a99" stroke-dasharray="4 4"/>`;
  for (const p of R.priced) s += `<circle cx="${X(p.tvl_usd)}" cy="${Y(p.mcap_usd)}" r="3.2" fill="none" stroke="#9aa7c2" stroke-width="1.2"/>`;
  for (const r of R.rows) {
    s += `<circle cx="${X(r.tvl_usd)}" cy="${Y(r.implied_value_usd)}" r="3.4" fill="${tierColor[r.tier]}" fill-opacity="0.85"/>`;
    if (r.age_weight >= 0.99) s += `<circle cx="${X(r.tvl_usd)}" cy="${Y(r.implied_value_usd)}" r="6.5" fill="none" stroke="#f5b84c" stroke-width="1.4"/>`;
  }
  s += `<text x="${pad}" y="${H - 6}">TVL (log)</text><text x="4" y="16">value (log)</text></svg>`;
  $('scatterBox').innerHTML = s;
}
function offsetRows(entries, cap) {
  return entries.map(([label, v, n]) => {
    const pct = Math.abs(v) / cap * 50;
    const bar = v >= 0
      ? `<div class="offset-bar" style="left:50%;width:${pct}%;background:var(--teal)"></div>`
      : `<div class="offset-bar" style="right:50%;width:${pct}%;background:var(--coral)"></div>`;
    return `<div class="offset-row"><span>${esc(label)}</span><div class="offset-track"><div class="offset-zero"></div>${bar}</div><span>${v >= 0 ? '+' : ''}${v.toFixed(3)} · n=${n}</span></div>`;
  }).join('');
}
function renderOffsets() {
  const entries = Object.entries(R.fit.categories).sort((a, b) => b[1].offset - a[1].offset).map(([c, v]) => [c, v.offset, v.n]);
  $('offsetBox').innerHTML = offsetRows(entries, R.model.offset_cap);
}
function renderChains() {
  const entries = R.fit.chain_bands.map((b) => [b.band, b.offset, b.n]);
  entries.push(['Ethereum-first', R.fit.first_eth_offset, R.fit.first_eth_n]);
  $('chainBox').innerHTML = offsetRows(entries, Math.max(R.model.chain_cap, R.model.first_eth_cap)) +
    `<p class="panel-note">Chain-band offsets are empirical-Bayes like the category offsets. The Ethereum-first offset is the shrunk median residual gap between priced protocols whose first listed chain is Ethereum and the rest.</p>`;
}
function renderGrowth() {
  const W = 460, H = 210, pad = 38;
  const b = R.fit.growth_coef;
  const gs = [-60, -40, -20, -10, 0, 10, 20, 40, 80, 120];
  const X = (g) => pad + ((g + 60) / 180) * (W - pad - 12);
  const mults = gs.map((g) => Math.exp(b * g / 100));
  const lo = Math.min(...mults, 1), hi = Math.max(...mults, 1);
  const Y = (m) => H - pad - ((m - lo) / (hi - lo)) * (H - pad - 26);
  const pts = gs.map((g, i) => `${X(g).toFixed(1)},${Y(mults[i]).toFixed(1)}`).join(' ');
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Week-move adjustment multiplier by seven-day TVL change">`;
  s += `<line x1="${pad}" y1="${Y(1)}" x2="${W - 12}" y2="${Y(1)}" stroke="#6b7a99" stroke-dasharray="4 4"/>`;
  s += `<polyline points="${pts}" fill="none" stroke="#2dd4bf" stroke-width="2.4"/>`;
  for (const g of [-60, -20, 0, 40, 120]) s += `<text x="${X(g) - 10}" y="${H - pad + 17}">${g}%</text>`;
  s += `<text x="2" y="${Y(hi) + 4}">×${hi.toFixed(2)}</text><text x="2" y="${Y(lo) + 4}">×${lo.toFixed(2)}</text>`;
  s += `<text x="${pad}" y="${H - 4}">seven-day TVL change, fitted coefficient ${b}</text></svg>`;
  $('growthBox').innerHTML = s;
}
function renderAgeCurve() {
  const W = 460, H = 210, pad = 34;
  const ages = [0, 30, 60, 90, 120, 150, 180, 240, 300, 365, 450, 540, 730, 1095, 1460];
  const X = (a) => pad + (Math.log(a + 30) - Math.log(30)) / (Math.log(1490) - Math.log(30)) * (W - pad - 10);
  const Y = (w) => H - pad - w * (H - pad - 26);
  const pts = ages.map((a) => `${X(a).toFixed(1)},${Y(ageWeight(a)).toFixed(1)}`).join(' ');
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Age premium weight by protocol age">`;
  s += `<rect x="${X(180)}" y="10" width="${(X(365) - X(180)).toFixed(1)}" height="${H - pad - 10}" fill="rgba(245,184,76,.10)"/>`;
  s += `<polyline points="${pts}" fill="none" stroke="#f5b84c" stroke-width="2.4"/>`;
  for (const a of [120, 180, 365, 540, 1095]) s += `<text x="${X(a) - 12}" y="${H - pad + 17}">${a}d</text>`;
  s += `<text x="${X(240) - 30}" y="22">premium window</text>`;
  s += `<text x="4" y="${Y(1) + 4}">w=1</text><text x="4" y="${Y(0) + 4}">w=0</text>`;
  s += `<text x="${pad}" y="${H - 4}">protocol age (log scale), height ×${Math.exp(R.fit.age_amp).toFixed(2)} at full weight</text></svg>`;
  $('ageBox').innerHTML = s;
}
function renderSandbox() {
  const M0 = R.model;
  $('sandboxBox').innerHTML = `
    <div class="sandbox-controls">
      <label class="slider-ctl">Scale exponent α <output id="sbAlphaOut">${M0.alpha}</output><input id="sbAlpha" type="range" min="0.3" max="0.8" step="0.01" value="${M0.alpha}"></label>
      <label class="slider-ctl">Offset cap <output id="sbCapOut">${M0.offset_cap}</output><input id="sbCap" type="range" min="0.05" max="0.4" step="0.01" value="${M0.offset_cap}"></label>
      <label class="slider-ctl">Growth coefficient cap <output id="sbGwOut">${M0.growth_clamp}</output><input id="sbGw" type="range" min="0" max="1" step="0.01" value="${M0.growth_clamp}"></label>
      <label class="slider-ctl">Age premium cap <output id="sbAgeOut">${M0.age_cap}</output><input id="sbAge" type="range" min="0" max="0.9" step="0.01" value="${M0.age_cap}"></label>
    </div>
    <p class="sandbox-result" id="sbResult"></p>
    <div id="sbTable"></div>`;
  const run = () => {
    const M = { ...M0, alpha: parseFloat($('sbAlpha').value), offset_cap: parseFloat($('sbCap').value), growth_clamp: parseFloat($('sbGw').value), age_cap: parseFloat($('sbAge').value) };
    $('sbAlphaOut').textContent = M.alpha.toFixed(2);
    $('sbCapOut').textContent = M.offset_cap.toFixed(2);
    $('sbGwOut').textContent = M.growth_clamp.toFixed(2);
    $('sbAgeOut').textContent = M.age_cap.toFixed(2);
    const v = looRadar6(M);
    const base = R.validation.radar6.spearman;
    $('sbResult').innerHTML = `Sandbox leave-one-out Spearman <strong>${v.spearman.toFixed(4)}</strong> against the board model's ${base.toFixed(4)} (${v.spearman >= base ? '+' : ''}${(v.spearman - base).toFixed(4)}). Kendall ${v.kendall.toFixed(4)}, median APE ${v.median_ape.toFixed(4)}.`;
    const fit = fitRadar6(R.priced, M);
    const scored = R.rows.map((r) => {
      const p = { tvl_usd: r.tvl_usd, category: r.category, chains: r.chains, age_days: r.age_days, change_7d: r.change_7d };
      const out = predictRadar6(p, fit, M);
      return { r, value: out.value };
    }).sort((a, b) => b.value - a.value || (a.r.slug < b.r.slug ? -1 : 1));
    $('sbTable').innerHTML = '<table class="bt-table"><tr><th>Sandbox rank</th><th>Protocol</th><th>Board rank</th><th>Move</th><th>Sandbox value</th></tr>' +
      scored.slice(0, 15).map((s, i) => {
        const move = s.r.rank - (i + 1);
        const cls = move > 0 ? 'up' : move < 0 ? 'down' : 'same';
        const txt = move === 0 ? '—' : move > 0 ? `▲ ${move}` : `▼ ${-move}`;
        return `<tr><td>${i + 1}</td><td style="text-align:left">${esc(s.r.name)}</td><td>${s.r.rank}</td><td class="rank-move ${cls}">${txt}</td><td>${money(s.value)}</td></tr>`;
      }).join('') + '</table>';
  };
  for (const id of ['sbAlpha', 'sbCap', 'sbGw', 'sbAge']) $(id).addEventListener('input', run);
  run();
}

/* ---------- init + hash routing (screenshots use #detail=, #tier=, #cat=, #view=) ---------- */
renderBoard();
(function route() {
  const h = location.hash.replace(/^#/, '');
  if (!h) return;
  const params = new URLSearchParams(h);
  const view = params.get('view');
  if (view) showView(view);
  const tier = params.get('tier');
  if (tier) {
    state.tier = tier;
    for (const c of $('tierChips').querySelectorAll('.chip')) c.classList.toggle('active', c.dataset.tier === tier);
  }
  const cat = params.get('cat');
  if (cat) { state.cat = cat; $('catSel').value = cat; }
  const q = params.get('q');
  if (q) { state.q = q; $('q').value = q; }
  if (params.get('premium') === '1') { state.premiumOnly = true; $('premiumOnly').checked = true; }
  if (params.get('eth') === '1') { state.ethFirstOnly = true; $('ethFirstOnly').checked = true; }
  if (tier || cat || q || params.get('premium') || params.get('eth')) renderBoard();
  const detail = params.get('detail');
  if (detail) openDetail(detail);
})();
