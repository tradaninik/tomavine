// Mission T2H: swaps Happy Farm's remaining demo defaults for the
// owner-confirmed real values (2026-12-14) - the real owner/nursery
// phone +919032754069 (chat, OTP, alerts all land on the real
// device) and the Shamshabad area. City and pincode stay as they
// are (owner: keep Hyderabad / 501401 for now).
//
//   node scripts/t2h-happy-farm-realdata.mjs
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
//      OTP-created account for that phone (role CUSTOMER) is
//      promoted to SELLER here, so both login paths (email
//      happyfarms@tomavine.dev and OTP on the real phone) land
//      on the same seller row.
//   2. update the happy-farm nursery IN PLACE: ownerId -> that
//      user, phone -> +919032754069, area -> Shamshabad. Every
//      other column (gstin, city, pincode, status, ratingAvg,
//      products) is untouched.
//   3. retire the T2F demo seller (+919000000103): its whatsapp
//      bindings and audit rows are deleted, then the user itself
//      - UNLESS orders/reviews/journals/subscriptions still
//      reference it, in which case the row stays (it owns no
//      nursery; requireNursery blocks the seller console) and
//      the script says so.
//   4. read back everything the mission script checks, and count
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

async function countOthers() {
  const products = await prisma.product.count({
    where: { nursery: { slug: { in: OTHER_DEMO_NURSERIES } } },
  });
  const reviews = await prisma.review.count({
    where: { product: { nursery: { slug: { in: OTHER_DEMO_NURSERIES } } } },
  });
  const nurseries = await prisma.nursery.count({
    where: { slug: { notIn: [...OTHER_DEMO_NURSERIES, SLUG] } },
  });
  return { products, reviews, nurseries };
}

async function main() {
  console.log("T2H Happy Farm real-data patch (in place, idempotent).");

  if (!validPhone(REAL_PHONE)) {
    throw new Error("REAL_PHONE " + REAL_PHONE + " fails the OTP phone regex.");
  }

  const nursery = await prisma.nursery.findUnique({ where: { slug: SLUG } });
  if (!nursery) {
    throw new Error("Happy Farm (slug " + SLUG + ") not found - run  node scripts/t2f-happy-farm-seed.mjs  first.");
  }
  console.log("Found nursery: " + nursery.name + " (" + SLUG + ", id " + nursery.id + ", status " + nursery.status + ")");

  const before = await countOthers();

  // 1. Upsert the real-phone seller (both login paths converge here).
  const seller = await prisma.user.upsert({
    where: { phone: REAL_PHONE },
    update: { name: OWNER_NAME, role: "SELLER", city: CITY, pincode: PINCODE },
    create: { phone: REAL_PHONE, name: OWNER_NAME, role: "SELLER", city: CITY, pincode: PINCODE },
  });
  console.log("Upserted seller: " + OWNER_NAME + " (" + REAL_PHONE + ", role " + seller.role + ")");

  // Guard: the real user must not already own a DIFFERENT nursery
  // (ownerId is unique; only a hand-edited DB could trip this).
  const clash = await prisma.nursery.findFirst({
    where: { ownerId: seller.id, slug: { not: SLUG } },
    select: { slug: true },
  });
  if (clash) {
    throw new Error("User " + REAL_PHONE + " already owns nursery " + clash.slug + " - refusing to move the Happy Farm link.");
  }

  // 2. Update the nursery IN PLACE (only the three fields T2H owns).
  await prisma.nursery.update({
    where: { id: nursery.id },
    data: { ownerId: seller.id, phone: REAL_PHONE, area: AREA },
  });
  console.log("Updated nursery: ownerId -> real seller, phone -> " + REAL_PHONE + ", area -> " + AREA);

  // 3. Retire the T2F demo seller when nothing references it.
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

  // 4. Read back + verify everything the mission checks.
  const row = await prisma.nursery.findUnique({ where: { slug: SLUG } });
  const owner = await prisma.user.findUnique({ where: { id: row.ownerId } });
  const after = await countOthers();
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
