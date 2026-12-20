import fs from "node:fs";
import path from "node:path";
import { XMLParser } from "fast-xml-parser";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function textVal(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (Array.isArray(val)) return textVal(val[0]);
  if (typeof val === "string" || typeof val === "number") return String(val);
  if (typeof val === "object" && "#text" in (val as Record<string, unknown>)) {
    return textVal((val as Record<string, unknown>)["#text"]);
  }
  return "";
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function migrateWordPressDemo(demoDirName = "demo-main") {
  const wpDemoDir = path.resolve(process.cwd(), "..", "truelysell", "demo-content", demoDirName);
  const xmlPath = path.join(wpDemoDir, "content.xml");
  const reduxPath = path.join(wpDemoDir, "redux.json");

  if (!fs.existsSync(xmlPath)) {
    console.warn(`[WP Migration] content.xml not found at ${xmlPath}. Skipping XML import.`);
    return { categories: 0, locations: 0, services: 0 };
  }

  console.info(`[WP Migration] Reading WordPress export from ${xmlPath} (read-only)...`);
  const xmlContent = fs.readFileSync(xmlPath, "utf-8");

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    cdataPropName: "#text",
  });
  const parsed = parser.parse(xmlContent);
  const channel = parsed?.rss?.channel;
  if (!channel) {
    throw new Error("Invalid WordPress WXR XML structure");
  }

  // 1. Migrate Redux settings
  if (fs.existsSync(reduxPath)) {
    const redux = JSON.parse(fs.readFileSync(reduxPath, "utf-8")) as Record<string, unknown>;
    await prisma.platformSetting.upsert({
      where: { key: "commissionRate" },
      create: { key: "commissionRate", value: { rate: Number(redux.commission_rate ?? 10) } },
      update: { value: { rate: Number(redux.commission_rate ?? 10) } },
    });
    await prisma.platformSetting.upsert({
      where: { key: "currency" },
      create: { key: "currency", value: { code: String(redux.currency ?? "GBP") } },
      update: { value: { code: String(redux.currency ?? "GBP") } },
    });
  }

  // 2. Ensure default provider user exists for imported listings
  const defaultPasswordHash = await bcrypt.hash("Provider123!", 12);
  const defaultProvider = await prisma.user.upsert({
    where: { email: "provider@truelysell.local" },
    create: {
      email: "provider@truelysell.local",
      passwordHash: defaultPasswordHash,
      name: "TruelySell Demo Provider",
      firstName: "TruelySell",
      lastName: "Provider",
      businessName: "TruelySell Verified Pros",
      role: "PROVIDER",
      city: "Los Angeles",
      country: "United States",
      isVerifiedProvider: true,
      emailVerified: new Date(),
    },
    update: {},
  });

  // 3. Migrate Categories & Regions (wp:term)
  const terms = asArray(channel["wp:term"]);
  let catCount = 0;
  let locCount = 0;
  const categoryMap = new Map<string, string>();
  const locationMap = new Map<string, string>();

  for (const term of terms) {
    const taxonomy = textVal(term["wp:term_taxonomy"]);
    const slug = textVal(term["wp:term_slug"]);
    const name = textVal(term["wp:term_name"]);
    const wpTermId = Number(textVal(term["wp:term_id"])) || undefined;
    if (!slug || !name) continue;

    if (taxonomy === "listing_category") {
      const cat = await prisma.category.upsert({
        where: { slug },
        create: { name, slug, wpTermId, sortOrder: catCount },
        update: { name, wpTermId },
      });
      categoryMap.set(slug, cat.id);
      catCount++;
    } else if (taxonomy === "region") {
      const loc = await prisma.location.upsert({
        where: { slug },
        create: { name, slug, city: name, wpTermId },
        update: { name, wpTermId },
      });
      locationMap.set(slug, loc.id);
      locCount++;
    }
  }

  // Fallback category if none
  let fallbackCategoryId = categoryMap.values().next().value;
  if (!fallbackCategoryId) {
    const fallback = await prisma.category.upsert({
      where: { slug: "general-services" },
      create: { name: "General Services", slug: "general-services" },
      update: {},
    });
    fallbackCategoryId = fallback.id;
  }

  // 4. Migrate Service Listings (wp:post_type === 'listing')
  const items = asArray(channel.item);
  let serviceCount = 0;

  for (const item of items) {
    const postType = textVal(item["wp:post_type"]);
    if (postType !== "listing") continue;

    const wpPostId = Number(textVal(item["wp:post_id"])) || undefined;
    const title = textVal(item.title) || "Untitled Service";
    const rawSlug = textVal(item["wp:post_name"]) || `service-${wpPostId || serviceCount}`;
    const rawDesc = textVal(item["content:encoded"]);

    const metas = new Map<string, string>();
    for (const m of asArray(item["wp:postmeta"])) {
      const k = textVal(m["wp:meta_key"]);
      const v = textVal(m["wp:meta_value"]);
      if (k) metas.set(k, v);
    }

    const description =
      stripHtml(metas.get("listing_description") || rawDesc) ||
      "Professional on-demand service delivered by verified specialists.";
    const price = Math.max(1, Number(metas.get("_normal_price") || "99") || 99);
    const city = metas.get("_friendly_address") || "Los Angeles, California";
    const phone = metas.get("_phone") || null;
    const email = metas.get("_email") || null;
    const instantBooking = metas.get("_instant_booking") === "on";
    const featured = metas.get("_featured") === "1";

    let categoryId = fallbackCategoryId;
    let locationId: string | undefined;

    for (const c of asArray(item.category)) {
      const domain = c["@_domain"];
      const nicename = c["@_nicename"];
      if (domain === "listing_category" && nicename && categoryMap.has(nicename)) {
        categoryId = categoryMap.get(nicename)!;
      }
      if (domain === "region" && nicename && locationMap.has(nicename)) {
        locationId = locationMap.get(nicename);
      }
    }

    await prisma.service.upsert({
      where: { slug: rawSlug },
      create: {
        title,
        slug: rawSlug,
        description,
        shortDescription: description.slice(0, 160),
        price,
        city,
        phone,
        email,
        instantBooking,
        featured,
        wpPostId,
        categoryId,
        locationId,
        providerId: defaultProvider.id,
        status: "PUBLISHED",
      },
      update: {
        title,
        description,
        price,
        city,
        instantBooking,
        featured,
      },
    });
    serviceCount++;
  }

  console.info(
    `[WP Migration] Complete: ${catCount} categories, ${locCount} locations, ${serviceCount} services migrated.`
  );
  return { categories: catCount, locations: locCount, services: serviceCount };
}

if (require.main === module) {
  migrateWordPressDemo()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("[WP Migration] Failed:", err);
      process.exit(1);
    });
}
