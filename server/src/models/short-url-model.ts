import { db } from "../db/knex";

export type ShortUrlDbRow = {
  id: number;
  slug: string;
  long_url: string;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ShortUrlVisitDbRow = {
  id: number;
  short_url_id: number;
  requested_at: string;
  ip_address: string | null;
  user_agent: string | null;
  referrer: string | null;
};

export async function createShortUrl(input: {
  slug: string;
  longUrl: string;
  expiresAt?: string;
}) {
  const [row] = await db<ShortUrlDbRow>("short_urls")
    .insert({
      slug: input.slug,
      long_url: input.longUrl,
      expires_at: input.expiresAt ?? null,
    })
    .returning("*");

  return row;
}

export async function findShortUrlBySlug(slug: string) {
  return db<ShortUrlDbRow>("short_urls").where({ slug }).first();
}

export async function listShortUrls(limit: number, offset: number) {
  return db<ShortUrlDbRow>("short_urls")
    .select("*")
    .orderBy("created_at", "desc")
    .limit(limit)
    .offset(offset);
}

export async function createShortUrlVisit(input: {
  shortUrlId: number;
  ipAddress?: string;
  userAgent?: string;
  referrer?: string;
}) {
  return db<ShortUrlVisitDbRow>("short_url_visits").insert({
    short_url_id: input.shortUrlId,
    ip_address: input.ipAddress ?? null,
    user_agent: input.userAgent ?? null,
    referrer: input.referrer ?? null,
  });
}

export async function getShortUrlAnalytics(shortUrlId: number, recentLimit: number) {
  const countRow = await db<ShortUrlVisitDbRow>("short_url_visits")
    .where({ short_url_id: shortUrlId })
    .count<{ count: string }>("id as count")
    .first();

  const recentVisits = await db<ShortUrlVisitDbRow>("short_url_visits")
    .where({ short_url_id: shortUrlId })
    .select("requested_at", "ip_address", "user_agent", "referrer")
    .orderBy("requested_at", "desc")
    .limit(recentLimit);

  return {
    clickCount: Number(countRow?.count ?? 0),
    recentVisits,
  };
}

export async function deleteShortUrlById(id: number) {
  return db<ShortUrlDbRow>("short_urls").where({ id }).del();
}
