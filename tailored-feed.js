// CommonCents tailored feed — the site's differentiator.
//
// A visitor picks the things they care about (Tech, Tools, Baby & Kids,
// ...). Their homepage then shows ONLY deals matching their interests,
// gathered from all the deal sites we collect — one place, no wading
// through everything else. Choices are saved on the visitor's own device
// (no account needed); signed-in visitors get the same picks saved to
// their account instead (see auth.js). Changeable anytime.
//
// Layout: the chip picker invites ONCE — it starts open only for a
// first-time visitor (no saved picks, never dismissed). Pressing Done
// records the dismissal (localStorage ccPickerDone); from then on —
// and whenever picks exist — the picker stays tucked away on every
// load, and category clicks never reopen it. The feed's status lives
// in the sidebar's "Your Feed" widget instead (picks + deal count and
// a Change button that reopens the picker). The phone menu panel
// carries the same way back in — a "Change my picks" row at its top
// (owner, 2026-11-29): the sidebar is hidden on phones, so without
// it a phone visitor who had tapped Done could never change their
// picks again, signed in or not. Jumping back to My Feed
// lives in the Categories lists: a "My Feed" row tops both the sidebar
// list and the top nav whenever the visitor has picks (user's design,
// 2026-11-10 — it sits where people already go to filter, instead of
// a button in the widget that read as clutter). Every interest
// renders a chip in the picker
// at all times — including sections with no deals right now — because
// the picker is where a visitor makes a standing choice, deals or
// no deals.
//
// Also the on-site half of deal alerts: deals collected since your last
// visit get a "NEW DEAL" badge. (Email alerts are a later add-on.)
//
// Matching rules (kept strict — a polluted feed kills the whole idea):
// - A collected deal's interest comes from the collector's own category
//   (deal.fc, verbatim) plus title keywords — never from a guessed
//   display category.
// - Site-native deals (no fc) match by their site category + keywords.
// - Short keywords match on word boundaries, so "toy" doesn't catch
//   "Toyota" and "tablet" (removed) can't catch melatonin "tablets".
(function () {
    var INTERESTS = [
        { key: 'tech',     label: 'Tech & Electronics', cats: ['tech'],      kw: ['tv', 'oled', 'laptop', 'headphone', 'earbud', 'airpods', 'iphone', 'ipad', 'galaxy', 'monitor', 'speaker', 'kindle', 'echo', 'alexa', 'ps5', 'xbox', 'nintendo', 'camera', 'drone', 'smartwatch', 'ssd', 'keyboard', 'soundbar', 'router', 'carplay', 'android tablet', 'galaxy tab', 'fire hd', 'usb charger', 'charging cable', 'power bank'] },
        { key: 'tools',    label: 'Tools & DIY',        cats: ['tools'],     kw: ['drill', 'dewalt', 'craftsman', 'milwaukee', 'makita', 'ryobi', 'saw', 'wrench', 'socket', 'diy'] },
        { key: 'home',     label: 'Home & Kitchen',     cats: ['household'], kw: ['vacuum', 'kitchen', 'mixer', 'blanket', 'lamp', 'chair', 'mattress', 'air fryer', 'cookware', 'towel', 'storage', 'kitchenaid', 'dyson', 'tumbler', 'mug'] },
        { key: 'food',     label: 'Groceries & Food',   cats: ['groceries'], kw: ['protein', 'snack', 'coffee', 'chocolate', 'cereal', 'nuts', 'grocery'] },
        { key: 'baby',     label: 'Baby & Kids',        cats: ['kids'],      kw: ['baby', 'toddler', 'kids', 'children', 'diaper', 'stroller', 'lego', 'toy', 'infant', 'nursery', 'crayola'] },
        { key: 'beauty',   label: 'Health & Beauty',    cats: ['beauty'],    kw: ['skincare', 'makeup', 'shampoo', 'beauty', 'serum', 'lotion', 'toothbrush', 'vitamin', 'melatonin', 'supplement'] },
        { key: 'clothing', label: 'Clothing & Shoes',   cats: ['clothing'],  kw: ['shoes', 'sneakers', 'jacket', 'boots', 'hoodie', 'jeans', 'nike', 'adidas', 'sweater'] },
        { key: 'pets',     label: 'Pets',               cats: ['pets'],      kw: ['dog', 'cat', 'pet', 'litter', 'puppy', 'kitten', 'aquarium'] },
        // Free Stuff is a pick too (owner, 2026-11-15): it matches NO
        // deals — deliberately no cats/kw, so dealInterests() never tags
        // a deal with it. The pick instead tells app.js renderDeals to
        // append the live freebies (freebies-data.js) to My Feed, and
        // matchCount() adds them so the counts stay truthful. The key
        // rides ccInterests like every other pick; the server allow-list
        // (CC_INTEREST_KEYS) carries it too.
        { key: 'freebies', label: 'Free Stuff',         cats: [],            kw: [] },
        // General is pickable too (user ruling, 2026-11-10): deals the
        // collector files as General matched NO interest, so they could
        // never appear in any My Feed — even for a visitor who picked
        // everything. It matches by filing only (fc/cats), deliberately
        // no keywords, so it stays exactly the General pile, no more.
        { key: 'general',  label: 'General',            cats: ['general'],   kw: [] }
    ];
    // Collector category (verbatim) -> interest key.
    var FC2KEY = { 'Tech': 'tech', 'Tools': 'tools', 'Household': 'home', 'Groceries': 'food', 'Kids': 'baby', 'Beauty': 'beauty', 'Clothing': 'clothing', 'Pets': 'pets', 'General': 'general' };

    function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

    // Logo-tap landing (owner, 2026-11-22): a logo tap reloads the
    // page (CC_FEED.goLogoHome + the app.js logo handler), and the
    // reader was wherever they were — often the bottom — when they
    // tapped. Browsers restore that scroll position across a reload,
    // stranding the reader at the bottom of the fresh page. The tap
    // leaves a one-shot note (sessionStorage ccLogoTop); when it's
    // here, this load starts at the top instead.
    try {
        if (sessionStorage.getItem('ccLogoTop') === '1') {
            sessionStorage.removeItem('ccLogoTop');
            if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
            window.scrollTo(0, 0);
            document.addEventListener('DOMContentLoaded', function () { window.scrollTo(0, 0); });
        }
    } catch (e) {}
    function getInterests() {
        try { return JSON.parse(lsGet('ccInterests') || '[]'); }
        catch (e) { return []; }
    }
    // Drop saved picks whose section no longer exists (Gifts for Him/Her
    // were removed 2026-11-03) so stale saved feeds clean themselves up.
    (function sanitizePicks() {
        var cur = getInterests();
        var clean = cur.filter(function (k) {
            return INTERESTS.some(function (i) { return i.key === k; });
        });
        if (clean.length !== cur.length) lsSet('ccInterests', JSON.stringify(clean));
    })();
    function labelFor(key) {
        for (var i = 0; i < INTERESTS.length; i++) if (INTERESTS[i].key === key) return INTERESTS[i].label;
        return key;
    }
    function norm(s) { return (s || '').toLowerCase().replace(/’/g, "'"); }
    function kwHit(t, kw) {
        if (kw.indexOf(' ') !== -1 || kw.indexOf("'") !== -1) return t.indexOf(kw) !== -1;
        return new RegExp('(^|[^a-z0-9])' + kw + 's?([^a-z0-9]|$)').test(t);
    }
    function dealInterests(deal) {
        var out = {};
        if (deal.fc && FC2KEY[deal.fc]) out[FC2KEY[deal.fc]] = true;
        var t = norm(deal.title);
        INTERESTS.forEach(function (it) {
            if (!deal.fc && it.cats.indexOf(deal.category) !== -1) { out[it.key] = true; return; }
            for (var i = 0; i < it.kw.length; i++) {
                if (kwHit(t, it.kw[i])) { out[it.key] = true; break; }
            }
        });
        return out;
    }

    // Feed-view memory: the visitor's chosen view — My Feed ('mine') or
    // a browse category — persists on this device (ccFeedView). Without
    // it, every reload re-derived the view from "has picks = My Feed",
    // so someone who clicked All Deals was thrown back into My Feed on
    // the next visit and had to flip back with "Back to my feed" every
    // time. The saved view wins when it exists; only a first-time
    // visitor (nothing saved) gets the derived default. Signed-in
    // visitors use the same local persistence — the view is NOT part of
    // the account.
    var VIEW_KEY = 'ccFeedView';
    function loadSavedView() {
        try {
            var v = JSON.parse(lsGet(VIEW_KEY) || 'null');
            if (!v || (v.mode !== 'mine' && v.mode !== 'browse')) return null;
            if (typeof v.category !== 'string' || !v.category) v.category = 'all';
            return v;
        } catch (e) { return null; }
    }
    var savedView = loadSavedView();
    var viewCategory = savedView ? savedView.category : 'all';
    function saveView() {
        lsSet(VIEW_KEY, JSON.stringify({ mode: mode, category: viewCategory }));
    }

    // 'mine' with zero picks is not a real view — it sanitizes to browse.
    var mode = savedView
        ? (savedView.mode === 'mine' && getInterests().length ? 'mine' : 'browse')
        : (getInterests().length ? 'mine' : 'browse');
    // A saved view pairing My Feed with a special surface (Free Stuff /
    // Saved) is contradictory: those are separate surfaces, not feed
    // categories, and renderDeals swaps them in by category alone —
    // which is how the pre-fix My Feed rows could save exactly this
    // state (owner report, 2026-11-15). My Feed wins; the browse half
    // falls back to All Deals so the startup restore lands on the feed.
    if (mode === 'mine' && (viewCategory === 'freebies' || viewCategory === 'saved')) {
        viewCategory = 'all';
    }
    // The picker invites once: it starts open only when the visitor has
    // no saved picks AND has never pressed Done (ccPickerDone). After
    // that it stays tucked away — only the explicit Change buttons
    // (sidebar widget / avatar menu) ever reopen it.
    var expanded = getInterests().length === 0 && lsGet('ccPickerDone') !== '1';
    var prevVisit = parseInt(lsGet('ccLastVisit') || '0', 10) || 0;
    lsSet('ccLastVisit', String(Date.now()));

    // Deals the visitor has actually opened. Opening a deal clears its
    // NEW DEAL badge immediately and for good (persisted here) —
    // app.js calls CC_FEED.markSeen() from openModal().
    var seenDeals = new Set();
    try {
        (JSON.parse(lsGet('ccSeenDeals') || '[]') || []).forEach(function (id) { seenDeals.add(id); });
    } catch (e) {}
    // Prune ids whose deals have left the inventory, so the stored set
    // stays small as deals come and go.
    if (typeof deals !== 'undefined' && Array.isArray(deals)) {
        var liveIds = new Set(deals.map(function (d) { return d.id; }));
        var keptSeen = [...seenDeals].filter(function (id) { return liveIds.has(id); });
        if (keptSeen.length !== seenDeals.size) {
            seenDeals = new Set(keptSeen);
            lsSet('ccSeenDeals', JSON.stringify(keptSeen));
        }
    }

    // Revived deals the visitor has opened SINCE they came back:
    // {dealId: revival ts}. A BACK AGAIN badge shows until the visitor
    // opens the deal after its latest revival — opening it before it
    // was shelved does not count (owner, 2026-12-13: the Fire TV Stick
    // came back and showed no badge because the account remembered an
    // opening from before the shelving). Keyed by the revival stamp,
    // so a deal revived a second time badges again.
    var backSeen = {};
    try {
        var parsedBackSeen = JSON.parse(lsGet('ccBackSeen') || '{}');
        if (parsedBackSeen && typeof parsedBackSeen === 'object' && !Array.isArray(parsedBackSeen)) backSeen = parsedBackSeen;
    } catch (e) {}
    function dealTs(deal) {
        var ts = (typeof deal.ts === 'number') ? deal.ts : Date.parse(deal.ts || '');
        return isNaN(ts) ? 0 : ts;
    }

    // The deals currently carrying a NEW DEAL badge. A deal joins
    // this set when it appears on the site (it was not in the snapshot
    // of deal ids stored at the visitor's previous load) and leaves it
    // ONLY when the visitor opens that deal — never just because a
    // page loaded. Badges used to be
    // computed straight from the visit clock, which advances on every
    // load, so all unopened badges vanished at once on the next visit
    // (user's complaint, 2026-11-10): he wants each card's badge to go
    // away only when he opens THAT card. Persisted, so a badge survives
    // reloads indefinitely until its own deal is opened.
    var newBadges = new Set();
    try {
        (JSON.parse(lsGet('ccNewBadges') || '[]') || []).forEach(function (id) { newBadges.add(id); });
    } catch (e) {}
    if (typeof deals !== 'undefined' && Array.isArray(deals)) {
        var liveBadgeIds = new Set(deals.map(function (d) { return d.id; }));
        // Union in this visit's new arrivals. The rule is per-card and
        // clock-free (owner's design, restated 2026-11-25): a deal gets
        // the badge if it was NOT on the site at the visitor's last
        // page load and the visitor hasn't opened it — full stop. The
        // old rule compared the deal's posted-time to the last-visit
        // clock, so a deal that reached the site between visits (e.g.
        // landed late from the preview) could carry a timestamp older
        // than the visitor's last look and never badge at all.
        var prevSnapshot = [];
        try {
            prevSnapshot = JSON.parse(lsGet('ccFeedSnapshot') || '[]') || [];
        } catch (e) {}
        var prevSnapshotSet = new Set(prevSnapshot);
        if (!prevSnapshot.length && prevVisit > 0) {
            // First load under the snapshot rule for a returning
            // visitor (no snapshot stored yet, but a last-visit clock
            // exists): seed the snapshot with everything except the
            // last day's arrivals, so today's new deals still badge
            // without badging the whole back catalog at once.
            var dayAgo = Date.now() - 24 * 3600 * 1000;
            deals.forEach(function (d) {
                var ts = (typeof d.ts === 'number') ? d.ts : Date.parse(d.ts || '');
                if (isNaN(ts) || ts < dayAgo) prevSnapshotSet.add(d.id);
            });
        }
        deals.forEach(function (d) {
            if (!prevSnapshotSet.has(d.id) && !seenDeals.has(d.id)) newBadges.add(d.id);
        });
        // Prune: only deals still in the inventory and not yet opened
        // keep their badge.
        var keptBadges = [...newBadges].filter(function (id) {
            return liveBadgeIds.has(id) && !seenDeals.has(id);
        });
        newBadges = new Set(keptBadges);
        lsSet('ccNewBadges', JSON.stringify(keptBadges));
        // Remember exactly which deals were on the site at this load;
        // the next load badges whatever wasn't here.
        lsSet('ccFeedSnapshot', JSON.stringify([...liveBadgeIds]));
    }

    // Freebies get the same seen treatment as deals (owner request,
    // 2026-11-16): a freebie carries a NEW badge until the visitor
    // opens it, then the badge is gone for good — the mark simply
    // means "you haven't opened this one yet", exactly the promise
    // the deal badges make. Freebies carry no posted-time stamp, so
    // there is no arrival bookkeeping: unopened is new, opened is
    // seen, persisted on the device.
    var seenFreebies = new Set();
    try {
        (JSON.parse(lsGet('ccSeenFreebies') || '[]') || []).forEach(function (id) { seenFreebies.add(id); });
    } catch (e) {}
    if (typeof freebies !== 'undefined' && Array.isArray(freebies)) {
        // Prune ids whose freebies have left the list, so the stored
        // set stays small as freebies come and go.
        var liveFIds = new Set(freebies.map(function (f) { return f.id; }));
        var keptSeenF = [...seenFreebies].filter(function (id) { return liveFIds.has(id); });
        if (keptSeenF.length !== seenFreebies.size) {
            seenFreebies = new Set(keptSeenF);
            lsSet('ccSeenFreebies', JSON.stringify(keptSeenF));
        }
    }

    // Audience preference (owner, 2026-11-14): a visitor can say "show
    // me deals for Men / Women / Everyone" so a man isn't wading through
    // ladies' cosmetics and a woman isn't wading through men's grooming.
    // Every deal carries an `aud` tag ('men' | 'women' | 'all'); the
    // preference only ever hides the opposite audience's tagged deals —
    // 'all' deals always show, and sponsored posts bypass the filter
    // just like they bypass the picks filter. Saved on the device only
    // (ccAudience); default 'everyone' = no filtering.
    var AUD_KEY = 'ccAudience';
    var AUDIENCES = [
        { key: 'everyone', label: 'Everyone' },
        { key: 'men',      label: 'Men' },
        { key: 'women',    label: 'Women' }
    ];
    function getAudience() {
        var a = lsGet(AUD_KEY);
        return (a === 'men' || a === 'women') ? a : 'everyone';
    }
    function matchAudience(deal) {
        var a = getAudience();
        if (a === 'everyone') return true;
        if (deal.sponsored === true) return true;
        var aud = deal.aud || 'all';
        return a === 'men' ? aud !== 'women' : aud !== 'men';
    }

    function notifyChange() {
        if (window.CC_AUTH && CC_AUTH.noteInterestsChanged) {
            try { CC_AUTH.noteInterestsChanged(getInterests()); } catch (e) {}
        }
    }

    // The opened-deals state, for the account sync (owner request,
    // 2026-11-16): signed in, the deals/freebies you've opened follow
    // your account, so a deal read on your phone doesn't still say
    // NEW DEAL on your computer. auth.js pushes changes up
    // (noteSeenChanged) and folds the account's set back in at
    // sign-in (applyAccountSeen) — always by union, since opening is
    // one-way and a union can never resurrect a badge wrongly.
    function getSeenState() {
        return { deals: [...seenDeals], freebies: [...seenFreebies] };
    }
    function notifySeenChanged() {
        if (window.CC_AUTH && CC_AUTH.noteSeenChanged) {
            try { CC_AUTH.noteSeenChanged(getSeenState()); } catch (e) {}
        }
    }
    // Mirrors app.js isDealExpired: only deals marked dead are
    // expired — never age alone. The tailored feed shows live deals.
    function isExpired(d) {
        return d.dead === true;
    }

    function countFor(key) {
        if (typeof deals === 'undefined') return 0;
        return deals.filter(function (d) {
            if (isExpired(d)) return false;
            return dealInterests(d)[key] === true;
        }).length;
    }

    // Live freebies, by the same ET-date expiry rule app.js renders
    // them by (!expires, or expires >= today in Eastern Time).
    function liveFreebieCount() {
        if (typeof freebies === 'undefined' || !Array.isArray(freebies)) return 0;
        var today;
        try {
            today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        } catch (e) {
            today = new Date().toISOString().slice(0, 10);
        }
        return freebies.filter(function (f) { return !f.expires || f.expires >= today; }).length;
    }

    function matchCount() {
        if (typeof deals === 'undefined') return 0;
        var mine = getInterests();
        var n = deals.filter(function (d) {
            if (isExpired(d)) return false;
            if (d.sponsored === true) return true;
            var di = dealInterests(d);
            return mine.some(function (k) { return di[k]; });
        }).length;
        // The Free Stuff pick brings the freebies themselves into the
        // feed (renderDeals appends them), so they count here too —
        // otherwise a Free-Stuff-only feed would report "0 for you"
        // while showing every freebie.
        if (mine.indexOf('freebies') !== -1) n += liveFreebieCount();
        return n;
    }

    // Consulted by app.js renderDeals()/createDealCard() and auth.js.
    window.CC_FEED = {
        mode: function () { return mode; },
        match: function (deal) {
            if (mode !== 'mine') return true;
            if (isExpired(deal)) return false;
            // Sponsored posts appear in every feed, picks or not —
            // disclosed in the feed picker and the Terms.
            if (deal.sponsored === true) return true;
            var mine = getInterests();
            var d = dealInterests(deal);
            return mine.some(function (k) { return d[k]; });
        },
        isNew: function (deal) {
            if (seenDeals.has(deal.id)) return false;
            return newBadges.has(deal.id);
        },
        isBack: function (deal) {
            // A deal that came BACK from the shelf (owner, 2026-11-23):
            // its badge reads BACK AGAIN instead of NEW DEAL — it isn't
            // new, it's back. The record carries back:true, set when it
            // was brought back. The badge shows until the visitor opens
            // the deal AFTER this revival (owner, 2026-12-13) — an
            // opening from before the shelving, even one the account
            // sync remembers, must not suppress it.
            if (!deal || deal.back !== true) return false;
            return backSeen[deal.id] !== dealTs(deal);
        },
        markSeen: function (deal) {
            if (!deal || deal.id == null) return;
            var changed = false;
            if (!seenDeals.has(deal.id)) {
                seenDeals.add(deal.id);
                lsSet('ccSeenDeals', JSON.stringify([...seenDeals]));
                changed = true;
            }
            // Opening the deal retires its badge for good.
            if (newBadges.delete(deal.id)) {
                lsSet('ccNewBadges', JSON.stringify([...newBadges]));
                changed = true;
            }
            // Opening a revived deal retires its BACK AGAIN badge for
            // this revival (keyed by the revival stamp).
            if (deal.back === true && backSeen[deal.id] !== dealTs(deal)) {
                backSeen[deal.id] = dealTs(deal);
                lsSet('ccBackSeen', JSON.stringify(backSeen));
                changed = true;
            }
            if (changed) notifySeenChanged();
        },
        isNewFreebie: function (f) {
            if (!f || f.id == null) return false;
            return !seenFreebies.has(f.id);
        },
        markFreebieSeen: function (f) {
            if (!f || f.id == null) return;
            if (!seenFreebies.has(f.id)) {
                seenFreebies.add(f.id);
                lsSet('ccSeenFreebies', JSON.stringify([...seenFreebies]));
                notifySeenChanged();
            }
        },
        getSeenState: getSeenState,
        // Sign-in union merge (auth.js calls this with the union of
        // the account's opened ids and this device's): fold the ids
        // in, retire the matching NEW badges, persist, repaint, and
        // push the merged set back up so the account holds the union.
        applyAccountSeen: function (state) {
            if (!state) return;
            var changed = false;
            (Array.isArray(state.deals) ? state.deals : []).forEach(function (id) {
                if (!seenDeals.has(id)) { seenDeals.add(id); changed = true; }
                if (newBadges.delete(id)) changed = true;
            });
            (Array.isArray(state.freebies) ? state.freebies : []).forEach(function (id) {
                if (!seenFreebies.has(id)) { seenFreebies.add(id); changed = true; }
            });
            if (!changed) return;
            lsSet('ccSeenDeals', JSON.stringify([...seenDeals]));
            lsSet('ccNewBadges', JSON.stringify([...newBadges]));
            lsSet('ccSeenFreebies', JSON.stringify([...seenFreebies]));
            if (typeof window.renderDeals === 'function') { try { window.renderDeals(); } catch (e) {} }
            notifySeenChanged();
        },
        getInterests: getInterests,
        getAudience: getAudience,
        matchAudience: matchAudience,
        // app.js calls this after it (re)paints the sidebar category
        // counts, so the My Feed row's badge/visibility track deals
        // loaded after the first paint too.
        refreshMyFeedNav: function () { paintMyFeedNav(); },
        // The browse category half of the saved view; app.js restores it
        // at startup (and validates it against the actual nav links).
        savedCategory: function () { return viewCategory; },
        // The header logo's promise (owner, 2026-11-15): tapping the
        // CommonCents name ALWAYS lands on the front page — All Deals.
        // The logo used to be a plain link home: the click reloaded
        // the page and the saved-view restore above put the visitor
        // straight back where they were (Saved, My Feed, a category),
        // so the logo appeared to do nothing. app.js calls this on a
        // logo tap, then setCategory('all') repaints and re-renders;
        // the reset is persisted too, so even a later reload lands on
        // the front page.
        goHome: function () {
            mode = 'browse';
            viewCategory = 'all';
            saveView();
            paintAll();
        },
        // The header logo's promise, updated (owner, 2026-11-22 —
        // supersedes the 2026-11-15 goHome reset above): tapping the
        // CommonCents name is the "take me home, fresh" gesture. Home
        // is My Feed when the visitor has picks — that's the page
        // they built for themselves — and All Deals when they don't.
        // This only records the destination (the saved view, so the
        // startup restore agrees); app.js follows it with a REAL page
        // reload, so what lands on screen is the deals as they stand
        // now — not the ones from when the tab was opened. (His
        // morning routine: leave the tab open overnight, tap the
        // name, see today's deals — the in-place reset never
        // re-fetched anything, so he kept seeing yesterday's page,
        // and in All Deals instead of his feed.)
        goLogoHome: function () {
            mode = getInterests().length ? 'mine' : 'browse';
            viewCategory = 'all';
            saveView();
            paintAll();
        },
        setInterests: function (keys, fromAccount) {
            var valid = (keys || []).filter(function (k) {
                return INTERESTS.some(function (i) { return i.key === k; });
            });
            lsSet('ccInterests', JSON.stringify(valid));
            mode = valid.length ? 'mine' : 'browse';
            if (fromAccount) {
                // An account sync is not a view choice: a saved view on
                // this device still wins over the picks-derived mode.
                var sv = loadSavedView();
                if (sv) mode = (sv.mode === 'mine' && valid.length) ? 'mine' : 'browse';
            } else {
                // An explicit local apply of picks IS entering (or
                // leaving) My Feed — it becomes the saved view.
                saveView();
            }
            // Applying picks (e.g. an account sync) must never pop the
            // picker open for someone who has picks or already dismissed
            // the invite.
            expanded = valid.length === 0 && lsGet('ccPickerDone') !== '1';
            if (!fromAccount) notifyChange();
            paintAll();
            if (typeof renderDeals === 'function') renderDeals();
        }
    };

    var els = {};
    // The "My Feed" rows in the Categories lists (sidebar + top nav,
    // marked data-myfeed). They exist only while the visitor has picks:
    // no picks, no row anywhere. The sidebar row also carries the
    // .cat-count badge with the number matching the picks —
    // matchCount(), the same matching the My Feed view itself
    // uses — shown even when that number is 0. Active painting agrees
    // with the view on screen: in My Feed the rows are active and the
    // category links are not; browsing, the selected category is.
    // app.js setCategory paints the category half of that too — this
    // keeps both halves consistent on the paths that never call
    // setCategory (entering/leaving My Feed from the picker, and the
    // saved-view restore at startup).
    function paintMyFeedNav() {
        if (!els.myFeedRows || !els.myFeedRows.length) return;
        var mine = getInterests();
        var has = mine.length > 0;
        var inMine = has && mode === 'mine';
        els.myFeedRows.forEach(function (row) {
            var wrap = row.closest('li') || row;
            wrap.style.display = has ? '' : 'none';
            row.classList.toggle('active', inMine);
        });
        var cc = 'all';
        try { if (typeof currentCategory !== 'undefined' && currentCategory) cc = currentCategory; } catch (e) {}
        document.querySelectorAll('.main-nav a[data-category], .category-list a[data-category], .mobile-nav-panel a[data-category]').forEach(function (l) {
            l.classList.toggle('active', !inMine && l.getAttribute('data-category') === cc);
        });
        if (els.myFeedBadgeHost) {
            var badge = els.myFeedBadgeHost.querySelector('.cat-count');
            if (has) {
                if (!badge) {
                    badge = document.createElement('span');
                    badge.className = 'cat-count';
                    els.myFeedBadgeHost.appendChild(badge);
                }
                badge.textContent = matchCount();
            } else if (badge) {
                badge.remove();
            }
        }
        // The phone panel's My Feed row carries the same count
        // (owner, 2026-11-15: "my feed could have the numbers next
        // to it") — same badge, same number as the sidebar's.
        if (els.myFeedPanelHost) {
            var pBadge = els.myFeedPanelHost.querySelector('.cat-count');
            if (has) {
                if (!pBadge) {
                    pBadge = document.createElement('span');
                    pBadge.className = 'cat-count';
                    els.myFeedPanelHost.appendChild(pBadge);
                }
                pBadge.textContent = matchCount();
            } else if (pBadge) {
                pBadge.remove();
            }
        }
    }

    function paintAll() {
        if (!els.picker) return;
        var mine = getInterests();
        // When the Free Stuff pick is on, matchCount() includes the
        // live freebies — so the wording must say so (owner rule,
        // 2026-11-15: the numbers must match what you see, and the
        // label must match the number).
        var fbUnit = (mine.indexOf('freebies') !== -1 && liveFreebieCount() > 0) ? ' & freebies' : '';
        els.picker.classList.toggle('slim', !expanded);
        // Sidebar "Your Feed" widget text + buttons
        if (els.widgetText) {
            if (mode === 'mine' && mine.length) {
                var n = matchCount();
                els.widgetText.textContent = mine.map(labelFor).join(' + ')
                    + ' — ' + n + ' deal' + (n === 1 ? '' : 's') + fbUnit + ' for you';
            } else if (mine.length) {
                els.widgetText.textContent = 'Browsing everything — your picks are saved.';
            } else {
                els.widgetText.textContent = 'Pick the categories you care about and your homepage shows only those deals.';
            }
        }
        if (els.widgetChange) els.widgetChange.textContent = mine.length ? 'Change' : 'Build your feed';
        if (els.mobileChange) els.mobileChange.textContent = mine.length ? 'Change my picks' : 'Build your feed';
        paintMyFeedNav();
        // expanded status line
        if (els.status) {
            if (mode === 'mine' && mine.length) {
                var c = matchCount();
                els.status.textContent = 'Your feed: ' + mine.map(labelFor).join(' + ')
                    + ' — ' + c + ' deal' + (c === 1 ? '' : 's') + fbUnit
                    + '. Tap "Done" to tuck this picker away.';
            } else if (mine.length) {
                els.status.textContent = 'Browsing by category. Your interests are saved — use "My Feed" in the Categories list to jump back.';
            } else {
                els.status.textContent = 'Pick what you care about and this page becomes your feed — only those deals, from every site we collect.';
            }
        }
        // Clear all greys out when there is nothing to clear.
        if (els.clearBtn) els.clearBtn.disabled = mine.length === 0;
        // chips
        if (els.chips) {
            els.chips.innerHTML = '';
            INTERESTS.forEach(function (it) {
                var picked = mine.indexOf(it.key) !== -1;
                // Every interest always gets a chip — even with zero
                // deals right now. The picker is a standing choice, not
                // a snapshot of today's stock (user ruling, 2026-11-09).
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'interest-chip' + (picked ? ' active' : '');
                b.textContent = it.label;
                b.addEventListener('click', function () {
                    var cur = getInterests();
                    var i = cur.indexOf(it.key);
                    if (i === -1) cur.push(it.key); else cur.splice(i, 1);
                    lsSet('ccInterests', JSON.stringify(cur));
                    mode = cur.length ? 'mine' : 'browse';
                    saveView();
                    notifyChange();
                    paintAll();
                    if (typeof renderDeals === 'function') renderDeals();
                });
                els.chips.appendChild(b);
            });
        }
        // audience chips (single-select: Everyone / Men / Women)
        if (els.audienceChips) {
            els.audienceChips.innerHTML = '';
            var aud = getAudience();
            AUDIENCES.forEach(function (opt) {
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'interest-chip audience-chip' + (aud === opt.key ? ' active' : '');
                b.textContent = opt.label;
                b.setAttribute('data-audience', opt.key);
                b.addEventListener('click', function () {
                    lsSet(AUD_KEY, opt.key);
                    paintAll();
                    if (typeof renderDeals === 'function') renderDeals();
                });
                els.audienceChips.appendChild(b);
            });
        }
    }

    // Bring the picker to the reader. The old code used a bare
    // scrollIntoView({ block: 'start' }) fired in the same frame as the
    // display:none -> open flip: it parked the picker's top edge flush
    // with the viewport top — hidden under the sticky site header — and
    // the smooth scroll often never landed at all, so the picker opened
    // at the top of the deals column, far above wherever the reader was,
    // and they never saw it. Instead: wait for the expanded layout to
    // settle (double rAF), then compute the exact window scroll that
    // lands the picker's top just below the sticky header. The picker
    // has no scrollable ancestor (the sidebar is a sibling, not an
    // ancestor), so the window scroll is the only scroll needed.
    function revealPicker() {
        if (!els.picker) return;
        var go = function () {
            var header = document.querySelector('.site-header');
            var offset = (header && header.offsetHeight ? header.offsetHeight : 96) + 10;
            var y = els.picker.getBoundingClientRect().top + window.scrollY - offset;
            window.scrollTo({ top: y > 0 ? y : 0, behavior: 'smooth' });
        };
        if (window.requestAnimationFrame) {
            window.requestAnimationFrame(function () { window.requestAnimationFrame(go); });
        } else {
            go();
        }
    }

    document.addEventListener('DOMContentLoaded', function () {
        els.picker = document.getElementById('interestPicker');
        els.chips = document.getElementById('interestChips');
        els.audienceChips = document.getElementById('audienceChips');
        els.status = document.getElementById('feedStatus');
        els.widgetText = document.getElementById('feedWidgetText');
        els.widgetChange = document.getElementById('feedWidgetChange');
        els.mobileChange = document.getElementById('mobileFeedChange');
        els.myFeedRows = document.querySelectorAll('[data-myfeed]');
        els.myFeedBadgeHost = document.querySelector('.category-list a[data-myfeed]');
        els.myFeedPanelHost = document.querySelector('.mobile-nav-panel a[data-myfeed]');
        var doneBtn = document.getElementById('feedDoneBtn');
        var pickerX = document.getElementById('feedPickerX');
        if (pickerX && doneBtn) pickerX.addEventListener('click', function () { doneBtn.click(); });
        if (!els.picker) return;

        if (doneBtn) doneBtn.addEventListener('click', function () {
            expanded = false;
            // Done is forever: remember the dismissal so the picker
            // never auto-opens again on later loads.
            lsSet('ccPickerDone', '1');
            // Done also confirms the current view (My Feed when picks
            // exist — the chip clicks already derived the mode).
            saveView();
            paintAll();
        });
        // Clear all (owner, 2026-11-18): one tap does what unclicking
        // every chip one at a time does — empties the picks, drops back
        // to browsing everything, and saves the empty list to the
        // account through the same notifyChange path a chip tap uses.
        els.clearBtn = document.getElementById('feedClearBtn');
        if (els.clearBtn) els.clearBtn.addEventListener('click', function () {
            if (!getInterests().length) return;
            lsSet('ccInterests', '[]');
            mode = 'browse';
            saveView();
            notifyChange();
            paintAll();
            if (typeof renderDeals === 'function') renderDeals();
        });
        if (els.widgetChange) els.widgetChange.addEventListener('click', function () {
            expanded = true;
            paintAll();
            revealPicker();
        });
        // The phone menu's way back in (owner, 2026-11-29): same
        // reopen as the sidebar widget's Change button. The panel
        // tucks itself away behind the tap (app.js closes it on any
        // panel link), and revealPicker scrolls the picker into view.
        if (els.mobileChange) els.mobileChange.addEventListener('click', function (e) {
            e.preventDefault();
            expanded = true;
            paintAll();
            revealPicker();
        });
        // The "My Feed" rows in the Categories lists are the way back
        // into My Feed (the sidebar widget's old "Back to my feed"
        // button moved here). Exactly the old button's behavior: enter
        // My Feed and remember the choice.
        els.myFeedRows.forEach(function (row) {
            row.addEventListener('click', function (e) {
                e.preventDefault();
                mode = 'mine';
                // Free Stuff and Saved are separate surfaces, not
                // categories of the deals grid: renderDeals swaps them
                // in whenever currentCategory names them, regardless of
                // feed mode, so entering My Feed from one of them must
                // step off the surface first or the feed never renders
                // (owner report, 2026-11-15). setCategory('all') also
                // repaints via renderDeals with mode already 'mine',
                // i.e. the feed itself; paintAll below then settles the
                // nav active states on the My Feed rows.
                try {
                    if ((typeof currentCategory !== 'undefined') &&
                        (currentCategory === 'freebies' || currentCategory === 'saved') &&
                        typeof setCategory === 'function') {
                        viewCategory = 'all';
                        setCategory('all');
                    }
                } catch (err) {}
                saveView();
                paintAll();
                if (typeof renderDeals === 'function') renderDeals();
                // Same rule as category clicks (owner, 2026-11-12):
                // switching feed while scrolled down jumps to the top.
                if (window.scrollY > 0) {
                    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (err) { window.scrollTo(0, 0); }
                }
            });
        });

        // Any category browsing switches back to "browse" mode; the saved
        // interests stay put for the Categories lists' "My Feed" row. This
        // deliberately never touches `expanded`: category clicks (All
        // Deals included) must never reopen a tucked picker — the
        // Change buttons are the only way back in.
        document.querySelectorAll('[data-category]').forEach(function (el) {
            el.addEventListener('click', function () {
                mode = 'browse';
                viewCategory = el.getAttribute('data-category') || 'all';
                saveView();
                paintAll();
            });
        });

        paintAll();
        if (mode === 'mine' && typeof renderDeals === 'function') renderDeals();
    });
})();
