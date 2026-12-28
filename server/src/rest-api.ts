import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import { randomInt } from "crypto";
import {
  createShortUrl,
  createShortUrlVisit,
  deleteShortUrlById,
  findShortUrlBySlug,
  getShortUrlAnalytics,
  listShortUrls,
} from "./models/short-url-model";
import { shortUrlCache } from "./services/short-url-cache";
dotenv.config();

const app = express();
import { db } from "./db/knex";

const DEFAULT_SLUG_LENGTH = 7;
const MAX_SLUG_GENERATION_ATTEMPTS = 5;
const SLUG_PATTERN = /^[a-zA-Z0-9_-]{3,30}$/;

class ApiError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

const asyncHandler =
  (handler: express.RequestHandler): express.RequestHandler =>
  (req, res, next) =>
    Promise.resolve(handler(req, res, next)).catch(next);

function buildShortUrl(req: express.Request, slug: string) {
  return `${req.protocol}://${req.get("host")}/s/${slug}`;
}

function isValidHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function randomSlug(length = DEFAULT_SLUG_LENGTH) {
  return Array.from({ length }, () => {
    const index = randomInt(62);

    if (index < 10) {
      return String.fromCharCode(48 + index);
    }

    if (index < 36) {
      return String.fromCharCode(65 + (index - 10));
    }

    return String.fromCharCode(97 + (index - 36));
  }).join("");
}

function getSingleHeaderValue(header: string | string[] | undefined) {
  if (!header) {
    return undefined;
  }

  if (Array.isArray(header)) {
    return header[0];
  }

  return header;
}

//middleware
app.use(cors());
app.use(express.json());

/*
##################################################
||                                              ||
||              Example endpoints               ||
||                                              ||
##################################################
*/

// Root endpoint - Returns a simple hello world message and default client port
app.get("/", async (_req, res) => {
  res.json({ hello: "world", "client-default-port": 3000 });
});

// GET /examples - Fetches all records from the example_foreign_table
app.get("/examples", async (_req, res) => {
  const docs = await db("example_foreign_table").select("*");
  res.json({ docs });
});

// POST /examples - Creates a new record with auth method and name, returns the created document
app.post("/examples", async (req, res) => {
  const { authMethod, name } = req.body;
  const [doc] = await db("example_foreign_table")
    .insert({
      authMethod,
      name,
    })
    .returning("*");
  res.json({ doc });
});

app.post(
  "/short-urls",
  asyncHandler(async (req, res) => {
    const longUrl = String(req.body?.longUrl ?? "").trim();
    const customSlug = String(req.body?.customSlug ?? "").trim();
    const expiresAt = req.body?.expiresAt ? String(req.body.expiresAt).trim() : "";

    if (!longUrl || !isValidHttpUrl(longUrl)) {
      throw new ApiError(400, "`longUrl` must be a valid URL starting with http:// or https://");
    }

    if (customSlug && !SLUG_PATTERN.test(customSlug)) {
      throw new ApiError(400, "`customSlug` must be 3-30 characters and contain only letters, numbers, - or _");
    }

    let normalizedExpiresAt: string | undefined;
    if (expiresAt) {
      const parsed = new Date(expiresAt);
      if (Number.isNaN(parsed.getTime())) {
        throw new ApiError(400, "`expiresAt` must be a valid datetime");
      }

      if (parsed.getTime() <= Date.now()) {
        throw new ApiError(400, "`expiresAt` must be in the future");
      }

      normalizedExpiresAt = parsed.toISOString();
    }

    const tryCreate = async (slug: string) => {
      try {
        return await createShortUrl({
          slug,
          longUrl,
          expiresAt: normalizedExpiresAt,
        });
      } catch (error) {
        const code = (error as { code?: string })?.code;
        if (code === "23505") {
          return null;
        }

        throw error;
      }
    };

    let row = null;
    if (customSlug) {
      row = await tryCreate(customSlug);
      if (!row) {
        throw new ApiError(409, "Custom slug already exists");
      }
    } else {
      for (let attempt = 0; attempt < MAX_SLUG_GENERATION_ATTEMPTS; attempt += 1) {
        row = await tryCreate(randomSlug());
        if (row) {
          break;
        }
      }

      if (!row) {
        throw new ApiError(503, "Could not generate a unique slug. Please retry.");
      }
    }

    shortUrlCache.set(row.slug, row);

    res.status(201).json({
      data: {
        id: row.id,
        slug: row.slug,
        longUrl: row.long_url,
        shortUrl: buildShortUrl(req, row.slug),
        expiresAt: row.expires_at,
        createdAt: row.created_at,
      },
    });
  }),
);

app.get(
  "/short-urls",
  asyncHandler(async (req, res) => {
    const rawLimit = Number(req.query.limit ?? 20);
    const rawOffset = Number(req.query.offset ?? 0);

    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 100) : 20;
    const offset = Number.isFinite(rawOffset) ? Math.max(Math.floor(rawOffset), 0) : 0;

    const rows = await listShortUrls(limit, offset);

    res.json({
      data: rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        longUrl: row.long_url,
        shortUrl: buildShortUrl(req, row.slug),
        expiresAt: row.expires_at,
        createdAt: row.created_at,
      })),
      pagination: { limit, offset },
    });
  }),
);

app.get(
  "/short-urls/:slug",
  asyncHandler(async (req, res) => {
    const slug = String(req.params.slug ?? "").trim();
    if (!slug) {
      throw new ApiError(400, "`slug` is required");
    }

    const row = await findShortUrlBySlug(slug);
    if (!row) {
      throw new ApiError(404, "Short URL not found");
    }

    res.json({
      data: {
        id: row.id,
        slug: row.slug,
        longUrl: row.long_url,
        shortUrl: buildShortUrl(req, row.slug),
        expiresAt: row.expires_at,
        createdAt: row.created_at,
      },
    });
  }),
);

app.get(
  "/short-urls/:slug/analytics",
  asyncHandler(async (req, res) => {
    const slug = String(req.params.slug ?? "").trim();
    if (!slug) {
      throw new ApiError(400, "`slug` is required");
    }

    const row = await findShortUrlBySlug(slug);
    if (!row) {
      throw new ApiError(404, "Short URL not found");
    }

    const analytics = await getShortUrlAnalytics(row.id, 20);

    res.json({
      data: {
        slug: row.slug,
        clickCount: analytics.clickCount,
        recentVisits: analytics.recentVisits,
      },
    });
  }),
);

app.delete(
  "/short-urls/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      throw new ApiError(400, "`id` must be a positive integer");
    }

    const deleted = await deleteShortUrlById(id);
    if (!deleted) {
      throw new ApiError(404, "Short URL not found");
    }

    res.status(204).send();
  }),
);

app.get(
  "/s/:slug",
  asyncHandler(async (req, res) => {
    const slug = String(req.params.slug ?? "").trim();

    if (!slug) {
      throw new ApiError(400, "`slug` is required");
    }

    const cachedRow = shortUrlCache.get(slug);
    const row = cachedRow ?? (await findShortUrlBySlug(slug));

    if (!row) {
      throw new ApiError(404, "Short URL not found");
    }

    if (!cachedRow) {
      shortUrlCache.set(slug, row);
    }

    if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
      throw new ApiError(410, "This short URL has expired");
    }

    void createShortUrlVisit({
      shortUrlId: row.id,
      ipAddress: req.ip,
      userAgent: getSingleHeaderValue(req.headers["user-agent"]),
      referrer: getSingleHeaderValue(req.headers.referer),
    }).catch((error) => {
      console.error("failed to store redirect analytics", error);
    });

    res.redirect(302, row.long_url);
  }),
);

app.use((req, res) => {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
});

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof ApiError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }

  console.error(error);
  res.status(500).json({ error: "Internal server error" });
});

const PORT = process.env.PORT || 8000;
app.listen(PORT, () => {
  console.log(`server has started on port ${PORT}`);
});
