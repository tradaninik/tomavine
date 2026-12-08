// Mission T2A: demo reviews for the two s6 demo nurseries.
//
//   node scripts/t2a-demo-reviews-seed.mjs           add demo reviews (idempotent)
//   node scripts/t2a-demo-reviews-seed.mjs --remove  delete ONLY the demo reviews
//
// Why: the T1C homepage "leading nurseries" gate needs ratingAvg >= 4.0
// and reviewCount >= 2, and production has almost no reviews yet - so
// the featured strip always backfills. This seed gives the two demo
// nurseries a small honest-looking review history so the gate (and the
// product pages) demonstrate real behavior. Whether to run it against
// production is the owner's call (spec section 11).
//
// Scope: writes ONLY rows it owns - Review rows by the two s6 demo
// buyer phones (+919000000201/202) on the two s6 demo nurseries'
// products (kaveri-agri-demo, godavari-bio-demo). It also upserts the
// two demo buyer User rows (the s6-seed mkUser shape) and recomputes
// each nursery's ratingAvg with the EXACT math /api/customer/reviews
// uses (aggregate over product.nurseryId, round(avg*10)/10), so the
// storefront rating can never drift from the reviews. Nothing else is
// touched: no orders, no products, no nurseries, no real reviews.
//
// Requires the s6 demo rows (nurseries + products) to exist. If they
// are missing, run:  node scripts/s6-seed.mjs  first.
//
// Remove order (matters): Review.userId is ON DELETE RESTRICT, so run
// THIS script's --remove BEFORE s6-seed's --remove, or s6-seed cannot
// delete the demo buyer users.
//
// Idempotent: every run deletes its own previous reviews first, so
// re-running changes nothing and prints the same summary.

import { PrismaClient } from "@prisma/client";
import { loadDbEnv } from "./lib/db-env.mjs";

loadDbEnv();
const prisma = new PrismaClient();

const BUYER1 = "+919000000201"; // s6 demo buyer: Green Fields Farm
const BUYER2 = "+919000000202"; // s6 demo buyer: Sri Vidya Plantations
const DEMO_BUYERS = [BUYER1, BUYER2];
const NURSERY1 = "kaveri-agri-demo";
const NURSERY2 = "godavari-bio-demo";
const DEMO_NURSERIES = [NURSERY1, NURSERY2];

const REMOVE = process.argv.includes("--remove");

// The owned-review filter: demo buyers reviewing demo nurseries'
// products. Real users never carry these phones, so this can never
// match a real review.
const OWNED = {
  user: { phone: { in: DEMO_BUYERS } },
  product: { nursery: { slug: { in: DEMO_NURSERIES } } },
};

// One review per product; stars chosen so each nursery lands at or
// above the homepage gate (ratingAvg >= 4.0, reviewCount >= 2).
// Kaveri: (5 + 4 + 5) / 3 = 4.7. Godavari: (5 + 4) / 2 = 4.5.
const REVIEWS = [
  {
    slug: NURSERY1, phone: BUYER1, stars: 5,
    product: "Papaya Sapling - Red Lady (Demo)",
    text: "Uniform, healthy saplings - packed neatly in trays. Excellent batch. (Demo review)",
  },
  {
    slug: NURSERY1, phone: BUYER2, stars: 4,
    product: "Mango Graft - Banganapalli (Demo)",
    text: "Good grafts, a couple slightly thin but all of them took root. Would order again. (Demo review)",
  },
  {
    slug: NURSERY1, phone: BUYER1, stars: 5,
    product: "Tomato Sapling - Arka Abha (Demo)",
    text: "Strong trays - 98% survival after transplant on our 2 acres. (Demo review)",
  },
  {
    slug: NURSERY2, phone: BUYER2, stars: 5,
    product: "Drip Irrigation Starter Kit - 1/4 acre (Demo)",
    text: "Kit had every fitting the listing promised. Installed in one afternoon. (Demo review)",
  },
  {
    slug: NURSERY2, phone: BUYER1, stars: 4,
    product: "Trichoderma Viride Bio-Fungicide - 1 kg (Demo)",
    text: "Worked well against damping off. Delivery took an extra day. (Demo review)",
  },
];

// The /api/customer/reviews ratingAvg math, verbatim: average stars of
// every review on the nursery's products, rounded to one decimal.
async function recomputeRatingAvg(nurseryId) {
  const agg = await prisma.review.aggregate({
    where: { product: { nurseryId: nurseryId } },
    _avg: { stars: true },
  });
  const avg = agg._avg.stars === null ? 0 : agg._avg.stars;
  return Math.round(avg * 10) / 10;
}

async function main() {
  console.log("T2A demo reviews seed (owned rows only, idempotent).");

  const nurseries = await prisma.nursery.findMany({
    where: { slug: { in: DEMO_NURSERIES } },
    select: { id: true, slug: true },
  });
  const bySlug = new Map(nurseries.map((n) => [n.slug, n]));
  const missing = DEMO_NURSERIES.filter((s) => !bySlug.has(s));
  if (missing.length > 0) {
    throw new Error(
      "Demo nurseries not found: " + missing.join(", ") +
      ". Run  node scripts/s6-seed.mjs  first, then retry."
    );
  }

  // Remove previous owned reviews (this is what makes re-runs clean).
  await prisma.review.deleteMany({ where: OWNED });
  console.log("Removed previous demo reviews (if any).");

  if (REMOVE) {
    const line = [];
    for (const slug of DEMO_NURSERIES) {
      const value = await recomputeRatingAvg(bySlug.get(slug).id);
      await prisma.nursery.update({
        where: { id: bySlug.get(slug).id },
        data: { ratingAvg: value },
      });
      line.push(slug + "=" + value);
    }
    console.log("ratingAvg recomputed: " + line.join(" "));
    console.log("Demo reviews removed. (Run this BEFORE s6-seed --remove.)");
    return;
  }

  // Upsert the demo buyers (the s6-seed mkUser shape).
  const mkUser = (phone, name) =>
    prisma.user.upsert({
      where: { phone: phone },
      update: { name: name },
      create: { phone: phone, name: name, role: "CUSTOMER", city: null, pincode: null },
    });
  const users = new Map();
  users.set(BUYER1, await mkUser(BUYER1, "Green Fields Farm"));
  users.set(BUYER2, await mkUser(BUYER2, "Sri Vidya Plantations"));
  console.log("Upserted demo buyers: " + users.size);

  // Load every target product (must exist - s6-seed owns them).
  const products = new Map();
  for (const r of REVIEWS) {
    const key = r.slug + "|" + r.product;
    if (products.has(key)) continue;
    const p = await prisma.product.findFirst({
      where: { nurseryId: bySlug.get(r.slug).id, nameEn: r.product },
      select: { id: true },
    });
    if (!p) {
      throw new Error(
        'Demo product not found: "' + r.product + '" on ' + r.slug +
        ". Run  node scripts/s6-seed.mjs  first, then retry."
      );
    }
    products.set(key, p.id);
  }

  // Write the reviews.
  for (const r of REVIEWS) {
    await prisma.review.create({
      data: {
        productId: products.get(r.slug + "|" + r.product),
        userId: users.get(r.phone).id,
        stars: r.stars,
        text: r.text,
      },
    });
  }

  // Recompute + report per nursery (deterministic summary).
  let total = 0;
  const line = [];
  for (const slug of DEMO_NURSERIES) {
    const nurseryId = bySlug.get(slug).id;
    const owned = await prisma.review.count({
      where: { ...OWNED, product: { nursery: { slug: slug } } },
    });
    const value = await recomputeRatingAvg(nurseryId);
    await prisma.nursery.update({
      where: { id: nurseryId },
      data: { ratingAvg: value },
    });
    total = total + owned;
    line.push(slug + ": " + owned + " demo reviews, ratingAvg " + value);
  }
  for (const l of line) console.log(l);
  console.log("Total owned demo reviews: " + total);
  console.log("Remove later: node scripts/t2a-demo-reviews-seed.mjs --remove (before s6-seed --remove)");
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
