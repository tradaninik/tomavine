# T2 - procurement platform (SPEC)

- Status: SPEC ONLY. This document describes the work; no source
  code ships with the spec. The implementation missions (T2A-T2G;
  run order T2A, T2F, T2G, T2B, T2C, T2D, T2E - section 8) execute
  against this spec and pin every file they touch.
- Base: main at 8cb5bf6 (T1C: catalog search filters + pagination
  implementation). Verified in the working sandbox: clone at the
  base, npm ci, prisma generate and a full `next build` all pass;
  origin/main re-verified still at the base on 2026-12-08.
- Owner decisions locked 2026-12-08 (section 2; decisions 16-17
  added after the owner's two same-day asks).

## 1. Problem

The B2B loop stops at the single quotation. Today a buyer sends one
RFQ (/bulk, anonymous, multi-line items JSON), every seller sees it,
each nursery may send ONE quotation (/api/seller/quotes, S4) with a
public token page, and accepting a quotation places a PENDING order
(S6-A). What is missing is the actual procurement platform around
that loop (features F201-F214):

- One requirement, multiple quotations, side by side: product cost,
  freight, delivery days, seller - and the ability to SPLIT one
  requirement across several nurseries (F201/F203).
- Negotiation: buyer counteroffers and seller-revised quotations
  with history (F204).
- Quantity-based bulk pricing applied automatically while quoting
  (F205, on top of bulk-tiers.ts + the admin SiteSetting).
- Purchase orders as printable documents, double acceptance,
  configurable advance/balance terms, payment records, dispatch
  with vehicle + photos, buyer delivery acknowledgement, disputes,
  and one-tap repeat procurement (F206-F213).
- Advance booking of future nursery stock against a deposit (F214,
  the grow-to-order workflow).

Two owner asks (2026-12-08, same day) join the track:

- Onboard the third nursery, Happy Farm (T2F): a TG-based supplier
  so the comparison and split-allocation flows demo across three
  nurseries, and the repeatable seed template for onboarding the
  next real one.
- Make the marketplace WhatsApp-reachable end to end (T2G + rail
  pings): Indian B2B negotiation already happens on WhatsApp, and
  today Tomavine only ALERTS (order ladder, settlements, the
  /bulk CTA). A buyer cannot start a chat with a nursery from any
  page.

Two live defects/decisions ride with T2:

- A pagination tie-order defect found during T1C live verification:
  /api/catalog/products orders by createdAt DESC with no
  tie-breaker, and seed batches share createdAt. Observed live
  (re-verified 2026-12-08): with ?page=1&size=12 the last item of
  page 1 (spl_custard_apple) REAPPEARS at index 2 of page 2, while
  spl_jackfruit (present under ?size=24) appears on NEITHER page.
- Production review data is thin (one review total), so the T1C
  homepage gate floor (ratingAvg >= 4.0 AND productCount >= 3 AND
  reviewCount >= 2) yields zero leading nurseries; the featured
  strip backfills exactly as designed. The owner asked the spec to
  decide whether to seed a few demo reviews (decision 12).

## 2. Owner decisions (locked)

1. Deliverable: this spec is committed by the T2 mission script
   (docs-only commit, no build - a markdown file under docs/ cannot
   affect the Next build), message "T2: procurement platform spec
   (docs only)", mirroring the T1B precedent.
2. Mission sequence (run order): T2A (pagination hotfix + demo
   reviews seed) first, then - per the owner's same-day asks - T2F
   (Happy Farm onboarding, decision 16) and T2G (WhatsApp chat
   layer, decision 17), then T2B (schema + core APIs), T2C (buyer
   flows), T2D (seller flows), T2E (advance booking + the ROADMAP
   reconciliation). One commit each, message style "T2X:
   <description>", every commit built on the previous mission's
   head in that run order. Sections 8-9 stay in letter order; the
   run order above is the chain.
3. RFQ item model: BulkLead.items stays the container (JSON), now
   with a formal typed shape. The upgrade is additive per item:
   { productId?, name, variety?, qty, unitType?, note? } - variety
   (free text, <= 120 chars) and unitType (enum: plant, graft,
   seedling, bag, tray, kg) are new optional fields; legacy rows
   without them keep rendering exactly as today. No normalized
   line-item tables: the whole procurement family (leads, quotes,
   orders meta, slip) reads JSON lines today and stays JSON.
4. Purchase order = Order. No new PurchaseOrder entity. Order gains
   additive nullable columns (poCode, poGroupId, quoteId, leadId,
   dispatchedAt, vehicleNo, dispatchPhotos) and a meta.po snapshot;
   POs are Orders created by the allocation flow, exactly like the
   existing quote-accept flow creates Orders. Rationale: events,
   payments, public tracking, slip printing, WhatsApp alerts and
   both consoles are scoped to Order today - reusing them is the
   "extend, never duplicate" answer. A separate PO table would have
   to re-implement all of it.
5. Payment records: the Payment model stays 1:1 with Order (the
   checkout rail: verify + webhook + cancel paths all use the
   orderId unique lookup - untouched). F208 terms (deposit kind/
   value + balance trigger) live on Quote and are snapshot into
   Order.meta.po.deposit. F209 records are: the Payment row (online
   legs), the existing S6-C Order.meta.settlement legs (advance/
   balance UPI marked received by the seller - extended, not
   replaced), and dispute-driven refund bookkeeping. No new payment
   table; no gateway change.
6. F206 "downloadable": print-to-PDF via the existing seller-slip
   pattern (server component + @media print A4 sheet + PrintButton)
   - no server-side file generation, no new dependencies. The PO
   sheet has an invoice variant (same component, invoice heading +
   payment record summary).
7. Comparison + split allocation (F203): freight and delivery days
   are per-quotation commitments by the seller - src/lib/geo.ts ETA
   bands may PREFILL the seller's delivery-days input, never
   override a committed number. Freight lands whole on each
   nursery's PO (it is quoted per shipment, not per line).
8. Negotiation (F204): quotes are versioned (version + superseded
   chain; old versions immutable). A buyer counteroffer is a row on
   QuoteCounteroffer; the seller accepts it (a new quote version is
   issued matching the countered terms) or sends any revised quote
   (the open counteroffer is superseded). Unlimited rounds; history
   always visible.
9. Bulk pricing (F205): the quote builder auto-suggests per-line
   unit prices for productId-linked rows with the settings tier
   discount applied (BULK_TIERS / SiteSetting "bulk" - the existing
   source of truth); the seller's entered numbers remain the
   commitment. The buyer-facing comparison shows the quoted numbers
   only.
10. F211 (buyer acknowledgement): already satisfied by the S6-A
    buyer-confirm machinery (/api/order/[token], deliveryOtp,
    trust verdict). T2 guarantees every PO gets a trackToken and
    surfaces the confirm action in the PO context. No new flow.
11. F214 (advance booking): new FutureStock + FutureStockBooking
    models. Deposits are collected OFF-platform (UPI/WhatsApp) and
    marked received by the seller - the S2 precedent ("no online
    payment ever touches the gateway for pre-orders") extends to
    booking deposits. When stock is ready, the booking converts
    into a normal RFQ (prefilled requirement) and the transaction
    rides the existing rails end to end.
12. Demo reviews: YES. T2A ships an idempotent seed script
    (scripts/t2a-demo-reviews-seed.mjs, s6-seed style) adding a
    handful of reviews from the demo buyer accounts on the demo
    nurseries' products and recomputing ratingAvg the same way
    /api/customer/reviews does. The mission script runs it against
    the local dev DB; whether to run it against production is the
    owner's call (spec section 11 gives the exact command and the
    visible effect: the featured strip demonstrates leaders).
13. Pagination tie-breaker: every list currently ordered by
    createdAt (asc or desc, findMany or include) gains
    { id: "asc" } as the final deterministic key. This REFINES T1B
    spec 3.4 ("order stays createdAt DESC") - same primary sort,
    now deterministic - and is the mandatory pattern for every new
    paginated list T2 adds.
14. Buyer identity stays anonymous-first: the requirement dashboard
    is a public token page (/rfq/[token], 32-hex unguessable, the
    /quote/[token] pattern). The buyer User is upserted by phone at
    PO issue (the existing placeOrderRequest pattern), so orders
    appear under /shop/orders when that phone later OTP-logs in.
    Online payment of a deposit uses the existing logged-in
    Razorpay rails; everything else works from the token link.
15. Disputes (F212) are seller-resolvable from the console; refunds
    are bookkeeping (Payment -> REFUNDED for online legs, recorded
    adjustments otherwise). No gateway refund API calls - that
    stays manual owner action on the Razorpay dashboard, recorded
    on-platform.
16. Happy Farm onboarding (T2F, owner ask 2026-12-08): the third
    nursery ships as a seed mission in the s6-seed style
    (scripts/t2f-happy-farm-seed.mjs - idempotent, --remove),
    landing right after the hotfix. Name and slug are owner-given
    ("Happy Farm", happy-farm); every other field is a marked
    CONFIRM slot carrying a demo default until the owner supplies
    the real value: owner name, owner/nursery phone (the chat,
    OTP and alert number), GSTIN, city/area/pincode (demo default:
    Hyderabad / Kompally / 501401, Telangana - the platform's first
    TG nursery; both existing demo nurseries are AP), catalog and
    prices. The demo catalog default is the first-class-flow
    starter set (~10 rows: Alphonso, Dasheri and Banganapalli mango
    grafts, L-49 and Safeda guava, kagzi lime, sweet orange,
    mosambi, Red Lady papaya, Grand Naine banana, amla - species
    that already carry photo assets and taxonomy), each with moq,
    stock and stockConfirmedAt. A 9th demo account
    (owner3@tomavine.dev, DEMO_LOGIN-gated, phone = the profile
    phone, nurserySlug happy-farm) walks the seller console; if the
    owner confirms a real phone, the demo entry is dropped from
    demo-users.ts and the real owner OTP-logs in. The seed also
    plants 3 demo reviews and recomputes ratingAvg (the t2a math)
    so Happy Farm clears the T1C leading-nursery gate from day
    one. Running the mission IS the production onboarding (the
    shared Neon database - section 11).
17. WhatsApp integration (T2G + rail pings, owner ask 2026-12-08):
    three additive layers on the S6 base (waText env-gated Cloud
    API, order-ladder webhook, ShareRow).
    (a) T2G ships the buyer-side chat layer: a shared "Chat on
    WhatsApp" CTA (src/components/wa-chat.tsx on the
    settings-shared whatsappLink() helper, localized prefill) on
    the nursery page, product page, public quotation page and
    order tracking page - then on the new procurement surfaces as
    they ship (T2C quotation cards, T2E booking cards). The chat
    number is Nursery.phone (no new column). No login, no new
    API, no schema.
    (b) Rail pings ride the missions that build the rails:
    quotation-received -> buyer (T2B, notifyBuyerQuote with the
    dashboard link, section 5.7), dispute filed -> seller and
    dispute resolved -> buyer (T2D, section 5.10), booking
    reserved -> seller (T2E, already specced). PO issue reuses
    notifySellerNewOrder (section 5.5).
    (c) Everything stays env-gated exactly as today (WA_TOKEN /
    WA_PHONE_NUMBER_ID unset = the console.log skip); no
    credentials are invented or committed. Counteroffer pings are
    a non-goal (section 10).

## 3. Current-state audit (verified at the base)

| surface | where | what exists |
|---|---|---|
| RFQ intake | /bulk + src/components/bulk-rfq-form.tsx, POST /api/customer/rfq | anonymous multi-item form (zod + honeypot), items JSON {productId?, name, qty, note?}, no login |
| Lead pipeline | /api/seller/leads GET/POST/PATCH, /seller/leads | statuses new/contacted/quoted/won/lost; RFQ leads visible to every nursery; product leads scoped to owner |
| Quotations | /api/seller/quotes POST, src/lib/quote.ts, /quote/[token] | items (name, qty, unit price, note), transport, total, validity 1-30d, public token, statuses sent/viewed/accepted/declined; one quote per send |
| Quote accept | POST /api/quote/[token] | accept/decline; accept places PENDING Order (meta.bulk.items snapshot, trackToken, buyer upsert by phone, NH-YYYY-NNNN code, lead -> won) |
| Orders | Order/OrderItem/OrderEvent/Payment, /api/seller/orders (ladder + bulk PATCH + settlement actions), /api/order/[token] (buyer confirm), /order/[token], /shop/orders, seller slip print | PENDING->CONFIRMED->PREPARING->OUT_FOR_DELIVERY->DELIVERED (+CANCELLED/REJECTED), deliveryOtp, trust pack (promisedDate/onTime, IST), S6-C meta.settlement advance/balance legs |
| Payments | /api/payments/razorpay/verify + webhook, Payment 1:1 Order | Razorpay checkout HMAC verify, webhook dedupe, CREATED/PAID/FAILED/REFUNDED |
| Photos | /api/seller/products/[id]/image | @vercel/blob put/del, 600 KB cap, JPEG/PNG/WebP, seller-gated; CSP already allows the blob domain |
| WhatsApp rails | src/lib/whatsapp.ts (waText - Graph v22, env-gated WA_TOKEN/WA_PHONE_NUMBER_ID), src/lib/notify.ts (4 alert fns), /api/whatsapp/webhook (ACCEPT/REJECT/OUT/DELIVERED/CANCEL/STATUS + numeric 1/2 replies), WhatsappBinding/WhatsappLog models, settings-shared.ts whatsappLink() + platform whatsappNumber (SiteSetting "bulk"), components/share-row.tsx (wa.me share) | alerts + seller commands exist; buyer-initiated per-nursery CHAT does not - T2G adds it. /quote and /order pages already pass nurseryPhone to their views; the product page's nursery select needs phone added |
| Libs | bulk-tiers.ts, geo.ts, trust.ts, stock-fresh.ts, category-gst.ts, seller.ts (requireNursery), security.ts (JWT session, requireRole), notify.ts (WhatsApp pings), settings.ts (SiteSetting "bulk") | all reusable as-is |
| i18n | src/lib/i18n-<mission>.ts spread into DICT in i18n.tsx; t(key, params) | six languages, pure-ASCII \uXXXX convention (s6c/s7/t1b) |
| Seeds | prisma/seed.ts (full wipe), scripts/s6-seed.mjs / s6b-seed.mjs (demo rows), src/lib/demo-users.ts (8 demo accounts, Kaveri + Godavari nurseries) | demo data style to follow |
| Checks | scripts/s4-quote-check.mjs pattern | logic mirrors + API probes + read-only DB invariants, PASS/FAIL counts |

## 4. Data model changes (one migration, additive only)

Migration: prisma/migrations/20261208120000_t2_procurement_platform/
migration.sql (existing naming style; full DDL in the appendix).
Production path: package.json build = "prisma migrate deploy &&
next build", so the Vercel deploy of the T2B commit applies it. The
migration only ADDS tables, nullable columns and indexes - the
previous deploy's code runs unchanged against the migrated schema,
so the deploy window is safe. Rollback (git revert) leaves the new
objects in place, inert and harmless.

New columns:

| model | column | type | notes |
|---|---|---|---|
| BulkLead | token | String? @unique | 32-hex requirement-dashboard token (legacy rows: null, no dashboard) |
| Quote | version | Int @default(1) | revision count; 1 = the existing behavior |
| Quote | supersededById | String? | points at the newest version replacing this one |
| Quote | deliveryDays | Int? | seller's committed PO-to-delivery days (1..90) |
| Quote | depositKind | String? | "percent" or "fixed" (null = no advance terms stated) |
| Quote | depositValue | Int? | percent (1..100) or whole INR (1..10^8) |
| Quote | balanceTerm | String? | "on_delivery" (default when deposit set) or "before_dispatch" |
| Order | poCode | String? @unique | "PO-YYYY-NNNN" (allocation-issued orders only) |
| Order | poGroupId | String? (index) | the issuing lead id - groups sibling POs of one allocation |
| Order | quoteId | String? | the winning quote this PO came from |
| Order | leadId | String? | the originating BulkLead |
| Order | dispatchedAt | DateTime? | F210 |
| Order | vehicleNo | String? | F210, <= 20 chars |
| Order | dispatchPhotos | Json? | F210, array of blob URLs (<= 3) |

New models (status fields are TEXT strings - the procurement-family
convention (BulkLead/Quote), not Prisma enums):

    QuoteCounteroffer   id, quoteId (index), leadId (index),
                        terms Json ({lines:[{lineIndex,unit}],
                        freight?, deliveryDays?}), note?, status
                        ("open"|"accepted"|"superseded"),
                        createdAt, respondedAt?
    QuoteAllocation     id, leadId (index), quoteId, lineIndex Int,
                        qty Int, createdAt; @@unique([quoteId,
                        lineIndex]) - the buyer's split, replaceable
                        until a PO is issued
    OrderDispute        id, orderId (index), lineKey? (line index or
                        null = whole order), kind ("missing"|
                        "damaged"|"wrong"), qty Int, note?, photos
                        Json?, status ("open"|"resolved"|
                        "rejected"), resolution? ("refund"|
                        "replace"|"adjust"|"rejected"), resolution
                        Note?, resolvedAt?, createdAt
    FutureStock         id, nurseryId (index), name, productId?,
                        qtyExpected Int, unit String @default
                        ("plant"), readinessDate DateTime,
                        pricePerUnit Int, depositPercent Int (1-100),
                        cancellationNote String, status ("open"|
                        "closed"), createdAt
    FutureStockBooking  id, listingId (index), name, phone,
                        qty Int, depositAmount Int, status
                        ("reserved"|"cancelled"|"converted"),
                        token String? @unique, convertedLeadId?,
                        createdAt, cancelledAt?

JSON shapes (the spec's contract; sanitizers live in the new
src/lib/procurement.ts, the quote.ts style):

- BulkLead.items[]: { productId?, name, variety?, qty, unitType?,
  note? } - unitType in ["plant","graft","seedling","bag","tray",
  "kg"]; qty 1..100000; legacy rows lack variety/unitType and read
  unchanged.
- Quote.items[]: { name, qty, unit, qtyAvailable?, note? } -
  qtyAvailable 0..qty, null = full availability (legacy rows).
- Order.meta.po: { leadId, quoteId, buyerAcceptedAt, deliveryDays,
  items: [{lineIndex, name, variety?, unitType?, qty, unit,
  qtyAvailable?}], deposit: {kind, value, amount, balanceTerm,
  note} | null, sellers? omitted - one Order per nursery }
- Counteroffer terms: { lines: [{lineIndex, unit}], freight?,
  deliveryDays? } - unit is the buyer's target unit price.

## 5. API contracts (all changes additive)

### 5.1 POST /api/customer/rfq (edit)

Body: existing fields unchanged; each item gains optional variety
(string <= 120) and unitType (enum above, default "plant").
Response: { ok, token, ref } - token is the new lead dashboard
token; ref is its first 8 hex uppercase (the quoteRef pattern).
Legacy callers (the current form) send the old shape and may ignore
the new fields. Items referencing a productId keep the existing
visibility check.

### 5.2 GET /api/rfq/[token] (new) - the requirement dashboard

Public, token-authorized (no login). Response:

    { lead: { ref, city, state, pincode, neededBy, notes,
              createdAt, status,
              items: [{ name, variety, productId, qty, unitType,
                        note }] },
      quotes: [{ id, ref, nursery: { name, slug, city },
                 version, status, expired, validUntil,
                 deliveryDays, freight, goods, total,
                 deposit | null,
                 lines: [{ lineIndex, name, qty, unit,
                           qtyAvailable }],
                 counter: { status, note, terms } | null,
                 supersededById | null }],
      allocations: [{ quoteId, lineIndex, qty }],
      totals: [{ nurseryId, name, goods, freight, total }],
      issued: { orders: [{ code, poCode, trackToken }] } | null }

Only the LATEST non-superseded quote per nursery is listed (older
versions load on demand in the UI via a ?versions=1 param). An
issued lead freezes the dashboard into read-only mode.

### 5.3 POST /api/rfq/[token]/allocate (new)

Body: { allocations: [{ quoteId, lineIndex, qty }] } - a full
replace (empty array clears). Validates: quote is live (latest
version, not superseded, not expired, status sent/viewed), per
(quote,line) qty <= (qtyAvailable ?? quoted qty), per line sum <=
requested qty. Returns the dashboard payload plus per-line issues
(under/over) - allocation issues are NOT fatal here (the buyer
fixes them before issuing); malformed shapes are 400. Blocked with
409 once a PO exists for the lead.

### 5.4 POST /api/rfq/[token]/counter (new)

Body: { quoteId, lines: [{ lineIndex, unit }], freight?,
deliveryDays?, note? } - unit is the buyer's target price per unit
(whole INR 1..10^8). One open counteroffer per quote; a new one
supersedes the previous open one. 400 when the quote is not live or
the lead is issued.

### 5.5 POST /api/rfq/[token]/po (new) - issue purchase orders

Body: { confirm: true, allowPartial?: boolean }. Rules: at least one
allocation; every line fully allocated OR allowPartial true (the
remainder simply stays unordered). Creates ONE Order per nursery in
the allocation:

- poCode "PO-YYYY-NNNN" (code-collision retry, the placeOrderRequest
  pattern); poGroupId = leadId; quoteId = that nursery's live quote.
- Buyer upserted by lead phone (existing pattern); address snapshot
  from the lead; trackToken per order; delivery mode DELIVERY.
- subtotal = allocated goods, deliveryFee = that quote's freight,
  total = goods + freight, tax 0, discount 0 (the quote-accept
  conventions).
- meta.po snapshot (section 4) including the deposit terms and
  buyerAcceptedAt = now; meta trust promisedDate = issue date +
  deliveryDays (plusDaysIST) when the quote carried deliveryDays -
  the existing onTime verdict then works with zero new machinery.
- Opening OrderEvent "Purchase order issued" (actorRole CUSTOMER).
- All the lead's quotes: accepted if allocated, else declined; lead
  -> won. notifySellerNewOrder per order (reuse).

Response: { ok, orders: [{ code, poCode, trackToken }] }.

### 5.6 POST /api/rfq/repeat (new)

Body: { orderToken } | { leadToken } (token-authorized) or
{ orderId } (session buyer must own it). Creates a fresh BulkLead
(type RFQ, status new) with the source items (names, variety,
unitType, qty), the same city/state/pincode/phone, and a notes
prefix "Repeat of <code(s)>. "; returns { ok, token, ref }. The
requirement then flows through the normal rails.

### 5.7 /api/seller/quotes (edit) + counteroffer response

POST body additions, all optional (omitted = today's behavior):

- revisionOf: quoteId - creates version+1 for that nursery+lead and
  supersedes the old quote (the old row is never mutated).
- qtyAvailable per item line (0..qty; absent = full).
- deliveryDays (1..90), depositKind/depositValue/balanceTerm
  (validated as a pair: percent 1..100 or fixed 1..total).
- acceptCounter: counterofferId - issues the new version with the
  countered terms applied and marks the counteroffer accepted.

Response: { ok, quote: { id, ref, total, validUntil, token,
version } } (version added).

Two guards ride with the versioning:

- Accepting a superseded quote through the legacy /api/quote/
  [token] path is refused with 410 ("superseded by a newer
  version") - a stale token link can never place an order at
  outdated terms. Legacy quotes never carry supersededById, so
  existing data behaves identically.
- Issuing a revision DELETES the buyer's saved QuoteAllocation
  rows that point at the superseded quote (the buyer re-allocates
  against the new version; the dashboard states it - decision
  8's history stays intact, the working allocation does not).

Side effect (T2B): sending a quotation on a lead pings the
buyer's phone - notifyBuyerQuote in src/lib/notify.ts: nursery
name, the quote total, and one link (the requirement dashboard
when the lead carries a token, else the quote's public token
page). Legacy pre-T2 leads have no token and still get the quote
link. The waText env-gated pattern; a skipped ping never fails
the send.

### 5.8 /api/seller/leads (edit)

GET response additions: per lead, stockMatches = count of the
lead's productId-linked items this nursery stocks (0..n; the
"identify nurseries that can fulfil" hint - visibility rules
unchanged); per quote: version, supersededById, deliveryDays,
deposit, lines with qtyAvailable, counters. The lead's buyer token
is NEVER included (sellers do not get the dashboard link).

### 5.9 /api/seller/orders (edit) + dispatch photos

PATCH: new single-order action "dispatch" { vehicleNo, dispatchDate?
(defaults today IST), photoUrls? (<= 3) } - writes the dispatch
columns + OrderEvent; the status ladder and the existing actions
are untouched ("out" still flips OUT_FOR_DELIVERY and mints the
deliveryOtp). GET: response rows gain the PO + dispatch columns.
New route POST /api/seller/orders/[id]/photo - the blob upload
pattern from the product image route (seller-gated, 600 KB,
JPEG/PNG/WebP, returns the URL; the console attaches URLs via the
"dispatch" action).

### 5.10 /api/order/[token] (edit) + disputes

POST: existing action "confirm" unchanged; new action "dispute"
{ kind, qty, note, lineKey?, photos? } - allowed while status is
DELIVERED and within 7 days of deliveredAt (const
DISPUTE_WINDOW_DAYS; if the buyer never confirmed, the seller's
DELIVERED event date counts). Max 5 open-or-resolved disputes per
order. New public route POST /api/order/[token]/photo (token-
authorized blob upload for dispute photos, same caps). New seller
route /api/seller/disputes: GET (own nursery's disputes, newest
first) and PATCH { id, resolution, note } -> resolved (refund/
replace/adjust) or rejected; refund resolution on an online-paid
order flips Payment -> REFUNDED (bookkeeping only); every
resolution writes an OrderEvent and pings the buyer (buyerUpdate
pattern).

Dispute pings (T2D, decision 17b): filing a dispute pings the
seller (notifySellerDispute - kind, qty, order code); every
resolution pings the buyer (buyerDisputeResolved - resolution,
note). Both use the waText env-gated pattern.

### 5.11 Advance booking APIs (new, T2E)

- GET /api/catalog/bookings - public, open listings, ordered by
  readinessDate asc then id asc (the tie-breaker rule), each with
  remainingQty (qtyExpected - active bookings) and the nursery
  card fields.
- POST /api/bookings/[id]/reserve { name, phone, qty } - qty <=
  remainingQty; depositAmount = round(qty x pricePerUnit x
  depositPercent / 100); creates a RESERVED booking with its own
  token; returns { ok, token, depositAmount }.
- GET /api/bookings/[token] + POST /api/bookings/[token]
  { action: "cancel" | "convert" } - cancel while reserved (the
  listing's cancellationNote governs the deposit, handled off-
  platform and recorded); convert (once ready) creates a prefilled
  RFQ lead from the booking and returns its dashboard token.
- /api/seller/bookings GET (own) / POST (create listing) / PATCH
  { id, action: "close" } - plus a notifySellerBooking WhatsApp
  ping on reserve (the notify.ts pattern).

### 5.12 Backward compatibility table

| caller / contract | legacy behavior | why it is safe |
|---|---|---|
| homepage grid, /bulk, /shop/c, /shop/rescue, cart ?ids= lookups | default size 100 take, createdAt DESC | same params; only the boundary ORDER becomes deterministic (the fix itself) |
| current /bulk RFQ form -> /api/customer/rfq | body {items:[{productId?,name,qty,note?}]}, {ok:true} | old body still valid (new fields optional); response only ADDS token/ref |
| seller leads console | response shape today | additive fields only; ordering (id desc) unchanged |
| quote builder console | POST without new fields | identical behavior, version 1, no delivery/deposit columns |
| public /quote/[token] accept | accept places a single order | UNCHANGED for every existing quote (supersededById is always null pre-T2); the comparison path is additive; the 410 guard only fires for T2-revised quotes |
| seller orders console | ladder actions + settlement actions | new action value "dispatch" only; GET adds fields |
| /api/order/[token] confirm | buyer confirm + trust verdict | new action value "dispute" only |
| Order readers (slip, tracking, admin, notify) | columns today | all new columns nullable; meta keys additive |
| Vercel deploy window | previous code + new schema | migration adds tables/columns/indexes only |

## 6. UX behavior and edge cases

### 6.1 /bulk form (T2C)

- Each item row gains a Variety input (optional, placeholder
  t2_variety_ph) and a Unit select (t2_unit_* labels, default
  "plant"). Catalog-picked rows prefill variety from nothing (the
  product name IS the line); free-text rows use it for "Alphonso"
  style detail.
- Submit keeps the honeypot + client checks; success screen now
  shows the t2_req_sent title, a prominent link "Track this
  requirement" (/rfq/<token>) with the t2_req_link_hint, plus the
  existing WhatsApp CTA. The link only appears for new
  submissions (legacy leads have no token).

### 6.2 /rfq/[token] dashboard (T2C)

- Sections: requirement summary (items with variety/unit), the
  comparison table (one row per quoting nursery: name, product
  cost, freight, delivery t2_days_n, total, validity, deposit
  chip, version badge, partial-availability chip), then the
  allocation matrix, then issued POs.
- Sorting: total ascending (cheapest first), then deliveryDays.
  A nursery quoting with qtyAvailable < qty on any line shows the
  t2_avail_partial chip; lines it cannot supply at all are greyed
  in the matrix (0 max).
- Version history: a superseded quote shows "v2" -> "v3" badges;
  the buyer can expand older versions read-only. Accepting a
  counteroffer or revising never invalidates history.

### 6.3 Split allocation matrix (T2C)

- One row per requirement line; one input per quoting nursery
  (prefilled 0; "select single nursery" = fill one column).
  Live per-line status: t2_alloc_left / t2_alloc_done /
  t2_alloc_over (red, blocks). Live per-nursery totals (goods +
  that quote's freight) and the buyer's grand total (t2_alloc_total).
- Edge cases: over-allocation per line blocks; allocating above a
  nursery's qtyAvailable is clamped client-side and rejected
  server-side; a line nobody quotes fully can proceed via the
  t2_alloc_skip toggle (allowPartial) - the remainder stays
  unordered; clearing all inputs clears the allocation (empty
  replace); a nursery's revision resets that nursery's allocation
  column (the matrix shows the reset state and the buyer
  re-enters quantities against the live version).
- Issue flow: t2_issue_po -> confirm modal (t2_po_confirm_t/b)
  -> POST /po -> success panel listing each PO (t2_po_n +
  t2_po_view links to /order/<trackToken>/po) -> dashboard flips
  read-only.

### 6.4 Counteroffer (T2C)

- Per quote card, t2_counter_cta opens a small form: target unit
  price per line (prefilled with the quoted price), optional
  freight/deliveryDays targets, note. Send -> t2_counter_sent;
  the chip t2_counter_open shows until the nursery answers.
- Edge cases: only one open counteroffer per quote (resubmitting
  supersedes); counters on expired/answered quotes are refused
  (410/409); after a PO is issued the whole negotiation surface
  hides. The /quote/[token] page of a superseded version shows a
  "revised quotation available" banner (T2C) linking back to the
  requirement dashboard.

### 6.5 PO view, print and invoice (T2C)

- /order/[trackToken]/po - the A4 slip-pattern sheet: PO heading,
  poCode, buyer + nursery blocks (GSTIN), line table (name,
  variety, unitType label, qty, unit price, amount), freight,
  total, deposit terms block, delivery commitment (deliveryDays ->
  promised date), signature lines for buyer and seller (F207).
  /order/[trackToken]/invoice - same sheet, invoice heading, plus
  the payment record summary (online Payment status + settlement
  legs). Both render for the token holder; the seller console
  links to them from the order row (the slip pattern).
- F207 acceptance: the PO sheet shows two acceptance boxes -
  buyer (stamped at issue, meta.po.buyerAcceptedAt) and seller
  (the existing accept action: PENDING -> CONFIRMED + OrderEvent).
  The order page shows the same two-step state as a checklist.

### 6.6 Dispatch, delivery, disputes (T2C buyer / T2D seller)

- Seller console order panel: t2_dispatch_title form (vehicle,
  date, up to 3 loading photos via the blob upload) + the existing
  ladder buttons. Photos render as thumbnails on the buyer's
  order page; buyer gets the buyerUpdate ping.
- Buyer order page: dispatch card (vehicle, date, photos) once
  dispatched; the existing confirm-receipt action (F211); the
  t2_dispute_cta form after delivery (kind, qty, note, up to 3
  photos); dispute status chips and the resolution note when
  resolved (t2_dispute_* / t2_resolution_*).
- Edge cases: disputes outside the 7-day window are refused with
  a clear message; qty is capped at the ordered line qty; the
  seller resolves exactly once (409 on re-resolve); REFUND on an
  online-paid order flips Payment -> REFUNDED and states that the
  gateway refund is executed by Tomavine manually.

### 6.7 Repeat procurement (T2C)

- Entry points: "Repeat this order" on a delivered PO order page
  and "Repeat this requirement" on an issued RFQ dashboard.
  One tap -> new lead created -> redirect to the fresh /rfq/
  token. The notes prefix carries the provenance (PO codes); the
  sellers see the requirement as usual (stockMatches still hints).

### 6.8 Advance booking (T2E)

- /bookings (buyer): cards with variety, qty expected + remaining,
  readiness t2_ab_ready, booking price (inr()), deposit chip,
  cancellation terms (from the listing's cancellationNote),
  nursery block; reserve form (name, phone, qty) -> confirmation
  with the deposit due (t2_ab_reserve_hint) and the private
  /bookings/<token> link (t2_ab_my surfaces it again; no login).
- Seller console /seller/bookings: create/edit listings (fields
  per section 4), close listings, see reservations with deposit
  amounts and a "mark deposit received" note field (recorded on
  the booking row via the console), and the readiness state.
- Conversion: once readinessDate passes (computed at read), the
  buyer's token page offers t2_ab_convert -> prefilled RFQ ->
  the standard rails. Cancellation: allowed while reserved; the
  listing's conditions text is the contract (off-platform deposit
  handling recorded on-platform).
- Edge cases: qty >= 1 and <= remainingQty (server-validated);
  a listing with remainingQty 0 shows closed; converted bookings
  cannot re-convert (409); seller closing a listing blocks new
  reservations but leaves active bookings manageable.


#### New keys shipped by T2G (8)

| key | en | hi | te | kn | ta | mr |
|---|---|---|---|---|---|---|
| `t2_wa_chat_nursery` | Chat on WhatsApp | \u0935\u094D\u0939\u093E\u091F\u094D\u0938\u090F\u092A \u092A\u0930 \u092C\u093E\u0924 \u0915\u0930\u0947\u0902 | \u0C35\u0C3E\u0C1F\u0C4D\u0C38\u0C3E\u0C2A\u0C4D\u200C\u0C32\u0C4B \u0C2E\u0C3E\u0C1F\u0C3E\u0C21\u0C02\u0C21\u0C3F | \u0CB5\u0CBE\u0C9F\u0CCD\u0CB8\u0CBE\u0CAA\u0CCD\u200C\u0CA8\u0CB2\u0CCD\u0CB2\u0CBF \u0CAE\u0CBE\u0CA4\u0CA8\u0CBE\u0CA1\u0CBF | \u0BB5\u0BBE\u0B9F\u0BCD\u0BB8\u0BCD\u0B85\u0BAA\u0BCD\u0BAA\u0BBF\u0BB2\u0BCD \u0BAA\u0BC7\u0B9A\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD | \u0935\u094D\u0939\u093E\u091F\u094D\u0938\u0905\u0945\u092A\u0935\u0930 \u092C\u094B\u0932\u093E |
| `t2_wa_chat_product` | Ask about this product | \u0907\u0938 \u0909\u0924\u094D\u092A\u093E\u0926 \u0915\u0947 \u092C\u093E\u0930\u0947 \u092E\u0947\u0902 \u092A\u0942\u091B\u0947\u0902 | \u0C08 \u0C09\u0C24\u0C4D\u0C2A\u0C24\u0C4D\u0C24\u0C3F \u0C17\u0C41\u0C30\u0C3F\u0C02\u0C1A\u0C3F \u0C05\u0C21\u0C17\u0C02\u0C21\u0C3F | \u0C88 \u0C89\u0CA4\u0CCD\u0CAA\u0CA8\u0CCD\u0CA8\u0CA6 \u0CAC\u0C97\u0CCD\u0C97\u0CC6 \u0C95\u0CC7\u0CB3\u0CBF | \u0B87\u0BA8\u0BCD\u0BA4 \u0BAA\u0BCA\u0BB0\u0BC1\u0BB3\u0BC8\u0BAA\u0BCD \u0BAA\u0BB1\u0BCD\u0BB1\u0BBF \u0B95\u0BC7\u0BB3\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD | \u092F\u093E \u0909\u0924\u094D\u092A\u093E\u0926\u093E\u092C\u0926\u094D\u0926\u0932 \u0935\u093F\u091A\u093E\u0930\u093E |
| `t2_wa_chat_quote` | Discuss this quotation | \u0907\u0938 \u0915\u094B\u091F\u0947\u0936\u0928 \u092A\u0930 \u092C\u093E\u0924 \u0915\u0930\u0947\u0902 | \u0C08 \u0C15\u0C4B\u0C1F\u0C47\u0C37\u0C28\u0C4D\u200C\u0C2A\u0C48 \u0C2E\u0C3E\u0C1F\u0C3E\u0C21\u0C02\u0C21\u0C3F | \u0C88 \u0C95\u0CCB\u0C9F\u0CC7\u0CB7\u0CA8\u0CCD \u0CAC\u0C97\u0CCD\u0C97\u0CC6 \u0CAE\u0CBE\u0CA4\u0CA8\u0CBE\u0CA1\u0CBF | \u0B87\u0BA8\u0BCD\u0BA4 \u0BAE\u0BC7\u0BB1\u0BCD\u0B95\u0BCB\u0BB3\u0BC8\u0BAA\u0BCD \u0BAA\u0BB1\u0BCD\u0BB1\u0BBF \u0BAA\u0BC7\u0B9A\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD | \u092F\u093E \u0915\u094B\u091F\u0947\u0936\u0928\u0935\u0930 \u092C\u094B\u0932\u093E |
| `t2_wa_chat_order` | Chat about this order | \u0907\u0938 \u0911\u0930\u094D\u0921\u0930 \u0915\u0947 \u092C\u093E\u0930\u0947 \u092E\u0947\u0902 \u092C\u093E\u0924 \u0915\u0930\u0947\u0902 | \u0C08 \u0C06\u0C30\u0C4D\u0C21\u0C30\u0C4D \u0C17\u0C41\u0C30\u0C3F\u0C02\u0C1A\u0C3F \u0C2E\u0C3E\u0C1F\u0C3E\u0C21\u0C02\u0C21\u0C3F | \u0C88 \u0C86\u0CB0\u0CCD\u0CA1\u0CB0\u0CCD \u0CAC\u0C97\u0CCD\u0C97\u0CC6 \u0CAE\u0CBE\u0CA4\u0CA8\u0CBE\u0CA1\u0CBF | \u0B87\u0BA8\u0BCD\u0BA4 \u0B86\u0BB0\u0BCD\u0B9F\u0BB0\u0BC8\u0BAA\u0BCD \u0BAA\u0BB1\u0BCD\u0BB1\u0BBF \u0BAA\u0BC7\u0B9A\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD | \u092F\u093E \u0911\u0930\u094D\u0921\u0930\u092C\u0926\u094D\u0926\u0932 \u092C\u094B\u0932\u093E |
| `t2_wa_prefill_product` | Hi, I want to ask about {name} on Tomavine. | \u0928\u092E\u0938\u094D\u0924\u0947, Tomavine \u092A\u0930 {name} \u0915\u0947 \u092C\u093E\u0930\u0947 \u092E\u0947\u0902 \u091C\u093E\u0928\u0915\u093E\u0930\u0940 \u091A\u093E\u0939\u093F\u090F\u0964 | \u0C28\u0C2E\u0C38\u0C4D\u0C24\u0C47, Tomavine\u0C32\u0C4B {name} \u0C17\u0C41\u0C30\u0C3F\u0C02\u0C1A\u0C3F \u0C38\u0C2E\u0C3E\u0C1A\u0C3E\u0C30\u0C02 \u0C15\u0C3E\u0C35\u0C3E\u0C32\u0C3F. | \u0CA8\u0CAE\u0CB8\u0CCD\u0C95\u0CBE\u0CB0, Tomavine\u0CA8\u0CB2\u0CCD\u0CB2\u0CBF {name} \u0CAC\u0C97\u0CCD\u0C97\u0CC6 \u0CAE\u0CBE\u0CB9\u0CBF\u0CA4\u0CBF \u0CAC\u0CC7\u0C95\u0CC1. | \u0BB5\u0BA3\u0B95\u0BCD\u0B95\u0BAE\u0BCD, Tomavine-\u0BB2\u0BCD {name} \u0BAA\u0BB1\u0BCD\u0BB1\u0BBF \u0BA4\u0B95\u0BB5\u0BB2\u0BCD \u0BB5\u0BC7\u0BA3\u0BCD\u0B9F\u0BC1\u0BAE\u0BCD. | \u0928\u092E\u0938\u094D\u0915\u093E\u0930, Tomavine \u0935\u0930 {name} \u092C\u0926\u094D\u0926\u0932 \u092E\u093E\u0939\u093F\u0924\u0940 \u0939\u0935\u0940 \u0906\u0939\u0947. |
| `t2_wa_prefill_quote` | Hi, about quotation {ref} on Tomavine: | \u0928\u092E\u0938\u094D\u0924\u0947, Tomavine \u092A\u0930 \u0915\u094B\u091F\u0947\u0936\u0928 {ref} \u0915\u0947 \u092C\u093E\u0930\u0947 \u092E\u0947\u0902: | \u0C28\u0C2E\u0C38\u0C4D\u0C24\u0C47, Tomavine\u0C32\u0C4B \u0C15\u0C4B\u0C1F\u0C47\u0C37\u0C28\u0C4D {ref} \u0C17\u0C41\u0C30\u0C3F\u0C02\u0C1A\u0C3F: | \u0CA8\u0CAE\u0CB8\u0CCD\u0C95\u0CBE\u0CB0, Tomavine\u0CA8\u0CB2\u0CCD\u0CB2\u0CBF \u0C95\u0CCB\u0C9F\u0CC7\u0CB7\u0CA8\u0CCD {ref} \u0CAC\u0C97\u0CCD\u0C97\u0CC6: | \u0BB5\u0BA3\u0B95\u0BCD\u0B95\u0BAE\u0BCD, Tomavine-\u0BB2\u0BCD \u0BAE\u0BC7\u0BB1\u0BCD\u0B95\u0BCB\u0BB3\u0BCD {ref} \u0BAA\u0BB1\u0BCD\u0BB1\u0BBF: | \u0928\u092E\u0938\u094D\u0915\u093E\u0930, Tomavine \u0935\u0930 \u0915\u094B\u091F\u0947\u0936\u0928 {ref} \u092C\u0926\u094D\u0926\u0932: |
| `t2_wa_prefill_order` | Hi, about order {code} on Tomavine: | \u0928\u092E\u0938\u094D\u0924\u0947, Tomavine \u092A\u0930 \u0911\u0930\u094D\u0921\u0930 {code} \u0915\u0947 \u092C\u093E\u0930\u0947 \u092E\u0947\u0902: | \u0C28\u0C2E\u0C38\u0C4D\u0C24\u0C47, Tomavine\u0C32\u0C4B \u0C06\u0C30\u0C4D\u0C21\u0C30\u0C4D {code} \u0C17\u0C41\u0C30\u0C3F\u0C02\u0C1A\u0C3F: | \u0CA8\u0CAE\u0CB8\u0CCD\u0C95\u0C3E\u0CB0, Tomavine\u0CA8\u0CB2\u0CCD\u0CB2\u0CBF \u0C86\u0CB0\u0C4D\u0C21\u0CB0\u0C4D {code} \u0CAC\u0C97\u0CCD\u0C97\u0CC6: | \u0BB5\u0BA3\u0B95\u0BCD\u0B95\u0BAE\u0BCD, Tomavine-\u0BB2\u0BCD \u0B86\u0BB0\u0BCD\u0B9F\u0BB0\u0BCD {code} \u0BAA\u0BB1\u0BCD\u0BB1\u0BBF: | \u0928\u092E\u0938\u094D\u0915\u093E\u0930, Tomavine \u0935\u0930 \u0911\u0930\u094D\u0921\u0930 {code} \u092C\u0926\u094D\u0926\u0932: |
| `t2_wa_prefill_nursery` | Hi, I have a question for {name} (Tomavine). | \u0928\u092E\u0938\u094D\u0924\u0947, \u092E\u0941\u091D\u0947 {name} \u0938\u0947 \u0938\u0935\u093E\u0932 \u092A\u0942\u091B\u0928\u093E \u0939\u0948 (Tomavine)\u0964 | \u0C28\u0C2E\u0C38\u0C4D\u0C24\u0C47, {name}\u0C15\u0C3F \u0C12\u0C15 \u0C2A\u0C4D\u0C30\u0C36\u0C4D\u0C28 \u0C05\u0C21\u0C17\u0C3E\u0C32\u0C3F (Tomavine). | \u0CA8\u0CAE\u0CB8\u0CCD\u0C95\u0CBE\u0CB0, {name}\u0C97\u0CC6 \u0C92\u0C82\u0CA6\u0CC1 \u0CAA\u0CCD\u0CB0\u0CB6\u0CCD\u0CA8\u0CC6 \u0C95\u0CC7\u0CB3\u0CAC\u0CC7\u0C95\u0CC1 (Tomavine). | \u0BB5\u0BA3\u0B95\u0BCD\u0B95\u0BAE\u0BCD, {name}-\u0B95\u0BCD\u0B95\u0BC1 \u0B92\u0BB0\u0BC1 \u0B95\u0BC7\u0BB3\u0BCD\u0BB5\u0BBF \u0B95\u0BC7\u0B9F\u0BCD\u0B95 \u0BB5\u0BC7\u0BA3\u0BCD\u0B9F\u0BC1\u0BAE\u0BCD (Tomavine). | \u0928\u092E\u0938\u094D\u0915\u093E\u0930, {name} \u0932\u093E \u090F\u0915 \u092A\u094D\u0930\u0936\u094D\u0928 \u0935\u093F\u091A\u093E\u0930\u093E\u092F\u091A\u093E \u0906\u0939\u0947 (Tomavine). |

#### New keys shipped by T2C (63)

| key | en | hi | te | kn | ta | mr |
|---|---|---|---|---|---|---|
| `t2_variety_ph` | Variety (optional) | \u0915\u093F\u0938\u094D\u092E (\u0935\u0948\u0915\u0932\u094D\u092A\u093F\u0915) | \u0C30\u0C15\u0C02 (\u0C10\u0C1A\u0C4D\u0C1B\u0C3F\u0C15\u0C02) | \u0CA4\u0CB3\u0CBF (\u0C90\u0C9A\u0CCD\u0C9B\u0CBF\u0C95) | \u0BB0\u0B95\u0BAE\u0BCD (\u0BB5\u0BBF\u0BB0\u0BC1\u0BAA\u0BCD\u0BAA\u0BA4\u0BCD\u0BA4\u0BC7\u0BB0\u0BCD\u0BB5\u0BC1) | \u091C\u093E\u0924 (\u0910\u091A\u094D\u091B\u093F\u0915) |
| `t2_unit_label` | Unit | \u092F\u0942\u0928\u093F\u091F | \u0C2F\u0C42\u0C28\u0C3F\u0C1F\u0C4D | \u0C98\u0C9F\u0C95 | \u0B85\u0BB2\u0B95\u0BC1 | \u090F\u0915\u0915 |
| `t2_unit_plant` | Plants | \u092A\u094C\u0927\u0947 | \u0C2E\u0C4A\u0C15\u0C4D\u0C15\u0C32\u0C41 | \u0CB8\u0CB8\u0CBF\u0C97\u0CB3\u0CC1 | \u0BA8\u0BBE\u0BB1\u0BCD\u0BB1\u0BC1\u0B95\u0BB3\u0BCD | \u0930\u094B\u092A\u0947 |
| `t2_unit_graft` | Grafts | \u0915\u0932\u092E | \u0C17\u0C4D\u0C30\u0C3E\u0C2B\u0C4D\u0C1F\u0C4D\u200C\u0C32\u0C41 | \u0C95\u0CB8\u0CBF | \u0B92\u0B9F\u0BCD\u0B9F\u0BC1\u0B95\u0BB3\u0BCD | \u0915\u0932\u092E |
| `t2_unit_seedling` | Seedlings | \u0905\u0902\u0915\u0941\u0930 | \u0C28\u0C3E\u0C30\u0C41 | \u0CB8\u0CB8\u0CBF | \u0BA8\u0BBE\u0BB1\u0BCD\u0BB1\u0BC1 | \u0930\u094B\u092A\u091F\u0940 |
| `t2_unit_bag` | Bags | \u092C\u0948\u0917 | \u0C38\u0C02\u0C1A\u0C41\u0C32\u0C41 | \u0C9A\u0CC0\u0CB2\u0C97\u0CB3\u0CC1 | \u0BAA\u0BC8\u0B95\u0BB3\u0BCD | \u092A\u093F\u0936\u0935\u094D\u092F\u093E |
| `t2_unit_tray` | Trays | \u091F\u094D\u0930\u0947 | \u0C1F\u0C4D\u0C30\u0C47\u0C32\u0C41 | \u0C9F\u0CCD\u0CB0\u0CC7\u0C97\u0CB3\u0CC1 | \u0BA4\u0B9F\u0BCD\u0B9F\u0BC1\u0B95\u0BB3\u0BCD | \u091F\u094D\u0930\u0947 |
| `t2_unit_kg` | Kg | \u0915\u093F\u0932\u094B | \u0C15\u0C3F\u0C32\u0C4B | \u0C95\u0CC6\u0C9C\u0CBF | \u0B95\u0BBF\u0BB2\u0BCB | \u0915\u093F\u0932\u094B |
| `t2_req_sent` | Requirement sent | \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E \u092D\u0947\u091C \u0926\u0940 \u0917\u0908 | \u0C05\u0C35\u0C38\u0C30\u0C02 \u0C2A\u0C02\u0C2A\u0C2C\u0C21\u0C3F\u0C02\u0C26\u0C3F | \u0C85\u0C97\u0CA4\u0CCD\u0CAF \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 | \u0BA4\u0BC7\u0BB5\u0BC8 \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1 | \u0917\u0930\u091C \u092A\u093E\u0920\u0935\u0932\u0940 |
| `t2_track_req` | Track this requirement | \u0907\u0938 \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E \u0915\u094B \u091F\u094D\u0930\u0948\u0915 \u0915\u0930\u0947\u0902 | \u0C08 \u0C05\u0C35\u0C38\u0C30\u0C3E\u0C28\u0C4D\u0C28\u0C3F \u0C1F\u0C4D\u0C30\u0C3E\u0C15\u0C4D \u0C1A\u0C47\u0C2F\u0C02\u0C21\u0C3F | \u0C88 \u0C85\u0C97\u0CA4\u0CCD\u0CAF\u0CB5\u0CA8\u0CCD\u0CA8\u0CC1 \u0C9F\u0CCD\u0CB0\u0CCD\u0CAF\u0CBE\u0C95\u0CCD \u0CAE\u0CBE\u0CA1\u0CBF | \u0B87\u0BA8\u0BCD\u0BA4 \u0BA4\u0BC7\u0BB5\u0BC8\u0BAF\u0BC8 \u0B95\u0BA3\u0BCD\u0B95\u0BBE\u0BA3\u0BBF\u0B95\u0BCD\u0B95\u0BB5\u0BC1\u0BAE\u0BCD | \u0939\u0940 \u0917\u0930\u091C \u091F\u094D\u0930\u0945\u0915 \u0915\u0930\u093E |
| `t2_req_link_hint` | Save this link - it shows every quotation and lets you issue the purchase order. | \u092F\u0939 \u0932\u093F\u0902\u0915 \u0938\u0939\u0947\u091C\u0947\u0902 - \u0907\u0938\u092E\u0947\u0902 \u0939\u0930 \u0915\u094B\u091F\u0947\u0936\u0928 \u0926\u093F\u0916\u0924\u093E \u0939\u0948 \u0914\u0930 \u0916\u0930\u0940\u0926 \u0906\u0926\u0947\u0936 \u091C\u093E\u0930\u0940 \u0915\u0930\u0928\u0947 \u0926\u0947\u0924\u093E \u0939\u0948\u0964 | \u0C08 \u0C32\u0C3F\u0C02\u0C15\u0C4D \u0C38\u0C47\u0C35\u0C4D \u0C1A\u0C47\u0C2F\u0C02\u0C21\u0C3F - \u0C2A\u0C4D\u0C30\u0C24\u0C3F \u0C15\u0C4B\u0C1F\u0C47\u0C37\u0C28\u0C4D \u0C1A\u0C42\u0C2A\u0C41\u0C24\u0C41\u0C02\u0C26\u0C3F \u0C2E\u0C30\u0C3F\u0C2F\u0C41 \u0C15\u0C4A\u0C28\u0C41\u0C17\u0C4B\u0C32\u0C41 \u0C06\u0C26\u0C47\u0C36\u0C02 \u0C1C\u0C3E\u0C30\u0C40 \u0C1A\u0C47\u0C2F\u0C21\u0C3E\u0C28\u0C3F\u0C15\u0C3F \u0C05\u0C28\u0C41\u0C2E\u0C24\u0C3F\u0C38\u0C4D\u0C24\u0C41\u0C02\u0C26\u0C3F. | \u0C88 \u0CB2\u0CBF\u0C82\u0C95\u0CCD \u0C89\u0CB3\u0CBF\u0CB8\u0CBF - \u0CAA\u0CCD\u0CB0\u0CA4\u0CBF \u0C95\u0CCB\u0C9F\u0CC7\u0CB7\u0CA8\u0CCD \u0CA4\u0CCB\u0CB0\u0CBF\u0CB8\u0CC1\u0CA4\u0CCD\u0CA4\u0CA6\u0CC6 \u0CAE\u0CA4\u0CCD\u0CA4\u0CC1 \u0C96\u0CB0\u0CC0\u0CA6\u0CBF \u0C86\u0CA6\u0CC7\u0CB6 \u0CA8\u0CC0\u0CA1\u0CB2\u0CC1 \u0C85\u0CA8\u0CC1\u0CB5\u0CC1 \u0CAE\u0CBE\u0CA1\u0CBF\u0C95\u0CCA\u0CA1\u0CC1\u0CA4\u0CCD\u0CA4\u0CA6\u0CC6. | \u0B87\u0BA8\u0BCD\u0BA4 \u0B87\u0BA3\u0BC8\u0BAA\u0BCD\u0BAA\u0BC8 \u0B9A\u0BC7\u0BAE\u0BBF\u0B95\u0BCD\u0B95\u0BB5\u0BC1\u0BAE\u0BCD - \u0B92\u0BB5\u0BCD\u0BB5\u0BCA\u0BB0\u0BC1 \u0BAE\u0BC7\u0BB1\u0BCD\u0B95\u0BCB\u0BB3\u0BC1\u0BAE\u0BCD \u0B95\u0BBE\u0B9F\u0BCD\u0B9F\u0BAA\u0BCD\u0BAA\u0B9F\u0BC1\u0BAE\u0BCD, \u0B95\u0BCA\u0BB3\u0BCD\u0BAE\u0BC1\u0BA4\u0BB2\u0BCD \u0B86\u0BA3\u0BC8\u0BAF\u0BC8 \u0BB5\u0BC6\u0BB3\u0BBF\u0BAF\u0BBF\u0B9F\u0BB2\u0BBE\u0BAE\u0BCD. | \u0939\u093E \u0926\u0941\u0935\u093E \u091C\u0924\u0928 \u0915\u0930\u093E - \u092A\u094D\u0930\u0924\u094D\u092F\u0947\u0915 \u0915\u094B\u091F\u0947\u0936\u0928 \u0926\u093F\u0938\u0924\u094B \u0906\u0923\u093F \u0916\u0930\u0947\u0926\u0940 \u0911\u0930\u094D\u0921\u0930 \u091C\u093E\u0930\u0940 \u0915\u0930\u0924\u093E \u092F\u0947\u0924\u094B. |
| `t2_req_title` | Your requirement | \u0906\u092A\u0915\u0940 \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E | \u0C2E\u0C40 \u0C05\u0C35\u0C38\u0C30\u0C02 | \u0CA8\u0CBF\u0CAE\u0CCD\u0CAE \u0C85\u0C97\u0CA4\u0CCD\u0CAF | \u0B89\u0B99\u0BCD\u0B95\u0BB3\u0BCD \u0BA4\u0BC7\u0BB5\u0BC8 | \u0924\u0941\u092E\u091A\u0940 \u0917\u0930\u091C |
| `t2_req_items` | Requested items | \u092E\u093E\u0902\u0917\u0940 \u0917\u0908 \u0935\u0938\u094D\u0924\u0941\u090F\u0902 | \u0C05\u0C21\u0C3F\u0C17\u0C3F\u0C28 \u0C35\u0C38\u0C4D\u0C24\u0C41\u0C35\u0C41\u0C32\u0C41 | \u0C95\u0CCB\u0CB0\u0CBF\u0CA6 \u0CB5\u0CB8\u0CCD\u0CA4\u0CC1\u0C97\u0CB3\u0CC1 | \u0B95\u0BCB\u0BB0\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F \u0BAA\u0BCA\u0BB0\u0BC1\u0B9F\u0BCD\u0B95\u0BB3\u0BCD | \u092E\u093E\u0917\u093F\u0924\u0932\u094D\u092F\u093E \u0935\u0938\u094D\u0924\u0942 |
| `t2_quotes_wait` | No quotations yet - nurseries are reviewing your list. | \u0905\u092D\u0940 \u0915\u094B\u0908 \u0915\u094B\u091F\u0947\u0936\u0928 \u0928\u0939\u0940\u0902 - \u0928\u0930\u094D\u0938\u0930\u093F\u092F\u093E\u0902 \u0906\u092A\u0915\u0940 \u0938\u0942\u091A\u0940 \u0926\u0947\u0916 \u0930\u0939\u0940 \u0939\u0948\u0902\u0964 | \u0C07\u0C02\u0C15\u0C3E \u0C15\u0C4B\u0C1F\u0C47\u0C37\u0C28\u0C4D\u200C\u0C32\u0C41 \u0C32\u0C47\u0C35\u0C41 - \u0C28\u0C30\u0C4D\u0C38\u0C30\u0C40\u0C32\u0C41 \u0C2E\u0C40 \u0C1C\u0C3E\u0C2C\u0C3F\u0C24\u0C3E\u0C28\u0C41 \u0C38\u0C2E\u0C40\u0C15\u0C4D\u0C37\u0C3F\u0C38\u0C4D\u0C24\u0C41\u0C28\u0C4D\u0C28\u0C3E\u0C2F\u0C3F. | \u0C87\u0CA8\u0CCD\u0CA8\u0CC2 \u0C95\u0CCB\u0C9F\u0CC7\u0CB7\u0CA8\u0CCD\u200C\u0C97\u0CB3\u0CBF\u0CB2\u0CCD\u0CB2 - \u0CA8\u0CB0\u0CCD\u0CB8\u0CB0\u0CBF\u0C97\u0CB3\u0CC1 \u0CA8\u0CBF\u0CAE\u0CCD\u0CAE \u0CAA\u0C9F\u0CCD\u0C9F\u0CBF\u0CAF\u0CA8\u0CCD\u0CA8\u0CC1 \u0CAA\u0CB0\u0CBF\u0CB6\u0CC0\u0CB2\u0CBF\u0CB8\u0CC1\u0CA4\u0CCD\u0CA4\u0CBF\u0CB5\u0CC6. | \u0B87\u0BA9\u0BCD\u0BA9\u0BC1\u0BAE\u0BCD \u0BAE\u0BC7\u0BB1\u0BCD\u0B95\u0BCB\u0BB3\u0BCD\u0B95\u0BB3\u0BCD \u0B87\u0BB2\u0BCD\u0BB2\u0BC8 - \u0BA8\u0BB0\u0BCD\u0B9A\u0BB0\u0BBF\u0B95\u0BB3\u0BCD \u0B89\u0B99\u0BCD\u0B95\u0BB3\u0BCD \u0BAA\u0B9F\u0BCD\u0B9F\u0BBF\u0BAF\u0BB2\u0BC8 \u0BAA\u0BB0\u0BBF\u0B9A\u0BC0\u0BB2\u0BBF\u0B95\u0BCD\u0B95\u0BBF\u0BA9\u0BCD\u0BB1\u0BA9. | \u0905\u091C\u0942\u0928 \u0915\u094B\u091F\u0947\u0936\u0928 \u0928\u093E\u0939\u0940 - \u0928\u0930\u094D\u0938\u0930\u0940 \u0924\u0941\u092E\u091A\u0940 \u092F\u093E\u0926\u0940 \u092A\u093E\u0939\u0924 \u0906\u0939\u0947\u0924. |
| `t2_quotes_n` | {n} quotations | {n} \u0915\u094B\u091F\u0947\u0936\u0928 | {n} \u0C15\u0C4B\u0C1F\u0C47\u0C37\u0C28\u0C4D\u200C\u0C32\u0C41 | {n} \u0C95\u0CCB\u0C9F\u0CC7\u0CB7\u0CA8\u0CCD\u200C\u0C97\u0CB3\u0CC1 | {n} \u0BAE\u0BC7\u0BB1\u0BCD\u0B95\u0BCB\u0BB3\u0BCD\u0B95\u0BB3\u0BCD | {n} \u0915\u094B\u091F\u0947\u0936\u0928 |
| `t2_quote_one` | 1 quotation | 1 \u0915\u094B\u091F\u0947\u0936\u0928 | 1 \u0C15\u0C4B\u0C1F\u0C47\u0C37\u0C28\u0C4D | 1 \u0C95\u0CCB\u0C9F\u0CC7\u0CB7\u0CA8\u0CCD | 1 \u0BAE\u0BC7\u0BB1\u0BCD\u0B95\u0BCB\u0BB3\u0BCD | 1 \u0915\u094B\u091F\u0947\u0936\u0928 |
| `t2_col_goods` | Product cost | \u0909\u0924\u094D\u092A\u093E\u0926 \u0932\u093E\u0917\u0924 | \u0C09\u0C24\u0C4D\u0C2A\u0C24\u0C4D\u0C24\u0C3F \u0C16\u0C30\u0C4D\u0C1A\u0C41 | \u0C89\u0CA4\u0CCD\u0CAA\u0CA8\u0CCD\u0CA8 \u0CB5\u0CC6\u0C9A\u0CCD\u0C9A | \u0BAA\u0BCA\u0BB0\u0BC1\u0BB3\u0BCD \u0B9A\u0BC6\u0BB2\u0BB5\u0BC1 | \u0909\u0924\u094D\u092A\u093E\u0926\u0928 \u0916\u0930\u094D\u091A |
| `t2_col_freight` | Freight | \u092E\u093E\u0932 \u0922\u0941\u0932\u093E\u0908 | \u0C30\u0C35\u0C3E\u0C23\u0C3E \u0C16\u0C30\u0C4D\u0C1A\u0C41 | \u0CB8\u0CBE\u0C97\u0CBE\u0CA3\u0CBF\u0C95\u0CC6 | \u0B9A\u0BB0\u0B95\u0BCD\u0B95\u0BC1 \u0B95\u0B9F\u0BCD\u0B9F\u0BA3\u0BAE\u0BCD | \u0935\u093E\u0939\u0924\u0942\u0915 \u0936\u0941\u0932\u094D\u0915 |
| `t2_col_delivery` | Delivery | \u0921\u093F\u0932\u0940\u0935\u0930\u0940 | \u0C21\u0C46\u0C32\u0C3F\u0C35\u0C30\u0C40 | \u0CB5\u0CBF\u0CA4\u0CB0\u0CA3\u0CC6 | \u0B9F\u0BC6\u0BB2\u0BBF\u0BB5\u0BB0\u0BBF | \u0921\u093F\u0932\u093F\u0935\u094D\u0939\u0930\u0940 |
| `t2_days_n` | {n} days | {n} \u0926\u093F\u0928 | {n} \u0C30\u0C4B\u0C1C\u0C41\u0C32\u0C41 | {n} \u0CA6\u0CBF\u0CA8\u0C97\u0CB3\u0CC1 | {n} \u0BA8\u0BBE\u0B9F\u0BCD\u0B95\u0BB3\u0BCD | {n} \u0926\u093F\u0935\u0938 |
| `t2_avail_partial` | Partial availability | \u0906\u0902\u0936\u093F\u0915 \u0909\u092A\u0932\u092C\u094D\u0927\u0924\u093E | \u0C2A\u0C3E\u0C15\u0C4D\u0C37\u0C3F\u0C15 \u0C32\u0C2D\u0C4D\u0C2F\u0C24 | \u0CAD\u0CBE\u0C97\u0CB6\u0C83 \u0CB2\u0CAD\u0CCD\u0CAF\u0CA4\u0CC6 | \u0BAA\u0B95\u0BC1\u0BA4\u0BBF \u0B95\u0BBF\u0B9F\u0BC8\u0B95\u0BCD\u0B95\u0BC1\u0BAE\u0BCD | \u092D\u093E\u0917\u093F\u0915 \u0909\u092A\u0932\u092C\u094D\u0927\u0924\u093E |
| `t2_not_quoted` | Not quoted | \u0915\u094B\u091F\u0947\u0936\u0928 \u0928\u0939\u0940\u0902 \u0926\u093F\u092F\u093E | \u0C15\u0C4B\u0C1F\u0C47\u0C37\u0C28\u0C4D \u0C07\u0C35\u0C4D\u0C35\u0C32\u0C47\u0C26\u0C41 | \u0C95\u0CCB\u0C9F\u0CC7\u0CB7\u0CA8\u0CCD \u0CA8\u0CC0\u0CA1\u0CBF\u0CB2\u0CCD\u0CB2 | \u0BAE\u0BC7\u0BB1\u0BCD\u0B95\u0BCB\u0BB3\u0BCD \u0B87\u0BB2\u0BCD\u0BB2\u0BC8 | \u0915\u094B\u091F\u0947\u0936\u0928 \u0926\u093F\u0932\u0947 \u0928\u093E\u0939\u0940 |
| `t2_version` | v{n} | v{n} | v{n} | v{n} | v{n} | v{n} |
| `t2_deposit_terms` | Advance deposit | \u0905\u0917\u094D\u0930\u093F\u092E \u091C\u092E\u093E | \u0C2E\u0C41\u0C02\u0C26\u0C38\u0C4D\u0C24\u0C41 \u0C21\u0C3F\u0C2A\u0C3E\u0C1C\u0C3F\u0C1F\u0C4D | \u0CAE\u0CC1\u0C82\u0C97\u0CA1 \u0CA0\u0CC7\u0CB5\u0CA3\u0CBF | \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA3 \u0BB5\u0BC8\u0BAA\u0BCD\u0BAA\u0BC1 | \u0905\u0917\u094D\u0930\u093F\u092E \u0920\u0947\u0935\u0940 |
| `t2_deposit_pct` | {n}% advance | {n}% \u0905\u0917\u094D\u0930\u093F\u092E | {n}% \u0C2E\u0C41\u0C02\u0C26\u0C38\u0C4D\u0C24\u0C41 | {n}% \u0CAE\u0CC1\u0C82\u0C97\u0CA1 | {n}% \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA3\u0BAE\u0BCD | {n}% \u0905\u0917\u094D\u0930\u0940 |
| `t2_deposit_fixed` | Advance: {amount} | \u0905\u0917\u094D\u0930\u093F\u092E: {amount} | \u0C2E\u0C41\u0C02\u0C26\u0C38\u0C4D\u0C24\u0C41: {amount} | \u0CAE\u0CC1\u0C82\u0C97\u0CA1: {amount} | \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA3\u0BAE\u0BCD: {amount} | \u0905\u0917\u094D\u0930\u0940: {amount} |
| `t2_balance_before_dispatch` | Balance before dispatch | \u092D\u0947\u091C\u0928\u0947 \u0938\u0947 \u092A\u0939\u0932\u0947 \u0936\u0947\u0937 | \u0C2A\u0C02\u0C2A\u0C47 \u0C2E\u0C41\u0C02\u0C26\u0C41 \u0C2E\u0C3F\u0C17\u0C3F\u0C32\u0C3F\u0C28 \u0C2E\u0C4A\u0C24\u0C4D\u0C24\u0C02 | \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CC1\u0CB5 \u0CAE\u0CCA\u0CA6\u0CB2\u0CC1 \u0C89\u0CB3\u0CBF\u0CA6 \u0CAE\u0CCA\u0CA4\u0CCD\u0CA4 | \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BC1\u0BB5\u0BA4\u0BB1\u0BCD\u0B95\u0BC1 \u0BAE\u0BC1\u0BA9\u0BCD \u0BAE\u0BC0\u0BA4\u0BBF | \u092A\u093E\u0920\u0935\u0923\u094D\u092F\u093E\u092A\u0942\u0930\u094D\u0935\u0940 \u0909\u0930\u094D\u0935\u0930\u093F\u0924 |
| `t2_alloc_title` | Allocate quantities | \u092E\u093E\u0924\u094D\u0930\u093E \u0906\u0935\u0902\u091F\u093F\u0924 \u0915\u0930\u0947\u0902 | \u0C2A\u0C30\u0C3F\u0C2E\u0C3E\u0C23\u0C3E\u0C32\u0C41 \u0C15\u0C47\u0C1F\u0C3E\u0C2F\u0C3F\u0C02\u0C1A\u0C02\u0C21\u0C3F | \u0CAA\u0CCD\u0CB0\u0CAE\u0CBE\u0CA3\u0C97\u0CB3\u0CA8\u0CCD\u0CA8\u0CC1 \u0CA8\u0CBF\u0CAF\u0CCB\u0C9C\u0CBF\u0CB8\u0CBF | \u0B85\u0BB3\u0BB5\u0BC1\u0B95\u0BB3\u0BC8 \u0B92\u0BA4\u0BC1\u0B95\u0BCD\u0B95\u0BB5\u0BC1\u0BAE\u0BCD | \u092A\u094D\u0930\u092E\u093E\u0923 \u0935\u093F\u092D\u093E\u0917\u093E |
| `t2_alloc_from` | Qty from this nursery | \u0907\u0938 \u0928\u0930\u094D\u0938\u0930\u0940 \u0938\u0947 \u092E\u093E\u0924\u094D\u0930\u093E | \u0C08 \u0C28\u0C30\u0C4D\u0C38\u0C30\u0C40 \u0C28\u0C41\u0C02\u0C21\u0C3F \u0C2A\u0C30\u0C3F\u0C2E\u0C3E\u0C23\u0C02 | \u0C88 \u0CA8\u0CB0\u0CCD\u0CB8\u0CB0\u0CBF\u0CAF\u0CBF\u0C82\u0CA6 \u0CAA\u0CCD\u0CB0\u0CAE\u0CBE\u0CA3 | \u0B87\u0BA8\u0BCD\u0BA4 \u0BA8\u0BB0\u0BCD\u0B9A\u0BB0\u0BBF\u0BAF\u0BBF\u0BB2\u0BBF\u0BB0\u0BC1\u0BA8\u0BCD\u0BA4\u0BC1 \u0B85\u0BB3\u0BB5\u0BC1 | \u092F\u093E \u0928\u0930\u094D\u0938\u0930\u0940\u0924\u0942\u0928 \u092A\u094D\u0930\u092E\u093E\u0923 |
| `t2_alloc_left` | {n} left to allocate | {n} \u0906\u0935\u0902\u091F\u093F\u0924 \u0915\u0930\u0928\u093E \u092C\u093E\u0915\u0940 | {n} \u0C15\u0C47\u0C1F\u0C3E\u0C2F\u0C3F\u0C02\u0C1A\u0C21\u0C3E\u0C28\u0C3F\u0C15\u0C3F \u0C2E\u0C3F\u0C17\u0C3F\u0C32\u0C3F\u0C02\u0C26\u0C3F | {n} \u0CA8\u0CBF\u0CAF\u0CCB\u0C9C\u0CBF\u0CB8\u0CB2\u0CC1 \u0C89\u0CB3\u0CBF\u0CA6\u0CBF\u0CA6\u0CC6 | {n} \u0B92\u0BA4\u0BC1\u0B95\u0BCD\u0B95 \u0BAE\u0BC0\u0BA4\u0BAE\u0BCD | {n} \u0935\u093F\u092D\u093E\u0917\u0923\u094D\u092F\u093E\u0938 \u092C\u093E\u0915\u0940 |
| `t2_alloc_done` | Fully allocated | \u092A\u0942\u0930\u0940 \u0924\u0930\u0939 \u0906\u0935\u0902\u091F\u093F\u0924 | \u0C2A\u0C42\u0C30\u0C4D\u0C24\u0C3F\u0C17\u0C3E \u0C15\u0C47\u0C1F\u0C3E\u0C2F\u0C3F\u0C02\u0C1A\u0C2C\u0C21\u0C3F\u0C02\u0C26\u0C3F | \u0CB8\u0C82\u0CAA\u0CC2\u0CB0\u0CCD\u0CA3\u0CB5\u0CBE\u0C97\u0CBF \u0CA8\u0CBF\u0CAF\u0CCB\u0C9C\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 | \u0BAE\u0BC1\u0BB4\u0BC1\u0BAE\u0BC8\u0BAF\u0BBE\u0B95 \u0B92\u0BA4\u0BC1\u0B95\u0BCD\u0B95\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1 | \u092A\u0942\u0930\u094D\u0923 \u0935\u093F\u092D\u093E\u091C\u093F\u0924 |
| `t2_alloc_over` | More than requested | \u092E\u093E\u0902\u0917 \u0938\u0947 \u0905\u0927\u093F\u0915 | \u0C05\u0C21\u0C3F\u0C17\u0C3F\u0C28 \u0C26\u0C3E\u0C28\u0C3F\u0C15\u0C02\u0C1F\u0C47 \u0C0E\u0C15\u0C4D\u0C15\u0C41\u0C35 | \u0C95\u0CCB\u0CB0\u0CBF\u0CA6\u0CCD\u0CA6\u0C95\u0CCD\u0C95\u0CBF\u0C82\u0CA4 \u0CB9\u0CC6\u0C9A\u0CCD\u0C9A\u0CC1 | \u0B95\u0BCB\u0BB0\u0BBF\u0BAF\u0BA4\u0BC8 \u0BB5\u0BBF\u0B9F \u0B85\u0BA4\u0BBF\u0B95\u0BAE\u0BCD | \u092E\u093E\u0917\u0923\u0940\u092A\u0947\u0915\u094D\u0937\u093E \u091C\u093E\u0938\u094D\u0924 |
| `t2_alloc_skip` | Proceed with partial allocation | \u0906\u0902\u0936\u093F\u0915 \u0906\u0935\u0902\u091F\u0928 \u092A\u0930 \u0906\u0917\u0947 \u092C\u0922\u093C\u0947\u0902 | \u0C2A\u0C3E\u0C15\u0C4D\u0C37\u0C3F\u0C15 \u0C15\u0C47\u0C1F\u0C3E\u0C2F\u0C3F\u0C02\u0C2A\u0C41\u0C24\u0C4B \u0C2E\u0C41\u0C02\u0C26\u0C41\u0C15\u0C41 \u0C35\u0C46\u0C33\u0C4D\u0C32\u0C02\u0C21\u0C3F | \u0CAD\u0CBE\u0C97\u0CB6\u0C83 \u0CA8\u0CBF\u0CAF\u0CCB\u0C9C\u0CA8\u0CC6\u0CAF\u0CCA\u0C82\u0CA6\u0CBF\u0C97\u0CC6 \u0CAE\u0CC1\u0C82\u0CA6\u0CC1\u0CB5\u0CB0\u0CBF\u0CB8\u0CBF | \u0BAA\u0B95\u0BC1\u0BA4\u0BBF \u0B92\u0BA4\u0BC1\u0B95\u0BCD\u0B95\u0BC0\u0B9F\u0BCD\u0B9F\u0BC1\u0B9F\u0BA9\u0BCD \u0BA4\u0BCA\u0B9F\u0BB0\u0BB5\u0BC1\u0BAE\u0BCD | \u092D\u093E\u0917\u093F\u0915 \u0935\u093F\u092D\u093E\u091C\u0928\u093E\u0938\u0939 \u092A\u0941\u0922\u0947 \u091C\u093E |
| `t2_alloc_total` | Your total | \u0906\u092A\u0915\u093E \u0915\u0941\u0932 | \u0C2E\u0C40 \u0C2E\u0C4A\u0C24\u0C4D\u0C24\u0C02 | \u0CA8\u0CBF\u0CAE\u0CCD\u0CAE \u0C92\u0C9F\u0CCD\u0C9F\u0CC1 | \u0B89\u0B99\u0BCD\u0B95\u0BB3\u0BCD \u0BAE\u0BCA\u0BA4\u0BCD\u0BA4\u0BAE\u0BCD | \u0924\u0941\u092E\u091A\u0947 \u090F\u0915\u0942\u0923 |
| `t2_issue_po` | Issue purchase order | \u0916\u0930\u0940\u0926 \u0906\u0926\u0947\u0936 \u091C\u093E\u0930\u0940 \u0915\u0930\u0947\u0902 | \u0C15\u0C4A\u0C28\u0C41\u0C17\u0C4B\u0C32\u0C41 \u0C06\u0C26\u0C47\u0C36\u0C02 \u0C1C\u0C3E\u0C30\u0C40 \u0C1A\u0C47\u0C2F\u0C02\u0C21\u0C3F | \u0C96\u0CB0\u0CC0\u0CA6\u0CBF \u0C86\u0CA6\u0CC7\u0CB6 \u0CA8\u0CC0\u0CA1\u0CBF | \u0B95\u0BCA\u0BB3\u0BCD\u0BAE\u0BC1\u0BA4\u0BB2\u0BCD \u0B86\u0BA3\u0BC8 \u0BB5\u0BC6\u0BB3\u0BBF\u0BAF\u0BBF\u0B9F\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD | \u0916\u0930\u0947\u0926\u0940 \u0911\u0930\u094D\u0921\u0930 \u091C\u093E\u0930\u0940 \u0915\u0930\u093E |
| `t2_po_confirm_t` | Issue purchase order? | \u0916\u0930\u0940\u0926 \u0906\u0926\u0947\u0936 \u091C\u093E\u0930\u0940 \u0915\u0930\u0947\u0902? | \u0C15\u0C4A\u0C28\u0C41\u0C17\u0C4B\u0C32\u0C41 \u0C06\u0C26\u0C47\u0C36\u0C02 \u0C1C\u0C3E\u0C30\u0C40 \u0C1A\u0C47\u0C2F\u0C3E\u0C32\u0C3E? | \u0C96\u0CB0\u0CC0\u0CA6\u0CBF \u0C86\u0CA6\u0CC7\u0CB6 \u0CA8\u0CC0\u0CA1\u0CAC\u0CC7\u0C95\u0CC6? | \u0B95\u0BCA\u0BB3\u0BCD\u0BAE\u0BC1\u0BA4\u0BB2\u0BCD \u0B86\u0BA3\u0BC8 \u0BB5\u0BC6\u0BB3\u0BBF\u0BAF\u0BBF\u0B9F\u0BB5\u0BBE? | \u0916\u0930\u0947\u0926\u0940 \u0911\u0930\u094D\u0921\u0930 \u091C\u093E\u0930\u0940 \u0915\u0930\u093E\u092F\u091A\u0940? |
| `t2_po_confirm_b` | Each selected nursery receives a binding purchase order with the quantities above. Advance and delivery terms apply as quoted. | \u091A\u0941\u0928\u0940 \u0917\u0908 \u0939\u0930 \u0928\u0930\u094D\u0938\u0930\u0940 \u0915\u094B \u090A\u092A\u0930 \u0915\u0940 \u092E\u093E\u0924\u094D\u0930\u093E\u0913\u0902 \u0915\u0947 \u0938\u093E\u0925 \u090F\u0915 \u092C\u093E\u0927\u094D\u092F\u0915\u093E\u0930\u0940 \u0916\u0930\u0940\u0926 \u0906\u0926\u0947\u0936 \u092E\u093F\u0932\u0924\u093E \u0939\u0948\u0964 \u0905\u0917\u094D\u0930\u093F\u092E \u0914\u0930 \u0921\u093F\u0932\u0940\u0935\u0930\u0940 \u0936\u0930\u094D\u0924\u0947\u0902 \u0915\u094B\u091F\u0947\u0936\u0928 \u0915\u0947 \u0905\u0928\u0941\u0938\u093E\u0930 \u0932\u093E\u0917\u0942 \u0939\u094B\u0902\u0917\u0940\u0964 | \u0C0E\u0C02\u0C1A\u0C41\u0C15\u0C41\u0C28\u0C4D\u0C28 \u0C2A\u0C4D\u0C30\u0C24\u0C3F \u0C28\u0C30\u0C4D\u0C38\u0C30\u0C40\u0C15\u0C3F \u0C2A\u0C48 \u0C2A\u0C30\u0C3F\u0C2E\u0C3E\u0C23\u0C3E\u0C32\u0C24\u0C4B \u0C12\u0C15 \u0C15\u0C1F\u0C4D\u0C1F\u0C41\u0C2C\u0C21\u0C3F\u0C17\u0C32 \u0C15\u0C4A\u0C28\u0C41\u0C17\u0C4B\u0C32\u0C41 \u0C06\u0C26\u0C47\u0C36\u0C02 \u0C35\u0C46\u0C33\u0C41\u0C24\u0C41\u0C02\u0C26\u0C3F. \u0C2E\u0C41\u0C02\u0C26\u0C38\u0C4D\u0C24\u0C41 \u0C2E\u0C30\u0C3F\u0C2F\u0C41 \u0C21\u0C46\u0C32\u0C3F\u0C35\u0C30\u0C40 \u0C28\u0C3F\u0C2C\u0C02\u0C27\u0C28\u0C32\u0C41 \u0C15\u0C4B\u0C1F\u0C47\u0C37\u0C28\u0C4D \u0C2A\u0C4D\u0C30\u0C15\u0C3E\u0C30\u0C02 \u0C35\u0C30\u0C4D\u0C24\u0C3F\u0C38\u0C4D\u0C24\u0C3E\u0C2F\u0C3F. | \u0C86\u0CAF\u0CCD\u0C95\u0CC6\u0CAE\u0CBE\u0CA1\u0CBF\u0CA6 \u0CAA\u0CCD\u0CB0\u0CA4\u0CBF \u0CA8\u0CB0\u0CCD\u0CB8\u0CB0\u0CBF\u0C97\u0CC6 \u0CAE\u0CC7\u0CB2\u0CBF\u0CA8 \u0CAA\u0CCD\u0CB0\u0CAE\u0CBE\u0CA3\u0C97\u0CB3\u0CCA\u0C82\u0CA6\u0CBF\u0C97\u0CC6 \u0CAC\u0CA6\u0CCD\u0CA7\u0CB5\u0CBE\u0CA6 \u0C96\u0CB0\u0CC0\u0CA6\u0CBF \u0C86\u0CA6\u0CC7\u0CB6 \u0CB9\u0CCB\u0C97\u0CC1\u0CA4\u0CCD\u0CA4\u0CA6\u0CC6. \u0CAE\u0CC1\u0C82\u0C97\u0CA1 \u0CAE\u0CA4\u0CCD\u0CA4\u0CC1 \u0CB5\u0CBF\u0CA4\u0CB0\u0CA3\u0CC6 \u0CA8\u0CBF\u0CAF\u0CAE\u0C97\u0CB3\u0CC1 \u0C95\u0CCB\u0C9F\u0CC7\u0CB7\u0CA8\u0CCD \u0CAA\u0CCD\u0CB0\u0C95\u0CBE\u0CB0 \u0C85\u0CA8\u0CCD\u0CB5\u0CAF\u0CBF\u0CB8\u0CC1\u0CA4\u0CCD\u0CA4\u0CB5\u0CC6. | \u0BA4\u0BC7\u0BB0\u0BCD\u0BA8\u0BCD\u0BA4\u0BC6\u0B9F\u0BC1\u0BA4\u0BCD\u0BA4 \u0B92\u0BB5\u0BCD\u0BB5\u0BCA\u0BB0\u0BC1 \u0BA8\u0BB0\u0BCD\u0B9A\u0BB0\u0BBF\u0B95\u0BCD\u0B95\u0BC1\u0BAE\u0BCD \u0BAE\u0BC7\u0BB2\u0BC7 \u0B89\u0BB3\u0BCD\u0BB3 \u0B85\u0BB3\u0BB5\u0BC1\u0B95\u0BB3\u0BC1\u0B9F\u0BA9\u0BCD \u0B95\u0B9F\u0BCD\u0B9F\u0BC1\u0BAA\u0BCD\u0BAA\u0B9F\u0BC1\u0BAE\u0BCD \u0B95\u0BCA\u0BB3\u0BCD\u0BAE\u0BC1\u0BA4\u0BB2\u0BCD \u0B86\u0BA3\u0BC8 \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BAA\u0BCD\u0BAA\u0B9F\u0BC1\u0BAE\u0BCD. \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA3\u0BAE\u0BCD \u0BAE\u0BB1\u0BCD\u0BB1\u0BC1\u0BAE\u0BCD \u0B9F\u0BC6\u0BB2\u0BBF\u0BB5\u0BB0\u0BBF \u0BB5\u0BBF\u0BA4\u0BBF\u0B95\u0BB3\u0BCD \u0BAE\u0BC7\u0BB1\u0BCD\u0B95\u0BCB\u0BB3\u0BCD \u0BAA\u0B9F\u0BBF \u0BAA\u0BCA\u0BB0\u0BC1\u0BA8\u0BCD\u0BA4\u0BC1\u0BAE\u0BCD. | \u0928\u093F\u0935\u0921\u0932\u0947\u0932\u094D\u092F\u093E \u092A\u094D\u0930\u0924\u094D\u092F\u0947\u0915 \u0928\u0930\u094D\u0938\u0930\u0940\u0932\u093E \u0935\u0930\u0940\u0932 \u092A\u094D\u0930\u092E\u093E\u0923\u093E\u0902\u0938\u0939 \u092C\u0902\u0927\u0928\u0915\u093E\u0930\u0915 \u0916\u0930\u0947\u0926\u0940 \u0911\u0930\u094D\u0921\u0930 \u091C\u093E\u0924\u094B. \u0905\u0917\u094D\u0930\u093F\u092E \u0906\u0923\u093F \u0921\u093F\u0932\u093F\u0935\u094D\u0939\u0930\u0940 \u0905\u091F\u0940 \u0915\u094B\u091F\u0947\u0936\u0928\u0928\u0941\u0938\u093E\u0930 \u0932\u093E\u0917\u0942 \u0939\u094B\u0924\u0940\u0932. |
| `t2_po_issued` | Purchase order issued | \u0916\u0930\u0940\u0926 \u0906\u0926\u0947\u0936 \u091C\u093E\u0930\u0940 \u0939\u094B \u0917\u092F\u093E | \u0C15\u0C4A\u0C28\u0C41\u0C17\u0C4B\u0C32\u0C41 \u0C06\u0C26\u0C47\u0C36\u0C02 \u0C1C\u0C3E\u0C30\u0C48\u0C02\u0C26\u0C3F | \u0C96\u0CB0\u0CC0\u0CA6\u0CBF \u0C86\u0CA6\u0CC7\u0CB6 \u0CA8\u0CC0\u0CA1\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 | \u0B95\u0BCA\u0BB3\u0BCD\u0BAE\u0BC1\u0BA4\u0BB2\u0BCD \u0B86\u0BA3\u0BC8 \u0BB5\u0BC6\u0BB3\u0BBF\u0BAF\u0BBF\u0B9F\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1 | \u0916\u0930\u0947\u0926\u0940 \u0911\u0930\u094D\u0921\u0930 \u091C\u093E\u0930\u0940 \u091D\u093E\u0932\u093E |
| `t2_po_view` | View purchase order | \u0916\u0930\u0940\u0926 \u0906\u0926\u0947\u0936 \u0926\u0947\u0916\u0947\u0902 | \u0C15\u0C4A\u0C28\u0C41\u0C17\u0C4B\u0C32\u0C41 \u0C06\u0C26\u0C47\u0C36\u0C02 \u0C1A\u0C42\u0C21\u0C02\u0C21\u0C3F | \u0C96\u0CB0\u0CC0\u0CA6\u0CBF \u0C86\u0CA6\u0CC7\u0CB6 \u0CA8\u0CCB\u0CA1\u0CBF | \u0B95\u0BCA\u0BB3\u0BCD\u0BAE\u0BC1\u0BA4\u0BB2\u0BCD \u0B86\u0BA3\u0BC8\u0BAF\u0BC8 \u0BAA\u0BBE\u0BB0\u0BCD\u0B95\u0BCD\u0B95\u0BB5\u0BC1\u0BAE\u0BCD | \u0916\u0930\u0947\u0926\u0940 \u0911\u0930\u094D\u0921\u0930 \u092A\u0939\u093E |
| `t2_po_n` | Purchase order {code} | \u0916\u0930\u0940\u0926 \u0906\u0926\u0947\u0936 {code} | \u0C15\u0C4A\u0C28\u0C41\u0C17\u0C4B\u0C32\u0C41 \u0C06\u0C26\u0C47\u0C36\u0C02 {code} | \u0C96\u0CB0\u0CC0\u0CA6\u0CBF \u0C86\u0CA6\u0CC7\u0CB6 {code} | \u0B95\u0BCA\u0BB3\u0BCD\u0BAE\u0BC1\u0BA4\u0BB2\u0BCD \u0B86\u0BA3\u0BC8 {code} | \u0916\u0930\u0947\u0926\u0940 \u0911\u0930\u094D\u0921\u0930 {code} |
| `t2_counter_cta` | Counter offer | \u091C\u0935\u093E\u092C\u0940 \u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 | \u0C15\u0C4C\u0C02\u0C1F\u0C30\u0C4D \u0C06\u0C2B\u0C30\u0C4D | \u0C95\u0CCC\u0C82\u0C9F\u0CB0\u0CCD \u0C86\u0CAB\u0CB0\u0CCD | \u0B8E\u0BA4\u0BBF\u0BB0\u0BCD \u0BAE\u0BC1\u0BA9\u0BCD\u0BAE\u0BCA\u0BB4\u0BBF\u0BB5\u0BC1 | \u092A\u094D\u0930\u0924\u093F\u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 |
| `t2_counter_hint` | Propose your own prices - the nursery can accept or send a revised quotation. | \u0905\u092A\u0928\u0940 \u0915\u0940\u092E\u0924\u0947\u0902 \u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935\u093F\u0924 \u0915\u0930\u0947\u0902 - \u0928\u0930\u094D\u0938\u0930\u0940 \u0938\u094D\u0935\u0940\u0915\u093E\u0930 \u0915\u0930 \u0938\u0915\u0924\u0940 \u0939\u0948 \u092F\u093E \u0938\u0902\u0936\u094B\u0927\u093F\u0924 \u0915\u094B\u091F\u0947\u0936\u0928 \u092D\u0947\u091C \u0938\u0915\u0924\u0940 \u0939\u0948\u0964 | \u0C2E\u0C40 \u0C27\u0C30\u0C32\u0C28\u0C41 \u0C2A\u0C4D\u0C30\u0C24\u0C3F\u0C2A\u0C3E\u0C26\u0C3F\u0C02\u0C1A\u0C02\u0C21\u0C3F - \u0C28\u0C30\u0C4D\u0C38\u0C30\u0C40 \u0C05\u0C02\u0C17\u0C40\u0C15\u0C30\u0C3F\u0C02\u0C1A\u0C35\u0C1A\u0C4D\u0C1A\u0C41 \u0C32\u0C47\u0C26\u0C3E \u0C38\u0C35\u0C30\u0C3F\u0C02\u0C1A\u0C3F\u0C28 \u0C15\u0C4B\u0C1F\u0C47\u0C37\u0C28\u0C4D \u0C2A\u0C02\u0C2A\u0C35\u0C1A\u0C4D\u0C1A\u0C41. | \u0CA8\u0CBF\u0CAE\u0CCD\u0CAE \u0CAC\u0CC6\u0CB2\u0CC6\u0C97\u0CB3\u0CA8\u0CCD\u0CA8\u0CC1 \u0CAA\u0CCD\u0CB0\u0CB8\u0CCD\u0CA4\u0CBE\u0CAA\u0CBF\u0CB8\u0CBF - \u0CA8\u0CB0\u0CCD\u0CB8\u0CB0\u0CBF \u0CB8\u0CCD\u0CB5\u0CC0\u0C95\u0CB0\u0CBF\u0CB8\u0CAC\u0CB9\u0CC1\u0CA6\u0CC1 \u0C85\u0CA5\u0CB5\u0CBE \u0CAA\u0CB0\u0CBF\u0CB7\u0CCD\u0C95\u0CB0\u0CBF\u0CB8\u0CBF\u0CA6 \u0C95\u0CCB\u0C9F\u0CC7\u0CB7\u0CA8\u0CCD \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CAC\u0CB9\u0CC1\u0CA6\u0CC1. | \u0B89\u0B99\u0BCD\u0B95\u0BB3\u0BCD \u0BB5\u0BBF\u0BB2\u0BC8\u0B95\u0BB3\u0BC8 \u0BAE\u0BC1\u0BA9\u0BCD\u0BAE\u0BCA\u0BB4\u0BBF\u0BAF\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD - \u0BA8\u0BB0\u0BCD\u0B9A\u0BB0\u0BBF \u0B8F\u0BB1\u0BCD\u0B95\u0BB2\u0BBE\u0BAE\u0BCD \u0B85\u0BB2\u0BCD\u0BB2\u0BA4\u0BC1 \u0BA4\u0BBF\u0BB0\u0BC1\u0BA4\u0BCD\u0BA4\u0BBF\u0BAF \u0BAE\u0BC7\u0BB1\u0BCD\u0B95\u0BCB\u0BB3\u0BC8 \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BB2\u0BBE\u0BAE\u0BCD. | \u0924\u0941\u092E\u091A\u094D\u092F\u093E \u0915\u093F\u0902\u092E\u0924\u0940 \u0938\u0941\u091A\u0935\u093E - \u0928\u0930\u094D\u0938\u0930\u0940 \u0938\u094D\u0935\u0940\u0915\u093E\u0930\u0942 \u0936\u0915\u0924\u0947 \u0915\u093F\u0902\u0935\u093E \u0926\u0941\u0930\u0941\u0938\u094D\u0924 \u0915\u094B\u091F\u0947\u0936\u0928 \u092A\u093E\u0920\u0935\u0942 \u0936\u0915\u0924\u0947. |
| `t2_counter_price` | Your unit price | \u0906\u092A\u0915\u0940 \u0907\u0915\u093E\u0908 \u0915\u0940\u092E\u0924 | \u0C2E\u0C40 \u0C2F\u0C42\u0C28\u0C3F\u0C1F\u0C4D \u0C27\u0C30 | \u0CA8\u0CBF\u0CAE\u0CCD\u0CAE \u0C98\u0C9F\u0C95 \u0CAC\u0CC6\u0CB2\u0CC6 | \u0B89\u0B99\u0BCD\u0B95\u0BB3\u0BCD \u0B85\u0BB2\u0B95\u0BC1 \u0BB5\u0BBF\u0BB2\u0BC8 | \u0924\u0941\u092E\u091A\u0940 \u090F\u0915\u0915 \u0915\u093F\u0902\u092E\u0924 |
| `t2_counter_send` | Send counter offer | \u091C\u0935\u093E\u092C\u0940 \u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 \u092D\u0947\u091C\u0947\u0902 | \u0C15\u0C4C\u0C02\u0C1F\u0C30\u0C4D \u0C06\u0C2B\u0C30\u0C4D \u0C2A\u0C02\u0C2A\u0C02\u0C21\u0C3F | \u0C95\u0CCC\u0C82\u0C9F\u0CB0\u0CCD \u0C86\u0CAB\u0CB0\u0CCD \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CBF | \u0B8E\u0BA4\u0BBF\u0BB0\u0BCD \u0BAE\u0BC1\u0BA9\u0BCD\u0BAE\u0BCA\u0BB4\u0BBF\u0BB5\u0BC8 \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD | \u092A\u094D\u0930\u0924\u093F\u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 \u092A\u093E\u0920\u0935\u093E |
| `t2_counter_sent` | Counter offer sent | \u091C\u0935\u093E\u092C\u0940 \u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 \u092D\u0947\u091C \u0926\u093F\u092F\u093E \u0917\u092F\u093E | \u0C15\u0C4C\u0C02\u0C1F\u0C30\u0C4D \u0C06\u0C2B\u0C30\u0C4D \u0C2A\u0C02\u0C2A\u0C2C\u0C21\u0C3F\u0C02\u0C26\u0C3F | \u0C95\u0CCC\u0C82\u0C9F\u0CB0\u0CCD \u0C86\u0CAB\u0CB0\u0CCD \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 | \u0B8E\u0BA4\u0BBF\u0BB0\u0BCD \u0BAE\u0BC1\u0BA9\u0BCD\u0BAE\u0BCA\u0BB4\u0BBF\u0BB5\u0BC1 \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1 | \u092A\u094D\u0930\u0924\u093F\u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 \u092A\u093E\u0920\u0935\u0932\u093E |
| `t2_counter_open` | Counter offer open | \u091C\u0935\u093E\u092C\u0940 \u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 \u0916\u0941\u0932\u093E \u0939\u0948 | \u0C15\u0C4C\u0C02\u0C1F\u0C30\u0C4D \u0C06\u0C2B\u0C30\u0C4D \u0C24\u0C46\u0C30\u0C3F\u0C1A\u0C3F \u0C09\u0C02\u0C26\u0C3F | \u0C95\u0CCC\u0C82\u0C9F\u0CB0\u0CCD \u0C86\u0CAB\u0CB0\u0CCD \u0CA4\u0CC6\u0CB0\u0CC6\u0CA6\u0CBF\u0CA6\u0CC6 | \u0B8E\u0BA4\u0BBF\u0BB0\u0BCD \u0BAE\u0BC1\u0BA9\u0BCD\u0BAE\u0BCA\u0BB4\u0BBF\u0BB5\u0BC1 \u0BA4\u0BBF\u0BB1\u0BA8\u0BCD\u0BA4\u0BBF\u0BB0\u0BC1\u0B95\u0BCD\u0B95\u0BBF\u0BB1\u0BA4\u0BC1 | \u092A\u094D\u0930\u0924\u093F\u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 \u0916\u0941\u0932\u093E \u0906\u0939\u0947 |
| `t2_counter_accepted` | Counter offer accepted | \u091C\u0935\u093E\u092C\u0940 \u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 \u0938\u094D\u0935\u0940\u0915\u0943\u0924 | \u0C15\u0C4C\u0C02\u0C1F\u0C30\u0C4D \u0C06\u0C2B\u0C30\u0C4D \u0C05\u0C02\u0C17\u0C40\u0C15\u0C30\u0C3F\u0C02\u0C1A\u0C2C\u0C21\u0C3F\u0C02\u0C26\u0C3F | \u0C95\u0CCC\u0C82\u0C9F\u0CB0\u0CCD \u0C86\u0CAB\u0CB0\u0CCD \u0CB8\u0CCD\u0CB5\u0CC0\u0C95\u0CB0\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 | \u0B8E\u0BA4\u0BBF\u0BB0\u0BCD \u0BAE\u0BC1\u0BA9\u0BCD\u0BAE\u0BCA\u0BB4\u0BBF\u0BB5\u0BC1 \u0B8F\u0BB1\u0BCD\u0B95\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1 | \u092A\u094D\u0930\u0924\u093F\u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 \u0938\u094D\u0935\u0940\u0915\u093E\u0930\u0932\u093E |
| `t2_dispute_cta` | Report a problem | \u0938\u092E\u0938\u094D\u092F\u093E \u092C\u0924\u093E\u090F\u0902 | \u0C38\u0C2E\u0C38\u0C4D\u0C2F \u0C1A\u0C46\u0C2A\u0C4D\u0C2A\u0C02\u0C21\u0C3F | \u0CB8\u0CAE\u0CB8\u0CCD\u0CAF\u0CC6 \u0CA4\u0CBF\u0CB3\u0CBF\u0CB8\u0CBF | \u0BAA\u0BBF\u0BB0\u0B9A\u0BCD\u0B9A\u0BA9\u0BC8 \u0BA4\u0BC6\u0BB0\u0BBF\u0BB5\u0BBF\u0B95\u0BCD\u0B95\u0BB5\u0BC1\u0BAE\u0BCD | \u0938\u092E\u0938\u094D\u092F\u093E \u0938\u093E\u0902\u0917\u093E |
| `t2_dispute_missing` | Missing plants | \u092A\u094C\u0927\u0947 \u0915\u092E \u0939\u0948\u0902 | \u0C2E\u0C4A\u0C15\u0C4D\u0C15\u0C32\u0C41 \u0C24\u0C15\u0C4D\u0C15\u0C41\u0C35 | \u0CB8\u0CB8\u0CBF\u0C97\u0CB3\u0CC1 \u0C95\u0CA1\u0CBF\u0CAE\u0CC6 | \u0BA8\u0BBE\u0BB1\u0BCD\u0BB1\u0BC1\u0B95\u0BB3\u0BCD \u0B95\u0BC1\u0BB1\u0BC8\u0BB5\u0BC1 | \u0930\u094B\u092A\u0947 \u0915\u092E\u0940 \u0906\u0939\u0947\u0924 |
| `t2_dispute_damaged` | Damaged plants | \u0915\u094D\u0937\u0924\u093F\u0917\u094D\u0930\u0938\u094D\u0924 \u092A\u094C\u0927\u0947 | \u0C2A\u0C3E\u0C21\u0C48\u0C28 \u0C2E\u0C4A\u0C15\u0C4D\u0C15\u0C32\u0C41 | \u0CB9\u0CBE\u0CA8\u0CBF\u0C97\u0CCA\u0C82\u0CA1 \u0CB8\u0CB8\u0CBF\u0C97\u0CB3\u0CC1 | \u0B9A\u0BC7\u0BA4\u0BAE\u0B9F\u0BC8\u0BA8\u0BCD\u0BA4 \u0BA8\u0BBE\u0BB1\u0BCD\u0BB1\u0BC1\u0B95\u0BB3\u0BCD | \u0916\u0930\u093E\u092C \u091D\u093E\u0932\u0947\u0932\u0940 \u0930\u094B\u092A\u0947 |
| `t2_dispute_wrong` | Wrong plants | \u0917\u0932\u0924 \u092A\u094C\u0927\u0947 | \u0C24\u0C2A\u0C4D\u0C2A\u0C41 \u0C2E\u0C4A\u0C15\u0C4D\u0C15\u0C32\u0C41 | \u0CA4\u0CAA\u0CCD\u0CAA\u0CC1 \u0CB8\u0CB8\u0CBF\u0C97\u0CB3\u0CC1 | \u0BA4\u0BB5\u0BB1\u0BBE\u0BA9 \u0BA8\u0BBE\u0BB1\u0BCD\u0BB1\u0BC1\u0B95\u0BB3\u0BCD | \u091A\u0941\u0915\u0940\u091A\u0940 \u0930\u094B\u092A\u0947 |
| `t2_dispute_what` | What happened? | \u0915\u094D\u092F\u093E \u0939\u0941\u0906? | \u0C0F\u0C2E\u0C3F \u0C1C\u0C30\u0C3F\u0C17\u0C3F\u0C02\u0C26\u0C3F? | \u0C8F\u0CA8\u0CBE\u0CAF\u0CBF\u0CA4\u0CC1? | \u0B8E\u0BA9\u0BCD\u0BA9 \u0BA8\u0B9F\u0BA8\u0BCD\u0BA4\u0BA4\u0BC1? | \u0915\u093E\u092F \u091D\u093E\u0932\u0947? |
| `t2_dispute_photos` | Photos (optional) | \u092B\u093C\u094B\u091F\u094B (\u0935\u0948\u0915\u0932\u094D\u092A\u093F\u0915) | \u0C2B\u0C4B\u0C1F\u0C4B\u0C32\u0C41 (\u0C10\u0C1A\u0C4D\u0C1B\u0C3F\u0C15\u0C02) | \u0CAB\u0CCB\u0C9F\u0CCB\u0C97\u0CB3\u0CC1 (\u0C90\u0C9A\u0CCD\u0C9B\u0CBF\u0C95) | \u0BAA\u0BC1\u0B95\u0BC8\u0BAA\u0BCD\u0BAA\u0B9F\u0B99\u0BCD\u0B95\u0BB3\u0BCD (\u0BB5\u0BBF\u0BB0\u0BC1\u0BAA\u0BCD\u0BAA\u0BA4\u0BCD\u0BA4\u0BC7\u0BB0\u0BCD\u0BB5\u0BC1) | \u092B\u094B\u091F\u094B (\u0910\u091A\u094D\u091B\u093F\u0915) |
| `t2_dispute_send` | Send report | \u0930\u093F\u092A\u094B\u0930\u094D\u091F \u092D\u0947\u091C\u0947\u0902 | \u0C28\u0C3F\u0C35\u0C47\u0C26\u0C3F\u0C15 \u0C2A\u0C02\u0C2A\u0C02\u0C21\u0C3F | \u0CB5\u0CB0\u0CA6\u0CBF \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CBF | \u0B85\u0BB1\u0BBF\u0B95\u0BCD\u0B95\u0BC8\u0BAF\u0BC8 \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD | \u0905\u0939\u0935\u093E\u0932 \u092A\u093E\u0920\u0935\u093E |
| `t2_dispute_sent` | Report sent - the nursery will respond. | \u0930\u093F\u092A\u094B\u0930\u094D\u091F \u092D\u0947\u091C \u0926\u0940 \u0917\u0908 - \u0928\u0930\u094D\u0938\u0930\u0940 \u091C\u0935\u093E\u092C \u0926\u0947\u0917\u0940\u0964 | \u0C28\u0C3F\u0C35\u0C47\u0C26\u0C3F\u0C15 \u0C2A\u0C02\u0C2A\u0C2C\u0C21\u0C3F\u0C02\u0C26\u0C3F - \u0C28\u0C30\u0C4D\u0C38\u0C30\u0C40 \u0C38\u0C4D\u0C2A\u0C02\u0C26\u0C3F\u0C38\u0C4D\u0C24\u0C41\u0C02\u0C26\u0C3F. | \u0CB5\u0CB0\u0CA6\u0CBF \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 - \u0CA8\u0CB0\u0CCD\u0CB8\u0CB0\u0CBF \u0CAA\u0CCD\u0CB0\u0CA4\u0CBF\u0C95\u0CCD\u0CB0\u0CBF\u0CAF\u0CBF\u0CB8\u0CC1\u0CA4\u0CCD\u0CA4\u0CA6\u0CC6. | \u0B85\u0BB1\u0BBF\u0B95\u0BCD\u0B95\u0BC8 \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1 - \u0BA8\u0BB0\u0BCD\u0B9A\u0BB0\u0BBF \u0BAA\u0BA4\u0BBF\u0BB2\u0BB3\u0BBF\u0B95\u0BCD\u0B95\u0BC1\u0BAE\u0BCD. | \u0905\u0939\u0935\u093E\u0932 \u092A\u093E\u0920\u0935\u0932\u093E - \u0928\u0930\u094D\u0938\u0930\u0940 \u092A\u094D\u0930\u0924\u093F\u0938\u093E\u0926 \u0926\u0947\u0908\u0932. |
| `t2_dispute_open` | Open | \u0916\u0941\u0932\u093E | \u0C24\u0C46\u0C30\u0C3F\u0C1A\u0C3F | \u0CA4\u0CC6\u0CB0\u0CC6\u0CA6 | \u0BA4\u0BBF\u0BB1\u0BA8\u0BCD\u0BA4 | \u0916\u0941\u0932\u093E |
| `t2_dispute_resolved` | Resolved | \u0938\u0941\u0932\u091D \u0917\u092F\u093E | \u0C2A\u0C30\u0C3F\u0C37\u0C4D\u0C15\u0C30\u0C3F\u0C02\u0C1A\u0C2C\u0C21\u0C3F\u0C02\u0C26\u0C3F | \u0CAA\u0CB0\u0CBF\u0CB9\u0CB0\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 | \u0BA4\u0BC0\u0BB0\u0BCD\u0B95\u0BCD\u0B95\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1 | \u0938\u094B\u0921\u0935\u0932\u0947 |
| `t2_dispute_rejected` | Not accepted | \u0938\u094D\u0935\u0940\u0915\u0943\u0924 \u0928\u0939\u0940\u0902 | \u0C05\u0C02\u0C17\u0C40\u0C15\u0C30\u0C3F\u0C02\u0C1A\u0C2C\u0C21\u0C32\u0C47\u0C26\u0C41 | \u0CB8\u0CCD\u0CB5\u0CC0\u0C95\u0CB0\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CB2\u0CCD\u0CB2 | \u0B8F\u0BB1\u0BCD\u0B95\u0BAA\u0BCD\u0BAA\u0B9F\u0BB5\u0BBF\u0BB2\u0BCD\u0BB2\u0BC8 | \u0938\u094D\u0935\u0940\u0915\u093E\u0930\u0932\u0947 \u0928\u093E\u0939\u0940 |
| `t2_resolution_refund` | Refund | \u0930\u093F\u092B\u0902\u0921 | \u0C30\u0C3F\u0C2B\u0C02\u0C21\u0C4D | \u0CB0\u0CBF\u0CAB\u0C82\u0CA1\u0CCD | \u0BAA\u0BA3\u0BAE\u0BCD \u0BA4\u0BBF\u0BB0\u0BC1\u0BAE\u0BCD\u0BAA\u0BAE\u0BCD | \u092A\u0948\u0938\u0947 \u092A\u0930\u0924 |
| `t2_resolution_replace` | Replacement | \u092C\u0926\u0932\u0940 | \u0C2D\u0C30\u0C4D\u0C24\u0C40 | \u0CAC\u0CA6\u0CB2\u0CBF | \u0BAE\u0BBE\u0BB1\u0BCD\u0BB1\u0BC1 | \u092C\u0926\u0932\u0940 |
| `t2_resolution_adjust` | Price adjustment | \u0915\u0940\u092E\u0924 \u0938\u092E\u093E\u092F\u094B\u091C\u0928 | \u0C27\u0C30 \u0C38\u0C30\u0C4D\u0C26\u0C41\u0C2C\u0C3E\u0C1F\u0C41 | \u0CAC\u0CC6\u0CB2\u0CC6 \u0CB8\u0CB0\u0CBF\u0CB9\u0CCA\u0C82\u0CA6\u0CBF\u0CB8\u0CC1\u0CB5\u0CBF\u0C95\u0CC6 | \u0BB5\u0BBF\u0BB2\u0BC8 \u0B9A\u0BB0\u0BBF\u0B9A\u0BC6\u0BAF\u0BCD\u0BA4\u0BB2\u0BCD | \u0915\u093F\u0902\u092E\u0924 \u0938\u092E\u093E\u092F\u094B\u091C\u0928 |
| `t2_repeat_cta` | Repeat this order | \u092F\u0939 \u0911\u0930\u094D\u0921\u0930 \u0926\u094B\u092C\u093E\u0930\u093E \u0915\u0930\u0947\u0902 | \u0C08 \u0C06\u0C30\u0C4D\u0C21\u0C30\u0C4D \u0C2E\u0C33\u0C4D\u0C32\u0C40 \u0C1A\u0C47\u0C2F\u0C02\u0C21\u0C3F | \u0C88 \u0C86\u0CB0\u0CCD\u0CA1\u0CB0\u0CCD \u0CAE\u0CA4\u0CCD\u0CA4\u0CC6 \u0CAE\u0CBE\u0CA1\u0CBF | \u0B87\u0BA8\u0BCD\u0BA4 \u0B86\u0BB0\u0BCD\u0B9F\u0BB0\u0BC8 \u0BAE\u0BC0\u0BA3\u0BCD\u0B9F\u0BC1\u0BAE\u0BCD \u0B9A\u0BC6\u0BAF\u0BCD\u0BAF\u0BB5\u0BC1\u0BAE\u0BCD | \u0939\u0940 \u0911\u0930\u094D\u0921\u0930 \u092A\u0941\u0928\u094D\u0939\u093E \u0915\u0930\u093E |
| `t2_repeat_ok` | New requirement created from this order | \u0907\u0938 \u0911\u0930\u094D\u0921\u0930 \u0938\u0947 \u0928\u0908 \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E \u092C\u0928\u093E\u0908 \u0917\u0908 | \u0C08 \u0C06\u0C30\u0C4D\u0C21\u0C30\u0C4D \u0C28\u0C41\u0C02\u0C21\u0C3F \u0C15\u0C4A\u0C24\u0C4D\u0C24 \u0C05\u0C35\u0C38\u0C30\u0C02 \u0C38\u0C43\u0C37\u0C4D\u0C1F\u0C3F\u0C02\u0C1A\u0C2C\u0C21\u0C3F\u0C02\u0C26\u0C3F | \u0C88 \u0C86\u0CB0\u0CCD\u0CA1\u0CB0\u0CCD\u200C\u0CA8\u0CBF\u0C82\u0CA6 \u0CB9\u0CCA\u0CB8 \u0C85\u0C97\u0CA4\u0CCD\u0CAF \u0CB0\u0C9A\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 | \u0B87\u0BA8\u0BCD\u0BA4 \u0B86\u0BB0\u0BCD\u0B9F\u0BB0\u0BBF\u0BB2\u0BBF\u0BB0\u0BC1\u0BA8\u0BCD\u0BA4\u0BC1 \u0BAA\u0BC1\u0BA4\u0BBF\u0BAF \u0BA4\u0BC7\u0BB5\u0BC8 \u0B89\u0BB0\u0BC1\u0BB5\u0BBE\u0B95\u0BCD\u0B95\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1 | \u092F\u093E \u0911\u0930\u094D\u0921\u0930\u092E\u0927\u0942\u0928 \u0928\u0935\u0940\u0928 \u0917\u0930\u091C \u0924\u092F\u093E\u0930 \u0915\u0947\u0932\u0940 |

#### New keys shipped by T2D (23)

| key | en | hi | te | kn | ta | mr |
|---|---|---|---|---|---|---|
| `t2_avail_qty` | You can supply | \u0906\u092A \u0906\u092A\u0942\u0930\u094D\u0924\u093F \u0915\u0930 \u0938\u0915\u0924\u0947 \u0939\u0948\u0902 | \u0C2E\u0C40\u0C30\u0C41 \u0C38\u0C30\u0C2B\u0C30\u0C3E \u0C1A\u0C47\u0C2F\u0C17\u0C32\u0C30\u0C41 | \u0CA8\u0CC0\u0CB5\u0CC1 \u0CAA\u0CC2\u0CB0\u0CC8\u0CB8\u0CAC\u0CB9\u0CC1\u0CA6\u0CC1 | \u0BA8\u0BC0\u0B99\u0BCD\u0B95\u0BB3\u0BCD \u0BB5\u0BB4\u0B99\u0BCD\u0B95 \u0BAE\u0BC1\u0B9F\u0BBF\u0BAF\u0BC1\u0BAE\u0BCD | \u0924\u0941\u092E\u094D\u0939\u0940 \u092A\u0941\u0930\u0935\u0942 \u0936\u0915\u0924\u093E |
| `t2_delivery_days` | Delivery days | \u0921\u093F\u0932\u0940\u0935\u0930\u0940 \u0926\u093F\u0928 | \u0C21\u0C46\u0C32\u0C3F\u0C35\u0C30\u0C40 \u0C30\u0C4B\u0C1C\u0C41\u0C32\u0C41 | \u0CB5\u0CBF\u0CA4\u0CB0\u0CA3\u0CC6 \u0CA6\u0CBF\u0CA8\u0C97\u0CB3\u0CC1 | \u0B9F\u0BC6\u0BB2\u0BBF\u0BB5\u0BB0\u0BBF \u0BA8\u0BBE\u0B9F\u0BCD\u0B95\u0BB3\u0BCD | \u0921\u093F\u0932\u093F\u0935\u094D\u0939\u0930\u0940 \u0926\u093F\u0935\u0938 |
| `t2_delivery_hint` | Days from purchase order to delivery at the buyer's pincode. | \u0916\u0930\u0940\u0926 \u0906\u0926\u0947\u0936 \u0938\u0947 \u0916\u0930\u0940\u0926\u093E\u0930 \u0915\u0947 \u092A\u093F\u0928\u0915\u094B\u0921 \u092A\u0930 \u0921\u093F\u0932\u0940\u0935\u0930\u0940 \u0924\u0915 \u0915\u0947 \u0926\u093F\u0928\u0964 | \u0C15\u0C4A\u0C28\u0C41\u0C17\u0C4B\u0C32\u0C41 \u0C06\u0C26\u0C47\u0C36\u0C02 \u0C28\u0C41\u0C02\u0C21\u0C3F \u0C15\u0C4A\u0C28\u0C41\u0C17\u0C4B\u0C32\u0C41\u0C26\u0C3E\u0C30\u0C41 \u0C2A\u0C3F\u0C28\u0C4D\u200C\u0C15\u0C4B\u0C21\u0C4D\u200C\u0C15\u0C41 \u0C21\u0C46\u0C32\u0C3F\u0C35\u0C30\u0C40 \u0C35\u0C30\u0C15\u0C41 \u0C30\u0C4B\u0C1C\u0C41\u0C32\u0C41. | \u0C96\u0CB0\u0CC0\u0CA6\u0CBF \u0C86\u0CA6\u0CC7\u0CB6\u0CA6\u0CBF\u0C82\u0CA6 \u0C96\u0CB0\u0CC0\u0CA6\u0CBF\u0CA6\u0CBE\u0CB0\u0CB0 \u0CAA\u0CBF\u0CA8\u0CCD\u200C\u0C95\u0CCB\u0CA1\u0CCD\u200C\u0C97\u0CC6 \u0CB5\u0CBF\u0CA4\u0CB0\u0CA3\u0CC6\u0CAF\u0CB5\u0CB0\u0CC6\u0C97\u0CBF\u0CA8 \u0CA6\u0CBF\u0CA8\u0C97\u0CB3\u0CC1. | \u0B95\u0BCA\u0BB3\u0BCD\u0BAE\u0BC1\u0BA4\u0BB2\u0BCD \u0B86\u0BA3\u0BC8\u0BAF\u0BBF\u0BB2\u0BBF\u0BB0\u0BC1\u0BA8\u0BCD\u0BA4\u0BC1 \u0BB5\u0BBE\u0B99\u0BCD\u0B95\u0BC1\u0BAA\u0BB5\u0BB0\u0BBF\u0BA9\u0BCD \u0BAA\u0BBF\u0BA9\u0BCD\u0B95\u0BCB\u0B9F\u0BC1\u0B95\u0BCD\u0B95\u0BC1 \u0B9F\u0BC6\u0BB2\u0BBF\u0BB5\u0BB0\u0BBF \u0BB5\u0BB0\u0BC8\u0BAF\u0BBF\u0BB2\u0BBE\u0BA9 \u0BA8\u0BBE\u0B9F\u0BCD\u0B95\u0BB3\u0BCD. | \u0916\u0930\u0947\u0926\u0940 \u0911\u0930\u094D\u0921\u0930\u092A\u093E\u0938\u0942\u0928 \u0916\u0930\u0947\u0926\u093E\u0930\u093E\u091A\u094D\u092F\u093E \u092A\u093F\u0928\u0915\u094B\u0921\u0935\u0930 \u0921\u093F\u0932\u093F\u0935\u094D\u0939\u0930\u0940\u092A\u0930\u094D\u092F\u0902\u0924\u091A\u0947 \u0926\u093F\u0935\u0938. |
| `t2_deposit_pct_label` | Percent of order value | \u0911\u0930\u094D\u0921\u0930 \u092E\u0942\u0932\u094D\u092F \u0915\u093E \u092A\u094D\u0930\u0924\u093F\u0936\u0924 | \u0C06\u0C30\u0C4D\u0C21\u0C30\u0C4D \u0C35\u0C3F\u0C32\u0C41\u0C35\u0C32\u0C4B \u0C36\u0C3E\u0C24\u0C02 | \u0C86\u0CB0\u0CCD\u0CA1\u0CB0\u0CCD \u0CAE\u0CCC\u0CB2\u0CCD\u0CAF\u0CA6 \u0CB6\u0CC7\u0C95\u0CA1\u0CBE\u0CB5\u0CBE\u0CB0\u0CC1 | \u0B86\u0BB0\u0BCD\u0B9F\u0BB0\u0BCD \u0BAE\u0BA4\u0BBF\u0BAA\u0BCD\u0BAA\u0BBF\u0BB2\u0BCD \u0B9A\u0BA4\u0BB5\u0BC0\u0BA4\u0BAE\u0BCD | \u0911\u0930\u094D\u0921\u0930 \u092E\u0942\u0932\u094D\u092F\u093E\u091A\u093E \u091F\u0915\u094D\u0915\u0947\u0935\u093E\u0930\u0940 |
| `t2_deposit_fixed_label` | Fixed amount (INR) | \u0928\u093F\u0936\u094D\u091A\u093F\u0924 \u0930\u093E\u0936\u093F (INR) | \u0C38\u0C4D\u0C25\u0C3F\u0C30 \u0C2E\u0C4A\u0C24\u0C4D\u0C24\u0C02 (INR) | \u0CA8\u0CBF\u0CB6\u0CCD\u0C9A\u0CBF\u0CA4 \u0CAE\u0CCA\u0CA4\u0CCD\u0CA4 (INR) | \u0BA8\u0BBF\u0BB2\u0BC8\u0BAF\u0BBE\u0BA9 \u0BA4\u0BCA\u0B95\u0BC8 (INR) | \u0928\u093F\u0936\u094D\u091A\u093F\u0924 \u0930\u0915\u094D\u0915\u092E (INR) |
| `t2_balance_label` | Balance payment | \u0936\u0947\u0937 \u092D\u0941\u0917\u0924\u093E\u0928 | \u0C2E\u0C3F\u0C17\u0C3F\u0C32\u0C3F\u0C28 \u0C1A\u0C46\u0C32\u0C4D\u0C32\u0C3F\u0C02\u0C2A\u0C41 | \u0C89\u0CB3\u0CBF\u0CA6 \u0CAA\u0CBE\u0CB5\u0CA4\u0CBF | \u0BAE\u0BC0\u0BA4\u0BBF \u0BAA\u0BA3\u0BAE\u0BCD | \u0909\u0930\u094D\u0935\u0930\u093F\u0924 \u092A\u0947\u092E\u0947\u0902\u091F |
| `t2_tier_hint` | {pct}% bulk rate applies from {qty} units | {qty} \u092F\u0942\u0928\u093F\u091F \u0938\u0947 {pct}% \u0925\u094B\u0915 \u0926\u0930 \u0932\u093E\u0917\u0942 | {qty} \u0C2F\u0C42\u0C28\u0C3F\u0C1F\u0C4D\u200C\u0C32 \u0C28\u0C41\u0C02\u0C21\u0C3F {pct}% \u0C25\u0C4B\u0C15 \u0C30\u0C47\u0C1F\u0C41 \u0C35\u0C30\u0C4D\u0C24\u0C3F\u0C38\u0C4D\u0C24\u0C41\u0C02\u0C26\u0C3F | {qty} \u0C98\u0C9F\u0C95\u0C97\u0CB3\u0CBF\u0C82\u0CA6 {pct}% \u0CA5\u0CC8\u0CB8\u0CBF \u0CA6\u0CB0 \u0C85\u0CA8\u0CCD\u0CB5\u0CAF\u0CBF\u0CB8\u0CC1\u0CA4\u0CCD\u0CA4\u0CA6\u0CC6 | {qty} \u0B85\u0BB2\u0B95\u0BC1\u0B95\u0BB3\u0BBF\u0BB2\u0BBF\u0BB0\u0BC1\u0BA8\u0BCD\u0BA4\u0BC1 {pct}% \u0BAE\u0BCA\u0BA4\u0BCD\u0BA4 \u0BB5\u0BBF\u0B95\u0BBF\u0BA4\u0BAE\u0BCD \u0BAA\u0BCA\u0BB0\u0BC1\u0BA8\u0BCD\u0BA4\u0BC1\u0BAE\u0BCD | {qty} \u090F\u0915\u0915\u093E\u0902\u092A\u093E\u0938\u0942\u0928 {pct}% \u0925\u094B\u0915 \u0926\u0930 \u0932\u093E\u0917\u0942 |
| `t2_revise` | Revise quotation | \u0915\u094B\u091F\u0947\u0936\u0928 \u0938\u0902\u0936\u094B\u0927\u093F\u0924 \u0915\u0930\u0947\u0902 | \u0C15\u0C4B\u0C1F\u0C47\u0C37\u0C28\u0C4D \u0C38\u0C35\u0C30\u0C3F\u0C02\u0C1A\u0C02\u0C21\u0C3F | \u0C95\u0CCB\u0C9F\u0CC7\u0CB7\u0CA8\u0CCD \u0CAA\u0CB0\u0CBF\u0CB7\u0CCD\u0C95\u0CB0\u0CBF\u0CB8\u0CBF | \u0BAE\u0BC7\u0BB1\u0BCD\u0B95\u0BCB\u0BB3\u0BC8 \u0BA4\u0BBF\u0BB0\u0BC1\u0BA4\u0BCD\u0BA4\u0BB5\u0BC1\u0BAE\u0BCD | \u0915\u094B\u091F\u0947\u0936\u0928 \u0926\u0941\u0930\u0941\u0938\u094D\u0924 \u0915\u0930\u093E |
| `t2_revised_ok` | Revised quotation sent | \u0938\u0902\u0936\u094B\u0927\u093F\u0924 \u0915\u094B\u091F\u0947\u0936\u0928 \u092D\u0947\u091C \u0926\u093F\u092F\u093E \u0917\u092F\u093E | \u0C38\u0C35\u0C30\u0C3F\u0C02\u0C1A\u0C3F\u0C28 \u0C15\u0C4B\u0C1F\u0C47\u0C37\u0C28\u0C4D \u0C2A\u0C02\u0C2A\u0C2C\u0C21\u0C3F\u0C02\u0C26\u0C3F | \u0CAA\u0CB0\u0CBF\u0CB7\u0CCD\u0C95\u0CB0\u0CBF\u0CB8\u0CBF\u0CA6 \u0C95\u0CCB\u0C9F\u0CC7\u0CB7\u0CA8\u0CCD \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 | \u0BA4\u0BBF\u0BB0\u0BC1\u0BA4\u0BCD\u0BA4\u0BBF\u0BAF \u0BAE\u0BC7\u0BB1\u0BCD\u0B95\u0BCB\u0BB3\u0BCD \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1 | \u0926\u0941\u0930\u0941\u0938\u094D\u0924 \u0915\u094B\u091F\u0947\u0936\u0928 \u092A\u093E\u0920\u0935\u0932\u093E |
| `t2_counter_from_buyer` | Buyer counter offer | \u0916\u0930\u0940\u0926\u093E\u0930 \u0915\u093E \u091C\u0935\u093E\u092C\u0940 \u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 | \u0C15\u0C4A\u0C28\u0C41\u0C17\u0C4B\u0C32\u0C41\u0C26\u0C3E\u0C30\u0C41 \u0C15\u0C4C\u0C02\u0C1F\u0C30\u0C4D \u0C06\u0C2B\u0C30\u0C4D | \u0C96\u0CB0\u0CC0\u0CA6\u0CBF\u0CA6\u0CBE\u0CB0\u0CB0 \u0C95\u0CCC\u0C82\u0C9F\u0CB0\u0CCD \u0C86\u0CAB\u0CB0\u0CCD | \u0BB5\u0BBE\u0B99\u0BCD\u0B95\u0BC1\u0BAA\u0BB5\u0BB0\u0BBF\u0BA9\u0BCD \u0B8E\u0BA4\u0BBF\u0BB0\u0BCD \u0BAE\u0BC1\u0BA9\u0BCD\u0BAE\u0BCA\u0BB4\u0BBF\u0BB5\u0BC1 | \u0916\u0930\u0947\u0926\u093E\u0930\u093E\u091A\u093E \u092A\u094D\u0930\u0924\u093F\u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 |
| `t2_accept_counter` | Accept counter offer | \u091C\u0935\u093E\u092C\u0940 \u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 \u0938\u094D\u0935\u0940\u0915\u093E\u0930\u0947\u0902 | \u0C15\u0C4C\u0C02\u0C1F\u0C30\u0C4D \u0C06\u0C2B\u0C30\u0C4D \u0C05\u0C02\u0C17\u0C40\u0C15\u0C30\u0C3F\u0C02\u0C1A\u0C02\u0C21\u0C3F | \u0C95\u0CCC\u0C82\u0C9F\u0CB0\u0CCD \u0C86\u0CAB\u0CB0\u0CCD \u0CB8\u0CCD\u0CB5\u0CC0\u0C95\u0CB0\u0CBF\u0CB8\u0CBF | \u0B8E\u0BA4\u0BBF\u0BB0\u0BCD \u0BAE\u0BC1\u0BA9\u0BCD\u0BAE\u0BCA\u0BB4\u0BBF\u0BB5\u0BC8 \u0B8F\u0BB1\u0BCD\u0B95\u0BB5\u0BC1\u0BAE\u0BCD | \u092A\u094D\u0930\u0924\u093F\u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 \u0938\u094D\u0935\u0940\u0915\u093E\u0930\u093E |
| `t2_counter_accepted_ok` | Counter offer accepted - revised quotation sent. | \u091C\u0935\u093E\u092C\u0940 \u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 \u0938\u094D\u0935\u0940\u0915\u0943\u0924 - \u0938\u0902\u0936\u094B\u0927\u093F\u0924 \u0915\u094B\u091F\u0947\u0936\u0928 \u092D\u0947\u091C \u0926\u093F\u092F\u093E \u0917\u092F\u093E\u0964 | \u0C15\u0C4C\u0C02\u0C1F\u0C30\u0C4D \u0C06\u0C2B\u0C30\u0C4D \u0C05\u0C02\u0C17\u0C40\u0C15\u0C30\u0C3F\u0C02\u0C1A\u0C2C\u0C21\u0C3F\u0C02\u0C26\u0C3F - \u0C38\u0C35\u0C30\u0C3F\u0C02\u0C1A\u0C3F\u0C28 \u0C15\u0C4B\u0C1F\u0C47\u0C37\u0C28\u0C4D \u0C2A\u0C02\u0C2A\u0C2C\u0C21\u0C3F\u0C02\u0C26\u0C3F. | \u0C95\u0CCC\u0C82\u0C9F\u0CB0\u0CCD \u0C86\u0CAB\u0CB0\u0CCD \u0CB8\u0CCD\u0CB5\u0CC0\u0C95\u0CB0\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 - \u0CAA\u0CB0\u0CBF\u0CB7\u0CCD\u0C95\u0CB0\u0CBF\u0CB8\u0CBF\u0CA6 \u0C95\u0CCB\u0C9F\u0CC7\u0CB7\u0CA8\u0CCD \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6. | \u0B8E\u0BA4\u0BBF\u0BB0\u0BCD \u0BAE\u0BC1\u0BA9\u0BCD\u0BAE\u0BCA\u0BB4\u0BBF\u0BB5\u0BC1 \u0B8F\u0BB1\u0BCD\u0B95\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1 - \u0BA4\u0BBF\u0BB0\u0BC1\u0BA4\u0BCD\u0BA4\u0BBF\u0BAF \u0BAE\u0BC7\u0BB1\u0BCD\u0B95\u0BCB\u0BB3\u0BCD \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1. | \u092A\u094D\u0930\u0924\u093F\u092A\u094D\u0930\u0938\u094D\u0924\u093E\u0935 \u0938\u094D\u0935\u0940\u0915\u093E\u0930\u0932\u093E - \u0926\u0941\u0930\u0941\u0938\u094D\u0924 \u0915\u094B\u091F\u0947\u0936\u0928 \u092A\u093E\u0920\u0935\u0932\u093E. |
| `t2_alloc_badge` | Buyer allocated | \u0916\u0930\u0940\u0926\u093E\u0930 \u0928\u0947 \u0906\u0935\u0902\u091F\u093F\u0924 \u0915\u093F\u092F\u093E | \u0C15\u0C4A\u0C28\u0C41\u0C17\u0C4B\u0C32\u0C41\u0C26\u0C3E\u0C30\u0C41 \u0C15\u0C47\u0C1F\u0C3E\u0C2F\u0C3F\u0C02\u0C1A\u0C3E\u0C30\u0C41 | \u0C96\u0CB0\u0CC0\u0CA6\u0CBF\u0CA6\u0CBE\u0CB0\u0CB0\u0CC1 \u0CA8\u0CBF\u0CAF\u0CCB\u0C9C\u0CBF\u0CB8\u0CBF\u0CA6\u0CCD\u0CA6\u0CBE\u0CB0\u0CC6 | \u0BB5\u0BBE\u0B99\u0BCD\u0B95\u0BC1\u0BAA\u0BB5\u0BB0\u0BCD \u0B92\u0BA4\u0BC1\u0B95\u0BCD\u0B95\u0BBF\u0BA9\u0BBE\u0BB0\u0BCD | \u0916\u0930\u0947\u0926\u093E\u0930\u093E\u0928\u0947 \u0935\u093F\u092D\u093E\u091C\u0928 \u0915\u0947\u0932\u0947 |
| `t2_po_badge` | Purchase order | \u0916\u0930\u0940\u0926 \u0906\u0926\u0947\u0936 | \u0C15\u0C4A\u0C28\u0C41\u0C17\u0C4B\u0C32\u0C41 \u0C06\u0C26\u0C47\u0C36\u0C02 | \u0C96\u0CB0\u0CC0\u0CA6\u0CBF \u0C86\u0CA6\u0CC7\u0CB6 | \u0B95\u0BCA\u0BB3\u0BCD\u0BAE\u0BC1\u0BA4\u0BB2\u0BCD \u0B86\u0BA3\u0BC8 | \u0916\u0930\u0947\u0926\u0940 \u0911\u0930\u094D\u0921\u0930 |
| `t2_dispatch_title` | Dispatch details | \u092D\u0947\u091C\u0928\u0947 \u0915\u0940 \u091C\u093E\u0928\u0915\u093E\u0930\u0940 | \u0C2A\u0C02\u0C2A\u0C47 \u0C35\u0C3F\u0C35\u0C30\u0C3E\u0C32\u0C41 | \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CC1\u0CB5 \u0CB5\u0CBF\u0CB5\u0CB0\u0C97\u0CB3\u0CC1 | \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BC1\u0BAE\u0BCD \u0BB5\u0BBF\u0BB5\u0BB0\u0B99\u0BCD\u0B95\u0BB3\u0BCD | \u092A\u093E\u0920\u0935\u0923\u094D\u092F\u093E\u091A\u093E \u0924\u092A\u0936\u0940\u0932 |
| `t2_dispatch_vehicle` | Vehicle number | \u0935\u093E\u0939\u0928 \u0928\u0902\u092C\u0930 | \u0C35\u0C3E\u0C39\u0C28 \u0C28\u0C02\u0C2C\u0C30\u0C4D | \u0CB5\u0CBE\u0CB9\u0CA8 \u0CB8\u0C82\u0C96\u0CCD\u0CAF\u0CC6 | \u0BB5\u0BBE\u0B95\u0BA9 \u0B8E\u0BA3\u0BCD | \u0935\u093E\u0939\u0928 \u0915\u094D\u0930\u092E\u093E\u0902\u0915 |
| `t2_dispatch_date` | Dispatch date | \u092D\u0947\u091C\u0928\u0947 \u0915\u0940 \u0924\u093E\u0930\u0940\u0916 | \u0C2A\u0C02\u0C2A\u0C47 \u0C24\u0C47\u0C26\u0C40 | \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CC1\u0CB5 \u0CA6\u0CBF\u0CA8\u0CBE\u0C82\u0C95 | \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BC1\u0BAE\u0BCD \u0BA4\u0BC7\u0BA4\u0BBF | \u092A\u093E\u0920\u0935\u0923\u094D\u092F\u093E\u091A\u0940 \u0924\u093E\u0930\u0940\u0916 |
| `t2_dispatch_photos` | Loading photos | \u0932\u094B\u0921\u093F\u0902\u0917 \u092B\u093C\u094B\u091F\u094B | \u0C32\u0C4B\u0C21\u0C3F\u0C02\u0C17\u0C4D \u0C2B\u0C4B\u0C1F\u0C4B\u0C32\u0C41 | \u0CB2\u0CCB\u0CA1\u0CBF\u0C82\u0C97\u0CCD \u0CAB\u0CCB\u0C9F\u0CCB\u0C97\u0CB3\u0CC1 | \u0B8F\u0BB1\u0BCD\u0BB1\u0BC1\u0BAE\u0BCD \u0BAA\u0BC1\u0B95\u0BC8\u0BAA\u0BCD\u0BAA\u0B9F\u0B99\u0BCD\u0B95\u0BB3\u0BCD | \u0932\u094B\u0921\u093F\u0902\u0917 \u092B\u094B\u091F\u094B |
| `t2_dispatch_save` | Save dispatch details | \u092D\u0947\u091C\u0928\u0947 \u0915\u0940 \u091C\u093E\u0928\u0915\u093E\u0930\u0940 \u0938\u0939\u0947\u091C\u0947\u0902 | \u0C2A\u0C02\u0C2A\u0C47 \u0C35\u0C3F\u0C35\u0C30\u0C3E\u0C32\u0C41 \u0C38\u0C47\u0C35\u0C4D \u0C1A\u0C47\u0C2F\u0C02\u0C21\u0C3F | \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CC1\u0CB5 \u0CB5\u0CBF\u0CB5\u0CB0\u0C97\u0CB3\u0CA8\u0CCD\u0CA8\u0CC1 \u0C89\u0CB3\u0CBF\u0CB8\u0CBF | \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BC1\u0BAE\u0BCD \u0BB5\u0BBF\u0BB5\u0BB0\u0B99\u0BCD\u0B95\u0BB3\u0BC8 \u0B9A\u0BC7\u0BAE\u0BBF\u0B95\u0BCD\u0B95\u0BB5\u0BC1\u0BAE\u0BCD | \u092A\u093E\u0920\u0935\u0923\u094D\u092F\u093E\u091A\u093E \u0924\u092A\u0936\u0940\u0932 \u091C\u0924\u0928 \u0915\u0930\u093E |
| `t2_dispatch_saved` | Dispatch details saved | \u092D\u0947\u091C\u0928\u0947 \u0915\u0940 \u091C\u093E\u0928\u0915\u093E\u0930\u0940 \u0938\u0939\u0947\u091C \u0932\u0940 \u0917\u0908 | \u0C2A\u0C02\u0C2A\u0C47 \u0C35\u0C3F\u0C35\u0C30\u0C3E\u0C32\u0C41 \u0C38\u0C47\u0C35\u0C4D \u0C1A\u0C47\u0C2F\u0C2C\u0C21\u0C4D\u0C21\u0C3E\u0C2F\u0C3F | \u0C95\u0CB3\u0CC1\u0CB9\u0CBF\u0CB8\u0CC1\u0CB5 \u0CB5\u0CBF\u0CB5\u0CB0\u0C97\u0CB3\u0CA8\u0CCD\u0CA8\u0CC1 \u0C89\u0CB3\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 | \u0B85\u0BA9\u0BC1\u0BAA\u0BCD\u0BAA\u0BC1\u0BAE\u0BCD \u0BB5\u0BBF\u0BB5\u0BB0\u0B99\u0BCD\u0B95\u0BB3\u0BCD \u0B9A\u0BC7\u0BAE\u0BBF\u0B95\u0BCD\u0B95\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA9 | \u092A\u093E\u0920\u0935\u0923\u094D\u092F\u093E\u091A\u093E \u0924\u092A\u0936\u0940\u0932 \u091C\u0924\u0928 \u091D\u093E\u0932\u093E |
| `t2_disputes_nav` | Disputes | \u0935\u093F\u0935\u093E\u0926 | \u0C35\u0C3F\u0C35\u0C3E\u0C26\u0C3E\u0C32\u0C41 | \u0CB5\u0CBF\u0CB5\u0CBE\u0CA6\u0C97\u0CB3\u0CC1 | \u0BAA\u0BBF\u0BB0\u0B9A\u0BCD\u0B9A\u0BA9\u0BC8\u0B95\u0BB3\u0BCD | \u0935\u093E\u0926 |
| `t2_dispute_resolve` | Resolve | \u0938\u0941\u0932\u091D\u093E\u090F\u0902 | \u0C2A\u0C30\u0C3F\u0C37\u0C4D\u0C15\u0C30\u0C3F\u0C02\u0C1A\u0C02\u0C21\u0C3F | \u0CAA\u0CB0\u0CBF\u0CB9\u0CB0\u0CBF\u0CB8\u0CBF | \u0BA4\u0BC0\u0BB0\u0BCD\u0B95\u0BCD\u0B95\u0BB5\u0BC1\u0BAE\u0BCD | \u0938\u094B\u0921\u0935\u093E |
| `t2_resolution_note` | Resolution note | \u0938\u092E\u093E\u0927\u093E\u0928 \u091F\u093F\u092A\u094D\u092A\u0923\u0940 | \u0C2A\u0C30\u0C3F\u0C37\u0C4D\u0C15\u0C3E\u0C30 \u0C17\u0C2E\u0C28\u0C3F\u0C15 | \u0CAA\u0CB0\u0CBF\u0CB9\u0CBE\u0CB0 \u0C9F\u0CBF\u0CAA\u0CCD\u0CAA\u0CA3\u0CBF | \u0BA4\u0BC0\u0BB0\u0BCD\u0BB5\u0BC1 \u0B95\u0BC1\u0BB1\u0BBF\u0BAA\u0BCD\u0BAA\u0BC1 | \u0909\u092A\u093E\u092F \u091F\u0940\u092A |

#### New keys shipped by T2E (19)

| key | en | hi | te | kn | ta | mr |
|---|---|---|---|---|---|---|
| `t2_ab_title` | Advance booking | \u0905\u0917\u094D\u0930\u093F\u092E \u092C\u0941\u0915\u093F\u0902\u0917 | \u0C2E\u0C41\u0C02\u0C26\u0C38\u0C4D\u0C24\u0C41 \u0C2C\u0C41\u0C15\u0C3F\u0C02\u0C17\u0C4D | \u0CAE\u0CC1\u0C82\u0C97\u0CA1 \u0CAC\u0CC1\u0C95\u0CBF\u0C82\u0C97\u0CCD | \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA3 \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA4\u0BBF\u0BB5\u0BC1 | \u0905\u0917\u094D\u0930\u093F\u092E \u092C\u0941\u0915\u093F\u0902\u0917 |
| `t2_ab_intro` | Reserve the next batch from a nursery's growing stock - pay a deposit now, the balance when the plants are ready. | \u0928\u0930\u094D\u0938\u0930\u0940 \u0915\u0947 \u0905\u0917\u0932\u0947 \u092C\u0948\u091A \u0915\u094B \u092C\u0941\u0915 \u0915\u0930\u0947\u0902 - \u0905\u092D\u0940 \u0905\u0917\u094D\u0930\u093F\u092E \u091C\u092E\u093E \u0926\u0947\u0902, \u092A\u094C\u0927\u0947 \u0924\u0948\u092F\u093E\u0930 \u0939\u094B\u0928\u0947 \u092A\u0930 \u0936\u0947\u0937 \u092D\u0941\u0917\u0924\u093E\u0928 \u0915\u0930\u0947\u0902\u0964 | \u0C28\u0C30\u0C4D\u0C38\u0C30\u0C40 \u0C24\u0C26\u0C41\u0C2A\u0C30\u0C3F \u0C2C\u0C4D\u0C2F\u0C3E\u0C1A\u0C4D\u200C\u0C28\u0C41 \u0C2C\u0C41\u0C15\u0C4D \u0C1A\u0C47\u0C2F\u0C02\u0C21\u0C3F - \u0C07\u0C2A\u0C4D\u0C2A\u0C41\u0C21\u0C41 \u0C2E\u0C41\u0C02\u0C26\u0C38\u0C4D\u0C24\u0C41 \u0C21\u0C3F\u0C2A\u0C3E\u0C1C\u0C3F\u0C1F\u0C4D \u0C1A\u0C46\u0C32\u0C4D\u0C32\u0C3F\u0C02\u0C1A\u0C02\u0C21\u0C3F, \u0C2E\u0C4A\u0C15\u0C4D\u0C15\u0C32\u0C41 \u0C38\u0C3F\u0C26\u0C4D\u0C27\u0C2E\u0C48\u0C28\u0C2A\u0C4D\u0C2A\u0C41\u0C21\u0C41 \u0C2E\u0C3F\u0C17\u0C3F\u0C32\u0C3F\u0C28 \u0C2E\u0C4A\u0C24\u0C4D\u0C24\u0C02 \u0C1A\u0C46\u0C32\u0C4D\u0C32\u0C3F\u0C02\u0C1A\u0C02\u0C21\u0C3F. | \u0CA8\u0CB0\u0CCD\u0CB8\u0CB0\u0CBF\u0CAF \u0CAE\u0CC1\u0C82\u0CA6\u0CBF\u0CA8 \u0CAC\u0CCD\u0CAF\u0CBE\u0C9A\u0CCD \u0C85\u0CA8\u0CCD\u0CA8\u0CC1 \u0CAC\u0CC1\u0C95\u0CCD \u0CAE\u0CBE\u0CA1\u0CBF - \u0C88\u0C97 \u0CAE\u0CC1\u0C82\u0C97\u0CA1 \u0CA0\u0CC7\u0CB5\u0CA3\u0CBF \u0CA8\u0CC0\u0CA1\u0CBF, \u0CB8\u0CB8\u0CBF\u0C97\u0CB3\u0CC1 \u0CB8\u0CBF\u0CA6\u0CCD\u0CA7\u0CB5\u0CBE\u0CA6\u0CBE\u0C97 \u0C89\u0CB3\u0CBF\u0CA6 \u0CAE\u0CCA\u0CA4\u0CCD\u0CA4 \u0CAA\u0CBE\u0CB5\u0CA4\u0CBF\u0CB8\u0CBF. | \u0BA8\u0BB0\u0BCD\u0B9A\u0BB0\u0BBF\u0BAF\u0BBF\u0BA9\u0BCD \u0B85\u0B9F\u0BC1\u0BA4\u0BCD\u0BA4 \u0BA4\u0BCA\u0B95\u0BC1\u0BA4\u0BBF\u0BAF\u0BC8 \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA4\u0BBF\u0BB5\u0BC1 \u0B9A\u0BC6\u0BAF\u0BCD\u0BAF\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD - \u0B87\u0BAA\u0BCD\u0BAA\u0BCB\u0BA4\u0BC1 \u0BB5\u0BC8\u0BAA\u0BCD\u0BAA\u0BC1\u0BA4\u0BCD\u0BA4\u0BCA\u0B95\u0BC8 \u0B9A\u0BC6\u0BB2\u0BC1\u0BA4\u0BCD\u0BA4\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD, \u0BA8\u0BBE\u0BB1\u0BCD\u0BB1\u0BC1\u0B95\u0BB3\u0BCD \u0BA4\u0BAF\u0BBE\u0BB0\u0BBE\u0BA9\u0BA4\u0BC1\u0BAE\u0BCD \u0BAE\u0BC0\u0BA4\u0BBF\u0BAF\u0BC8 \u0B9A\u0BC6\u0BB2\u0BC1\u0BA4\u0BCD\u0BA4\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD. | \u0928\u0930\u094D\u0938\u0930\u0940\u091A\u093E \u092A\u0941\u0922\u091A\u093E \u0917\u091F \u092C\u0941\u0915 \u0915\u0930\u093E - \u0906\u0924\u093E \u0905\u0917\u094D\u0930\u093F\u092E \u0920\u0947\u0935\u0940 \u0926\u094D\u092F\u093E, \u0930\u094B\u092A\u0947 \u0924\u092F\u093E\u0930 \u091D\u093E\u0932\u094D\u092F\u093E\u0935\u0930 \u0909\u0930\u094D\u0935\u0930\u093F\u0924 \u0926\u094D\u092F\u093E. |
| `t2_ab_ready` | Ready from {date} | {date} \u0938\u0947 \u0924\u0948\u092F\u093E\u0930 | {date} \u0C28\u0C41\u0C02\u0C21\u0C3F \u0C38\u0C3F\u0C26\u0C4D\u0C27\u0C02 | {date} \u0CA6\u0CBF\u0C82\u0CA6 \u0CB8\u0CBF\u0CA6\u0CCD\u0CA7 | {date} \u0BAE\u0BC1\u0BA4\u0BB2\u0BCD \u0BA4\u0BAF\u0BBE\u0BB0\u0BCD | {date} \u092A\u093E\u0938\u0942\u0928 \u0924\u092F\u093E\u0930 |
| `t2_ab_qty_expected` | Quantity expected | \u0905\u092A\u0947\u0915\u094D\u0937\u093F\u0924 \u092E\u093E\u0924\u094D\u0930\u093E | \u0C05\u0C02\u0C1A\u0C28\u0C3E \u0C2A\u0C30\u0C3F\u0C2E\u0C3E\u0C23\u0C02 | \u0C85\u0C82\u0CA6\u0CBE\u0C9C\u0CC1 \u0CAA\u0CCD\u0CB0\u0CAE\u0CBE\u0CA3 | \u0B8E\u0BA4\u0BBF\u0BB0\u0BCD\u0BAA\u0BBE\u0BB0\u0BCD\u0B95\u0BCD\u0B95\u0BAA\u0BCD\u0BAA\u0B9F\u0BC1\u0BAE\u0BCD \u0B85\u0BB3\u0BB5\u0BC1 | \u0905\u092A\u0947\u0915\u094D\u0937\u093F\u0924 \u092A\u094D\u0930\u092E\u093E\u0923 |
| `t2_ab_price` | Booking price | \u092C\u0941\u0915\u093F\u0902\u0917 \u092E\u0942\u0932\u094D\u092F | \u0C2C\u0C41\u0C15\u0C3F\u0C02\u0C17\u0C4D \u0C27\u0C30 | \u0CAC\u0CC1\u0C95\u0CBF\u0C82\u0C97\u0CCD \u0CAC\u0CC6\u0CB2\u0CC6 | \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA4\u0BBF\u0BB5\u0BC1 \u0BB5\u0BBF\u0BB2\u0BC8 | \u092C\u0941\u0915\u093F\u0902\u0917 \u0915\u093F\u0902\u092E\u0924 |
| `t2_ab_deposit` | {n}% deposit | {n}% \u091C\u092E\u093E | {n}% \u0C21\u0C3F\u0C2A\u0C3E\u0C1C\u0C3F\u0C1F\u0C4D | {n}% \u0CA0\u0CC7\u0CB5\u0CA3\u0CBF | {n}% \u0BB5\u0BC8\u0BAA\u0BCD\u0BAA\u0BC1 | {n}% \u0920\u0947\u0935\u0940 |
| `t2_ab_cancel_terms` | Cancellation | \u0930\u0926\u094D\u0926\u0940\u0915\u0930\u0923 | \u0C30\u0C26\u0C4D\u0C26\u0C41 \u0C28\u0C3F\u0C2C\u0C02\u0C27\u0C28\u0C32\u0C41 | \u0CB0\u0CA6\u0CCD\u0CA6\u0CC1 \u0CA8\u0CBF\u0CAF\u0CAE\u0C97\u0CB3\u0CC1 | \u0BB0\u0BA4\u0BCD\u0BA4\u0BC1 \u0BA8\u0BBF\u0BAA\u0BA8\u0BCD\u0BA4\u0BA9\u0BC8\u0B95\u0BB3\u0BCD | \u0930\u0926\u094D\u0926\u0940\u0915\u0930\u0923 \u0905\u091F\u0940 |
| `t2_ab_reserve` | Reserve | \u092C\u0941\u0915 \u0915\u0930\u0947\u0902 | \u0C2C\u0C41\u0C15\u0C4D \u0C1A\u0C47\u0C2F\u0C02\u0C21\u0C3F | \u0CAC\u0CC1\u0C95\u0CCD \u0CAE\u0CBE\u0CA1\u0CBF | \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA4\u0BBF\u0BB5\u0BC1 \u0B9A\u0BC6\u0BAF\u0BCD\u0BAF\u0BB5\u0BC1\u0BAE\u0BCD | \u092C\u0941\u0915 \u0915\u0930\u093E |
| `t2_ab_reserve_hint` | Deposit to pay: {amount} | \u0926\u0947\u0928\u0947 \u092F\u094B\u0917\u094D\u092F \u091C\u092E\u093E: {amount} | \u0C1A\u0C46\u0C32\u0C4D\u0C32\u0C3F\u0C02\u0C1A\u0C3E\u0C32\u0C4D\u0C38\u0C3F\u0C28 \u0C21\u0C3F\u0C2A\u0C3E\u0C1C\u0C3F\u0C1F\u0C4D: {amount} | \u0CAA\u0CBE\u0CB5\u0CA4\u0CBF\u0CB8\u0CAC\u0CC7\u0C95\u0CBE\u0CA6 \u0CA0\u0CC7\u0CB5\u0CA3\u0CBF: {amount} | \u0B9A\u0BC6\u0BB2\u0BC1\u0BA4\u0BCD\u0BA4 \u0BB5\u0BC7\u0BA3\u0BCD\u0B9F\u0BBF\u0BAF \u0BB5\u0BC8\u0BAA\u0BCD\u0BAA\u0BC1: {amount} | \u0926\u094D\u092F\u093E\u092F\u091A\u0940 \u0920\u0947\u0935\u0940: {amount} |
| `t2_ab_reserved_ok` | Reserved - pay the deposit to hold your plants. | \u092C\u0941\u0915 \u0939\u094B \u0917\u092F\u093E - \u092A\u094C\u0927\u0947 \u0930\u094B\u0915\u0947 \u0930\u0916\u0928\u0947 \u0915\u0947 \u0932\u093F\u090F \u0905\u0917\u094D\u0930\u093F\u092E \u091C\u092E\u093E \u0926\u0947\u0902\u0964 | \u0C2C\u0C41\u0C15\u0C4D \u0C05\u0C2F\u0C3F\u0C02\u0C26\u0C3F - \u0C2E\u0C4A\u0C15\u0C4D\u0C15\u0C32\u0C28\u0C41 \u0C28\u0C3F\u0C32\u0C3F\u0C2A\u0C3F \u0C09\u0C02\u0C1A\u0C21\u0C3E\u0C28\u0C3F\u0C15\u0C3F \u0C2E\u0C41\u0C02\u0C26\u0C38\u0C4D\u0C24\u0C41 \u0C21\u0C3F\u0C2A\u0C3E\u0C1C\u0C3F\u0C1F\u0C4D \u0C1A\u0C46\u0C32\u0C4D\u0C32\u0C3F\u0C02\u0C1A\u0C02\u0C21\u0C3F. | \u0CAC\u0CC1\u0C95\u0CCD \u0C86\u0C97\u0CBF\u0CA6\u0CC6 - \u0CB8\u0CB8\u0CBF\u0C97\u0CB3\u0CA8\u0CCD\u0CA8\u0CC1 \u0CB9\u0CBF\u0CA1\u0CBF\u0CA6\u0CBF\u0CA1\u0CB2\u0CC1 \u0CAE\u0CC1\u0C82\u0C97\u0CA1 \u0CA0\u0CC7\u0CB5\u0CA3\u0CBF \u0CA8\u0CC0\u0CA1\u0CBF. | \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA4\u0BBF\u0BB5\u0BC1 \u0B86\u0BA9\u0BA4\u0BC1 - \u0BA8\u0BBE\u0BB1\u0BCD\u0BB1\u0BC1\u0B95\u0BB3\u0BC8 \u0BAA\u0BBF\u0B9F\u0BBF\u0BA4\u0BCD\u0BA4\u0BC1 \u0BB5\u0BC8\u0B95\u0BCD\u0B95 \u0BB5\u0BC8\u0BAA\u0BCD\u0BAA\u0BC1\u0BA4\u0BCD\u0BA4\u0BCA\u0B95\u0BC8 \u0B9A\u0BC6\u0BB2\u0BC1\u0BA4\u0BCD\u0BA4\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD. | \u092C\u0941\u0915 \u091D\u093E\u0932\u0947 - \u0930\u094B\u092A\u0947 \u0927\u0930\u0942\u0928 \u0920\u0947\u0935\u0923\u094D\u092F\u093E\u0938\u093E\u0920\u0940 \u0905\u0917\u094D\u0930\u093F\u092E \u0920\u0947\u0935\u0940 \u0926\u094D\u092F\u093E. |
| `t2_ab_my` | My reservations | \u092E\u0947\u0930\u0940 \u092C\u0941\u0915\u093F\u0902\u0917 | \u0C28\u0C3E \u0C2C\u0C41\u0C15\u0C3F\u0C02\u0C17\u0C4D\u200C\u0C32\u0C41 | \u0CA8\u0CA8\u0CCD\u0CA8 \u0CAC\u0CC1\u0C95\u0CBF\u0C82\u0C97\u0CCD\u200C\u0C97\u0CB3\u0CC1 | \u0B8E\u0BA9\u0BA4\u0BC1 \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA4\u0BBF\u0BB5\u0BC1\u0B95\u0BB3\u0BCD | \u092E\u093E\u091D\u0940 \u092C\u0941\u0915\u093F\u0902\u0917 |
| `t2_ab_cancel_cta` | Cancel reservation | \u092C\u0941\u0915\u093F\u0902\u0917 \u0930\u0926\u094D\u0926 \u0915\u0930\u0947\u0902 | \u0C2C\u0C41\u0C15\u0C3F\u0C02\u0C17\u0C4D \u0C30\u0C26\u0C4D\u0C26\u0C41 \u0C1A\u0C47\u0C2F\u0C02\u0C21\u0C3F | \u0CAC\u0CC1\u0C95\u0CBF\u0C82\u0C97\u0CCD \u0CB0\u0CA6\u0CCD\u0CA6\u0CC1\u0CAE\u0CBE\u0CA1\u0CBF | \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA4\u0BBF\u0BB5\u0BC8 \u0BB0\u0BA4\u0BCD\u0BA4\u0BC1 \u0B9A\u0BC6\u0BAF\u0BCD\u0BAF\u0BB5\u0BC1\u0BAE\u0BCD | \u092C\u0941\u0915\u093F\u0902\u0917 \u0930\u0926\u094D\u0926 \u0915\u0930\u093E |
| `t2_ab_cancelled` | Reservation cancelled | \u092C\u0941\u0915\u093F\u0902\u0917 \u0930\u0926\u094D\u0926 \u0915\u0930 \u0926\u0940 \u0917\u0908 | \u0C2C\u0C41\u0C15\u0C3F\u0C02\u0C17\u0C4D \u0C30\u0C26\u0C4D\u0C26\u0C41 \u0C1A\u0C47\u0C2F\u0C2C\u0C21\u0C3F\u0C02\u0C26\u0C3F | \u0CAC\u0CC1\u0C95\u0CBF\u0C82\u0C97\u0CCD \u0CB0\u0CA6\u0CCD\u0CA6\u0CC1\u0CAE\u0CBE\u0CA1\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 | \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA4\u0BBF\u0BB5\u0BC1 \u0BB0\u0BA4\u0BCD\u0BA4\u0BC1 \u0B9A\u0BC6\u0BAF\u0BCD\u0BAF\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1 | \u092C\u0941\u0915\u093F\u0902\u0917 \u0930\u0926\u094D\u0926 \u091D\u093E\u0932\u0940 |
| `t2_ab_none` | No advance listings yet. | \u0905\u092D\u0940 \u0915\u094B\u0908 \u0905\u0917\u094D\u0930\u093F\u092E \u0932\u093F\u0938\u094D\u091F\u093F\u0902\u0917 \u0928\u0939\u0940\u0902\u0964 | \u0C07\u0C02\u0C15\u0C3E \u0C2E\u0C41\u0C02\u0C26\u0C38\u0C4D\u0C24\u0C41 \u0C32\u0C3F\u0C38\u0C4D\u0C1F\u0C3F\u0C02\u0C17\u0C4D\u200C\u0C32\u0C41 \u0C32\u0C47\u0C35\u0C41. | \u0C87\u0CA8\u0CCD\u0CA8\u0CC2 \u0CAE\u0CC1\u0C82\u0C97\u0CA1 \u0CAA\u0C9F\u0CCD\u0C9F\u0CBF\u0C97\u0CB3\u0CBF\u0CB2\u0CCD\u0CB2. | \u0B87\u0BA9\u0BCD\u0BA9\u0BC1\u0BAE\u0BCD \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA3 \u0BAA\u0B9F\u0BCD\u0B9F\u0BBF\u0BAF\u0BB2\u0BCD\u0B95\u0BB3\u0BCD \u0B87\u0BB2\u0BCD\u0BB2\u0BC8. | \u0905\u091C\u0942\u0928 \u0905\u0917\u094D\u0930\u093F\u092E \u092F\u093E\u0926\u094D\u092F\u093E \u0928\u093E\u0939\u0940\u0924. |
| `t2_ab_new` | New advance listing | \u0928\u0908 \u0905\u0917\u094D\u0930\u093F\u092E \u0932\u093F\u0938\u094D\u091F\u093F\u0902\u0917 | \u0C15\u0C4A\u0C24\u0C4D\u0C24 \u0C2E\u0C41\u0C02\u0C26\u0C38\u0C4D\u0C24\u0C41 \u0C32\u0C3F\u0C38\u0C4D\u0C1F\u0C3F\u0C02\u0C17\u0C4D | \u0CB9\u0CCA\u0CB8 \u0CAE\u0CC1\u0C82\u0C97\u0CA1 \u0CAA\u0C9F\u0CCD\u0C9F\u0CBF | \u0BAA\u0BC1\u0BA4\u0BBF\u0BAF \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA3 \u0BAA\u0B9F\u0BCD\u0B9F\u0BBF\u0BAF\u0BB2\u0BCD | \u0928\u0935\u0940\u0928 \u0905\u0917\u094D\u0930\u093F\u092E \u092F\u093E\u0926\u0940 |
| `t2_ab_close` | Close listing | \u0932\u093F\u0938\u094D\u091F\u093F\u0902\u0917 \u092C\u0902\u0926 \u0915\u0930\u0947\u0902 | \u0C32\u0C3F\u0C38\u0C4D\u0C1F\u0C3F\u0C02\u0C17\u0C4D \u0C2E\u0C42\u0C38\u0C3F\u0C35\u0C47\u0C2F\u0C02\u0C21\u0C3F | \u0CAA\u0C9F\u0CCD\u0C9F\u0CBF \u0CAE\u0CC1\u0C9A\u0CCD\u0C9A\u0CBF | \u0BAA\u0B9F\u0BCD\u0B9F\u0BBF\u0BAF\u0BB2\u0BC8 \u0BAE\u0BC2\u0B9F\u0BC1\u0B99\u0BCD\u0B95\u0BB3\u0BCD | \u092F\u093E\u0926\u0940 \u092C\u0902\u0926 \u0915\u0930\u093E |
| `t2_ab_reserved_n` | {n} reserved | {n} \u092C\u0941\u0915 | {n} \u0C2C\u0C41\u0C15\u0C4D \u0C1A\u0C47\u0C2F\u0C2C\u0C21\u0C4D\u0C21\u0C3E\u0C2F\u0C3F | {n} \u0CAC\u0CC1\u0C95\u0CCD \u0C86\u0C97\u0CBF\u0CB5\u0CC6 | {n} \u0BAE\u0BC1\u0BA9\u0BCD\u0BAA\u0BA4\u0BBF\u0BB5\u0BC1 \u0B9A\u0BC6\u0BAF\u0BCD\u0BAF\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA9 | {n} \u092C\u0941\u0915 \u091D\u093E\u0932\u0940 |
| `t2_ab_convert` | Convert to order | \u0911\u0930\u094D\u0921\u0930 \u092E\u0947\u0902 \u092C\u0926\u0932\u0947\u0902 | \u0C06\u0C30\u0C4D\u0C21\u0C30\u0C4D\u200C\u0C17\u0C3E \u0C2E\u0C3E\u0C30\u0C4D\u0C1A\u0C02\u0C21\u0C3F | \u0C86\u0CB0\u0CCD\u0CA1\u0CB0\u0CCD \u0C86\u0C97\u0CBF \u0CAA\u0CB0\u0CBF\u0CB5\u0CB0\u0CCD\u0CA4\u0CBF\u0CB8\u0CBF | \u0B86\u0BB0\u0BCD\u0B9F\u0BB0\u0BBE\u0B95 \u0BAE\u0BBE\u0BB1\u0BCD\u0BB1\u0BB5\u0BC1\u0BAE\u0BCD | \u0911\u0930\u094D\u0921\u0930\u092E\u0927\u094D\u092F\u0947 \u0930\u0942\u092A\u093E\u0902\u0924\u0930 \u0915\u0930\u093E |
| `t2_ab_converted` | Converted - continue in your requirement dashboard. | \u092C\u0926\u0932 \u0926\u093F\u092F\u093E \u0917\u092F\u093E - \u0905\u092A\u0928\u0947 \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E \u0921\u0948\u0936\u092C\u094B\u0930\u094D\u0921 \u092E\u0947\u0902 \u091C\u093E\u0930\u0940 \u0930\u0916\u0947\u0902\u0964 | \u0C2E\u0C3E\u0C30\u0C4D\u0C1A\u0C2C\u0C21\u0C3F\u0C02\u0C26\u0C3F - \u0C2E\u0C40 \u0C05\u0C35\u0C38\u0C30\u0C3E\u0C32 \u0C21\u0C3E\u0C37\u0C4D\u200C\u0C2C\u0C4B\u0C30\u0C4D\u0C21\u0C4D\u200C\u0C32\u0C4B \u0C15\u0C4A\u0C28\u0C38\u0C3E\u0C17\u0C3F\u0C02\u0C1A\u0C02\u0C21\u0C3F. | \u0CAA\u0CB0\u0CBF\u0CB5\u0CB0\u0CCD\u0CA4\u0CBF\u0CB8\u0CB2\u0CBE\u0C97\u0CBF\u0CA6\u0CC6 - \u0CA8\u0CBF\u0CAE\u0CCD\u0CAE \u0C85\u0C97\u0CA4\u0CCD\u0CAF\u0C97\u0CB3 \u0CA1\u0CCD\u0CAF\u0CBE\u0CB6\u0CCD\u200C\u0CAC\u0CCB\u0CB0\u0CCD\u0CA1\u0CCD\u200C\u0CA8\u0CB2\u0CCD\u0CB2\u0CBF \u0CAE\u0CC1\u0C82\u0CA6\u0CC1\u0CB5\u0CB0\u0CBF\u0CB8\u0CBF. | \u0BAE\u0BBE\u0BB1\u0BCD\u0BB1\u0BAA\u0BCD\u0BAA\u0B9F\u0BCD\u0B9F\u0BA4\u0BC1 - \u0B89\u0B99\u0BCD\u0B95\u0BB3\u0BCD \u0BA4\u0BC7\u0BB5\u0BC8 \u0B9F\u0BBE\u0BB7\u0BCD\u0BAA\u0BCB\u0BB0\u0BCD\u0B9F\u0BBF\u0BB2\u0BCD \u0BA4\u0BCA\u0B9F\u0BB0\u0BB5\u0BC1\u0BAE\u0BCD. | \u0930\u0942\u092A\u093E\u0902\u0924\u0930 \u091D\u093E\u0932\u0947 - \u0924\u0941\u092E\u091A\u094D\u092F\u093E \u0917\u0930\u091C \u0921\u0945\u0936\u092C\u094B\u0930\u094D\u0921\u092E\u0927\u094D\u092F\u0947 \u0938\u0941\u0930\u0942 \u0920\u0947\u0935\u093E. |

Total new keys: 113. The values above are the exact \uXXXX escape forms the dictionary file will carry; i18n-t2.ts is created by the T2G mission script (T2C, T2D and T2E then append their keys, so the file grows once per mission, ASCII-only).

### 6.9 Money, language and printing rules (all missions)

- Every buyer/seller-facing price renders via inr() (client) or the
  server-side local twin (print pages) - INR, Indian digit
  grouping, no other currency format anywhere.
- The PO/invoice print sheets stay English-only server components
  (the slip precedent - statusText and labels are not i18n'd on
  print sheets).
- All interactive surfaces use the t2_ strings below in all six
  languages; no hardcoded user-facing strings in new components.

### 6.10 WhatsApp chat CTAs (T2G; carried into T2C/T2E surfaces)

- One shared component (src/components/wa-chat.tsx): an outline
  button "Chat on WhatsApp" (t2_wa_chat_*) opening
  https://wa.me/<Nursery.phone> with a localized prefilled first
  message (t2_wa_prefill_*): the nursery name on the nursery
  page, the product name on the product page, the quote ref on
  /quote/[token], the order code on /order/[token]. The buyer's
  UI language picks the prefill language (the t() convention).
- Mount points at the base: nursery page header, product page
  seller block, public quote page, order tracking page (the
  quote and order views already receive nurseryPhone - audit
  section 3; the product page gains it). Later mounts reuse the
  same component and keys: quotation cards in the requirement
  dashboard (T2C) and booking cards (T2E).
- No login, no API call, no schema; the phone is always present
  (Nursery.phone NOT NULL). ShareRow stays untouched: share (no
  number, generic text) and chat (the nursery's number, context
  prefill) remain separate affordances.

## 7. i18n - DICT_T2 (src/lib/i18n-t2.ts, new file, grown per mission)

Pattern: exactly the t1b convention - a plain TS module, no
imports, pure ASCII with \uXXXX escapes for every non-ASCII letter,
spread into the single DICT in src/lib/i18n.tsx with 6 spread
lines (one per language) after the DICT_T1B spreads. The T2G
mission script creates the file with the T2G keys and wires the
spreads (T2G runs before T2C - decision 2); T2C, T2D and T2E
append their keys to the same file (the spread lines are already
wired). Translations mirror the
vocabulary already in the dictionary (quotation, advance, balance,
transport, total, qty, delivery, nursery, order, plants); a
native-speaker review pass during implementation is cheap
insurance, as with the earlier mission dictionaries.

### 7.1 Reused keys (NO new entries for these)

From the base dictionary: qty, remove, notes_opt, retry, load_error,
browse, my_orders, pincode, needed_by, state_label, phone_hint,
no_results, clear, login.
From DICT_S3: s3_bulk_title, s3_bulk_intro, s3_items, s3_item_product,
s3_item_or, s3_add_item, s3_name, s3_phone, s3_city, s3_submit,
s3_sending, s3_success, s3_err, s3_success_wa.
From DICT_S4: s4_quote_title, s4_quote_ref, s4_quote_from,
s4_quote_item, s4_quote_qty, s4_quote_unit, s4_quote_total,
s4_quote_transport, s4_quote_valid_until, s4_quote_note,
s4_quote_accept, s4_quote_decline, s4_quote_expired, s4_quote_err.
From DICT_S6C: s6c_pay_title, s6c_pay_advance, s6c_pay_balance,
s6c_pay_due_delivery, s6c_pay_received_on, s6c_pay_upi_ref.
From DICT_T1B: t1b_nursery, t1b_price.

### 7.2 New keys (113) - full inventory

The values below are the exact \uXXXX escape forms the dictionary
file will carry (they decode to the native scripts at runtime).
T2A, T2B and T2F ship no new user-facing strings.

## 8. Mission breakdown and file touch map

One commit per mission ("T2X: <description>"), each built on the
previous mission's head in the RUN ORDER (decision 2: T2A on the
base 8cb5bf6, then T2F on T2A, T2G on T2F, T2B on T2G, T2C on
T2B, T2D on T2C, T2E on T2D). The sections below stay in letter
order. Each mission script: asserts a clean tree at its expected
base (tolerating the known local untracked files), applies its
files, runs its numbered self-checks, runs the REAL build gate
(npm run build - which also applies pending migrations locally),
makes exactly one commit, pushes, prints the rollback line, and
appends the worklog entry.

### T2A - pagination tie-breaker hotfix + demo reviews (F-fix)

| file | change |
|---|---|
| src/app/api/catalog/products/route.ts | orderBy [{createdAt desc},{id asc}] (the defect) |
| src/app/api/catalog/products/[id]/route.ts | reviews include tie-breaker |
| src/app/api/catalog/nursery/[slug]/route.ts | products include tie-breaker |
| src/app/api/admin/orders/route.ts, src/app/api/admin/users/route.ts | tie-breaker |
| src/app/api/customer/orders/route.ts, src/app/api/customer/orders/[id]/route.ts | tie-breaker (list + events asc) |
| src/app/api/seller/orders/route.ts | tie-breaker (list + events asc) |
| src/app/api/seller/overview/route.ts, src/app/api/seller/reviews/route.ts | tie-breaker |
| src/app/order/[token]/page.tsx | events asc tie-breaker |
| src/app/api/advisor/route.ts, src/app/api/seller/products/route.ts, src/app/api/seller/locations/route.ts | tie-breaker |
| scripts/t2a-demo-reviews-seed.mjs | new - idempotent demo reviews + ratingAvg recompute |

No schema change, no i18n, no new dependencies. Rule left in the
code: no findMany/include ordered by createdAt alone survives
(verified by the mission's grep check).

### T2B - procurement schema + core APIs (F201-F209, F212, F213 rails)

| file | change |
|---|---|
| prisma/schema.prisma | new models + columns (section 4) |
| prisma/migrations/20261208120000_t2_procurement_platform/migration.sql | new - the appendix DDL |
| src/lib/procurement.ts | new - item/term sanitizers, allocation math + validation, PO code + token helpers, comparison builder, deposit math, unit types, DISPUTE_WINDOW_DAYS |
| src/app/api/customer/rfq/route.ts | edit - variety/unitType, token response |
| src/app/api/rfq/[token]/route.ts | new - dashboard GET |
| src/app/api/rfq/[token]/allocate/route.ts, .../counter/route.ts, .../po/route.ts | new |
| src/app/api/rfq/repeat/route.ts | new |
| src/app/api/seller/quotes/route.ts | edit - revisions, availability, deliveryDays, deposit terms, acceptCounter |
| src/lib/notify.ts | edit - notifyBuyerQuote: quotation-received buyer ping (section 5.7, decision 17b) |
| src/app/api/seller/leads/route.ts | edit - additive response fields, stockMatches |
| src/app/api/seller/orders/route.ts | edit - dispatch action + response fields |
| src/app/api/seller/orders/[id]/photo/route.ts | new - blob upload |
| src/app/api/order/[token]/route.ts, src/app/api/order/[token]/photo/route.ts | edit + new - dispute action, token photo upload |
| src/app/api/seller/disputes/route.ts | new - GET + PATCH resolve |
| scripts/t2-seed.mjs | new - demo: one 3-line RFQ from a demo buyer, 3 quotations (one revised, one countered), an allocation, an issued PO pair, one dispute |
| scripts/t2-check.mjs | new - logic mirrors (allocation math, deposit math, sanitizers) + read-only DB invariants |

No UI in T2B (the check script drives the rails directly).

### T2C - buyer flows (F201/F203-F209/F211-F213 surfaces)

| file | change |
|---|---|
| src/components/bulk-rfq-form.tsx, src/app/bulk/page.tsx | edit - variety/unit, tracking link |
| src/app/rfq/[token]/page.tsx + rfq-view.tsx + layout.tsx | new - dashboard, comparison, allocation, counteroffer, issue PO; quotation cards mount the WhatsApp chat CTA (wa-chat.tsx, t2_wa_chat_quote) |
| src/app/order/[token]/order-view.tsx | edit - PO banner + acceptance checklist, deposit card, dispatch card, dispute form, repeat CTA |
| src/app/order/[token]/po/page.tsx, .../invoice/page.tsx | new - print sheets (one shared component) |
| src/app/quote/[token]/quote-view.tsx | edit - superseded-version banner linking to the requirement dashboard |
| src/app/shop/orders/page.tsx | edit - PO chip + dispute status |
| src/lib/i18n-t2.ts | new - T2C keys |
| src/lib/i18n.tsx | edit - import + 6 spread lines |

### T2D - seller flows (F202/F204/F205/F207/F210/F212 consoles)

| file | change |
|---|---|
| src/app/seller/leads/page.tsx | edit - multi-line display, builder upgrades (availability, delivery days, freight, deposit terms, tier hints, revisions, counteroffer responses) |
| src/app/seller/orders/page.tsx | edit - PO badge, dispatch details + photos, disputes link |
| src/app/seller/nav.tsx | edit - Disputes nav item |
| src/app/seller/disputes/page.tsx | new - queue + resolve |
| src/lib/notify.ts | edit - notifySellerDispute + buyerDisputeResolved (section 5.10, decision 17b) |
| src/lib/i18n-t2.ts | edit - append T2D keys |

### T2E - advance booking (F214)

| file | change |
|---|---|
| src/app/api/catalog/bookings/route.ts | new - public list |
| src/app/api/bookings/[id]/reserve/route.ts, src/app/api/bookings/[token]/route.ts | new - reserve, view, cancel, convert |
| src/app/api/seller/bookings/route.ts | new - list/create/close |
| src/app/bookings/page.tsx | new - buyer surface; booking cards mount the WhatsApp chat CTA (wa-chat.tsx) |
| src/app/seller/bookings/page.tsx, src/app/seller/nav.tsx | new + edit |
| src/lib/notify.ts | edit - notifySellerBooking |
| src/lib/i18n-t2.ts | edit - append T2E keys |
| scripts/t2-bookings-seed.mjs | new - two demo listings (Kaveri + Godavari, s6-seed style) |
| ROADMAP.md | edit - record T2 scope + the T2F/T2G additions, reconcile S7/S8/S9 (section 12) |

### T2F - Happy Farm nursery onboarding (owner ask, decision 16)

| file | change |
|---|---|
| scripts/t2f-happy-farm-seed.mjs | new - s6-seed style, idempotent, --remove: SELLER user + Happy Farm nursery from one HAPPY FARM PROFILE constant block (every decision-16 CONFIRM slot), starter catalog (~10 fruit sapling/graft rows: nameEn, priceMin/mrp, moq, stock, stockConfirmedAt, image from existing /photos assets, categoryId resolved from the live category tree), 3 demo reviews + ratingAvg recompute (the t2a math) |
| src/lib/demo-users.ts | edit - 9th account owner3@tomavine.dev (phone = the PROFILE phone, nurserySlug happy-farm, DEMO_LOGIN-gated; dropped when the owner swaps in a real phone) |

No schema, no API, no i18n. Running the seed IS the production
onboarding (shared Neon DB - section 11); swapping to real values
later = edit the PROFILE block, run --remove, re-run the seed.

### T2G - WhatsApp chat layer on storefront surfaces (owner ask, decision 17)

| file | change |
|---|---|
| src/components/wa-chat.tsx | new - the shared "Chat on WhatsApp" CTA: whatsappLink() prefill, four label/prefill pairs (t2_wa_*), ShareRow outline-button styling, SSR-safe, target _blank rel noopener |
| src/app/shop/nursery/[slug]/page.tsx (+ the nursery header block it renders) | edit - mount the CTA (nursery phone) |
| src/app/shop/product/[id]/page.tsx + src/components/product-detail.tsx | edit - nursery select gains phone; the seller block mounts the CTA |
| src/app/quote/[token]/page.tsx + quote-view.tsx | edit - mount the CTA (nurseryPhone already passed to the view) |
| src/app/order/[token]/page.tsx + order-view.tsx | edit - mount the CTA (nurseryPhone already passed to the view) |
| src/lib/i18n-t2.ts | new - T2G keys (THIS mission creates the file) |
| src/lib/i18n.tsx | edit - import + 6 spread lines after the DICT_T1B spreads |

No schema, no new API, no credentials. T2C mounts the CTA on
quotation cards and T2E on booking cards (their tables above).

## 9. Acceptance checklists (each line is a script check; the
mission script prints [t2X] PASS/FAIL and ends "Passed: N, failed:
0"; expected pass counts are part of each mission's delivery note
and restated here)

### T2A (expected: 14 checks)

- [ ] clean tree at base 8cb5bf6 before touching anything
      (allowlist-calibrated);
- [ ] grep shows ZERO remaining single-key createdAt orderings in
      src (the universal rule);
- [ ] products route orders by [{createdAt desc},{id asc}];
- [ ] all 15 touched route/page files carry the tie-breaker;
- [ ] no other file differs from the spec's touch map;
- [ ] demo-reviews seed script exists, is ASCII, LF-only;
- [ ] seed script is idempotent (run twice -> same counts, no
      duplicates);
- [ ] seed recompute matches the /api/customer/reviews ratingAvg
      math;
- [ ] build gate: npm run build passes;
- [ ] live-critical responses unchanged in shape (products route
      still returns products/total/page/size/pageCount);
- [ ] exactly one commit, correct message, pushed;
- [ ] rollback line printed (git revert <sha>);
- [ ] worklog entry appended and verified;
- [ ] t2a-report.txt + t2a-push.log + t2a-build.log written.

### T2B (expected: 29 checks)

- [ ] clean tree at the T2A head;
- [ ] schema.prisma parses (prisma generate) with every section-4
      model/column;
- [ ] migration SQL present, matches the schema (prisma migrate
      diff empty vs the migrated dev DB), additive-only (no DROP,
      no NOT NULL without default on existing tables);
- [ ] procurement.ts mirrors: item sanitizer accepts/rejects the
      boundary matrix; allocation validation (over, over-available,
      partial, empty); deposit math percent/fixed; PO code format;
- [ ] rfq POST: legacy body accepted (no variety/unitType) and
      returns a token; new fields round-trip into items JSON;
- [ ] dashboard GET: unknown token 404; seeded lead returns 3
      quotes with nursery cards, versions and counters;
- [ ] allocate: full replace; over-allocation per line 400/issue
      flag; over-available rejected; cleared on empty; 409 after
      PO;
- [ ] counter: one open per quote; resubmit supersedes; dead quote
      410/409;
- [ ] po: issues one Order per nursery; poCode unique, poGroupId =
      leadId; totals = goods + freight; deposit snapshot; quotes
      accepted/declined correctly; lead won; promisedDate = issue +
      deliveryDays; double-issue 409;
- [ ] repeat: token and session paths create the prefilled lead;
- [ ] seller quotes: revision creates version+1 and supersedes;
      acceptCounter applies terms and marks accepted; legacy POST
      byte-compatible (version 1, no new columns set);
- [ ] quotation ping: notifyBuyerQuote fires on quote send
      (seeded probe: message carries the nursery name and the
      dashboard/quote link; env-unset never fails the send);
- [ ] seller leads: stockMatches computed; buyer token absent from
      payload;
- [ ] dispatch action writes columns + event; photo route gated
      (401 without seller login) and 600KB-capped;
- [ ] dispute action: window + qty validation; resolve flips
      Payment -> REFUNDED only for online-paid; re-resolve 409;
- [ ] DB invariants (read-only): allocation sums within bounds;
      PO orders carry meta.po + poCode; superseded quotes never
      mutated;
- [ ] build gate passes; one commit; rollback line; worklog;
      t2b-report/push/build logs.

### T2C (expected: 25 checks)

- [ ] dashboard renders for the seeded lead in all 6 languages
      (string completeness: every t2_ key present in all six
      blocks of i18n-t2.ts);
- [ ] i18n-t2.ts pure ASCII, LF-only; i18n.tsx spreads wired
      after DICT_T1B in all six language blocks;
- [ ] comparison columns (nursery/product/freight/delivery/total)
      present with inr() formatting and t2_days_n;
- [ ] partial-availability and version chips render for the seeded
      revised quote;
- [ ] allocation matrix: over/under/done states; totals recompute
      client-side; single-nursery fill works;
- [ ] issue PO: confirm modal; success panel with PO links;
      read-only dashboard after;
- [ ] PO print sheet: A4 pattern, poCode, GSTIN, deposit terms,
      acceptance boxes; invoice variant shows payment records;
- [ ] order page: PO banner, deposit card, dispatch card with
      photos, dispute form (window enforced), repeat CTA;
- [ ] /shop/orders shows the PO chip + dispute status;
- [ ] quotation cards mount the WhatsApp chat CTA
      (t2_wa_chat_quote, decision 17a);
- [ ] /bulk form: variety + unit controls; success screen link
      opens the dashboard;
- [ ] build gate; only spec files touched; one commit; rollback
      line; worklog; t2c-report/push/build logs.

### T2D (expected: 23 checks)

- [ ] leads console: multi-line requirement display with variety/
      unit; stockMatches chip;
- [ ] builder: availability per line, delivery days, freight,
      deposit terms (percent/fixed + balance term), tier hint
      (t2_tier_hint with the live settings tiers);
- [ ] revision flow: revise -> v2 badge in buyer dashboard (probe
      the seeded data);
- [ ] counteroffer card: accept sends the revised quote and the
      buyer chip flips to t2_counter_accepted;
- [ ] orders console: PO badge; dispatch form (vehicle/date/
      photos); photos persist and render on the buyer order page;
- [ ] disputes page: queue, resolve (refund flips Payment status
      on the seeded online-paid order), notes recorded;
- [ ] dispute pings fire on file + resolve (notifySellerDispute /
      buyerDisputeResolved, seeded probe);
- [ ] all T2D keys in all six languages; ASCII/LF checks;
- [ ] build gate; only spec files touched; one commit; rollback
      line; worklog; t2d-report/push/build logs.

### T2E (expected: 21 checks)

- [ ] /bookings lists the seeded listings (readiness asc, id asc
      tie-break), remainingQty correct after the seeded
      reservation;
- [ ] reserve: qty bounds server-enforced; depositAmount = round
      (qty x price x pct/100); token link works; overbook
      rejected;
- [ ] cancel while reserved works; convert after readiness creates
      the prefilled lead and marks converted; re-convert 409;
- [ ] seller console: create/close listings; deposit-received note
      recorded; notifySellerBooking fires (seeded);
- [ ] all T2E keys in all six languages; ASCII/LF checks;
- [ ] booking cards mount the WhatsApp chat CTA;
- [ ] ROADMAP.md updated (T2 recorded, S7/S8/S9 reconciled);
- [ ] build gate; only spec files touched; one commit; rollback
      line; worklog; t2e-report/push/build logs.

### T2F (expected: 14 checks)

- [ ] clean tree at the T2A head (run order: T2F second);
- [ ] seed script exists, ASCII, LF-only; the PROFILE block
      carries every decision-16 slot (name "Happy Farm", slug
      happy-farm, demo defaults present and marked CONFIRM);
- [ ] idempotent: run twice -> identical row counts (1 nursery,
      N products, 3 reviews);
- [ ] --remove deletes ONLY the scoped rows (slug/phone-scoped;
      Kaveri/Godavari/real rows counted before and after -
      unchanged);
- [ ] nursery row: status VERIFIED, phone/gstin/city/pincode
      non-empty;
- [ ] products: every row has moq >= 1, stock > 0,
      stockConfirmedAt set, an image file that exists under
      public/photos, categoryId resolved non-null;
- [ ] catalog API: /api/catalog/products?nursery=happy-farm
      returns the rows (VERIFIED + retailOk filter satisfied);
- [ ] ratingAvg recompute matches the /api/customer/reviews
      math;
- [ ] demo-users.ts: 9th entry present, nurserySlug happy-farm,
      phone == PROFILE phone;
- [ ] build gate: npm run build passes;
- [ ] exactly one commit "T2F: Happy Farm nursery onboarding
      (seed)", pushed;
- [ ] rollback line printed (git revert <sha>);
- [ ] worklog entry appended and verified;
- [ ] t2f-report.txt + t2f-push.log + t2f-build.log written.

### T2G (expected: 13 checks)

- [ ] clean tree at the T2F head (run order: T2G third);
- [ ] wa-chat.tsx: href is https://wa.me/<phone>?text=<encoded
      localized prefill> for all four contexts; zero hardcoded
      phone numbers in the component (grep);
- [ ] CTA renders on the nursery page, product page,
      /quote/[token] and /order/[token] (probe the seeded demo
      quote + order pages);
- [ ] the product page's nursery select now includes phone;
- [ ] all 8 t2_wa_* keys resolve in all six languages (string
      completeness probe);
- [ ] i18n-t2.ts created: pure ASCII, LF-only, 8 keys x 6
      languages; i18n.tsx spreads wired after DICT_T1B in all
      six blocks;
- [ ] no schema change and no new API route in the diff (grep);
- [ ] share-row.tsx untouched (share stays share; chat is new);
- [ ] build gate: npm run build passes;
- [ ] exactly one commit "T2G: WhatsApp chat layer on storefront
      surfaces", pushed;
- [ ] rollback line printed (git revert <sha>);
- [ ] worklog entry appended and verified;
- [ ] t2g-report.txt + t2g-push.log + t2g-build.log written.

## 10. Non-goals (explicit)

- No new payment provider, no gateway refund API calls, no
  installment plans beyond the existing advance + balance legs.
- No online payment for booking deposits (off-platform UPI,
  recorded on-platform) - the S2 preorder precedent.
- No GST computation on PO/invoice lines (quote lines are free
  text; S7's GST invoice work owns product-linked tax documents;
  the PO sheet prints the stored tax value and GSTIN).
- No RFQ editing after submission (cancel + repeat instead); no
  PO amendments after issue (cancel + re-issue via the existing
  order cancel path + a fresh requirement).
- No admin dispute console (seller resolution only; admin keeps
  read access via existing order surfaces).
- No automatic nursery ranking/scores (stockMatches is a hint,
  not a ranking); no sort controls on the comparison (fixed:
  total asc, then deliveryDays).
- No WhatsApp alerts for counteroffers (the buyer watches the
  requirement dashboard; counteroffer answers are console
  events). Quotation-received (T2B), dispute (T2D) and booking
  (T2E) pings ship with their rails (decision 17).
- No seller-initiated chat CTAs in the consoles (sellers already
  hold the buyer phone on every lead and order); the T2G CTAs are
  buyer-side.
- No per-nursery WhatsApp number column (Nursery.phone is the
  chat number), no WhatsApp Business template messages, no
  marketing blasts, no Cloud API credentials in code (waText
  stays env-gated: WA_TOKEN / WA_PHONE_NUMBER_ID /
  WA_VERIFY_TOKEN).
- No changes to the /quote/[token] quick-accept path.
- No homepage changes (the advance-booking entry point is /bulk +
  the seller console + nav links).

## 11. Rollout and rollback

- Each mission: one commit on main; Vercel auto-deploys 2-5 min
  after the push; the deploy runs prisma migrate deploy before
  next build (the T2B migration is additive-only, so the window
  between schema and code is safe in both directions).
- Rollback = git revert of the mission commit (push the revert),
  printed by every mission script. Reverting T2B leaves the new
  tables/columns in place - inert, harmless, and REQUIRED to stay
  for data safety (never generate a down-migration that drops
  data).
- Demo reviews on production (owner's call, decision 12): after
  T2A deploys, run from C:\tomavine with the production
  DATABASE_URL:  node scripts/t2a-demo-reviews-seed.mjs
  Effect: the two demo nurseries gain review history, the T1C
  gate finds leaders, the featured strip demonstrates them
  (backfill still fills any gap). Idempotent: re-running changes
  nothing.
- Happy Farm goes live when T2F runs: local dev and production
  share the same Neon database (the s6-seed note), so the
  mission's seed write is the production onboarding. The PROFILE
  block's demo defaults ship unless the owner confirms real
  values first (decision 16); swapping later = edit the block,
  run --remove, re-run the seed.
- This document needs no rollback beyond reverting its own
  docs-only commit.

## 12. Roadmap reconciliation (ROADMAP.md v4, updated by T2E)

ROADMAP v4 does NOT carry an F201-F214 list - T2 is a new track
that pulls parts of the v4 sequence forward and leaves the rest:

- S7 (money loop): T2 delivers the buyer-facing invoice print and
  the payment-record surfaces, but NOT the settlement ledger,
  commission math, admin settlements console or seller statements.
  S7 keeps those and drops its "buyer-facing GST invoice print
  view" line as delivered-by-T2 (product-linked tax docs stay S7).
- S8 (delivery economics): T2 delivers dispatch management
  (vehicle, date, photos) and the seller's committed delivery
  days, but NOT weight/volume classes, fee tiers by class, pickup
  emphasis or slot scheduling. S8 keeps those.
- S9 (farmer data + retention): T2 delivers repeat procurement
  (one-tap reorder for the procurement rails). S9 keeps spec
  sheets, the crop journal UI, WhatsApp care reminders and its
  own retail reorder work.
- T2F (onboarding): the PROFILE-block seed is the repeatable
  template for onboarding the next real nursery; nothing about
  it blocks or replaces the admin-console/sell-application
  path.
- T2G (WhatsApp): buyer-side chat CTAs plus the quotation and
  dispute pings extend the S6 alert base; S9 keeps its WhatsApp
  care/crop reminder streams.
- Deliberately untouched: B2C return, subscriptions (S11),
  credit terms (Year 2-3 - advance/balance terms are payment
  scheduling, not credit), logistics aggregators.
- The T2E commit updates ROADMAP.md to record this split and the
  T2F/T2G additions (docs change riding the mission, no separate
  commit).

## Appendix A - migration SQL (T2B, verbatim contract)

    -- T2 procurement platform: additive only.
    -- BulkLead: public requirement-dashboard token.
    ALTER TABLE "BulkLead" ADD COLUMN "token" TEXT;
    CREATE UNIQUE INDEX "BulkLead_token_key" ON "BulkLead"("token");

    -- Quote: negotiation + per-quotation commitments.
    ALTER TABLE "Quote" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE "Quote" ADD COLUMN "supersededById" TEXT;
    ALTER TABLE "Quote" ADD COLUMN "deliveryDays" INTEGER;
    ALTER TABLE "Quote" ADD COLUMN "depositKind" TEXT;
    ALTER TABLE "Quote" ADD COLUMN "depositValue" INTEGER;
    ALTER TABLE "Quote" ADD COLUMN "balanceTerm" TEXT;
    CREATE INDEX "Quote_supersededById_idx" ON "Quote"("supersededById");

    -- Order: purchase-order identity + dispatch management.
    ALTER TABLE "Order" ADD COLUMN "poCode" TEXT;
    ALTER TABLE "Order" ADD COLUMN "poGroupId" TEXT;
    ALTER TABLE "Order" ADD COLUMN "quoteId" TEXT;
    ALTER TABLE "Order" ADD COLUMN "leadId" TEXT;
    ALTER TABLE "Order" ADD COLUMN "dispatchedAt" TIMESTAMP(3);
    ALTER TABLE "Order" ADD COLUMN "vehicleNo" TEXT;
    ALTER TABLE "Order" ADD COLUMN "dispatchPhotos" JSONB;
    CREATE UNIQUE INDEX "Order_poCode_key" ON "Order"("poCode");
    CREATE INDEX "Order_poGroupId_idx" ON "Order"("poGroupId");

    -- Buyer counteroffers against a quotation.
    CREATE TABLE "QuoteCounteroffer" (
        "id" TEXT NOT NULL,
        "quoteId" TEXT NOT NULL,
        "leadId" TEXT NOT NULL,
        "terms" JSONB NOT NULL,
        "note" TEXT,
        "status" TEXT NOT NULL DEFAULT 'open',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "respondedAt" TIMESTAMP(3),
        CONSTRAINT "QuoteCounteroffer_pkey" PRIMARY KEY ("id")
    );
    CREATE INDEX "QuoteCounteroffer_quoteId_idx" ON "QuoteCounteroffer"("quoteId");
    CREATE INDEX "QuoteCounteroffer_leadId_idx" ON "QuoteCounteroffer"("leadId");

    -- The buyer's split allocation (replaceable until PO issue).
    CREATE TABLE "QuoteAllocation" (
        "id" TEXT NOT NULL,
        "leadId" TEXT NOT NULL,
        "quoteId" TEXT NOT NULL,
        "lineIndex" INTEGER NOT NULL,
        "qty" INTEGER NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "QuoteAllocation_pkey" PRIMARY KEY ("id")
    );
    CREATE INDEX "QuoteAllocation_leadId_idx" ON "QuoteAllocation"("leadId");
    CREATE UNIQUE INDEX "QuoteAllocation_quoteId_lineIndex_key"
        ON "QuoteAllocation"("quoteId", "lineIndex");

    -- Disputes on delivered orders.
    CREATE TABLE "OrderDispute" (
        "id" TEXT NOT NULL,
        "orderId" TEXT NOT NULL,
        "lineKey" TEXT,
        "kind" TEXT NOT NULL,
        "qty" INTEGER NOT NULL,
        "note" TEXT,
        "photos" JSONB,
        "status" TEXT NOT NULL DEFAULT 'open',
        "resolution" TEXT,
        "resolutionNote" TEXT,
        "resolvedAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "OrderDispute_pkey" PRIMARY KEY ("id")
    );
    CREATE INDEX "OrderDispute_orderId_idx" ON "OrderDispute"("orderId");

    -- F214: advance booking of future stock.
    CREATE TABLE "FutureStock" (
        "id" TEXT NOT NULL,
        "nurseryId" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "productId" TEXT,
        "qtyExpected" INTEGER NOT NULL,
        "unit" TEXT NOT NULL DEFAULT 'plant',
        "readinessDate" TIMESTAMP(3) NOT NULL,
        "pricePerUnit" INTEGER NOT NULL,
        "depositPercent" INTEGER NOT NULL,
        "cancellationNote" TEXT NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'open',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "FutureStock_pkey" PRIMARY KEY ("id")
    );
    CREATE INDEX "FutureStock_nurseryId_idx" ON "FutureStock"("nurseryId");
    CREATE INDEX "FutureStock_status_readinessDate_idx"
        ON "FutureStock"("status", "readinessDate");

    CREATE TABLE "FutureStockBooking" (
        "id" TEXT NOT NULL,
        "listingId" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "phone" TEXT NOT NULL,
        "qty" INTEGER NOT NULL,
        "depositAmount" INTEGER NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'reserved',
        "token" TEXT,
        "convertedLeadId" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "cancelledAt" TIMESTAMP(3),
        CONSTRAINT "FutureStockBooking_pkey" PRIMARY KEY ("id")
    );
    CREATE INDEX "FutureStockBooking_listingId_idx"
        ON "FutureStockBooking"("listingId");
    CREATE UNIQUE INDEX "FutureStockBooking_token_key"
        ON "FutureStockBooking"("token");

    -- Prisma schema additions mirror these exactly; the T2B
    -- mission's check runs `prisma migrate diff` against the
    -- migrated dev DB to prove schema and migration agree.
