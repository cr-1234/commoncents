#!/usr/bin/env node
// CommonCents script-first price checker (built 2026-11-22, owner-approved).
//
// Deterministic replacement for the old agent-run price check. A plain
// script does the ENTIRE check — git pull, Bright Data scrape, all policy
// rules from the old cron body, file rewrites, commit/push to preview,
// landing on live main, byte-for-byte served verification, BD usage
// tally, daily-log line — with no AI in the loop. It writes:
//   ~/workspace/goals/commoncents-deals-site/hidden_files/price-check-result.json
//   ~/workspace/goals/commoncents-deals-site/hidden_files/price-check-report.txt
// The cron agent's only job is now: run this script once, read the
// result, stay silent when nothing changed, otherwise relay the report.
//
// Usage: node scripts/check-prices.mjs [--dry-run] [--ignore-gate]
//   --dry-run: full check + decisions on in-memory copies; does NOT
//   modify feed-data.js / shelved-deals.json on disk, does NOT commit,
//   push, publish, or write the daily memory log. (Bright Data records
//   are really pulled and ARE counted in the usage tally — they cost
//   the same whether the run is dry or not.)
//   --ignore-gate: skip the overnight gate (manual test runs only).
//
// Multi-provider (owner-approved 2026-11-29, after the 12-product
// side-by-side test in ~/workspace/scraper-test): coupon-based deals
// are checked by Bright Data ONLY (it is the only provider that
// catches page coupons reliably — Nimble 2/4, Decodo 1/4, Apify 0/4).
// Regular deals are spread across Decodo, Apify, Nimble and
// Scrape.do (owner: "integrate all", 2026-11-29 — Scrape.do and
// SerpApi tested the same night, ZenRows re-added at the owner's word
// despite its weak test), each with a monthly cap tracked in
// provider-usage.json. Deals the rotation misses fall to a reserve
// tier — SerpApi (250/mo, best coupon data of the challengers) then
// ZenRows (only ~200 checks/mo at 25 credits each) — and finally to
// Bright Data. A challenger record never shelves a deal on
// availability alone, and never decides a deal with no price at all
// (2026-11-29 dry runs: an empty record would have shelved a deal
// Bright Data shows in stock at its posted price, and one provider
// called a vacuum unavailable at its exact posted price while three
// others and Bright Data showed it in stock) — such deals get a
// Bright Data confirmation first, and Bright Data's word decides.
//
// Exit codes: 0 = check completed (changed or not). 1 = failure —
// the failure is described in the result file's `failure` field.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const DRY = process.argv.includes('--dry-run');
const IGNORE_GATE = process.argv.includes('--ignore-gate');

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME = os.homedir();
const HIDDEN = path.join(HOME, 'workspace/goals/commoncents-deals-site/hidden_files');
const RESULT_FILE = path.join(HIDDEN, 'price-check-result.json');
const REPORT_FILE = path.join(HIDDEN, 'price-check-report.txt');
const TALLY_FILE = path.join(HIDDEN, 'bd-usage-cc2.json');
const LOCK_FILE = path.join(HIDDEN, 'price-check.lock');
const FEED_FILE = path.join(REPO, 'feed-data.js');
const SHELVED_FILE = path.join(REPO, 'shelved-deals.json');
const HELPER_CC2 = path.join(HOME, 'workspace/custom-connectors/custom.brightdata-cc2/bin/bd_amazon.py');
const HELPER_ORIG = path.join(HOME, 'workspace/custom-connectors/custom.brightdata/bin/bd_amazon.py');
const HELPER_DECODO = path.join(HOME, 'workspace/custom-connectors/custom.decodo/bin/decodo_amazon.py');
const HELPER_APIFY = path.join(HOME, 'workspace/custom-connectors/custom.apify/bin/apify_amazon.py');
const HELPER_NIMBLE = path.join(HOME, 'workspace/custom-connectors/custom.nimble/bin/nimble_amazon.py');
const HELPER_SCRAPEDO = path.join(HOME, 'workspace/custom-connectors/custom.scrape-do/bin/scrapedo_amazon.py');
const HELPER_SERPAPI = path.join(HOME, 'workspace/custom-connectors/custom.serpapi/bin/serpapi_amazon.py');
const HELPER_ZENROWS = path.join(HOME, 'workspace/custom-connectors/custom.zenrows/bin/zenrows_amazon.py');
const PROVIDER_TALLY_FILE = path.join(HIDDEN, 'provider-usage.json');
// Stretch mode (owner pick 2026-11-29): until STRETCH_UNTIL, coupon
// deals are Bright-Data-checked only every OTHER run, to stretch the
// one Bright Data pool (5,000/mo) to the Dec 1 refill.
const STRETCH_STATE_FILE = path.join(HIDDEN, 'coupon-stretch.json');
const STRETCH_UNTIL = '2026-12-01';
// Monthly caps for the free plans, set under the tested real volumes
// (Decodo ~3,750, Nimble ~2,500 checks/mo) so a provider stops being
// assigned new deals before its plan actually runs dry. Apify ~900
// (repriced Dec 2026: $4.99/1,000 results + $0.003/Actor Start against
// the $5/mo free credit — owner approved the 2,800 -> 900 cut 2026-12-03).
const PROVIDER_CAPS = { decodo: 3500, apify: 900, nimble: 2300, scrapedo: 900, serpapi: 200, zenrows: 180 };
const PROVIDER_NAMES = { decodo: 'Decodo', apify: 'Apify', nimble: 'Nimble', scrapedo: 'Scrape.do', serpapi: 'SerpApi', zenrows: 'ZenRows' };
// Round-robin tier for regular deals, then the reserve tier in order.
const ROTATION = ['decodo', 'apify', 'nimble', 'scrapedo'];
const RESERVE = ['serpapi', 'zenrows'];
const EXEMPT_ID = 1099;
// Owner decision 2026-11-29: ONE Bright Data account only (cc2,
// commoncents.help@gmail.com, 5,000/mo). The original account is
// NOT used and there is no account-to-account fallback.
const API = 'https://us-central1-commoncents-f8f77.cloudfunctions.net';
const PREVIEW_FEED = 'https://cr-1234.github.io/commoncents-preview/feed-data.js';
const PREVIEW_SHELVED = 'https://cr-1234.github.io/commoncents-preview/shelved-deals.json';
// Live site: the https certificate has issued (found 2026-11-22 — http
// now 301-redirects to https, and https serves the file correctly), so
// verify over https directly. fetch() follows redirects either way.
const LIVE_FEED = 'https://commoncentsdeals.com/feed-data.js';
const LIVE_SHELVED = 'https://commoncentsdeals.com/shelved-deals.json';
const COUNTING_START = new Date('2026-11-12T21:00:00-05:00').getTime();

// ---------- time helpers (America/New_York) ----------
const etFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
});
function etParts(d = new Date()) {
  const p = {};
  for (const part of etFmt.formatToParts(d)) p[part.type] = part.value;
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    month: `${p.year}-${p.month}`,
    hour: parseInt(p.hour, 10) % 24,
    hhmm: `${p.hour}:${p.minute}`,
  };
}

// ---------- small utilities ----------
const round2 = (n) => Math.round(n * 100) / 100;
const cents = (n) => Math.round(n * 100);
function fmtPrice(n) {
  if (n == null) return 'null';
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(2);
}
// A price's comma spelling ("1,199.99" / "1,299") — the one titles
// use for $1,000+ prices. replacePriceToken previously only tried
// the plain spellings, so it could never match "$1,199.99" in a
// title: the 2026-12-09 04:24 run raised the MacBook 1225 to $1,299
// while its title kept saying $1,199.99. The replacement also
// keeps the comma style so the new figure reads like the old one.
function commaPrice(n) {
  return Number.isInteger(n)
    ? n.toLocaleString('en-US')
    : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function replacePriceToken(text, oldN, newN) {
  if (!text || oldN == null || newN == null || cents(oldN) === cents(newN)) return text;
  const variants = [...new Set([fmtPrice(oldN), oldN.toFixed(2), String(oldN), commaPrice(oldN)])]
    .sort((a, b) => b.length - a.length);
  let out = text;
  for (const v of variants) {
    const esc = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp('\\$' + esc + '(?![0-9.])', 'g'), '$' + commaPrice(newN));
  }
  return out;
}
async function sh(cmd, args, opts = {}) {
  const { stdout } = await run(cmd, args, { maxBuffer: 64 * 1024 * 1024, timeout: opts.timeout || 600000, cwd: opts.cwd || REPO });
  return stdout;
}
// Network git ops in a cron-worker sandbox have no credential helper
// configured — plain `git push` dies with "could not read Username
// for 'https://github.com'" (this exact failure stranded the 2026-11-26
// 04:24 check's publish; the same fix was applied to the Gifting
// Butler checks 2026-11-25). The sandbox sanitizes the repo's own
// .git/config, so the fix cannot live in config — pass the signed-in
// gh helper on the command line for every network git call instead.
const GIT_AUTH = ['-c', 'credential.helper=!gh auth git-credential'];
async function gitNet(args, opts = {}) {
  return sh('git', [...GIT_AUTH, ...args], opts);
}
async function fetchJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.json();
}
async function fetchText(url) {
  const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'cb=' + Date.now(), { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.text();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- title-mismatch heuristic ----------
const STOP = new Set(('amazon shipped shipping from for with and the a an of to in on by pack set free deal price just only get this that your you new off save now via coupon code sold returns prime day pack count ounce ounces oz lb lbs inch inches pack of').split(' '));
function tokens(t) {
  return new Set((t || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w)));
}
// A scraper sometimes returns page-button text instead of the product
// title (2027-01-02: "open price modal" on four good deals, which the
// zero-overlap rule then shelved as wrong-product). A title made only
// of generic UI words carries no product information — it is
// unreadable, not a mismatch: never shelve on it, flag for eyeball.
const UI_WORDS = new Set(('in at on to for with your the a an and or open close price modal button click tap see view details detail buy now add cart checkout coupon apply save more options option select choose quantity delivery shipping returns prime amazon deal deals off discount percent subscribe stock available unavailable currently page product products item items learn read show hide expand collapse menu search sign account orders list share wishlist gift registry sell shop store home back next previous continue proceed confirm cancel done ok yes no loading please wait error captcha robot verify verification check human access denied blocked unavailable temporarily').split(' '));
function isGenericUiTitle(t) {
  const words = (t || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  if (words.includes('modal')) return true;
  return words.every((w) => UI_WORDS.has(w) || /^\d+$/.test(w));
}
function titleOverlap(dealTitle, recTitle) {
  if (isGenericUiTitle(recTitle)) return null; // unreadable, cannot judge
  const rt = tokens(recTitle);
  if (rt.size === 0) return null; // cannot judge
  const dt = tokens(dealTitle);
  let shared = 0;
  for (const w of rt) if (dt.has(w)) shared++;
  // Core = the product-name part of the deal title, before the
  // "For $X From Amazon" tail. Amazon's own titles are verbose, so the
  // full-title ratio flags good deals constantly (6 false flags in the
  // first dry run, all the same product on eyeball). The core ratio is
  // the sharper signal: a link that leads to a different product scores
  // near zero on both measures.
  const corePart = (dealTitle || '').split(/ For (Just )?\$| Shipped From/i)[0];
  const ct = tokens(corePart);
  let coreShared = 0;
  for (const w of ct) if (rt.has(w)) coreShared++;
  return {
    ratio: shared / rt.size, shared, recTokens: rt.size,
    coreRatio: ct.size ? coreShared / ct.size : null, coreTokens: ct.size,
  };
}

// ---------- title-price guard ----------
// Owner rule, 2026-12-09, after the Hisense 1091 title sat wrong
// for two days: this checker verifies the price FIELD against
// Amazon, so a stale price written inside the title text
// ("...For $1,297.99 From Amazon") is invisible to it. Every $
// figure in a deal title is meant to be the deal price — flag any
// that is not. The scan is local and free, so it runs on every
// run, overnight-gated ones included. Report-only here: the run's
// report carries it and the title is corrected the same run (the
// cron job body holds that fix step).
function titlePriceMismatches(deals) {
  const out = [];
  for (const d of deals) {
    const amounts = [...String(d.title || '').matchAll(/\$\s?([0-9][0-9,]*\.?[0-9]*)/g)]
      .map((m) => parseFloat(m[1].replace(/,/g, '')));
    const bad = amounts.filter((p) => Math.abs(p - Number(d.price)) > 0.005);
    if (bad.length) out.push({ id: d.id, title: d.title, price: d.price, titlePrices: bad });
  }
  return out;
}

// ---------- homepage deal snapshot (SEO, owner go 2026-12-09) ----------
// index.html on main carries a static list of every live deal +
// freebie between DEAL-SNAPSHOT markers, so crawlers and no-JS
// visitors see real deal text (the app removes it on first render).
// Refreshed here, in the main-landing worktree, from the final live
// data — so it can never drift from the feed it mirrors. If the
// markers are ever missing from index.html this quietly no-ops.
function escHtmlS(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function buildSnapshotBlock(dealsArr, freebiesArr) {
  const deals = (dealsArr || []).slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const today = new Date().toISOString().slice(0, 10);
  const freebies = (freebiesArr || []).filter((f) => !f.expires || f.expires >= today)
    .slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const L = [];
  L.push('<!-- DEAL-SNAPSHOT:START -->');
  L.push('<section id="dealSnapshot" aria-label="Today\'s deals at a glance" style="max-width:1100px;margin:0 auto;padding:0 20px 2.5rem;">');
  L.push('<h2 style="font-size:1.3rem;margin:0 0 0.75rem;">Today\'s deals</h2>');
  L.push('<p style="color:var(--text-secondary);line-height:1.6;margin:0 0 1rem;">Every deal on CommonCents right now — hand-checked prices, updated through the day. Tap any deal for pictures, details, and the store link.</p>');
  L.push('<ul style="line-height:1.9;margin:0;padding-left:1.2rem;">');
  for (const d of deals) {
    if (!d.title || !d.url) continue;
    let line = '<li><a href="' + escHtmlS(d.url) + '">' + escHtmlS(d.title) + '</a> — $' + commaPrice(Number(d.price));
    if (d.originalPrice && Number(d.originalPrice) > Number(d.price)) {
      line += ' (was $' + commaPrice(Number(d.originalPrice)) + (d.discount ? ', ' + d.discount + '% off' : '') + ')';
    }
    L.push(line + '</li>');
  }
  L.push('</ul>');
  if (freebies.length) {
    L.push('<h2 style="font-size:1.3rem;margin:1.75rem 0 0.75rem;">Free stuff</h2>');
    L.push('<ul style="line-height:1.9;margin:0;padding-left:1.2rem;">');
    for (const f of freebies) {
      if (!f.title || !f.url) continue;
      L.push('<li><a href="' + escHtmlS(f.url) + '">' + escHtmlS(f.title) + '</a> — Free</li>');
    }
    L.push('</ul>');
  }
  L.push('</section>');
  L.push('<!-- DEAL-SNAPSHOT:END -->');
  return L.join('\n');
}
function loadDealsFromText(text) {
  const deals = [];
  const stub = { push: (...a) => deals.push(...a) };
  eval(text.replace('deals.push', 'stub.push'));
  return deals;
}
function loadFreebiesFromText(text) {
  let freebies = [];
  eval(text.replace('const freebies =', 'freebies ='));
  return freebies;
}
// Regenerate the snapshot inside a main worktree. Returns true when
// index.html changed (caller commits it before pushing).
function regenSnapshotInWorktree(wtDir) {
  const idxPath = path.join(wtDir, 'index.html');
  if (!fs.existsSync(idxPath)) return false;
  let html = fs.readFileSync(idxPath, 'utf8');
  const START = '<!-- DEAL-SNAPSHOT:START -->', END = '<!-- DEAL-SNAPSHOT:END -->';
  const i = html.indexOf(START), j = html.indexOf(END);
  if (i < 0 || j < 0 || j < i) return false;
  const deals = loadDealsFromText(fs.readFileSync(path.join(wtDir, 'feed-data.js'), 'utf8'));
  let freebies = [];
  try { freebies = loadFreebiesFromText(fs.readFileSync(path.join(wtDir, 'freebies-data.js'), 'utf8')); } catch {}
  const block = buildSnapshotBlock(deals, freebies);
  const next = html.slice(0, i) + block + html.slice(j + END.length);
  if (next === html) return false;
  fs.writeFileSync(idxPath, next);
  return true;
}

// ---------- result / report plumbing ----------
const result = {
  ok: false, dryRun: DRY, gated: false, changed: false,
  runAtET: null, checkedCount: 0, liveCountBefore: 0, liveCountAfter: 0,
  changedDeals: [], shelved: [], rotated: [], noInterest: [], purged: [], dropped: [], synced: [],
  needsReview: [], titleMismatches: [], notes: [],
  bdCc2UsedThisRun: 0, bdOrigUsedThisRun: 0, tallyUsed: null, tallyWarning: false,
  decodoUsedThisRun: 0, apifyUsedThisRun: 0, nimbleUsedThisRun: 0,
  scrapedoUsedThisRun: 0, serpapiUsedThisRun: 0, zenrowsUsedThisRun: 0,
  providerTally: null,
  bothHelpersFailed: false, previewVerified: false, liveVerified: false,
  failure: null,
};
function writeOutputs() {
  fs.mkdirSync(HIDDEN, { recursive: true });
  fs.writeFileSync(RESULT_FILE, JSON.stringify(result, null, 2) + '\n');
  const L = [];
  L.push(`CommonCents price check ${result.runAtET || ''}${DRY ? ' (DRY RUN — nothing published)' : ''}`);
  if (result.gated) L.push('Overnight gate: no check ran on this run.');
  if (result.failure) L.push(`FAILED: ${result.failure}`);
  if (!result.gated && !result.failure) {
    L.push(`Checked ${result.checkedCount} deals (${result.liveCountBefore} live incl. exempt 1099, ${result.liveCountAfter} live after).`);
    if (result.decodoUsedThisRun || result.apifyUsedThisRun || result.nimbleUsedThisRun || result.scrapedoUsedThisRun || result.serpapiUsedThisRun || result.zenrowsUsedThisRun) {
      L.push(`Checked via: Bright Data ${result.bdCc2UsedThisRun + result.bdOrigUsedThisRun}, Decodo ${result.decodoUsedThisRun}, Apify ${result.apifyUsedThisRun}, Nimble ${result.nimbleUsedThisRun}, Scrape.do ${result.scrapedoUsedThisRun}, SerpApi ${result.serpapiUsedThisRun}, ZenRows ${result.zenrowsUsedThisRun}.`);
    }
    for (const c of result.changedDeals) {
      let s = `Price change: deal ${c.id} (${c.title}) $${fmtPrice(c.from)} -> $${fmtPrice(c.to)}`;
      if (c.wasFrom != null && c.wasTo != null && cents(c.wasFrom) !== cents(c.wasTo)) s += `; was-price $${fmtPrice(c.wasFrom)} -> $${fmtPrice(c.wasTo)}`;
      if (c.discountTo != null) s += `; now ${c.discountTo}% off`;
      L.push(s + '.');
    }
    for (const s of result.shelved) L.push(`Shelved: deal ${s.id} (${s.title}) — ${s.reason}${s.lastSeenPrice != null ? ` (last seen $${fmtPrice(s.lastSeenPrice)})` : ''}.`);
    for (const p of result.purged) L.push(`Removed for good (owner purge): deal ${p.id} (${p.title}).`);
    for (const p of result.dropped) L.push(`Removed from the shelf (owner delete — can come back if it resurfaces): deal ${p.id} (${p.title}).`);
    for (const s of result.synced) L.push(`Landed on the live site: deal ${s.id} (${s.title}) — it was posted earlier and had been waiting on the preview only.`);
    for (const n of result.needsReview) L.push(`NEEDS EYES: deal ${n.id} (${n.title}) — Amazon's page title looks different: "${n.recordTitle}" (word overlap ${n.overlap}). ${n.action}`);
    if (!result.changedDeals.length && !result.shelved.length && !result.purged.length && !result.dropped.length && !result.synced.length) L.push('No price changes, no shelvings, no purges.');
    if (result.previewVerified) L.push('Verified on the preview site.');
    if (result.liveVerified) L.push('Verified on the live site (commoncentsdeals.com).');
    if (result.changed && !result.liveVerified && !DRY) L.push('WARNING: the change did NOT reach the live site — it is on the preview only.');
  }
  for (const t of result.titleMismatches) L.push(`TITLE PRICE WRONG: deal ${t.id} (${t.title}) — the title says $${fmtPrice(t.titlePrices[0])} but the deal price is $${fmtPrice(t.price)}. The title text needs correcting to match.`);
  if (result.tallyWarning) L.push(`Heads-up: the new Bright Data account (the commoncents.help one) has used about ${result.tallyUsed} of its 5,000 free checks this month, so at the current pace it will run out soon and it is time to open the next account.`);
  for (const n of result.notes) L.push(`Note: ${n}`);
  fs.writeFileSync(REPORT_FILE, L.join('\n') + '\n');
  return L.join('\n');
}
function appendDailyLog(lines) {
  if (DRY || !lines.length) return;
  const f = path.join(HOME, 'memory', `${etParts().date}.md`);
  fs.appendFileSync(f, lines.map((l) => l + '\n').join(''));
}

// ---------- feed-data.js parse / serialize ----------
function parseFeed(text) {
  // Header = everything through the 'deals.push(' line. Deal objects are
  // then extracted by brace-depth scanning (string aware) because the
  // file is not strictly one-object-per-line: revived deals 1102/1103
  // have their separator comma on its own line.
  const lines = text.split('\n');
  const pushIdx = lines.findIndex((l) => l.startsWith('deals.push('));
  if (pushIdx < 0) throw new Error('feed-data.js: could not find deals.push(...) block');
  const header = lines.slice(0, pushIdx + 1);
  const block = lines.slice(pushIdx + 1).join('\n');
  const deals = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') { if (depth === 0) start = i; depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        const raw = block.slice(start, i + 1);
        deals.push({ obj: JSON.parse(raw), raw });
        start = -1;
      }
    } else if (ch === ')' && depth === 0) break;
  }
  if (!deals.length) throw new Error('feed-data.js: no deal objects parsed');
  return { header, deals };
}
function serializeFeed(header, entries) {
  const body = entries.map((e, i) => (e.changed ? JSON.stringify(e.obj) : e.raw) + (i < entries.length - 1 ? ',' : ''));
  return header.join('\n') + '\n' + body.join('\n') + '\n);\n';
}
function asinOf(url) {
  const m = (url || '').match(/\/dp\/([A-Z0-9]{10})/) || (url || '').match(/\/gp\/product\/([A-Z0-9]{10})/);
  return m ? m[1] : null;
}
function tsMillis(ts) {
  if (typeof ts === 'number') return ts;
  const t = Date.parse(ts);
  return Number.isNaN(t) ? 0 : t;
}
function isCouponBased(deal) {
  if (deal.code) return true;
  const text = `${deal.description || ''} ${deal.dealNote || ''}`;
  return /coupon|subscribe\s*&\s*save|subscribe and save/i.test(text);
}
function effectiveDiscount(deal) {
  if (deal.price != null && deal.originalPrice != null && deal.originalPrice > 0) {
    return Math.round(100 * (1 - deal.price / deal.originalPrice));
  }
  return deal.discount != null ? deal.discount : null;
}
function isGlitch(deal) {
  const d = effectiveDiscount(deal);
  return d != null && d >= 70;
}

// ---------- Bright Data ----------
async function scrapeWith(helper, urls, label) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-bd-'));
  const file = path.join(tmp, 'urls.txt');
  fs.writeFileSync(file, urls.join('\n') + '\n');
  try {
    const out = await sh('python3', [helper, '--raw', '--file', file], { timeout: 420000 });
    const parsed = JSON.parse(out);
    return parsed.slim || [];
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
function isCreditsError(e) {
  return /credit|balance|insufficient|quota|payment/i.test(String(e && e.message || e));
}
async function scrapeViaBD(checkDeals) {
  // One Bright Data account only (owner, 2026-11-29): cc2. No split,
  // no fallback to the original account — if cc2 fails, the run fails
  // and reports it, same as any other single-provider failure.
  const records = [];
  const urls = checkDeals.map((d) => d.url.split('?')[0]);
  const batches = [];
  for (let i = 0; i < urls.length; i += 20) batches.push(urls.slice(i, i + 20));
  let creditsFailed = false;
  for (const batch of batches) {
    let slim;
    try {
      slim = await scrapeWith(HELPER_CC2, batch);
    } catch (e) {
      creditsFailed = creditsFailed || isCreditsError(e);
      throw new Error(`Bright Data (cc2, the only account) failed on a batch of ${batch.length}: ${String(e.message || e).slice(0, 200)}`);
    }
    result.bdCc2UsedThisRun += slim.length;
    records.push(...slim);
  }
  result.bothHelpersFailed = creditsFailed;
  return records;
}

// ---------- Decodo / Apify / Nimble (regular deals) ----------
async function scrapeVia(helper, urls, timeoutMs) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-prov-'));
  const file = path.join(tmp, 'urls.txt');
  fs.writeFileSync(file, urls.join('\n') + '\n');
  try {
    const out = await sh('python3', [helper, '--raw', '--file', file], { timeout: timeoutMs });
    const parsed = JSON.parse(out);
    return parsed.slim || [];
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
function loadProviderTally() {
  const month = etParts().month;
  let t = { month, decodo: 0, apify: 0, nimble: 0, scrapedo: 0, serpapi: 0, zenrows: 0 };
  try { const j = JSON.parse(fs.readFileSync(PROVIDER_TALLY_FILE, 'utf8')); if (j && j.month === month) t = { ...t, ...j }; } catch {}
  return t;
}
// Regular deals only (coupon-based deals never reach here — their
// posted price depends on a page coupon, and Bright Data is the only
// provider that catches those reliably). Each provider is tried in
// order for the deals the previous one could not cover, whether
// because it hit its monthly cap or because a record came back
// missing or errored. Whatever is still uncovered falls back to
// Bright Data; if that fails too, those deals are simply left as
// posted this run (a note is written) instead of failing the run.
async function scrapeRegular(deals, tally) {
  const helpers = { decodo: HELPER_DECODO, apify: HELPER_APIFY, nimble: HELPER_NIMBLE, scrapedo: HELPER_SCRAPEDO, serpapi: HELPER_SERPAPI, zenrows: HELPER_ZENROWS };
  const batchSize = { decodo: 20, nimble: 8, apify: Infinity, scrapedo: 20, serpapi: 10, zenrows: 5 };
  const timeoutMs = { decodo: 420000, nimble: 420000, apify: 900000, scrapedo: 420000, serpapi: 420000, zenrows: 420000 };
  const order = ROTATION;
  const usedKey = { decodo: 'decodoUsedThisRun', apify: 'apifyUsedThisRun', nimble: 'nimbleUsedThisRun', scrapedo: 'scrapedoUsedThisRun', serpapi: 'serpapiUsedThisRun', zenrows: 'zenrowsUsedThisRun' };
  const records = [];
  const capLeft = {};
  for (const p of order) {
    capLeft[p] = PROVIDER_CAPS[p] - (tally[p] || 0) - result[usedKey[p]];
    if (capLeft[p] <= 0) result.notes.push(`${PROVIDER_NAMES[p]} is at its monthly cap (${PROVIDER_CAPS[p]}) — it takes no regular deals this run.`);
  }
  async function runProvider(p, list) {
    const got = new Map();
    try {
      const urls = list.map((d) => d.url.split('?')[0]);
      let slimAll = [];
      if (batchSize[p] === Infinity) {
        slimAll = await scrapeVia(helpers[p], urls, timeoutMs[p]);
      } else {
        for (let i = 0; i < urls.length; i += batchSize[p]) {
          slimAll.push(...await scrapeVia(helpers[p], urls.slice(i, i + batchSize[p]), timeoutMs[p]));
        }
      }
      for (const r of slimAll) {
        const a = r && (r.asin || asinOf(r.url));
        if (a && !r.error && !got.has(a)) got.set(a, r);
      }
    } catch (e) {
      result.notes.push(`${PROVIDER_NAMES[p]} failed this run (${String(e.message || e).slice(0, 160)}) — its regular deals fall through to the next provider.`);
    }
    result[usedKey[p]] += got.size;
    for (const r of got.values()) r._provider = p;
    records.push(...got.values());
    return list.filter((d) => !got.has(asinOf(d.url)));
  }
  // Pass 1: round-robin across the providers that still have cap, so
  // the monthly volume spreads evenly and a silently broken provider
  // is noticed on a small share first.
  const queues = { decodo: [], apify: [], nimble: [], scrapedo: [] };
  let unassigned = [];
  let ri = 0;
  for (const d of deals) {
    let placed = false;
    for (let k = 0; k < order.length; k++) {
      const p = order[(ri + k) % order.length];
      if (capLeft[p] > queues[p].length) { queues[p].push(d); ri = (ri + k + 1) % order.length; placed = true; break; }
    }
    if (!placed) unassigned.push(d);
  }
  if (unassigned.length) result.notes.push(`All rotation providers are at their monthly caps — ${unassigned.length} regular deal(s) go to the reserve tier / Bright Data this run.`);
  let failed = [...unassigned];
  const tried = new Map(); // deal id -> Set of providers tried
  for (const d of deals) tried.set(d.id, new Set());
  for (const p of order) {
    if (!queues[p].length) continue;
    for (const d of queues[p]) tried.get(d.id).add(p);
    failed.push(...await runProvider(p, queues[p]));
  }
  // Pass 2: whatever a provider missed goes to the providers that
  // have not tried that deal yet (and still have cap), then Bright Data.
  for (const p of order) {
    if (!failed.length) break;
    const cand = failed.filter((d) => !tried.get(d.id).has(p));
    // Room left for this provider this month, counting this run's use.
    const room = (PROVIDER_CAPS[p] - (tally[p] || 0)) - result[usedKey[p]];
    const take = cand.slice(0, Math.max(room, 0));
    if (!take.length) continue;
    for (const d of take) tried.get(d.id).add(p);
    const stillFailed = await runProvider(p, take);
    const takeIds = new Set(take.map((d) => d.id));
    failed = failed.filter((d) => !takeIds.has(d.id)).concat(stillFailed);
  }
  // Reserve tier: SerpApi, then ZenRows — small monthly volumes, so
  // they only see deals the rotation could not cover.
  for (const p of RESERVE) {
    if (!failed.length) break;
    const room = (PROVIDER_CAPS[p] - (tally[p] || 0)) - result[usedKey[p]];
    const cand = failed.filter((d) => !tried.get(d.id).has(p));
    const take = cand.slice(0, Math.max(room, 0));
    if (!take.length) continue;
    for (const d of take) tried.get(d.id).add(p);
    const stillFailed = await runProvider(p, take);
    const takeIds = new Set(take.map((d) => d.id));
    failed = failed.filter((d) => !takeIds.has(d.id)).concat(stillFailed);
  }
  if (failed.length) {
    try {
      const bd = await scrapeViaBD(failed);
      for (const r of bd) r._provider = 'brightdata';
      records.push(...bd);
      const covered = new Set(bd.filter((r) => !r.error).map((r) => r.asin || asinOf(r.url)));
      const still = failed.filter((d) => !covered.has(asinOf(d.url)));
      if (still.length) result.notes.push(`${still.length} regular deal(s) got no record from any provider — left as posted.`);
    } catch (e) {
      result.notes.push(`Bright Data fallback for regular deals failed (${String(e.message || e).slice(0, 160)}) — ${failed.length} regular deal(s) left as posted this run.`);
    }
  }
  return records;
}

async function scrapeAll(checkDeals) {
  const tally = loadProviderTally();
  result.providerTally = tally;
  const allCouponDeals = checkDeals.filter((d) => isCouponBased(d));
  const regularDeals = checkDeals.filter((d) => !isCouponBased(d));
  // Stretch mode: on alternate runs the coupon deals get no record
  // and stay exactly as posted. State persists across runs; dry runs
  // read it but never flip it.
  let couponDeals = allCouponDeals;
  result.couponSkippedThisRun = 0;
  if (etParts().date < STRETCH_UNTIL && allCouponDeals.length) {
    let lastChecked = false;
    try { lastChecked = JSON.parse(fs.readFileSync(STRETCH_STATE_FILE, 'utf8')).lastRunCheckedCoupons === true; } catch {}
    if (lastChecked) {
      couponDeals = [];
      result.couponSkippedThisRun = allCouponDeals.length;
      result.notes.push(`Stretch mode (until Dec 1): ${allCouponDeals.length} coupon deal(s) skipped this run — coupon deals are checked every other run to stretch the Bright Data pool.`);
    }
    if (!DRY) {
      try { fs.writeFileSync(STRETCH_STATE_FILE, JSON.stringify({ lastRunCheckedCoupons: !lastChecked, updatedEt: etParts().date + ' ' + etParts().hhmm })); } catch {}
    }
  }
  const records = [];
  if (couponDeals.length) {
    const bd = await scrapeViaBD(couponDeals);
    for (const r of bd) r._provider = 'brightdata';
    records.push(...bd);
  }
  if (regularDeals.length) records.push(...await scrapeRegular(regularDeals, tally));
  tally.decodo = (tally.decodo || 0) + result.decodoUsedThisRun;
  tally.apify = (tally.apify || 0) + result.apifyUsedThisRun;
  tally.nimble = (tally.nimble || 0) + result.nimbleUsedThisRun;
  tally.scrapedo = (tally.scrapedo || 0) + result.scrapedoUsedThisRun;
  tally.serpapi = (tally.serpapi || 0) + result.serpapiUsedThisRun;
  tally.zenrows = (tally.zenrows || 0) + result.zenrowsUsedThisRun;
  try { fs.writeFileSync(PROVIDER_TALLY_FILE, JSON.stringify(tally)); } catch (e) {
    result.notes.push(`Provider usage tally update failed: ${String(e.message || e).slice(0, 120)}`);
  }
  return records;
}

// ---------- main ----------
async function main() {
  const et = etParts();
  result.runAtET = `${et.date} ${et.hhmm} ET`;

  // lock against overlapping runs
  try {
    const st = fs.statSync(LOCK_FILE);
    if (Date.now() - st.mtimeMs < 60 * 60 * 1000) throw new Error('another price check appears to be running (lock file under 1h old) — aborting to avoid overlap');
    fs.rmSync(LOCK_FILE);
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  fs.mkdirSync(HIDDEN, { recursive: true });
  fs.writeFileSync(LOCK_FILE, String(process.pid));
  process.on('exit', () => { try { fs.rmSync(LOCK_FILE); } catch {} });

  // overnight gate: hour 1 or 22 ET — no check, no Bright Data.
  // (Was hours 1 and 4 until 2026-11-25; the gate moved off hour 4
  // when the daily rotation moved there for the staggered posting
  // schedule — the 04:24 run now does the full check AND the
  // rotation, and the late-evening run is the one that rests. Still
  // 6 full checks a day, same Bright Data spend.)
  if ((et.hour === 1 || et.hour === 22) && !IGNORE_GATE) {
    result.ok = true; result.gated = true;
    // The title-price scan is local and free — it runs even on
    // gated runs so a wrong title price surfaces within 3 hours.
    try {
      const g = parseFeed(fs.readFileSync(FEED_FILE, 'utf8'));
      result.titleMismatches = titlePriceMismatches(g.deals.map((e) => e.obj));
    } catch (e) { /* the scan never breaks the gate path */ }
    appendDailyLog([`CommonCents price check ${et.hhmm} ET: overnight gate (hour ${et.hour}) — skipped, no Bright Data used. (script)`]);
    writeOutputs();
    console.log('GATED');
    return;
  }

  // 1. git pull (real + dry both start from freshest tailored-feed)
  const status = await sh('git', ['status', '--porcelain', '--', 'feed-data.js', 'shelved-deals.json']);
  if (status.trim()) throw new Error('feed-data.js / shelved-deals.json not clean on tailored-feed — aborting before any change: ' + status.trim().slice(0, 200));
  await gitNet(['pull', 'origin', 'tailored-feed']);

  // 2. read current data
  const feedText = fs.readFileSync(FEED_FILE, 'utf8');
  const { header, deals: entries } = parseFeed(feedText);
  let shelved = JSON.parse(fs.readFileSync(SHELVED_FILE, 'utf8'));
  result.liveCountBefore = entries.length;
  result.titleMismatches = titlePriceMismatches(entries.map((e) => e.obj));
  const byId = new Map(entries.map((e) => [e.obj.id, e]));
  const checkDeals = entries.filter((e) => e.obj.id !== EXEMPT_ID).map((e) => e.obj);

  // 2b. stranded-post sync (owner fix, 2026-11-25): collector batches
  // post to tailored-feed (the preview) first and copy to main
  // themselves; when that copy step fails, new deals sit on the preview
  // only — and this script's cherry-pick landing never carries them,
  // because it moves only this run's own diff (14 deals, 1123-1136,
  // stranded 2026-11-24/25 until the owner spotted them). Detect any
  // live deal present here but missing from origin/main, and any
  // shelved record missing there, and force the full-file landing
  // path below so they reach the live site on this run. New deals
  // must never wait on a human noticing.
  let shelvedStranded = 0;
  try {
    await gitNet(['fetch', 'origin', 'main']);
    const mainFeedText = await sh('git', ['show', 'origin/main:feed-data.js']);
    const mainIds = new Set(parseFeed(mainFeedText).deals.map((e) => e.obj.id));
    for (const e of entries) if (!mainIds.has(e.obj.id)) result.synced.push({ id: e.obj.id, title: e.obj.title });
    const mainShelved = JSON.parse(await sh('git', ['show', 'origin/main:shelved-deals.json']));
    const mainShelvedIds = new Set(mainShelved.map((s) => s.id));
    shelvedStranded = shelved.filter((s) => !mainShelvedIds.has(s.id)).length;
    // A rescued deal must also be re-stamped to now (owner complaint,
    // 2026-11-25): the NEW DEAL badge and the Newest sort key off ts,
    // and a deal that sat on the preview for hours carries its old
    // preview-posting time — visitors who checked the site meanwhile
    // (the owner did, looking for the new deals) have a last-visit
    // clock newer than that ts, so the badge never shows. From the
    // live site's side the deal IS new today; stamp it so.
    if (result.synced.length) {
      const syncedIds = new Set(result.synced.map((s) => s.id));
      for (const e of entries) {
        if (syncedIds.has(e.obj.id)) { e.obj.ts = Date.now(); e.changed = true; }
      }
    }
  } catch (e) {
    result.notes.push(`Stranded-post sync check failed (${String(e.message || e).slice(0, 120)}) — sync skipped this run.`);
  }

  // 3. scrape (Bright Data for coupon-based deals; Decodo / Apify /
  // Nimble / Scrape.do rotation for regular deals, SerpApi + ZenRows
  // reserve, Bright Data fallback)
  const records = await scrapeAll(checkDeals);
  result.checkedCount = checkDeals.length - (result.couponSkippedThisRun || 0);
  const recByAsin = new Map();
  for (const r of records) {
    const a = r.asin || asinOf(r.url);
    if (a && !recByAsin.has(a)) recByAsin.set(a, r);
  }

  // 4. per-deal policy
  const logLines = [];
  const shelve = (entry, reason, lastSeenPrice) => {
    const rec = { ...entry.obj, shelvedAt: et.date, shelvedReason: reason, lastSeenPrice: lastSeenPrice ?? null };
    shelved.push(rec);
    result.shelved.push({ id: entry.obj.id, title: entry.obj.title, reason, lastSeenPrice: lastSeenPrice ?? null });
    logLines.push(`CommonCents price check: SHELVED deal ${entry.obj.id} (${entry.obj.title}) — ${reason}; lastSeenPrice=${lastSeenPrice ?? 'null'}. (script)`);
    byId.delete(entry.obj.id);
  };

  for (const deal of checkDeals) {
    const entry = byId.get(deal.id);
    if (!entry) continue;
    let rec = recByAsin.get(asinOf(deal.url));
    if (!rec) { result.notes.push(`Deal ${deal.id}: no Bright Data record returned — left as posted.`); continue; }
    if (rec.error) { result.notes.push(`Deal ${deal.id}: Bright Data record error (${String(rec.error).slice(0, 120)}) — left as posted.`); continue; }

    // Challenger records are not verdicts on the two hard calls: a
    // record with no price, or one claiming the product is
    // unavailable, gets a Bright Data confirmation before any policy
    // below acts on it, and Bright Data's word replaces it. (Bright
    // Data's own records keep their long-standing behavior. A
    // challenger price that merely moved is trusted as-is.)
    if (rec._provider && rec._provider !== 'brightdata'
        && (rec.final_price == null || rec.final_price <= 0
          || rec.is_available === false)) {
      const why = (rec.final_price == null || rec.final_price <= 0)
        ? 'returned no price' : 'says unavailable';
      result.notes.push(`Deal ${deal.id}: ${PROVIDER_NAMES[rec._provider]} ${why} — confirming with Bright Data before deciding.`);
      try {
        const bdRecs = await scrapeViaBD([deal]);
        const bdRec = bdRecs.find((r) => (r.asin || asinOf(r.url)) === asinOf(deal.url));
        if (bdRec && !bdRec.error) { bdRec._provider = 'brightdata'; rec = bdRec; }
      } catch (e) {
        result.notes.push(`Deal ${deal.id}: Bright Data confirmation failed (${String(e.message || e).slice(0, 120)}) — left as posted.`);
        continue;
      }
    }

    const couponBased = isCouponBased(deal);
    // A $0 "price" is never a real price — Decodo returns 0 for an
    // out-of-stock page (seen on the Hisense TV in the 2026-11-29
    // provider test, and on deal 1093 in the first multi-provider
    // dry run, where it would have published as "100% off"). Treat
    // it as no price: the availability rules below then decide.
    const live = rec.final_price != null && rec.final_price > 0 ? rec.final_price : null;
    const listLive = rec.initial_price != null && rec.initial_price > 0 ? rec.initial_price : null;

    // title mismatch — but a generic button/modal "title" is an
    // unreadable scrape, not a different product: keep the deal live
    // exactly as posted and flag it for eyeball instead of shelving.
    if (isGenericUiTitle(rec.title)) {
      result.needsReview.push({ id: deal.id, title: deal.title, recordTitle: rec.title, overlap: 'unreadable title (generic page text)', action: 'Left live as posted — Amazon title could not be read, please eyeball it.' });
      continue;
    }
    const ov = titleOverlap(deal.title, rec.title);
    if (ov && ov.shared === 0) {
      shelve(entry, 'Link leads to a different product on Amazon', live ?? null);
      result.needsReview.push({ id: deal.id, title: deal.title, recordTitle: rec.title, overlap: '0 shared words', action: 'Shelved as a clear mismatch — please eyeball it.' });
      continue;
    }
    if (ov && ov.coreRatio != null && ov.coreTokens >= 3 && ov.coreRatio < 0.25) {
      result.needsReview.push({ id: deal.id, title: deal.title, recordTitle: rec.title, overlap: `${Math.round(ov.coreRatio * 100)}% of product-name words`, action: 'Left live — not a clear mismatch, please eyeball it.' });
    }

    // availability
    const availText = String(rec.availability || '');
    if (rec.is_available === false || (live == null && /not available|unavailable|out of stock/i.test(availText))) {
      shelve(entry, live == null ? 'Unavailable on Amazon — no price and no buy box' : 'Unavailable on Amazon', live ?? null);
      continue;
    }
    if (live == null) { result.notes.push(`Deal ${deal.id}: price null but item appears available — left as posted.`); continue; }

    if (couponBased) {
      // 7-day life for typed promo codes (owner, 2026-11-23): a code
      // typed at checkout can't be re-tested automatically — the
      // KIDMI clogs code (deal 1080) died around day 11 while an
      // unrelated page coupon checkbox kept every check passing it,
      // and a visitor + the owner hit the dead code. Deals whose
      // price depends on a typed code (deal.code) shelve at 7 days
      // old, before the code can quietly die. Subscribe & Save deals
      // carry no typed code and are exempt — that discount is
      // visible on the product page, where the checks below see it.
      if (deal.code && tsMillis(deal.ts) > 0 && Date.now() - tsMillis(deal.ts) >= 7 * 24 * 3600 * 1000) {
        shelve(entry, `Promo code deal over 7 days old — checkout codes can't be re-tested automatically, so code deals come down at 7 days (posted $${fmtPrice(deal.price)} with code ${deal.code})`, live);
        continue;
      }
      const couponPresent = !!(rec.coupon && String(rec.coupon).trim());
      if (!couponPresent && deal.originalPrice != null && live >= deal.originalPrice) {
        shelve(entry, `Coupon gone — no coupon on the page and live base price $${fmtPrice(live)} is at or above the $${fmtPrice(deal.originalPrice)} list price`, live);
        continue;
      }
      // was-price re-check against the POSTED price only; never price from base.
      // Same >5-cent / discount-change noise tolerance as regular deals.
      const couponWasChanged = listLive != null && listLive > deal.price && deal.originalPrice != null
        && cents(listLive) !== cents(deal.originalPrice)
        && (Math.abs(cents(listLive) - cents(deal.originalPrice)) > 5
          || Math.round(100 * (1 - deal.price / listLive)) !== Math.round(100 * (1 - deal.price / deal.originalPrice)));
      if (couponWasChanged || (listLive != null && listLive > deal.price && deal.originalPrice == null)) {
        const old = { ...entry.obj };
        entry.obj.originalPrice = round2(listLive);
        entry.obj.discount = Math.round(100 * (1 - entry.obj.price / entry.obj.originalPrice));
        entry.obj.description = replacePriceToken(entry.obj.description, old.originalPrice, entry.obj.originalPrice);
        if (old.discount != null && entry.obj.description) entry.obj.description = entry.obj.description.split(`${old.discount}% off`).join(`${entry.obj.discount}% off`);
        entry.changed = true;
        result.changedDeals.push({ id: deal.id, title: deal.title, from: deal.price, to: deal.price, wasFrom: old.originalPrice ?? null, wasTo: entry.obj.originalPrice, discountTo: entry.obj.discount });
      }
    } else {
      // regular deal
      const posted = deal.price;
      let newOriginal = deal.originalPrice ?? null;
      if (listLive != null && listLive > live) newOriginal = round2(listLive);
      const effList = newOriginal != null && newOriginal > live ? newOriginal : null;
      const rose = cents(live) > cents(posted) + 5;
      if (rose) {
        const disc = effList ? Math.round(100 * (1 - live / effList)) : null;
        if ((disc != null && disc < 12) || (effList == null && (live - posted) / posted > 0.25)) {
          shelve(entry, disc != null
            ? `Price rose to $${fmtPrice(live)} — only about ${disc}% off the $${fmtPrice(effList)} list (posted $${fmtPrice(posted)})`
            : `Price rose to $${fmtPrice(live)} from $${fmtPrice(posted)} with no list price — jump over 25%`, live);
          continue;
        }
      }
      // price + was-price updates. Was-price noise tolerance: Amazon list
      // prices jitter by a few cents between scrapes (first dry run:
      // $139.08 -> $139.11, discount unchanged at 43%). Only treat the
      // was-price as changed when it moved by more than 5 cents or the
      // recomputed discount percent actually changes — otherwise every
      // run would publish a meaningless correction.
      const priceChanged = cents(live) !== cents(posted);
      let wasChanged = false;
      if (newOriginal != null && deal.originalPrice != null && listLive != null && listLive > live && cents(newOriginal) !== cents(deal.originalPrice)) {
        const discOld = Math.round(100 * (1 - live / deal.originalPrice));
        const discNew = Math.round(100 * (1 - live / newOriginal));
        wasChanged = Math.abs(cents(newOriginal) - cents(deal.originalPrice)) > 5 || discNew !== discOld;
      } else if (newOriginal != null && deal.originalPrice == null && listLive != null && listLive > live) {
        wasChanged = true; // no stored was-price, Amazon now shows one above the price
      }
      if (priceChanged || wasChanged) {
        const old = { ...entry.obj };
        if (priceChanged) {
          entry.obj.price = round2(live);
          entry.obj.title = replacePriceToken(entry.obj.title, posted, entry.obj.price);
          if (entry.obj.dealNote) entry.obj.dealNote = replacePriceToken(entry.obj.dealNote, posted, entry.obj.price);
          if (entry.obj.description) entry.obj.description = replacePriceToken(entry.obj.description, posted, entry.obj.price);
        }
        if (wasChanged) {
          entry.obj.originalPrice = newOriginal;
          if (entry.obj.description) entry.obj.description = replacePriceToken(entry.obj.description, old.originalPrice, newOriginal);
        }
        if (entry.obj.originalPrice != null && entry.obj.originalPrice > entry.obj.price) {
          entry.obj.discount = Math.round(100 * (1 - entry.obj.price / entry.obj.originalPrice));
          if (old.discount != null && entry.obj.discount !== old.discount && entry.obj.description) {
            entry.obj.description = entry.obj.description.split(`${old.discount}% off`).join(`${entry.obj.discount}% off`);
          }
        }
        entry.changed = true;
        result.changedDeals.push({ id: deal.id, title: entry.obj.title, from: posted, to: entry.obj.price, wasFrom: old.originalPrice ?? null, wasTo: entry.obj.originalPrice ?? null, discountTo: entry.obj.discount ?? null });
      }
    }
  }

  // 5. discount floor (all remaining live deals)
  for (const deal of [...byId.values()].map((e) => e.obj)) {
    if (deal.id === EXEMPT_ID || deal.sponsored) continue;
    const entry = byId.get(deal.id);
    const current = entry.obj;
    const disc = effectiveDiscount(current);
    if (disc != null && current.originalPrice != null && disc < 12) {
      shelve(entry, 'Discount under 12%', current.price ?? null);
    }
  }

  // 6. Daily make-room steps, on the early-morning check (hour 4,
  // ~04:24 ET): rotation first, then no-interest. Moved from hour 10
  // to hour 7 on 2026-11-23 on the owner's order (fresh deals going
  // up EVERY day is priority one), then to hour 4 on 2026-11-25 when
  // the owner set the staggered posting schedule: the morning batch
  // posts around 6 AM and must find its slots already open, and the
  // rotation now makes room for the WHOLE day's staggered batches
  // (~6 morning + ~2 midday + ~2 afternoon), so it shelves down to
  // 51 counted deals instead of 54.
  if (et.hour === 4) {
    let clicks = null, views = null;
    try {
      const c = await fetchJson(`${API}/ccGetClicks`); clicks = c.clicks || {};
      const v = await fetchJson(`${API}/ccGetViews`); views = v.views || {};
    } catch (e) {
      result.notes.push(`Morning counters fetch failed (${String(e.message || e).slice(0, 120)}) — rotation and no-interest shelving skipped this run.`);
    }
    if (clicks && views) {
      const total = (m, id) => (m[String(id)] && m[String(id)].total) || 0;
      // no-interest first for ranking stability? Policy: rotation BEFORE revival; no-interest is step 4b after 4. Do no-interest, then rotation on what remains.
      for (const entry of [...byId.values()]) {
        const d = entry.obj;
        if (d.id === EXEMPT_ID || d.sponsored || isGlitch(d)) continue;
        const start = Math.max(tsMillis(d.ts), COUNTING_START);
        if (Date.now() - start >= 7 * 24 * 3600 * 1000 && total(clicks, d.id) === 0 && total(views, d.id) === 0) {
          result.noInterest.push(d.id);
          shelve(entry, 'No views or clicks in 7 days', d.price ?? null);
        }
      }
      const liveCount = [...byId.keys()].filter((id) => id !== EXEMPT_ID).length;
      if (liveCount > 51) {
        const candidates = [...byId.values()]
          .filter((e) => e.obj.id !== EXEMPT_ID && !e.obj.sponsored && !isGlitch(e.obj) && Date.now() - tsMillis(e.obj.ts) >= 7 * 24 * 3600 * 1000)
          .sort((a, b) => (total(clicks, a.obj.id) + total(views, a.obj.id)) - (total(clicks, b.obj.id) + total(views, b.obj.id)) || tsMillis(a.obj.ts) - tsMillis(b.obj.ts));
        let need = liveCount - 51;
        for (const entry of candidates) {
          if (need <= 0) break;
          result.rotated.push(entry.obj.id);
          shelve(entry, 'Rotated out for fresh deals', entry.obj.price ?? null);
          need--;
        }
      }
    }
  }

  // 7. owner purge list (every run, no Bright Data)
  try {
    const p = await fetchJson(`${API}/ccGetShelfPurges`);
    const purges = p.purges || [];
    if (purges.length) {
      const before = shelved.length;
      shelved = shelved.filter((s) => {
        const hit = purges.find((x) => x.id === s.id && x.title === s.title);
        if (hit) {
          result.purged.push({ id: s.id, title: s.title });
          logLines.push(`CommonCents price check: PURGED deal ${s.id} (${s.title}) — owner deletion from admin purge list. (script)`);
        }
        return !hit;
      });
      if (shelved.length === before && result.purged.length) throw new Error('purge bookkeeping mismatch');
    }
  } catch (e) {
    result.notes.push(`Purge-list fetch failed (${String(e.message || e).slice(0, 120)}) — purge step skipped this run.`);
  }

  // 7b. owner plain-delete list (every run, no Bright Data): the shelf
  // record goes, but the deal is NOT banned — it may be posted again
  // if it resurfaces (owner redesign, 2026-12-01).
  try {
    const d = await fetchJson(`${API}/ccGetShelfDrops`);
    const drops = d.drops || [];
    if (drops.length) {
      shelved = shelved.filter((s) => {
        const hit = drops.find((x) => x.id === s.id && x.title === s.title);
        if (hit) {
          result.dropped.push({ id: s.id, title: s.title });
          logLines.push(`CommonCents price check: DROPPED deal ${s.id} (${s.title}) — owner plain delete from admin (may be posted again if it resurfaces). (script)`);
        }
        return !hit;
      });
    }
  } catch (e) {
    result.notes.push(`Drop-list fetch failed (${String(e.message || e).slice(0, 120)}) — drop step skipped this run.`);
  }

  // 8. BD tally (records were really pulled, dry-run included)
  try {
    let tally = { month: et.month, used: 0, warned: false };
    try { const t = JSON.parse(fs.readFileSync(TALLY_FILE, 'utf8')); if (t && t.month === et.month) tally = t; } catch {}
    const beforeWarned = !!tally.warned;
    tally.used += result.bdCc2UsedThisRun;
    if (tally.used >= 4000 && !tally.warned) { tally.warned = true; result.tallyWarning = true; }
    result.tallyUsed = tally.used;
    if (!DRY || true) fs.writeFileSync(TALLY_FILE, JSON.stringify(tally));
    if (beforeWarned) result.tallyWarning = false;
  } catch (e) {
    result.notes.push(`BD tally update failed: ${String(e.message || e).slice(0, 120)}`);
  }

  // 9. assemble outputs
  const survivors = entries.filter((e) => byId.has(e.obj.id));
  result.liveCountAfter = survivors.length;
  result.changed = result.changedDeals.length > 0 || result.shelved.length > 0 || result.purged.length > 0 || result.synced.length > 0;
  // Re-scan titles AFTER this run's price changes: the pre-run scan
  // cannot see a mismatch a price change just created (the 2026-12-09
  // 04:24 run raised the MacBook 1225 to $1,299 while its title kept
  // saying $1,199.99). This post-change scan is the authoritative
  // one for what is about to go live.
  result.titleMismatches = titlePriceMismatches(survivors.map((e) => e.obj));
  const newFeed = serializeFeed(header, survivors);
  const shelvedChanged = result.shelved.length > 0 || result.purged.length > 0 || shelvedStranded > 0;
  const newShelved = shelvedChanged ? JSON.stringify(shelved, null, 1) + '\n' : null;

  const runNote = `CommonCents price check ${et.date} ${et.hhmm} ET (script${DRY ? ', dry run' : ''}): checked ${result.checkedCount} deals; changed=[${result.changedDeals.map((c) => c.id).join(',')}] shelved=[${result.shelved.map((s) => s.id).join(',')}] purged=[${result.purged.map((p) => p.id).join(',')}]; cc2 tally ${result.tallyUsed}; via Decodo ${result.decodoUsedThisRun}, Apify ${result.apifyUsedThisRun}, Nimble ${result.nimbleUsedThisRun}, Scrape.do ${result.scrapedoUsedThisRun}, SerpApi ${result.serpapiUsedThisRun}, ZenRows ${result.zenrowsUsedThisRun}.`;

  if (DRY) {
    // validate the would-be files without touching disk copies in the repo
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-dry-'));
    fs.writeFileSync(path.join(tmp, 'feed-data.js'), newFeed);
    await sh('node', ['--check', path.join(tmp, 'feed-data.js')], { cwd: tmp });
    if (newShelved) JSON.parse(newShelved);
    const check = []; const stub = { push: (...a) => check.push(...a) };
    new Function('deals', newFeed)(stub);
    if (check.length !== survivors.length) throw new Error(`dry-run count mismatch: ${check.length} vs ${survivors.length}`);
    result.notes.push(`Dry run validated: would-be feed parses with ${check.length} deals; repo files untouched.`);
    fs.rmSync(tmp, { recursive: true, force: true });
    result.ok = true;
    writeOutputs();
    console.log(writeOutputs());
    return;
  }

  appendDailyLog([...logLines, runNote]);

  if (!result.changed) {
    result.ok = true;
    writeOutputs();
    console.log('NO_CHANGES');
    return;
  }

  // 10. write files, validate, publish
  fs.writeFileSync(FEED_FILE, newFeed);
  if (newShelved) fs.writeFileSync(SHELVED_FILE, newShelved);
  await sh('node', ['--check', FEED_FILE]);
  const recount = await sh('node', ['-e', 'const deals=[];const stub={push:(...a)=>deals.push(...a)};const fs=require("fs");eval(fs.readFileSync("feed-data.js","utf8").replace("deals.push","stub.push"));console.log(deals.length)']);
  if (parseInt(recount.trim(), 10) !== survivors.length) throw new Error(`post-write count mismatch: ${recount.trim()} vs ${survivors.length}`);

  const summaryParts = [];
  for (const c of result.changedDeals) summaryParts.push(`deal ${c.id} price $${fmtPrice(c.from)} -> $${fmtPrice(c.to)}`);
  if (result.shelved.length) summaryParts.push(`shelved ${result.shelved.map((s) => s.id).join(', ')}`);
  if (result.purged.length) summaryParts.push(`purged ${result.purged.map((p) => p.id).join(', ')}`);
  if (result.synced.length) summaryParts.push(`landed preview-only deals ${result.synced.map((s) => s.id).join(', ')}`);
  const commitMsg = `Price check ${et.date} (script): ${summaryParts.join('; ')}; no revivals`;

  const changedFiles = ['feed-data.js'];
  if (newShelved) changedFiles.push('shelved-deals.json');
  await sh('git', ['add', ...changedFiles]);
  try {
    await sh('git', ['commit', '-m', commitMsg]);
  } catch (e) {
    // Sync-only run: the files on tailored-feed are already correct
    // (the stranded deals came from there) — nothing new to commit.
    // HEAD's file contents below are exactly what main needs.
    result.notes.push('No new commit on tailored-feed (sync-only run — files there were already correct); landing the current files on main directly.');
  }
  const headFeed = await sh('git', ['show', 'HEAD:feed-data.js']);
  const headShelved = newShelved ? await sh('git', ['show', 'HEAD:shelved-deals.json']) : null;

  // push tailored-feed (one rebase retry if the collector landed meanwhile)
  try {
    await gitNet(['push', 'origin', 'tailored-feed']);
  } catch (e) {
    await gitNet(['pull', '--rebase', 'origin', 'tailored-feed']);
    await gitNet(['push', 'origin', 'tailored-feed']);
  }
  await gitNet(['push', 'preview', 'tailored-feed:main']);

  // verify preview served bytes
  const pollMatch = async (url, expected, label) => {
    for (let i = 0; i < 18; i++) {
      try { const t = await fetchText(url); if (t === expected) return true; } catch {}
      await sleep(10000);
    }
    return false;
  };
  result.previewVerified = await pollMatch(PREVIEW_FEED, headFeed, 'preview feed');
  if (!result.previewVerified) throw new Error('preview site did not serve the new feed-data.js within ~3 minutes');
  if (headShelved) await pollMatch(PREVIEW_SHELVED, headShelved, 'preview shelved');

  // land on main via a clean temp worktree, based on the LIVE list
  // itself (origin/main), never the local main branch (owner fix,
  // 2026-11-23): local main falls behind whenever a change reaches
  // live any other way (e.g. a hand-landing), and the 13:24 run's
  // push was refused non-fast-forward, stranding its shelve on the
  // preview only. Fetch fresh and build on origin/main every run.
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-main-'));
  fs.rmSync(wt, { recursive: true, force: true }); // git worktree add needs a non-existent path
  try {
    await gitNet(['fetch', 'origin', 'main']);
    await sh('git', ['worktree', 'add', wt, 'origin/main']);
    const headCommit = (await sh('git', ['rev-parse', 'HEAD'])).trim();
    // When stranded preview-only deals are being synced, a cherry-pick
    // of this run's commit can never carry them (they are not in its
    // diff) — go straight to copying the full data files.
    const forceCopy = result.synced.length > 0 || shelvedStranded > 0;
    let cherryOk = false;
    if (!forceCopy) {
      try {
        await sh('git', ['cherry-pick', headCommit], { cwd: wt });
        cherryOk = true;
      } catch (e) {
        try { await sh('git', ['cherry-pick', '--abort'], { cwd: wt }); } catch {}
      }
    }
    if (!cherryOk) {
      for (const f of changedFiles) {
        const content = await sh('git', ['show', `HEAD:${f}`]);
        fs.writeFileSync(path.join(wt, f), content);
      }
      await sh('git', ['add', ...changedFiles], { cwd: wt });
      await sh('git', ['commit', '-m', commitMsg], { cwd: wt });
    }
    // Refresh the homepage deal snapshot from the worktree's final
    // data files (the SEO block in main's index.html; helpers above).
    // A failure here must never block the price landing itself.
    try {
      if (regenSnapshotInWorktree(wt)) {
        await sh('git', ['add', 'index.html'], { cwd: wt });
        await sh('git', ['commit', '-m', 'Refresh the homepage deal snapshot (script)'], { cwd: wt });
        result.notes.push('Homepage deal snapshot refreshed.');
      }
    } catch (e) {
      result.notes.push('Deal snapshot refresh skipped: ' + (e && e.message ? e.message : e));
    }
    await gitNet(['push', 'origin', 'HEAD:main'], { cwd: wt });
  } finally {
    try { await sh('git', ['worktree', 'remove', '--force', wt]); } catch {}
  }
  await gitNet(['fetch', 'origin', 'main']);
  const mainFeed = await sh('git', ['show', 'origin/main:feed-data.js']);
  result.liveVerified = await pollMatch(LIVE_FEED, mainFeed, 'live feed');
  if (headShelved) {
    const mainShelved = await sh('git', ['show', 'origin/main:shelved-deals.json']);
    await pollMatch(LIVE_SHELVED, mainShelved, 'live shelved');
  }
  if (!result.liveVerified) {
    result.failure = 'Change verified on the preview but did NOT reach the live site (commoncentsdeals.com) within ~3 minutes of polling.';
    writeOutputs();
    console.log('LIVE_LANDING_FAILED');
    process.exitCode = 1;
    return;
  }
  result.ok = true;
  writeOutputs();
  console.log('CHANGED_AND_LIVE');
}

main().catch((e) => {
  result.ok = false;
  result.failure = String((e && e.message) || e).slice(0, 600);
  try { writeOutputs(); } catch {}
  console.error('FAILED:', result.failure);
  process.exit(1);
});
