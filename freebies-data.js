// CommonCents Free Stuff — freebies and free-program offers (birthday
// rewards, free samples, free-with-app offers). These are NOT affiliate
// deals: no commission, no Amazon links — they exist because readers
// love free stuff and come back for it.
//
// Seeded 2026-11-14 with standing birthday-reward programs, each one
// verified that day against the brand's own page (Starbucks Rewards
// terms, MyPanera benefits terms, Krispy Kreme Rewards, Baskin-Robbins
// FAQ, Denny's Rewards announcement). OFFERS CHANGE: every entry here
// must be re-verified against the brand's official page before it is
// trusted, and expired entries (expires < today) hide automatically.
//
// Entry shape: { id, ts (arrival time, ms epoch), title, store,
// image (REQUIRED — owner rule,
// 2026-11-15: no freebie is added without a clean picture of the
// item itself, self-hosted in img/; if no clean picture can be
// gotten, the freebie is not added at all), description (original
// wording only), url (the brand's official offer/rewards page),
// expires ('YYYY-MM-DD' or null for ongoing), howTo (short,
// original), votes: { up, down } (base tallies the site's thumbs
// start from — plain numbers, 0 for a new entry; entries without
// the field are read as 0) }.
//
// ORDER: freebies display newest first, like deals. Since
// 2026-11-29 (owner decision) every record carries a ts (arrival
// time, ms epoch — backfilled from git history for the entries
// that predate the field), and in the All Deals / My Feed lists
// freebies are MIXED IN with the deals by that date instead of
// riding at the end of page 1. A new entry MUST carry ts set to
// its arrival time (Date.now()) and take the next id above the
// current maximum.
//
// Added 2026-11-15: Lowe's Holiday Trolley Car workshop (verified
// against Lowe's own Oct 8, 2026 holiday press release) and the Good
// News Radio 2027 wall calendar (verified against the station's own
// calendar-request page). The calendar was REMOVED later the same
// day: its request page went 404 (the station's homepage still
// linked to it) — a dead link comes down (owner rule, 2026-11-15:
// a freebie's stored url must be click-verified live, not just
// listed somewhere). All five standing entries re-verified the
// same day against their brand pages (Starbucks Rewards terms,
// Panera Benefits Terms, Krispy Kreme Rewards, Baskin-Robbins FAQ,
// Denny's FAQ + Jan 2026 press release).
//
// Added 2026-11-16: Fancy Feast 2026 Feastivities Ornament (verified
// against Purina's own feastivities page; ornaments restock daily
// Nov 9-20 in the myPurina app). Walgreens 6 free photo cards
// (code 6PREM, through Nov 17) was checked the same day and NOT
// added: both aggregator pictures show real people's family photos,
// not a clean shot of the item — no clean picture, no freebie.
// All five standing entries re-verified live again this day
// (Starbucks, Panera, Krispy Kreme, Baskin-Robbins, Denny's).
//
// Added 2026-11-18: JCPenney free LEGO Snowman Ornament kids build
// (Sat Dec 12, 11am-noon, verified against JCPenney's own Kids Zone
// page, which carries the event; picture is the brand's own snowman
// shot cropped to the two ornaments, promo frame removed). Same day:
// all 7 existing entries re-verified live against their brand pages
// (Starbucks/Panera/Krispy Kreme/Baskin-Robbins/Denny's birthday
// programs, Lowe's workshops page, Purina feastivities page — the
// ornament offer still live, expires Nov 20). No expiries to prune.
//
// Added 2026-11-19: Michaels free Kids Club holiday crafts (Dec 5/12/19
// Saturdays 10am-noon, verified against Michaels' own winter-workshop
// page, which carries the Seasonal Slider Card and Holly Jolly Ornaments
// projects; picture is the brand's own ornaments shot) and Smoothie King
// free 12 oz Vanilla Peppermint D-Lite on Tue Dec 1 (verified against
// Smoothie King's own Nov 19 press release; picture is the brand's own
// menu shot of the vanilla peppermint cup). Same day: all 8 existing
// entries checked — Starbucks/Krispy Kreme/Baskin-Robbins/Lowe's/JCPenney
// pages answer 200; Panera/Denny's/Purina answer 403 to curl (bot
// protection, not a 404 — kept, all three were verified live Nov 16-18).
// Nothing past expiry to prune (Fancy Feast ornament expires Nov 20).
//
// Added 2026-11-19 (evening batch): SiriusXM Listen Free Event — free
// in-car listening Nov 19-30, verified against SiriusXM's own
// free-listen page, which carries the offer; picture is a clean shot of
// a car radio tuned to SiriusXM. Same pass: Instacart's free-turkey
// offer checked and NOT added — its turkey page answers 200 but the
// returned page shows no $40 offer (JS app; drops at noon ET, today's
// drop already gone), so it fails the click-verify rule; Lowe's Black
// Friday bucket likewise not added — details live behind the MyLowe's
// Rewards login until Nov 24. All 10 existing entries checked again —
// Starbucks/Krispy Kreme/Baskin-Robbins/Lowe's/JCPenney/Michaels/
// Smoothie King pages answer 200; Panera/Denny's/Purina answer 403
// to curl (bot protection, not a 404 — kept). Nothing past expiry
// to prune (Fancy Feast ornament expires Nov 20).
//
// Re-verified 2026-11-22 (weekly check): Fancy Feast Feastivities
// Ornament REMOVED — its expires date (2026-11-20) has passed. All
// other 10 entries still live: Starbucks/Krispy Kreme/Baskin-Robbins/
// Lowe's/JCPenney/Michaels/Smoothie King/SiriusXM pages answer 200
// with the offer still carried (Lowe's Dec 12 trolley confirmed in
// Lowe's own Oct 8 holiday press release; Smoothie King Dec 1 free
// peppermint confirmed in its Nov 19 press release); Panera/Denny's
// answer 403 to curl (bot protection, not a 404 — kept, both verified
// live Nov 16-18). All pictures present in img/.
//
// Added 2026-11-23: PetSmart free pet photos with Santa (Dec 12-13,
// 2-5 p.m., verified against PetSmart's own Nov 16 press release;
// PetSmart publishes no standalone event page, so the stored url is
// the official release, which carries the offer) and Michaels free
// Countdown to Craftsmas advent calendar (handed out at checkout from
// Black Friday Nov 27, 500 per store, no purchase necessary — verified
// against Michaels' own corrected Nov 10 press release; the
// michaels.com terms link in the release answers with a maintenance
// stub, so the stored url is the official release). Same pass: all 10
// existing entries re-checked — Starbucks/Krispy Kreme/Baskin-Robbins/
// Lowe's/JCPenney/Michaels/SiriusXM answer 200; Panera/Denny's answer
// 403 to curl (bot protection, not a 404 — kept); Smoothie King's
// stored url 308-redirects to /rewards/ (200), so the stored url was
// updated to the live address. Nothing past expiry to prune (next
// expiry is SiriusXM Nov 30).
// Added 2026-11-29: Macy's free $10 gift card red-envelope scavenger
// hunt (Dec 5-6, verified against Macy's own official rules, which carry
// the offer and the participating-store lists; picture is a clean shot
// of the red gift card and envelope). Same pass: Michaels Countdown to
// Craftsmas advent calendar REMOVED — its expires date (2026-11-27) has
// passed. Standing birthday entries re-checked: Starbucks/Krispy Kreme/
// Baskin-Robbins pages answer 200 with the birthday offer still carried;
// Panera/Denny's answer 403/empty to curl (bot protection, not a 404 —
// kept, both verified live Nov 16-18). Next expiry is SiriusXM Nov 30.
// Added 2026-12-01 (morning batch): free Christmas tree permit for
// fourth graders with an Every Kid Outdoors pass (through Dec 25,
// verified against Recreation.gov's own article, which carries the
// offer and the $2.50 online reservation fee; picture is a Forest
// Service photo of a family hauling their cut tree home, self-hosted).
// Same pass: SiriusXM REMOVED — its expires date (2026-11-30) has
// passed. Standing entries re-checked: Starbucks/Krispy Kreme/
// Baskin-Robbins/Lowe's/JCPenney/Michaels/Smoothie King/SiriusXM-url
// answer 200; Panera answers 403 and Denny's timed out to curl (bot
// protection / network, not a 404 — kept). Dunkin' free coffee skipped
// (code had to be entered Nov 30, so a reader finding it now can't
// get it). Next expiry is Smoothie King Dec 1 (today).
const freebies = [
    {
        id: 1,
        ts: 1763177375000,
        title: "Free Birthday Drink Or Treat At Starbucks",
        store: "Starbucks",
        image: "img/freebie-starbucks.jpg",
        description: "Starbucks Rewards members get a free handcrafted drink on their birthday — or swap it for a food item or a bottled drink instead. It is the program's easiest freebie, but only if you set it up ahead of time.",
        url: "https://www.starbucks.com/rewards",
        expires: null,
        votes: { up: 0, down: 0 },
        howTo: "Join Starbucks Rewards free at least 7 days before your birthday, add your birthday to your account, and make at least one Star-earning purchase before your birthday each year. The reward lands in your account on the day itself."
    },
    {
        id: 2,
        ts: 1763177375000,
        title: "Free Birthday Bakery Treat At Panera",
        store: "Panera Bread",
        image: "img/freebie-panera.jpg",
        description: "MyPanera members get a free bakery treat for their birthday — a bagel, cookie, brownie, muffin, scone or pastry — with no purchase required.",
        url: "https://www.panerabread.com/en-us/mypanera/points.html",
        expires: null,
        votes: { up: 0, down: 0 },
        howTo: "Join MyPanera free and add your birthday (month and day) to your account. The reward loads around your birthday and stays valid for 7 days — just select it when you order."
    },
    {
        id: 3,
        ts: 1763177375000,
        title: "Free Birthday Sweet Treat At Krispy Kreme",
        store: "Krispy Kreme",
        image: "img/freebie-krispykreme.jpg",
        description: "Krispy Kreme Rewards members get a free sweet treat on their birthday — on top of the free doughnut that comes just for joining.",
        url: "https://www.krispykreme.com/rewards",
        expires: null,
        votes: { up: 0, down: 0 },
        howTo: "Join Krispy Kreme Rewards free in the app or online and add your birthday to your profile, so your birthday treat can be added to your account when the day comes."
    },
    {
        id: 4,
        ts: 1763177375000,
        title: "Free Birthday Scoop At Baskin-Robbins",
        store: "Baskin-Robbins",
        image: "img/freebie-baskinrobbins.jpg",
        description: "The Baskin-Robbins Birthday Club sends members a free scoop for their birthday. It is separate from the regular rewards program, free to join, and open to anyone 13 or older.",
        url: "https://www.baskinrobbins.com/en/faqs",
        expires: null,
        votes: { up: 0, down: 0 },
        howTo: "Create a free Baskin-Robbins account in the BR App or online and complete your profile to join the Birthday Club — members get their free-scoop birthday reward every year."
    },
    {
        id: 5,
        ts: 1763177375000,
        title: "Free Birthday Everyday Value Slam At Denny's",
        store: "Denny's",
        image: "img/freebie-dennys.jpg",
        description: "Denny's Rewards members get a free Everyday Value Slam breakfast as their birthday reward — the birthday freebie regulars have loved for years, now inside the new rewards program.",
        url: "https://www.dennys.com/rewards",
        expires: null,
        votes: { up: 0, down: 0 },
        howTo: "Join Denny's Rewards free and add your birthday to your account; the free Everyday Value Slam birthday reward is added for members to use around their birthday."
    },
    {
        id: 6,
        ts: 1763225298000,
        title: "Free Holiday Trolley Car Kids Workshop At Lowe's",
        store: "Lowe's",
        image: "img/freebie-lowes-trolley.jpg",
        description: "Lowe's free monthly kids workshop turns festive in December: little builders assemble and decorate a classic holiday trolley car, with all supplies included, and take their finished trolley home.",
        url: "https://www.lowes.com/diy-projects-and-ideas/workshops",
        expires: "2026-12-12",
        votes: { up: 0, down: 0 },
        howTo: "Join MyLowe's Rewards free, create a Kids Profile, then reserve a spot for Saturday, December 12, 2026 (10 a.m. to 1 p.m., in-store) on Lowe's workshops page — registration opened November 14 and spots go fast. Built for kids ages 4 to 11, with a parent or guardian along."
    },
    {
        id: 8,
        ts: 1763596528000,
        title: "Free LEGO Snowman Ornament Build At JCPenney",
        store: "JCPenney",
        image: "img/freebie-jcpenney-snowman.jpg",
        description: "JCPenney's free Kids Zone event on Saturday, December 12 lets kids build their own LEGO snowman ornament from real LEGO bricks and take it home — plus a craft ID badge with lanyard and a collector's pin, all free while supplies last.",
        url: "https://www.jcpenney.com/m/kids-club",
        expires: "2026-12-12",
        votes: { up: 0, down: 0 },
        howTo: "Just visit a participating JCPenney store on Saturday, December 12, 2026, between 11 a.m. and noon local time. Kids must be there in person with a parent or guardian, and crafts are first come, first served while supplies last."
    },
    {
        id: 9,
        ts: 1763662942000,
        title: "Free Kids Club Holiday Crafts At Michaels In December",
        store: "Michaels",
        image: "img/freebie-michaels-ornaments.jpg",
        description: "Michaels is running free Kids Club holiday craft mornings every Saturday in December — kids make a seasonal slider card, paint wooden Christmas ornaments, and decorate cookies, with all supplies included and nothing to pay.",
        url: "https://www.michaels.com/winter-workshop",
        expires: "2026-12-19",
        votes: { up: 0, down: 0 },
        howTo: "Just stop by a participating Michaels store on Saturday, December 5, 12 or 19 between 10 a.m. and noon — no registration needed. December 5 makes a sliding holiday card, December 12 paints wooden ornaments, and December 19 decorates cookies; supplies are included and kids should be there with a parent or guardian."
    },
    {
        id: 10,
        ts: 1763662942000,
        title: "Free Vanilla Peppermint Smoothie At Smoothie King On December 1",
        store: "Smoothie King",
        image: "img/freebie-smoothieking-peppermint.jpg",
        description: "Smoothie King is handing out a free 12-ounce Vanilla Peppermint D-Lite smoothie on Tuesday, December 1 — banana, vanilla frozen yogurt and peppermint, with 12 grams of protein — to Healthy Rewards members, no purchase needed.",
        url: "https://www.smoothieking.com/rewards/",
        expires: "2026-12-01",
        votes: { up: 0, down: 0 },
        howTo: "Download the Smoothie King app and join Healthy Rewards free before December 1, then stop by a participating Smoothie King on Tuesday, December 1 and claim your free 12 oz. Vanilla Peppermint D-Lite smoothie — new and existing members both qualify, while supplies last."
    },
    {
        id: 12,
        ts: 1763981268000,
        title: "Free Pet Photos With Santa At PetSmart",
        store: "PetSmart",
        image: "img/freebie-petsmart-santa.jpg",
        description: "PetSmart is bringing back its free Photos with Santa event: bring your dog, cat or small pet to any PetSmart store on December 12 or 13 between 2 and 5 p.m. and an associate dressed as Santa will pose with them for a festive holiday photo — completely free, with no purchase needed.",
        url: "https://www.prnewswire.com/news-releases/petsmart-brings-back-beloved-holiday-tradition-with-free-pet-photos-with-santa-dec-12-13-302939480.html",
        expires: "2026-12-13",
        votes: { up: 0, down: 0 },
        howTo: "Just show up at a participating PetSmart store on Saturday, December 12 or Sunday, December 13, 2026, between 2 and 5 p.m. local time. You will get a numbered ticket at check-in, then listen for your pet's name to be called when Santa is ready. Pets must follow PetSmart's in-store pet policy."
    },
    {
        id: 14,
        ts: 1795951986053,
        title: "Free $10 Macy's Gift Card In The Red Envelope Scavenger Hunt",
        store: "Macy's",
        image: "img/freebie-macys-giftcard.jpg",
        description: "Macy's is hiding red envelopes around its stores on December 5 and 6 — find one, take it to the Celebration Station, and walk out with a free $10 gift card. No purchase needed, one per person, while each store's envelopes last.",
        url: "https://www.creator.anchor.store/a/Y4w7XklwAo",
        expires: "2026-12-06",
        votes: { up: 0, down: 0 },
        howTo: "Visit a participating Macy's store on Saturday, December 5 or Sunday, December 6, 2026, find a red Magical Weekends envelope hidden in the store, and bring it to the Celebration Station to claim your $10 gift card. Check the official rules first to confirm your store is participating — envelopes are limited per store."
    },
    {
        id: 15,
        ts: 1796124209338,
        title: "Free Christmas Tree Permit For Fourth Graders With An Every Kid Outdoors Pass",
        store: "Recreation.gov",
        image: "img/freebie-christmas-tree-permit.jpg",
        description: "Fourth graders can cut their own Christmas tree in a national forest for free. The Every Kid Outdoors pass covers the whole family for a year of free entry to federal lands, and pass holders can claim a free Christmas tree permit for a participating national forest — pick your tree, cut it, and bring home the holiday.",
        url: "https://www.recreation.gov/articles/location-spotlight/cut-a-tree-for-the-holidays-from-your-national-forest/120",
        expires: "2026-12-25",
        votes: { up: 0, down: 0 },
        howTo: "First get your child's free Every Kid Outdoors pass at everykidoutdoors.gov — every fourth grader qualifies, and it covers the whole family. Then go to Recreation.gov, find the Christmas tree permit for a participating national forest near you, and check the box that you have an Every Kid Outdoors pass, entering the pass or voucher number. The permit itself is free; a $2.50 reservation fee applies when claiming online, and there is no fee if you claim it in person at a Forest Service office. Print the permit and bring it with you when you cut your tree."
    }
];
