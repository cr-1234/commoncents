#!/usr/bin/env node
// CommonCents script-first deal posting (owner go 2026-12-26).
//
// Why this exists: Dec 24-26 the collector AGENT batches were blocked
// by system execution-risk notices on repo processing (git/node over
// repo content), while the deterministic price checker
// (scripts/check-prices.mjs) published all three days untouched.
// So posting now works like the checker: the agent only picks/vets
// deals and writes a JSON payload; THIS plain script does all repo
// work — validate, insert, assign IDs, commit tailored-feed, push
// origin + preview, land the data files on live main via a clean
// worktree, byte-verify preview + live, print a result JSON.
//
// Usage:
//   node scripts/post-deals.mjs <payload.json> [--dry-run]
//   node scripts/post-deals.mjs <payload.json> --repo <dir> --no-publish
//     (--repo/--no-publish exist for scratch-copy tests; production
//      runs use the repo this script lives in, on tailored-feed.)
//
// Payload shape:
// {
//   "window": "morning" | "midday" | "afternoon",   // optional, for the commit message
//   "deals": [{            // brand-new deals, in priority order
//     "title": "... For $X From Amazon", "category": "beauty", "fc": "Beauty",
//     "price": 4.84, "originalPrice": 9.97,          // originalPrice optional if "discount" given
//     "image": "https://...", "url": "https://www.amazon.com/dp/<ASIN>?tag=commoncents0050-20",
//     "description": "original blurb", "source": "hip2save", "aud": "all|men|women",
//     "gallery": ["https://..."],                    // optional, max 5, never repeats image
//     "dealNote": "...", "code": "...", "bonusCode": "..."   // code XOR bonusCode
//   }],
//   "reviveIds": [{ "id": 1234, "price": 19.99,      // shelved record brought back (BACK AGAIN)
//                   "originalPrice": 39.99, "title": "...", "dealNote": "...",
//                   "gallery": [...], "image": "...", "aud": "all" }],
//   "pruneFreebieIds": [15],
//   "addFreebies": [{ "title": "...", "store": "...", "image": "img/freebie-x.jpg",
//                     "description": "...", "url": "https://brand.example/offer",
//                     "expires": "2027-01-31" | null, "howTo": "..." }]
// }
//
// Rules enforced here (the agent still owns vetting: Bright Data price
// verification, picture gate, mix/tiering, code-dependent judgment):
//   - 12% discount floor when a list price is known
//   - title $ figure must equal the deal price
//   - Amazon /dp/<ASIN> url, tag forced to commoncents0050-20
//   - no duplicate ASIN vs live feed, shelf, or the payload itself
//     (a shelf match must come back via reviveIds, never as a new post)
//   - rotated-out shelf records are never revived by the collector
//   - owner-purged shelf records are never revived or re-posted
//   - live cap 60 counted deals (deal 1099 exempt, never touched);
//     payload order wins the slots, overflow is reported as skippedCap
//   - code and bonusCode never together
// A deal that fails validation is rejected and reported; the rest of
// the batch still posts. Structural payload errors abort everything.
//
// Exit codes: 0 = done (posted or nothing to do). 1 = failure, see
// the result JSON's `failure` field. Result JSON is printed to stdout
// and (real runs only) written to hidden_files/post-deals-result.json.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const NO_PUBLISH = args.includes('--no-publish');
const repoArg = args.indexOf('--repo');
const REPO = repoArg >= 0
  ? path.resolve(args[repoArg + 1])
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const payloadPath = args.find((a) => !a.startsWith('--') && a !== (repoArg >= 0 ? args[repoArg + 1] : null));
const SCRATCH = repoArg >= 0;

const HOME = os.homedir();
const HIDDEN = path.join(HOME, 'workspace/goals/commoncents-deals-site/hidden_files');
const RESULT_FILE = path.join(HIDDEN, 'post-deals-result.json');
const LOCK_FILE = path.join(HIDDEN, 'post-deals.lock');
const CHECKER_LOCK = path.join(HIDDEN, 'price-check.lock');
const FEED_FILE = path.join(REPO, 'feed-data.js');
const SHELVED_FILE = path.join(REPO, 'shelved-deals.json');
const FREEBIES_FILE = path.join(REPO, 'freebies-data.js');
const EXEMPT_ID = 1099;
const CAP = 60;
const TAG = 'commoncents0050-20';
const API = 'https://us-central1-commoncents-f8f77.cloudfunctions.net';
const PREVIEW_BASE = 'https://cr-1234.github.io/commoncents-preview';
const LIVE_BASE = 'https://commoncentsdeals.com';
const CATEGORIES = {
  Tech: 'tech', Tools: 'tools', Household: 'household', Groceries: 'groceries',
  Pets: 'pets', Kids: 'kids', Beauty: 'beauty', Clothing: 'clothing', General: 'general',
};

const result = {
  ok: false, dryRun: DRY, window: null, changed: false,
  liveCountBefore: null, liveCountAfter: null,
  posted: [], revived: [], prunedFreebies: [], addedFreebies: [],
  skippedCap: [], rejected: [], notes: [],
  commit: null, previewVerified: false, liveVerified: false, failure: null,
};

async function sh(cmd, argv, opts = {}) {
  const { stdout } = await run(cmd, argv, {
    maxBuffer: 64 * 1024 * 1024, timeout: opts.timeout || 600000, cwd: opts.cwd || REPO,
  });
  return stdout;
}
// Same credential-helper fix as check-prices.mjs: cron/worker sandboxes
// have no git credential helper, plain push dies on "could not read
// Username". Pass the signed-in gh helper on every network git call.
const GIT_AUTH = ['-c', 'credential.helper=!gh auth git-credential'];
const gitNet = (argv, opts = {}) => sh('git', [...GIT_AUTH, ...argv], opts);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round2 = (n) => Math.round(n * 100) / 100;
function commaPrice(n) {
  return Number.isInteger(n)
    ? n.toLocaleString('en-US')
    : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
async function fetchText(url) {
  const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'cb=' + Date.now(),
    { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.text();
}
function asinOf(url) {
  const m = String(url || '').match(/\/dp\/([A-Z0-9]{10})/)
    || String(url || '').match(/\/gp\/product\/([A-Z0-9]{10})/);
  return m ? m[1] : null;
}

// ---------- feed-data.js parse / serialize (same as check-prices.mjs) ----------
function parseFeed(text) {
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
  const body = entries.map((e, i) => (e.changed ? JSON.stringify(e.obj) : e.raw)
    + (i < entries.length - 1 ? ',' : ''));
  return header.join('\n') + '\n' + body.join('\n') + '\n);\n';
}

// ---------- freebies-data.js parse / serialize ----------
// Header comment + `const freebies = [` line preserved; kept entries
// keep their original raw text; pruned entries drop out; added
// entries are appended as JSON. Suffix after `];` preserved.
function parseFreebies(text) {
  const lines = text.split('\n');
  const startIdx = lines.findIndex((l) => l.startsWith('const freebies = ['));
  if (startIdx < 0) throw new Error('freebies-data.js: could not find const freebies = [');
  const header = lines.slice(0, startIdx + 1).join('\n');
  const rest = lines.slice(startIdx + 1).join('\n');
  const entries = [];
  let depth = 0, start = -1, inStr = false, quote = '', esc = false, endAt = -1;
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === quote) inStr = false;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = true; quote = ch; continue; }
    if (ch === '{') { if (depth === 0) start = i; depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        const raw = rest.slice(start, i + 1);
        entries.push({ obj: new Function('return (' + raw + ')')(), raw });
        start = -1;
      }
    } else if (ch === ']' && depth === 0) { endAt = i; break; }
  }
  if (endAt < 0) throw new Error('freebies-data.js: could not find closing ];');
  const suffix = rest.slice(endAt + 1); // starts with ';'
  return { header, entries, suffix };
}
function serializeFreebies(parsed, keptEntries) {
  const body = keptEntries.map((e) => e.raw).join(',\n');
  return parsed.header + '\n' + body + '\n]' + parsed.suffix;
}

// ---------- homepage deal snapshot (copied from check-prices.mjs) ----------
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
function regenSnapshotInWorktree(wtDir) {
  const idxPath = path.join(wtDir, 'index.html');
  if (!fs.existsSync(idxPath)) return false;
  const html = fs.readFileSync(idxPath, 'utf8');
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

// ---------- validation ----------
function titlePriceOk(title, price) {
  const amounts = [...String(title || '').matchAll(/\$\s?([0-9][0-9,]*\.?[0-9]*)/g)]
    .map((m) => parseFloat(m[1].replace(/,/g, '')));
  return amounts.length > 0 && amounts.every((p) => Math.abs(p - Number(price)) <= 0.005);
}
function validateDeal(d, ctx) {
  const fail = (reason) => ({ ok: false, reason });
  if (!d || typeof d !== 'object') return fail('not an object');
  for (const f of ['title', 'category', 'fc', 'image', 'url', 'description', 'source', 'aud']) {
    if (!d[f] || typeof d[f] !== 'string') return fail(`missing/invalid ${f}`);
  }
  if (typeof d.price !== 'number' || !(d.price > 0)) return fail('price must be a positive number');
  if (CATEGORIES[d.fc] !== d.category) return fail(`category/fc mismatch: ${d.category}/${d.fc}`);
  if (!['men', 'women', 'all'].includes(d.aud)) return fail(`aud must be men|women|all, got ${d.aud}`);
  if (!/^https:\/\//.test(d.image)) return fail('image must be an https URL');
  const asin = asinOf(d.url);
  if (!asin || !/amazon\.com/.test(d.url)) return fail('url must be an amazon.com /dp/<ASIN> link');
  if (d.code && d.bonusCode) return fail('code and bonusCode never together');
  if (d.gallery != null) {
    if (!Array.isArray(d.gallery) || d.gallery.length > 5
      || d.gallery.some((g) => typeof g !== 'string' || !/^https:\/\//.test(g))) {
      return fail('gallery must be an array of at most 5 https URLs');
    }
    if (d.gallery.includes(d.image)) return fail('gallery repeats the main image');
  }
  let discount = null;
  if (d.originalPrice != null) {
    if (typeof d.originalPrice !== 'number' || !(d.originalPrice > d.price)) {
      return fail('originalPrice must be a number above price');
    }
    discount = Math.round(100 * (1 - d.price / d.originalPrice));
    if (discount < 12) return fail(`discount ${discount}% is under the 12% floor`);
  } else if (typeof d.discount === 'number') {
    discount = Math.round(d.discount);
    if (discount < 12) return fail(`discount ${discount}% is under the 12% floor`);
  } else {
    return fail('originalPrice (or discount) required — the 12% floor cannot be checked without it');
  }
  if (!titlePriceOk(d.title, d.price)) return fail('title $ figure does not match price');
  if (ctx.liveAsins.has(asin)) return fail(`ASIN ${asin} already live (deal ${ctx.liveAsins.get(asin)})`);
  if (ctx.shelvedAsins.has(asin)) {
    return fail(`ASIN ${asin} is on the shelf (deal ${ctx.shelvedAsins.get(asin)}) — use reviveIds, not a new post`);
  }
  if (ctx.payloadAsins.has(asin)) return fail(`ASIN ${asin} duplicated inside the payload`);
  if (ctx.purgedAsins.has(asin)) return fail(`ASIN ${asin} was owner-purged — never re-post`);
  return { ok: true, asin, discount };
}
function buildRecord(d, id, ts, discount) {
  const rec = {
    id, title: d.title, category: d.category, fc: d.fc,
    price: round2(d.price),
  };
  if (d.originalPrice != null) rec.originalPrice = round2(d.originalPrice);
  rec.discount = discount;
  rec.image = d.image;
  rec.url = `https://www.amazon.com/dp/${asinOf(d.url)}?tag=${TAG}`;
  rec.description = d.description;
  rec.votes = { up: 0, down: 0 };
  rec.ts = ts;
  rec.source = d.source;
  rec.aud = d.aud;
  if (d.gallery && d.gallery.length) rec.gallery = d.gallery;
  if (d.dealNote) rec.dealNote = d.dealNote;
  if (d.code) rec.code = d.code;
  if (d.bonusCode) rec.bonusCode = d.bonusCode;
  return rec;
}

// ---------- main ----------
async function main() {
  if (!payloadPath) throw new Error('usage: node scripts/post-deals.mjs <payload.json> [--dry-run]');
  const payload = JSON.parse(fs.readFileSync(payloadPath, 'utf8'));
  result.window = payload.window || null;
  const dealsIn = Array.isArray(payload.deals) ? payload.deals : [];
  const reviveIn = Array.isArray(payload.reviveIds) ? payload.reviveIds : [];
  const pruneIn = Array.isArray(payload.pruneFreebieIds) ? payload.pruneFreebieIds : [];
  const addFreebiesIn = Array.isArray(payload.addFreebies) ? payload.addFreebies : [];
  if (!dealsIn.length && !reviveIn.length && !pruneIn.length && !addFreebiesIn.length) {
    result.ok = true;
    result.notes.push('Empty payload — nothing to do.');
    return finish();
  }

  const publish = !DRY && !NO_PUBLISH && !SCRATCH;
  if (publish) {
    // Lock against overlapping post runs, and never run while the
    // price checker holds its lock (same data files).
    for (const [file, label] of [[LOCK_FILE, 'another post-deals run'], [CHECKER_LOCK, 'a price check']]) {
      try {
        const st = fs.statSync(file);
        if (Date.now() - st.mtimeMs < 60 * 60 * 1000) {
          throw new Error(`${label} appears to be running (lock under 1h old) — aborting to avoid overlap`);
        }
        fs.rmSync(file);
      } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    fs.mkdirSync(HIDDEN, { recursive: true });
    fs.writeFileSync(LOCK_FILE, String(process.pid));
    process.on('exit', () => { try { fs.rmSync(LOCK_FILE); } catch {} });

    const branch = (await sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
    if (branch !== 'tailored-feed') {
      throw new Error(`must run on branch tailored-feed (currently ${branch}) — aborting`);
    }
    const status = await sh('git', ['status', '--porcelain', '--',
      'feed-data.js', 'shelved-deals.json', 'freebies-data.js']);
    if (status.trim()) {
      throw new Error('data files not clean on tailored-feed — aborting before any change: '
        + status.trim().slice(0, 200));
    }
    await gitNet(['pull', 'origin', 'tailored-feed']);
  }

  // Read current data (after the pull, so validation sees the freshest feed).
  const { header, deals: entries } = parseFeed(fs.readFileSync(FEED_FILE, 'utf8'));
  let shelved = JSON.parse(fs.readFileSync(SHELVED_FILE, 'utf8'));
  const freebiesParsed = parseFreebies(fs.readFileSync(FREEBIES_FILE, 'utf8'));
  const counted = (list) => list.filter((e) => e.obj.id !== EXEMPT_ID).length;
  result.liveCountBefore = counted(entries);

  // Owner purge list: purged records never revive or re-post. Fail-open
  // with a note, same as the price checker.
  const purgedIds = new Set();
  const purgedAsins = new Set();
  if (!SCRATCH) {
    try {
      const r = await fetch(`${API}/ccGetShelfPurges`, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const purges = (await r.json()).purges || [];
      for (const p of purges) {
        const rec = shelved.find((s) => s.id === p.id && s.title === p.title);
        if (rec) {
          purgedIds.add(rec.id);
          const a = asinOf(rec.url);
          if (a) purgedAsins.add(a);
        }
      }
    } catch (e) {
      result.notes.push(`Purge-list fetch failed (${String(e.message || e).slice(0, 120)}) — purge check skipped this run.`);
    }
  }

  const ctx = {
    liveAsins: new Map(entries.map((e) => [asinOf(e.obj.url), e.obj.id]).filter(([a]) => a)),
    shelvedAsins: new Map(shelved.map((s) => [asinOf(s.url), s.id]).filter(([a]) => a)),
    payloadAsins: new Set(),
    purgedAsins,
  };
  // Next ID: max across feed + shelf, ignoring sentinel/test ids
  // (the shelf carries a 999998 delete-proof record — counting it
  // would jump new deals to 999999).
  let nextId = Math.max(
    ...entries.map((e) => e.obj.id),
    ...shelved.map((s) => s.id).filter((id) => id < 900000),
  ) + 1;

  const slots = Math.max(0, CAP - result.liveCountBefore);
  let used = 0;
  const now = Date.now();
  const newEntries = [];

  // Revivals first (they keep their id/votes), then new deals, each in
  // payload order, until the cap slots run out.
  const revivedIds = new Set();
  for (const r of reviveIn) {
    const id = typeof r === 'number' ? r : r && r.id;
    const upd = typeof r === 'object' && r ? r : {};
    const rec = shelved.find((s) => s.id === id);
    const label = rec ? rec.title : `deal ${id}`;
    if (!rec) { result.rejected.push({ title: label, reason: 'revive id not on the shelf' }); continue; }
    if (id === EXEMPT_ID) { result.rejected.push({ title: label, reason: 'deal 1099 is never touched' }); continue; }
    if (rec.shelvedReason === 'Rotated out for fresh deals') {
      result.rejected.push({ title: label, reason: 'rotated out for fresh deals — collector never revives these' });
      continue;
    }
    if (purgedIds.has(id)) {
      result.rejected.push({ title: label, reason: 'owner-purged — never revive' });
      continue;
    }
    if (ctx.liveAsins.has(asinOf(rec.url))) {
      result.rejected.push({ title: label, reason: 'ASIN already live' });
      continue;
    }
    const merged = { ...rec, ...upd, id: rec.id };
    delete merged.shelvedAt; delete merged.shelvedReason; delete merged.lastSeenPrice;
    if (!merged.aud) merged.aud = 'all'; // older shelf records predate aud
    const v = validateDeal(
      { ...merged, originalPrice: upd.originalPrice ?? rec.originalPrice },
      { ...ctx, shelvedAsins: new Map() }, // its own shelf entry is being removed
    );
    if (!v.ok) { result.rejected.push({ title: label, reason: `revival invalid: ${v.reason}` }); continue; }
    if (used >= slots) { result.skippedCap.push({ title: label, reason: `cap ${CAP} reached` }); continue; }
    merged.price = round2(merged.price);
    if (merged.originalPrice != null) merged.originalPrice = round2(merged.originalPrice);
    merged.discount = v.discount;
    merged.url = `https://www.amazon.com/dp/${v.asin}?tag=${TAG}`;
    merged.ts = now + used;
    merged.back = true;
    if (merged.code && merged.bonusCode) delete merged.bonusCode;
    newEntries.push({ obj: merged, changed: true });
    revivedIds.add(id);
    ctx.payloadAsins.add(v.asin);
    ctx.liveAsins.set(v.asin, id);
    used++;
    result.revived.push({ id, asin: v.asin, title: merged.title, price: merged.price, discount: v.discount, back: true });
  }
  if (revivedIds.size) shelved = shelved.filter((s) => !revivedIds.has(s.id));

  for (const d of dealsIn) {
    const label = (d && d.title) || '(untitled)';
    if (d && d.back) {
      result.rejected.push({ title: label, reason: 'back:true deals must come via reviveIds' });
      continue;
    }
    const v = validateDeal(d, ctx);
    if (!v.ok) { result.rejected.push({ title: label, reason: v.reason }); continue; }
    if (used >= slots) { result.skippedCap.push({ title: label, reason: `cap ${CAP} reached` }); continue; }
    const rec = buildRecord(d, nextId, now + used, v.discount);
    newEntries.push({ obj: rec, changed: true });
    ctx.payloadAsins.add(v.asin);
    ctx.liveAsins.set(v.asin, nextId);
    used++;
    result.posted.push({ id: nextId, asin: v.asin, title: rec.title, price: rec.price, discount: v.discount });
    nextId++;
  }

  // Freebies: prune by id, add validated entries (image self-hosted).
  let freebiesKept = freebiesParsed.entries;
  if (pruneIn.length) {
    const pruneSet = new Set(pruneIn);
    const before = freebiesKept.length;
    freebiesKept = freebiesKept.filter((e) => {
      if (pruneSet.has(e.obj.id)) {
        result.prunedFreebies.push({ id: e.obj.id, title: e.obj.title });
        return false;
      }
      return true;
    });
    if (result.prunedFreebies.length < pruneSet.size) {
      result.notes.push(`pruneFreebieIds: ${pruneSet.size - result.prunedFreebies.length} id(s) not found, skipped.`);
    }
    void before;
  }
  if (addFreebiesIn.length) {
    let nextFreebieId = Math.max(0, ...freebiesParsed.entries.map((e) => e.obj.id)) + 1;
    for (const f of addFreebiesIn) {
      const label = (f && f.title) || '(untitled freebie)';
      const bad = !f || !f.title || !f.store || !f.description || !f.howTo
        || !/^https:\/\//.test(f.url || '')
        || !/^img\/[\w.-]+$/.test(f.image || '')
        || (f.expires != null && !/^\d{4}-\d{2}-\d{2}$/.test(f.expires));
      if (bad) { result.rejected.push({ title: label, reason: 'freebie missing/invalid fields (image must be self-hosted img/…)' }); continue; }
      if (!fs.existsSync(path.join(REPO, f.image))) {
        result.rejected.push({ title: label, reason: `freebie image ${f.image} not in repo — download it first` });
        continue;
      }
      const rec = {
        id: nextFreebieId++, ts: now, title: f.title, store: f.store, image: f.image,
        description: f.description, url: f.url, expires: f.expires ?? null,
        votes: { up: 0, down: 0 }, howTo: f.howTo,
      };
      freebiesKept = [...freebiesKept, { obj: rec, raw: JSON.stringify(rec, null, 4) }];
      result.addedFreebies.push({ id: rec.id, title: rec.title });
    }
  }

  const allEntries = [...entries, ...newEntries];
  result.liveCountAfter = counted(allEntries);
  result.changed = newEntries.length > 0
    || result.prunedFreebies.length > 0 || result.addedFreebies.length > 0;

  if (!result.changed) {
    result.ok = true;
    result.notes.push('Nothing passed validation / no slots — no files changed.');
    return finish();
  }

  const newFeed = newEntries.length ? serializeFeed(header, allEntries) : null;
  const newShelved = revivedIds.size ? JSON.stringify(shelved, null, 1) + '\n' : null;
  const freebiesChanged = result.prunedFreebies.length > 0 || result.addedFreebies.length > 0;
  const newFreebies = freebiesChanged ? serializeFreebies(freebiesParsed, freebiesKept) : null;

  // Validate would-be files in a temp dir before touching the repo.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-post-'));
  try {
    if (newFeed) {
      fs.writeFileSync(path.join(tmp, 'feed-data.js'), newFeed);
      await sh('node', ['--check', path.join(tmp, 'feed-data.js')], { cwd: tmp });
      const check = loadDealsFromText(newFeed);
      if (check.length !== allEntries.length) {
        throw new Error(`feed count mismatch: ${check.length} vs ${allEntries.length}`);
      }
    }
    if (newShelved) JSON.parse(newShelved);
    if (newFreebies) {
      fs.writeFileSync(path.join(tmp, 'freebies-data.js'), newFreebies);
      await sh('node', ['--check', path.join(tmp, 'freebies-data.js')], { cwd: tmp });
      const check = loadFreebiesFromText(newFreebies);
      if (check.length !== freebiesKept.length) {
        throw new Error(`freebies count mismatch: ${check.length} vs ${freebiesKept.length}`);
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  if (DRY) {
    result.ok = true;
    result.notes.push('Dry run — validated, nothing written, nothing published.');
    return finish();
  }

  // Write files.
  const changedFiles = [];
  if (newFeed) { fs.writeFileSync(FEED_FILE, newFeed); changedFiles.push('feed-data.js'); }
  if (newShelved) { fs.writeFileSync(SHELVED_FILE, newShelved); changedFiles.push('shelved-deals.json'); }
  if (newFreebies) {
    fs.writeFileSync(FREEBIES_FILE, newFreebies);
    changedFiles.push('freebies-data.js');
    for (const f of result.addedFreebies) {
      const rec = freebiesKept.find((e) => e.obj.id === f.id);
      if (rec && rec.obj.image) changedFiles.push(rec.obj.image);
    }
  }
  for (const f of changedFiles.filter((x) => x.endsWith('.js'))) {
    await sh('node', ['--check', path.join(REPO, f)]);
  }

  if (!publish) {
    result.ok = true;
    result.notes.push(SCRATCH
      ? 'Scratch repo — files written, no git/publish.'
      : '--no-publish — files written in the repo, NOT committed or pushed.');
    return finish();
  }

  // Commit + push tailored-feed + preview (checker pattern).
  const parts = [];
  if (result.posted.length) parts.push(`post deals ${result.posted.map((p) => p.id).join(', ')}`);
  if (result.revived.length) parts.push(`revive ${result.revived.map((p) => p.id).join(', ')} (BACK AGAIN)`);
  if (result.prunedFreebies.length) parts.push(`prune freebie ${result.prunedFreebies.map((p) => p.id).join(', ')}`);
  if (result.addedFreebies.length) parts.push(`add freebie ${result.addedFreebies.map((p) => p.id).join(', ')}`);
  const commitMsg = `${result.window ? result.window[0].toUpperCase() + result.window.slice(1) + ' batch' : 'Batch'} (script): ${parts.join('; ')}`;
  await sh('git', ['add', ...changedFiles]);
  await sh('git', ['commit', '-m', commitMsg]);
  result.commit = (await sh('git', ['rev-parse', 'HEAD'])).trim();
  try {
    await gitNet(['push', 'origin', 'tailored-feed']);
  } catch (e) {
    await gitNet(['pull', '--rebase', 'origin', 'tailored-feed']);
    await gitNet(['push', 'origin', 'tailored-feed']);
    result.commit = (await sh('git', ['rev-parse', 'HEAD'])).trim();
  }
  await gitNet(['push', 'preview', 'tailored-feed:main']);

  const headFiles = {};
  for (const f of changedFiles.filter((x) => !x.startsWith('img/'))) {
    headFiles[f] = await sh('git', ['show', `HEAD:${f}`]);
  }
  const pollMatch = async (url, expected) => {
    for (let i = 0; i < 18; i++) {
      try { if (await fetchText(url) === expected) return true; } catch {}
      await sleep(10000);
    }
    return false;
  };
  result.previewVerified = true;
  for (const [f, content] of Object.entries(headFiles)) {
    if (!await pollMatch(`${PREVIEW_BASE}/${f}`, content)) result.previewVerified = false;
  }
  if (!result.previewVerified) {
    throw new Error('preview site did not serve the new data files within ~3 minutes (commit is pushed; live landing not attempted)');
  }

  // Land the identical data change on live main via a clean worktree
  // of origin/main. Data files only — index.html is never copied from
  // tailored-feed (main's copy is ahead); only the snapshot block
  // inside main's own index.html is regenerated.
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-main-'));
  fs.rmSync(wt, { recursive: true, force: true });
  try {
    await gitNet(['fetch', 'origin', 'main']);
    await sh('git', ['worktree', 'add', wt, 'origin/main']);
    let cherryOk = false;
    try {
      await sh('git', ['cherry-pick', result.commit], { cwd: wt });
      cherryOk = true;
    } catch (e) {
      try { await sh('git', ['cherry-pick', '--abort'], { cwd: wt }); } catch {}
    }
    if (!cherryOk) {
      for (const f of changedFiles) {
        const content = await sh('git', ['show', `HEAD:${f}`]);
        fs.mkdirSync(path.dirname(path.join(wt, f)), { recursive: true });
        fs.writeFileSync(path.join(wt, f), content);
      }
      await sh('git', ['add', ...changedFiles], { cwd: wt });
      await sh('git', ['commit', '-m', commitMsg], { cwd: wt });
    }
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
  result.liveVerified = true;
  for (const f of Object.keys(headFiles)) {
    const mainContent = await sh('git', ['show', `origin/main:${f}`]);
    if (!await pollMatch(`${LIVE_BASE}/${f}`, mainContent)) result.liveVerified = false;
  }
  if (!result.liveVerified) {
    result.failure = 'Batch verified on the preview but did NOT reach the live site (commoncentsdeals.com) within ~3 minutes of polling.';
    finish();
    process.exitCode = 1;
    return;
  }
  result.ok = true;
  return finish();
}

function finish() {
  if (!DRY && !SCRATCH) {
    try {
      fs.mkdirSync(HIDDEN, { recursive: true });
      fs.writeFileSync(RESULT_FILE, JSON.stringify(result, null, 2) + '\n');
    } catch {}
  }
  const lines = [];
  lines.push(`CommonCents post-deals${DRY ? ' (DRY RUN — nothing written)' : ''}: `
    + `${result.posted.length} posted, ${result.revived.length} revived, `
    + `${result.prunedFreebies.length} freebies pruned, ${result.addedFreebies.length} freebies added, `
    + `${result.skippedCap.length} skipped at cap, ${result.rejected.length} rejected. `
    + `Live counted ${result.liveCountBefore} -> ${result.liveCountAfter}.`);
  for (const p of result.posted) lines.push(`Posted: deal ${p.id} (${p.title}) $${commaPrice(p.price)} (${p.discount}% off).`);
  for (const p of result.revived) lines.push(`Revived BACK AGAIN: deal ${p.id} (${p.title}) $${commaPrice(p.price)} (${p.discount}% off).`);
  for (const p of result.prunedFreebies) lines.push(`Pruned freebie ${p.id} (${p.title}).`);
  for (const p of result.addedFreebies) lines.push(`Added freebie ${p.id} (${p.title}).`);
  for (const p of result.skippedCap) lines.push(`Skipped at cap: ${p.title}.`);
  for (const p of result.rejected) lines.push(`Rejected: ${p.title} — ${p.reason}.`);
  if (result.previewVerified) lines.push('Verified on the preview site.');
  if (result.liveVerified) lines.push('Verified on the live site (commoncentsdeals.com).');
  for (const n of result.notes) lines.push(`Note: ${n}`);
  if (result.failure) lines.push(`FAILED: ${result.failure}`);
  console.log(lines.join('\n'));
  console.log('RESULT_JSON ' + JSON.stringify(result));
}

main().catch((e) => {
  result.ok = false;
  result.failure = String((e && e.message) || e).slice(0, 600);
  finish();
  process.exit(1);
});
