export type ApiShortUrl = {
  id: number;
  slug: string;
  longUrl: string;
  shortUrl: string;
  expiresAt: string | null;
  createdAt: string;
};

export type ShortLinkRecord = {
  id: string;
  longUrl: string;
  resolvedUrl: string;
  shortUrl: string;
  slug: string;
  expiresAt?: string;
  createdAt: string;
};

export function mapApiShortUrlToRecord(item: ApiShortUrl): ShortLinkRecord {
  return {
    id: String(item.id),
    longUrl: item.longUrl,
    resolvedUrl: item.longUrl,
    shortUrl: item.shortUrl,
    slug: item.slug,
    expiresAt: item.expiresAt ?? undefined,
    createdAt: item.createdAt,
  };
}

export function isValidHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
