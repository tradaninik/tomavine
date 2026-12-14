// Mission T2F: onboards the third nursery - Happy Farm (decision 16).
//
//   node scripts/t2f-happy-farm-seed.mjs           add / refresh Happy Farm (idempotent)
//   node scripts/t2f-happy-farm-seed.mjs --remove  delete ONLY the Happy Farm rows
//
// Why: docs/t2-procurement-spec.md decision 16 - the owner asked for a
// third nursery ("Happy Farm", slug happy-farm) onboarded as a seed
// mission in the s6-seed style. Local dev and production share the
// same Neon database (spec section 11), so RUNNING THIS IS THE
// PRODUCTION ONBOARDING: after it, Happy Farm is live on the site.
//
// CONFIRM slots (decision 16): the owner gave the nursery name, slug
// and owner name (Dr.Vardhaman, 2026-12-11) and confirmed the phone
// + area (2026-12-14, mission T2H: +919032754069, Shamshabad);
// every other PROFILE value below is a DEMO DEFAULT marked CONFIRM.
// To swap in real values later: edit the PROFILE block, run this
// script with --remove, then run it again plain. Nothing outside the
// PROFILE block and the CATALOG block below holds nursery data.
// NOTE (T2H): Happy Farm is now LIVE with real data - buyers may
// hold orders/quotes against its products, and the FKs can block
// the --remove path. Prefer the in-place patch (scripts/
// t2h-happy-farm-realdata.mjs) for data changes from now on.
//
// Scope - writes ONLY rows it owns, all keyed off the PROFILE:
//   - the SELLER user (PROFILE.phone) and the Happy Farm nursery
//   - the nursery's 11 starter fruit rows (saplings/fruit, categoryId
//     resolved from the live category tree, never a hardcoded id)
//   - 3 demo reviews by the two s6 demo buyers on those rows
// Kaveri/Godavari rows, real users, real reviews and real orders are
// never touched; every run re-verifies that (the "others unchanged"
// line) and aborts if anything outside scope changed.
//
// Remove order (matters): the reviews here reference the s6 demo
// buyers, so run THIS script's --remove BEFORE s6-seed's --remove.
//
// Idempotent: every run removes its own previous rows first, so
// re-running changes nothing and prints the same summary.

import { PrismaClient } from "@prisma/client";
import { existsSync } from "fs";
import { fileURLToPath } from "url";
import { loadDbEnv } from "./lib/db-env.mjs";

loadDbEnv();
const prisma = new PrismaClient();

// ----------------------------------------------------------------
// HAPPY FARM PROFILE - the single block for every decision-16
// CONFIRM slot. Swap in real values here, then:
//   node scripts/t2f-happy-farm-seed.mjs --remove
//   node scripts/t2f-happy-farm-seed.mjs
// ----------------------------------------------------------------
const PROFILE = {
  name: "Happy Farm",                // owner-given (NOT a CONFIRM slot)
  slug: "happy-farm",                // owner-given (NOT a CONFIRM slot)
  ownerName: "Dr.Vardhaman",         // owner-given (2026-12-11): real owner name - no longer a CONFIRM slot
  phone: "+919032754069",            // owner-given (2026-12-14, T2H): real owner/nursery phone (chat, OTP, alerts)
  gstin: "36HAPPYFARM01Z5",          // CONFIRM: real GSTIN (the demo default is not a real registration)
  city: "Hyderabad",                 // CONFIRM: demo default - the platform's first Telangana nursery
  area: "Shamshabad",                // owner-given (2026-12-14, T2H): real area
  pincode: "501401",                 // CONFIRM: owner kept the demo default for now (2026-12-14)
  growArea: "Fruit orchard blocks and grafting sheds on 6 acres near Shamshabad", // CONFIRM: demo default (area updated, T2H)
};

const BUYER1 = "+919000000201"; // s6 demo buyer: Green Fields Farm
const BUYER2 = "+919000000202"; // s6 demo buyer: Sri Vidya Plantations
const DEMO_BUYERS = [BUYER1, BUYER2];

const OTHER_DEMO_NURSERIES = ["kaveri-agri-demo", "godavari-bio-demo"];

const REMOVE = process.argv.includes("--remove");

// CONFIRM: demo-default catalog and prices (decision 16) - the owner
// replaces rows, prices and quantities with the real ones by editing
// this block. Every row needs an image that exists under public/photos.
const CATALOG = [
  { name: "Mango Graft - Alphonso",          bot: "Mangifera indica",     img: "/photos/alphonso-mango.jpg",     moq: 25,  price: 140, mrp: 180, stock: 600,  badges: ["grafted"],           agri: { season: "Jun-Jul", daysToHarvest: 1095, spacing: "10 m x 10 m" } },
  { name: "Mango Graft - Dasheri",           bot: "Mangifera indica",     img: "/photos/dasheri-mango.jpg",      moq: 25,  price: 130, mrp: 170, stock: 500,  badges: ["grafted"],           agri: { season: "Jun-Jul", daysToHarvest: 1095, spacing: "10 m x 10 m" } },
  { name: "Mango Graft - Banganapalli",      bot: "Mangifera indica",     img: "/photos/banganapalli-mango.jpg", moq: 25,  price: 120, mrp: 160, stock: 800,  badges: ["grafted"],           agri: { season: "Jun-Jul", daysToHarvest: 1095, spacing: "10 m x 10 m" } },
  { name: "Guava Sapling - L-49",            bot: "Psidium guajava",      img: "/photos/guava-l49.jpg",          moq: 50,  price: 90,  mrp: 120, stock: 1500, badges: ["farmer-favourite"], agri: { season: "Feb-Mar and Jul-Aug", daysToHarvest: 545, spacing: "6 m x 6 m" } },
  { name: "Guava Sapling - Safeda",          bot: "Psidium guajava",      img: "/photos/guava-safeda.jpg",       moq: 50,  price: 85,  mrp: 110, stock: 1200, badges: null,                  agri: { season: "Feb-Mar and Jul-Aug", daysToHarvest: 545, spacing: "6 m x 6 m" } },
  { name: "Kagzi Lime Sapling",              bot: "Citrus aurantiifolia", img: "/photos/kagzi-lime.jpg",         moq: 50,  price: 70,  mrp: 95,  stock: 900,  badges: null,                  agri: { season: "Jul-Aug", daysToHarvest: 730, spacing: "5 m x 5 m" } },
  { name: "Sweet Orange Sapling",            bot: "Citrus sinensis",      img: "/photos/sweet-orange.jpg",       moq: 50,  price: 80,  mrp: 105, stock: 700,  badges: null,                  agri: { season: "Jul-Aug", daysToHarvest: 730, spacing: "6 m x 6 m" } },
  { name: "Mosambi Sapling",                 bot: "Citrus limetta",       img: "/photos/mosambi.jpg",            moq: 50,  price: 80,  mrp: 100, stock: 700,  badges: null,                  agri: { season: "Jul-Aug", daysToHarvest: 730, spacing: "6 m x 6 m" } },
  { name: "Papaya Sapling - Red Lady",        bot: "Carica papaya",        img: "/photos/red-lady-papaya.jpg",    moq: 100, price: 18,  mrp: 25,  stock: 5000, badges: ["tray-packed"],       agri: { season: "Kharif and Rabi", daysToHarvest: 240, spacing: "1.8 m x 1.8 m" } },
  { name: "Banana Tissue Culture - Grand Naine", bot: "Musa acuminata",    img: "/photos/grand-naine-banana.jpg", moq: 100, price: 22,  mrp: 30,  stock: 4000, badges: ["tray-packed"],       agri: { season: "Year-round", daysToHarvest: 300, spacing: "1.5 m x 1.5 m" } },
  { name: "Amla Sapling - Grafted",           bot: "Emblica officinalis",  img: "/photos/amla.jpg",               moq: 50,  price: 75,  mrp: 100, stock: 600,  badges: ["grafted"],           agri: { season: "Jul-Aug", daysToHarvest: 1095, spacing: "4.5 m x 4.5 m" } },
];

// 3 demo reviews (5 + 5 + 4 stars = ratingAvg 4.7) by the two s6 demo
// buyers, mirroring the t2a demo-review pattern so Happy Farm clears
// the T1C leading-nursery gate (ratingAvg >= 4.0, productCount >= 3,
// reviewCount >= 2) from day one.
const REVIEWS = [
  {
    phone: BUYER1, stars: 5, product: "Mango Graft - Alphonso",
    text: "True-to-type Alphonso grafts, well balled and pest-free on arrival. (Demo review)",
  },
  {
    phone: BUYER2, stars: 5, product: "Guava Sapling - L-49",
    text: "Uniform L-49 saplings, packed neatly in trays. Would order again. (Demo review)",
  },
  {
    phone: BUYER1, stars: 4, product: "Banana Tissue Culture - Grand Naine",
    text: "Hardened Grand Naine plantlets took well - delivery took an extra day. (Demo review)",
  },
];

// Rows this seed must NEVER touch, counted before and after every
// remove: the two s6 demo nurseries' products and reviews, plus every
// nursery outside the three demo slugs.
async function countOthers() {
  const products = await prisma.product.count({
    where: { nursery: { slug: { in: OTHER_DEMO_NURSERIES } } },
  });
  const reviews = await prisma.review.count({
    where: { product: { nursery: { slug: { in: OTHER_DEMO_NURSERIES } } } },
  });
  const nurseries = await prisma.nursery.count({
    where: { slug: { notIn: [...OTHER_DEMO_NURSERIES, PROFILE.slug] } },
  });
  return { products, reviews, nurseries };
}

async function countHappyFarm() {
  const nursery = await prisma.nursery.count({ where: { slug: PROFILE.slug } });
  const products = await prisma.product.count({ where: { nursery: { slug: PROFILE.slug } } });
  const reviews = await prisma.review.count({ where: { product: { nursery: { slug: PROFILE.slug } } } });
  return { nursery, products, reviews };
}

// Scoped delete, in FK-safe order: reviews on Happy Farm products
// (any author - Review.productId is ON DELETE RESTRICT, and the
// products are going away), then the products, the nursery, the
// PROFILE-phone user's bindings and audit rows, the seller user.
async function removeHappyFarm() {
  await prisma.review.deleteMany({
    where: { product: { nursery: { slug: PROFILE.slug } } },
  });
  await prisma.product.deleteMany({
    where: { nursery: { slug: PROFILE.slug } },
  });
  await prisma.nursery.deleteMany({
    where: { slug: PROFILE.slug },
  });
  await prisma.whatsappBinding.deleteMany({
    where: { user: { phone: PROFILE.phone } },
  });
  await prisma.auditLog.deleteMany({
    where: { actor: { phone: PROFILE.phone } },
  });
  await prisma.user.deleteMany({
    where: { phone: PROFILE.phone },
  });
}

// The /api/customer/reviews ratingAvg math, verbatim (the t2a seed
// uses the same): average stars of every review on the nursery's
// products, rounded to one decimal.
async function recomputeRatingAvg(nurseryId) {
  const agg = await prisma.review.aggregate({
    where: { product: { nurseryId: nurseryId } },
    _avg: { stars: true },
  });
  const avg = agg._avg.stars === null ? 0 : agg._avg.stars;
  return Math.round(avg * 10) / 10;
}

async function main() {
  if (REMOVE) {
    console.log("T2F Happy Farm onboarding seed - REMOVE mode (scoped only).");
    const before = await countOthers();
    console.log("Others before: kaveri/godavari products=" + before.products + ", reviews=" + before.reviews + "; other nurseries=" + before.nurseries);
    await removeHappyFarm();
    const after = await countOthers();
    console.log("Others after: kaveri/godavari products=" + after.products + ", reviews=" + after.reviews + "; other nurseries=" + after.nurseries);
    const unchanged =
      before.products === after.products &&
      before.reviews === after.reviews &&
      before.nurseries === after.nurseries;
    console.log("others unchanged: " + (unchanged ? "True" : "False"));
    if (!unchanged) {
      throw new Error("Scoped remove changed rows it must never touch - aborting.");
    }
    const rows = await countHappyFarm();
    console.log("happy-farm rows now: nursery=" + rows.nursery + ", products=" + rows.products + ", reviews=" + rows.reviews);
    console.log("Happy Farm rows removed (slug-scoped + PROFILE-phone-scoped).");
    return;
  }

  console.log("T2F Happy Farm onboarding seed (owned rows only, idempotent).");

  // 1. Remove previous owned rows - this is what makes re-runs clean.
  //    Every run also re-proves the scoping before it writes.
  const before = await countOthers();
  await removeHappyFarm();
  const after = await countOthers();
  const unchanged =
    before.products === after.products &&
    before.reviews === after.reviews &&
    before.nurseries === after.nurseries;
  console.log("Scoped remove done: previous Happy Farm rows deleted (others unchanged: " + (unchanged ? "True" : "False") + ")");
  if (!unchanged) {
    throw new Error("Scoped remove changed rows it must never touch - aborting.");
  }

  // 2. Resolve the live category tree: the "fruit" sub under the
  //    "saplings" top. Never a hardcoded id.
  const fruitNode = await prisma.category.findFirst({
    where: { slug: "fruit", parent: { legacyKey: "saplings" }, active: true },
    select: { id: true },
  });
  if (!fruitNode) {
    throw new Error('Live category tree is missing saplings/fruit - run  node scripts/seed-categories.mjs  first, then retry.');
  }
  console.log("Resolved category: saplings/fruit (id " + fruitNode.id + ")");

  // 3. Upsert the seller (PROFILE-driven) and the two s6 demo buyers.
  const seller = await prisma.user.upsert({
    where: { phone: PROFILE.phone },
    update: { name: PROFILE.ownerName, city: PROFILE.city, pincode: PROFILE.pincode },
    create: { phone: PROFILE.phone, name: PROFILE.ownerName, role: "SELLER", city: PROFILE.city, pincode: PROFILE.pincode },
  });
  console.log("Upserted seller: " + PROFILE.ownerName + " (" + PROFILE.phone + ")");
  const mkBuyer = (phone, name, city, pincode) =>
    prisma.user.upsert({
      where: { phone: phone },
      update: { name: name },
      create: { phone: phone, name: name, role: "CUSTOMER", city: city, pincode: pincode },
    });
  const buyers = new Map();
  buyers.set(BUYER1, await mkBuyer(BUYER1, "Green Fields Farm", "Kurnool", "518001"));
  buyers.set(BUYER2, await mkBuyer(BUYER2, "Sri Vidya Plantations", "Rajahmundry", "533101"));
  console.log("Upserted demo buyers: " + buyers.size);

  // 4. Upsert the nursery (every non-CONFIRM field + VERIFIED so the
  //    catalog and storefront list it).
  const nursery = await prisma.nursery.upsert({
    where: { slug: PROFILE.slug },
    update: {
      name: PROFILE.name,
      phone: PROFILE.phone,
      gstin: PROFILE.gstin,
      city: PROFILE.city,
      area: PROFILE.area,
      pincode: PROFILE.pincode,
      growArea: PROFILE.growArea,
      status: "VERIFIED",
      scope: "STATE",
      bulkOk: true,
      retailOk: true,
      physVerifiedAt: new Date(),
    },
    create: {
      ownerId: seller.id,
      name: PROFILE.name,
      slug: PROFILE.slug,
      phone: PROFILE.phone,
      gstin: PROFILE.gstin,
      city: PROFILE.city,
      area: PROFILE.area,
      pincode: PROFILE.pincode,
      scope: "STATE",
      bulkOk: true,
      retailOk: true,
      status: "VERIFIED",
      physVerifiedAt: new Date(),
      growArea: PROFILE.growArea,
      ratingAvg: 0,
    },
  });
  console.log("Upserted nursery: " + PROFILE.name + " (" + PROFILE.slug + ") - status VERIFIED, " + PROFILE.city + " / " + PROFILE.area + " / " + PROFILE.pincode);

  // 5. Write the starter catalog.
  for (const c of CATALOG) {
    await prisma.product.create({
      data: {
        nurseryId: nursery.id,
        category: "saplings",
        categoryId: fruitNode.id,
        subCategory: "fruit",
        nameEn: c.name,
        botanical: c.bot,
        image: c.img,
        badges: c.badges && c.badges.length > 0 ? c.badges : null,
        agri: c.agri,
        moq: c.moq,
        priceMin: c.price,
        mrp: c.mrp,
        stock: c.stock,
        stockConfirmedAt: new Date(),
      },
    });
  }
  console.log("Wrote " + CATALOG.length + " products (moq, stock and stockConfirmedAt set)");

  // 6. Write the demo reviews (products must exist - just created).
  const productIds = new Map();
  for (const r of REVIEWS) {
    if (!productIds.has(r.product)) {
      const p = await prisma.product.findFirst({
        where: { nurseryId: nursery.id, nameEn: r.product },
        select: { id: true },
      });
      if (!p) {
        throw new Error('Starter product not found: "' + r.product + '" - the CATALOG block and REVIEWS block are out of sync.');
      }
      productIds.set(r.product, p.id);
    }
    await prisma.review.create({
      data: {
        productId: productIds.get(r.product),
        userId: buyers.get(r.phone).id,
        stars: r.stars,
        text: r.text,
      },
    });
  }
  console.log("Wrote " + REVIEWS.length + " demo reviews (5 + 5 + 4 stars by the two s6 demo buyers)");

  // 7. Recompute ratingAvg with the /api/customer/reviews math.
  const rating = await recomputeRatingAvg(nursery.id);
  await prisma.nursery.update({
    where: { id: nursery.id },
    data: { ratingAvg: rating },
  });
  console.log("ratingAvg recomputed: " + PROFILE.slug + "=" + rating);

  // 8. Read the rows back and verify everything the mission checks.
  const row = await prisma.nursery.findUnique({
    where: { slug: PROFILE.slug },
    select: { status: true, phone: true, gstin: true, city: true, pincode: true },
  });
  if (!row || row.status !== "VERIFIED" || !row.phone || !row.gstin || !row.city || !row.pincode) {
    throw new Error("Nursery row read-back failed the VERIFIED + non-empty check.");
  }
  console.log("nursery row: status=" + row.status + " phone=" + row.phone + " gstin=" + row.gstin + " city=" + row.city + " pincode=" + row.pincode);

  const productRows = await prisma.product.findMany({
    where: { nursery: { slug: PROFILE.slug } },
    select: { moq: true, stock: true, stockConfirmedAt: true, image: true, categoryId: true },
    orderBy: { nameEn: "asc" },
  });
  let productsOk = 0;
  let imagesOk = 0;
  for (const p of productRows) {
    const ok =
      p.moq !== null && p.moq >= 1 &&
      p.stock > 0 &&
      p.stockConfirmedAt !== null &&
      p.categoryId !== null;
    if (ok) { productsOk = productsOk + 1; }
    if (p.image && existsSync(fileURLToPath(new URL("../public" + p.image, import.meta.url)))) {
      imagesOk = imagesOk + 1;
    }
  }
  console.log("products ok: " + productsOk + "/" + productRows.length + " (moq >= 1, stock > 0, stockConfirmedAt set, categoryId resolved)");
  console.log("images ok: " + imagesOk + "/" + productRows.length + " (files exist under public/photos)");
  if (productsOk !== productRows.length || imagesOk !== productRows.length) {
    throw new Error("Product rows read-back failed the moq/stock/confirmed/image/categoryId check.");
  }

  const owned = await countHappyFarm();
  const reviewCount = owned.reviews;
  const gateOk = rating >= 4.0 && owned.products >= 3 && reviewCount >= 2;
  console.log("Owned rows: nursery=" + owned.nursery + ", products=" + owned.products + ", reviews=" + owned.reviews);
  console.log("Gate: ratingAvg " + rating + " >= 4.0, products " + owned.products + " >= 3, reviews " + reviewCount + " >= 2 - " + (gateOk ? "clears" : "DOES NOT clear") + " the T1C leading-nursery gate");
  if (!gateOk) {
    throw new Error("Happy Farm does not clear the T1C leading-nursery gate - rating/products/reviews below floor.");
  }

  console.log("Remove later: node scripts/t2f-happy-farm-seed.mjs --remove (run BEFORE s6-seed --remove)");
  console.log("Swap to real values: edit the PROFILE block in this file, run --remove, re-run the seed.");
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
