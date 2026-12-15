// Mission T2H: swaps Happy Farm's remaining demo defaults for the
// owner-confirmed real values (2026-12-14) - the real owner/nursery
// phone +919032754069 (chat, OTP, alerts all land on the real
// device) and the Shamshabad area. City and pincode stay as they
// are (owner: keep Hyderabad / 501401 for now).
//
//   node scripts/t2h-happy-farm-realdata.mjs
//
// v3 (2026-12-15 re-issue; fb4d731 committed the v1 copy of this
// file - the refusal-throwing guard - because its mission script
// was not gated on zero failed checks; this re-issue supersedes
// that committed copy in place):
//   - v1's run 1 died on a Neon cold start ("Can't reach database
//     server") - the first query is now warmed with retries
//     (3 attempts, 8 seconds apart, transient errors only).
//   - v1 refused to run when the real-phone user already owned a
//     second nursery. That is exactly what the live DB holds: the
//     +919032754069 account self-onboarded through the public /sell
//     form, creating a PENDING "happy-farms" shell owned by that
//     phone. This patch resolves the clash deterministically:
//       * an EMPTY shell (0 products, 0 orders, 0 service listings,
//         0 quotes - nothing but the application row itself) is
//         deleted after its full snapshot is printed, so Happy Farm
//         becomes the single listing and the email sign-in's
//         self-healing link (nursery.ownerId is unique) can point
//         at it;
//       * a shell with ANY live content is NOT touched - the patch
//         aborts with the counts so a human merges it by hand.
//
// v4 (2026-12-15 re-issue after the t2h3 run): BOTH v3 patch runs
//   crashed with "Invalid time value" right after the seller
//   upsert - the clash snapshot called new Date(clash.createdAt)
//   .toISOString(), but the Nursery model has NO createdAt column
//   (schema.prisma: its only date is physVerifiedAt DateTime?), so
//   clash.createdAt is undefined and new Date(undefined) is an
//   Invalid Date. The offline fake-DB worlds had invented a
//   createdAt the real schema never had - that false green is now
//   fixed too (the worlds mirror the real row shapes). v4 reads NO
//   date off the clash row at all: the snapshot prints
//   slug/name/status/area/city/pincode/phone + the content counts,
//   which is everything a human merge decision needs. Nothing else
//   changed from v3.
//
// Why IN PLACE (not the t2f seed's --remove + re-run): Happy Farm
// has been LIVE since T2F (2026-12-11) - buyers may already hold
// orders and quotations against its products, and OrderItem /
// Quote foreign keys would block the seed's delete-first path
// mid-way. The update keeps the nursery id, its products, its
// reviews and ratingAvg intact.
//
// Scope (idempotent; writes ONLY these rows, all keyed off the
// constants below):
//   1. upsert the real-phone seller user (+919032754069):
//      Dr.Vardhaman, SELLER, Hyderabad, 501401 - an existing
//      OTP-created account for that phone is aligned here, so both
//      login paths (email happyfarms@tomavine.dev and OTP on the
//      real phone) land on the same seller row.
//   2. resolve a self-onboarding clash owned by that user (see
//      above; the clash slug is also excluded from the scope
//      tripwire counts so folding an empty shell away never reads
//      back as a change to other nurseries).
//   3. update the happy-farm nursery IN PLACE: ownerId -> that
//      user, phone -> +919032754069, area -> Shamshabad. Every
//      other column (gstin, city, pincode, status, ratingAvg,
//      products) is untouched.
//   4. retire the T2F demo seller (+919000000103): its whatsapp
//      bindings and audit rows are deleted, then the user itself
//      - UNLESS orders/reviews/journals/subscriptions still
//      reference it, in which case the row stays (it owns no
//      nursery; requireNursery blocks the seller console) and
//      the script says so.
//   5. read back everything the mission script checks, and count
//      the kaveri/godavari rows before + after to prove they
//      never moved.
//
// No --remove mode: the t2f seed keeps the teardown role. Re-running
// the t2f seed plain is now DISCOURAGED (live FKs may block it and
// it would discard the live nursery id) - edit live data with this
// script instead.

import { PrismaClient } from "@prisma/client";
import { loadDbEnv } from "./lib/db-env.mjs";

loadDbEnv();
const prisma = new PrismaClient();

const SLUG = "happy-farm";
const REAL_PHONE = "+919032754069";
const OLD_PHONE = "+919000000103";
const AREA = "Shamshabad";
const CITY = "Hyderabad";
const PINCODE = "501401";
const OWNER_NAME = "Dr.Vardhaman";
const OTHER_DEMO_NURSERIES = ["kaveri-agri-demo", "godavari-bio-demo"];

// Same regex as /api/auth/otp - proves the real phone is OTP-plumbable.
function validPhone(p) {
  return /^\+91[6-9]\d{9}$/.test(p);
}

// v2: Neon cold starts (a suspended compute waking up) fail the
// first connect with "Can't reach database server" / socket
// timeouts. Retry ONLY errors that look transient; everything else
// rethrows immediately.
const TRANSIENT = /Can't reach database server|Timed out|timeout|timed out|Connection terminated|Connection closed|socket hang up|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|P1001|P1002|P1008/i;
async function withRetry(label, fn, attempts = 3, waitMs = 8000) {
  let last = null;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      const msg = String((e && e.message) || e);
      if (i === attempts || !TRANSIENT.test(msg)) {
        break;
      }
      console.log("[retry] " + label + ": attempt " + i + " failed transiently - retrying in " + (waitMs / 1000) + "s ...");
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw last;
}

async function countOthers(excludeSlugs) {
  const products = await prisma.product.count({
    where: { nursery: { slug: { in: OTHER_DEMO_NURSERIES } } },
  });
  const reviews = await prisma.review.count({
    where: { product: { nursery: { slug: { in: OTHER_DEMO_NURSERIES } } } },
  });
  const nurseries = await prisma.nursery.count({
    where: { slug: { notIn: excludeSlugs } },
  });
  return { products, reviews, nurseries };
}

async function main() {
  console.log("T2H Happy Farm real-data patch (in place, idempotent).");

  if (!validPhone(REAL_PHONE)) {
    throw new Error("REAL_PHONE " + REAL_PHONE + " fails the OTP phone regex.");
  }

  // First DB touch, warmed with retries so a Neon cold start cannot
  // abort the mission on its own.
  const nursery = await withRetry("connect", () =>
    prisma.nursery.findUnique({ where: { slug: SLUG } })
  );
  if (!nursery) {
    throw new Error("Happy Farm (slug " + SLUG + ") not found - run  node scripts/t2f-happy-farm-seed.mjs  first.");
  }
  console.log("Found nursery: " + nursery.name + " (" + SLUG + ", id " + nursery.id + ", status " + nursery.status + ")");

  // 1. Upsert the real-phone seller (both login paths converge here).
  const seller = await prisma.user.upsert({
    where: { phone: REAL_PHONE },
    update: { name: OWNER_NAME, role: "SELLER", city: CITY, pincode: PINCODE },
    create: { phone: REAL_PHONE, name: OWNER_NAME, role: "SELLER", city: CITY, pincode: PINCODE },
  });
  console.log("Upserted seller: " + OWNER_NAME + " (" + REAL_PHONE + ", role " + seller.role + ")");

  // 2. clash resolution: the real-phone user may have self-onboarded
  //    via /sell, creating a second nursery. ownerId is unique - Happy
  //    Farm cannot take the link while the shell holds it (and the
  //    email sign-in's own self-healing link would trip P2002 too).
  const clash = await prisma.nursery.findFirst({
    where: { ownerId: seller.id, slug: { not: SLUG } },
  });
  let excludeSlugs = [...OTHER_DEMO_NURSERIES, SLUG];
  if (clash) {
    const cProducts = await prisma.product.count({ where: { nurseryId: clash.id } });
    const cOrders = await prisma.order.count({ where: { nurseryId: clash.id } });
    const cServices = await prisma.serviceListing.count({ where: { nurseryId: clash.id } });
    const cQuotes = await prisma.quote.count({ where: { nurseryId: clash.id } });
    const cAreas = await prisma.nurseryServiceArea.count({ where: { nurseryId: clash.id } });
    console.log("T2H CLASH " + clash.slug + " name=" + clash.name + " status=" + clash.status + " area=" + clash.area + " city=" + clash.city + " pincode=" + clash.pincode + " phone=" + clash.phone);
    console.log("T2H CLASH " + clash.slug + " content: products=" + cProducts + " orders=" + cOrders + " services=" + cServices + " quotes=" + cQuotes + " serviceAreas=" + cAreas);
    if (cProducts === 0 && cOrders === 0 && cServices === 0 && cQuotes === 0) {
      console.log("T2H RESOLVED empty self-onboarding shell " + clash.slug + " (" + clash.name + ", status " + clash.status + ") deleted - Happy Farm is the single listing.");
      await prisma.nursery.delete({ where: { id: clash.id } });
    } else {
      throw new Error("nursery " + clash.slug + " owned by " + REAL_PHONE + " has live content (products=" + cProducts + ", orders=" + cOrders + ", services=" + cServices + ", quotes=" + cQuotes + ") - NOT touching it. Merge or delete it by hand, then re-run.");
    }
    excludeSlugs.push(clash.slug);
  }

  // Scope tripwire: counted AFTER the fold so deleting an empty
  // shell never reads back as a change to other nurseries.
  const before = await countOthers(excludeSlugs);

  // 3. Update the nursery IN PLACE (only the three fields T2H owns).
  await prisma.nursery.update({
    where: { id: nursery.id },
    data: { ownerId: seller.id, phone: REAL_PHONE, area: AREA },
  });
  console.log("Updated nursery: ownerId -> real seller, phone -> " + REAL_PHONE + ", area -> " + AREA);

  // 4. Retire the T2F demo seller when nothing references it.
  const old = await prisma.user.findUnique({ where: { phone: OLD_PHONE } });
  let oldStatus = "absent";
  if (old) {
    const refs = await Promise.all([
      prisma.order.count({ where: { userId: old.id } }),
      prisma.review.count({ where: { userId: old.id } }),
      prisma.plantJournal.count({ where: { userId: old.id } }),
      prisma.subscription.count({ where: { userId: old.id } }),
    ]);
    const refCount = refs.reduce((a, b) => a + b, 0);
    if (refCount === 0) {
      await prisma.whatsappBinding.deleteMany({ where: { userId: old.id } });
      await prisma.auditLog.deleteMany({ where: { actorId: old.id } });
      await prisma.user.delete({ where: { id: old.id } });
      oldStatus = "deleted";
    } else {
      oldStatus = "inert (" + refCount + " order/review/journal/subscription rows reference it - it owns no nursery; requireNursery blocks the seller console)";
    }
  }
  console.log("Old demo seller " + OLD_PHONE + ": " + oldStatus);

  // 5. Read back + verify everything the mission checks.
  const row = await prisma.nursery.findUnique({ where: { slug: SLUG } });
  const owner = await prisma.user.findUnique({ where: { id: row.ownerId } });
  const after = await countOthers(excludeSlugs);
  const unchanged =
    before.products === after.products &&
    before.reviews === after.reviews &&
    before.nurseries === after.nurseries;

  console.log("T2H READBACK nursery phone=" + row.phone + " area=" + row.area + " status=" + row.status + " city=" + row.city + " pincode=" + row.pincode + " gstin=" + row.gstin);
  console.log("T2H READBACK owner phone=" + owner.phone + " name=" + owner.name + " role=" + owner.role + " city=" + owner.city + " pincode=" + owner.pincode);
  console.log("T2H READBACK old-seller " + oldStatus);
  console.log("T2H READBACK others products=" + after.products + " reviews=" + after.reviews + " nurseries=" + after.nurseries + " unchanged=" + (unchanged ? "true" : "false"));

  if (row.phone !== REAL_PHONE || row.area !== AREA || row.status !== "VERIFIED") {
    throw new Error("Nursery read-back failed (phone/area/status).");
  }
  if (row.city !== CITY || row.pincode !== PINCODE) {
    throw new Error("Nursery read-back failed (city/pincode must stay " + CITY + " / " + PINCODE + ").");
  }
  if (!owner.phone || owner.phone !== REAL_PHONE || owner.role !== "SELLER" || owner.name !== OWNER_NAME) {
    throw new Error("Owner read-back failed (phone/role/name).");
  }
  if (!unchanged) {
    throw new Error("Scoped patch changed rows it must never touch - aborting.");
  }
  const stillOld = await prisma.user.findUnique({ where: { phone: OLD_PHONE } });
  if (stillOld) {
    const stillOwns = await prisma.nursery.count({ where: { ownerId: stillOld.id } });
    if (stillOwns > 0) {
      throw new Error("Old demo seller still owns a nursery.");
    }
  }
  const productCount = await prisma.product.count({ where: { nursery: { slug: SLUG } } });
  const reviewCount = await prisma.review.count({ where: { product: { nursery: { slug: SLUG } } } });
  console.log("Happy Farm rows kept intact: products=" + productCount + ", reviews=" + reviewCount + ", ratingAvg=" + row.ratingAvg);

  console.log("T2H OK");
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
