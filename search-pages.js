// CommonCents search landing pages (2026-12-08): slim renderer for the
// SEO pages (free-stuff.html, tech-deals.html, deals-under-25.html).
// Same card look as the homepage (style.css .deal-card markup), fed by
// the same live data files (feed-data.js / freebies-data.js), so prices
// and availability on these pages are always the site's current data.
// Deliberately NOT the full app: no sign-in, votes, saves or modal —
// the cards' buttons go straight out (Amazon for deals, the brand's
// page for freebies), and the header links back to the full site.
(function () {
    'use strict';

    // ── Visit beacon: same counter as the homepage (ccVisit), so these
    // pages count in the admin like any other page load. No auth here,
    // so visits are recorded as non-member.
    try {
        var ccVid = null;
        try { ccVid = localStorage.getItem('ccVisitorId'); } catch (e) {}
        if (!ccVid) {
            ccVid = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 14);
            try { localStorage.setItem('ccVisitorId', ccVid); } catch (e) {}
        }
        fetch('https://us-central1-commoncents-f8f77.cloudfunctions.net/ccVisit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ visitorId: ccVid, member: false }),
            keepalive: true
        }).catch(function () {});
    } catch (e) {}

    // ── Click counting: same as the homepage — a tap on View Deal is
    // recorded (ccClick) before the visitor leaves for Amazon.
    document.addEventListener('click', function (e) {
        var a = e.target && e.target.closest ? e.target.closest('a.view-deal-btn') : null;
        if (!a) return;
        var dealId = a.getAttribute('data-deal-id');
        if (!dealId) return;
        try {
            fetch('https://us-central1-commoncents-f8f77.cloudfunctions.net/ccClick', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ dealId: Number(dealId) }),
                keepalive: true
            }).catch(function () {});
        } catch (err) {}
    });

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function storeName(url) {
        var u = String(url || '');
        if (u.indexOf('amazon.') !== -1) return 'Amazon';
        if (u.indexOf('walmart.') !== -1) return 'Walmart';
        if (u.indexOf('sovrn.') !== -1) return 'Sponsored';
        return 'Online';
    }

    function dealCard(d) {
        var posted = d.ts ? new Date(d.ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
        return '<article class="deal-card">' +
            '<div class="card-image"><img src="' + esc(d.image) + '" alt="' + esc(d.title) + '" loading="lazy"></div>' +
            '<div class="card-content">' +
                '<div class="card-meta"><span class="card-source">' + esc(storeName(d.url)) + '</span>' +
                '<span class="card-category">' + esc(d.category || '') + '</span>' +
                (d.sponsored ? '<span class="sponsored-tag">Sponsored</span>' : '') + '</div>' +
                '<h3 class="card-title">' + esc(d.title) + '</h3>' +
                (d.description ? '<p class="card-desc">' + esc(d.description) + '</p>' : '') +
                '<div class="card-price">$' + esc(d.price) +
                    (d.originalPrice ? '<span class="original-price">$' + esc(d.originalPrice) + '</span>' : '') +
                    (d.discount ? '<span class="discount-badge">' + esc(d.discount) + '% OFF</span>' : '') +
                    ((d.code || d.bonusCode) ? '<span class="deal-code-tag">Promo code</span>' : '') +
                    (d.dealNote ? '<span class="deal-note-tag">Coupon</span>' : '') +
                    (posted ? '<span class="card-date">Posted ' + posted + '</span>' : '') +
                '</div>' +
                ((d.code || d.bonusCode) ? '<p class="code-warning">⚠ Promo code — codes change all the time and may not work.</p>' : '') +
                '<a href="' + esc(d.url) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary full-width view-deal-btn" data-deal-id="' + esc(d.id) + '" style="margin-bottom:1rem;">View Deal</a>' +
            '</div></article>';
    }

    function freebieCard(f) {
        var when = '';
        if (f.expires) {
            when = 'Ends ' + new Date(f.expires + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        } else {
            when = 'Ongoing offer';
        }
        return '<article class="deal-card freebie-card">' +
            (f.image ? '<div class="card-image"><img src="' + esc(f.image) + '" alt="' + esc(f.title) + '" loading="lazy"><span class="free-badge">FREE</span></div>' : '') +
            '<div class="card-content">' +
                '<div class="card-meta"><span class="card-source">' + esc(f.store) + '</span>' +
                '<span class="card-category">Free Stuff</span></div>' +
                '<h3 class="card-title">' + esc(f.title) + '</h3>' +
                (f.description ? '<p class="card-desc">' + esc(f.description) + '</p>' : '') +
                (f.howTo ? '<p class="card-desc"><strong>How to get it:</strong> ' + esc(f.howTo) + '</p>' : '') +
                '<div class="freebie-when">' + esc(when) + '</div>' +
                '<a href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary full-width freebie-btn">Get This Freebie</a>' +
            '</div></article>';
    }

    var grid = document.getElementById('dealGrid');
    var countEl = document.getElementById('pageCount');
    if (!grid) return;
    var mode = window.CC_PAGE_MODE || '';
    var html = '';
    var count = 0;

    if (mode === 'freebies') {
        var today = new Date().toISOString().slice(0, 10);
        var list = (typeof freebies !== 'undefined' ? freebies : [])
            .filter(function (f) { return !f.expires || f.expires >= today; })
            .slice()
            .sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
        html = list.map(freebieCard).join('');
        count = list.length;
    } else {
        var all = (typeof deals !== 'undefined' ? deals : []).slice()
            .sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
        var picked = all;
        if (mode === 'tech') picked = all.filter(function (d) { return d.category === 'tech'; });
        if (mode === 'under25') picked = all.filter(function (d) { return Number(d.price) > 0 && Number(d.price) <= 25; });
        html = picked.map(dealCard).join('');
        count = picked.length;
    }

    grid.innerHTML = html || '<p style="grid-column:1/-1;text-align:center;padding:2rem 0;">Nothing here right now — check back soon, new finds land every day.</p>';
    if (countEl) countEl.textContent = count;

    // SEO (2026-12-09 audit): give the page an ItemList of exactly
    // what it shows, so search engines see the deals as structured
    // data, not just cards. Built from the same arrays as the grid.
    try {
        var shown = (mode === 'freebies' ? list : picked) || [];
        var items = shown.slice(0, 50).map(function (x, i) {
            return { '@type': 'ListItem', position: i + 1, name: x.title, url: x.url };
        });
        if (items.length) {
            var ld = document.createElement('script');
            ld.type = 'application/ld+json';
            ld.textContent = JSON.stringify({ '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: items });
            document.head.appendChild(ld);
        }
    } catch (e) { /* schema is an enhancement; never break the page for it */ }
})();
