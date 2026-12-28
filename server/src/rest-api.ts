import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import { engine } from "express-handlebars";
import path from "path";
import {
  createShortUrl,
  createShortUrlVisit,
  deleteShortUrlById,
  findShortUrlBySlug,
  getShortUrlAnalytics,
  listShortUrls,
} from "./models/short-url-model";
import { shortUrlCache } from "./services/short-url-cache";
import {
  MAX_SLUG_LENGTH,
  MIN_SLUG_LENGTH,
  isValidHttpUrl,
  parseGeneratedSlugLength,
  randomSlug,
} from "./url-shortener-utils";
dotenv.config();

const app = express();

app.engine("handlebars", engine());
app.set("view engine", "handlebars");
app.set("views", path.join(__dirname, "views"));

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

function getSingleHeaderValue(header: string | string[] | undefined) {
  if (!header) {
    return undefined;
  }

  if (Array.isArray(header)) {
    return header[0];
  }

  return header;
}

function prefersHtmlPage(req: express.Request) {
  const acceptHeader = String(req.get("accept") ?? "").toLowerCase();
  const wantsHtml = acceptHeader.includes("text/html");
  const explicitlyWantsJson = acceptHeader.includes("application/json");

  return wantsHtml && !explicitlyWantsJson;
}

type ErrorResponseOptions = {
  title?: string;
};

function respondError(req: express.Request, res: express.Response, statusCode: number, message: string, options?: ErrorResponseOptions) {
  if (prefersHtmlPage(req)) {
    res.status(statusCode).render("error", {
      layout: "main",
      statusCode,
      title: options?.title ?? "Request failed",
      message,
    });
    return;
  }

  res.status(statusCode).json({ error: message });
}

//middleware
app.use(cors());
app.use(express.json({ limit: "100kb" }));

app.post(
  "/short-urls",
  asyncHandler(async (req, res) => {
    const longUrl = String(req.body?.longUrl ?? "").trim();
    const customSlug = String(req.body?.customSlug ?? "").trim();
    const rawNumChars = req.body?.numChars;
    const expiresAt = req.body?.expiresAt ? String(req.body.expiresAt).trim() : "";

    if (!longUrl || !isValidHttpUrl(longUrl)) {
      throw new ApiError(400, "`longUrl` must be a valid URL starting with http:// or https://");
    }

    if (customSlug && !SLUG_PATTERN.test(customSlug)) {
      throw new ApiError(400, "`customSlug` must be 3-30 characters and contain only letters, numbers, - or _");
    }

    let generatedSlugLength;
    if (!customSlug && rawNumChars !== undefined) {
      try {
        generatedSlugLength = parseGeneratedSlugLength(rawNumChars);
      } catch {
        throw new ApiError(400, `\`numChars\` must be an integer between ${MIN_SLUG_LENGTH} and ${MAX_SLUG_LENGTH}`);
      }
    } else {
      generatedSlugLength = parseGeneratedSlugLength(undefined);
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
        row = await tryCreate(randomSlug(generatedSlugLength));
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
      respondError(req, res, 404, "Short URL not found", { title: "Short URL unavailable" });
      return;
    }

    if (!cachedRow) {
      shortUrlCache.set(slug, row);
    }

    if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
      respondError(req, res, 410, "This short URL has expired", { title: "Link expired" });
      return;
    }

    void createShortUrlVisit({
      shortUrlId: row.id,
      ipAddress: req.ip,
      userAgent: getSingleHeaderValue(req.headers["user-agent"]),
      referrer: getSingleHeaderValue(req.headers.referer),
    }).catch((error) => {
      console.error("failed to store redirect analytics", error);
    });

    if (prefersHtmlPage(req)) {
      res.status(200).render("redirect", {
        layout: "main",
        title: "Redirecting...",
        destinationUrl: row.long_url,
        redirectDelaySeconds: 5,
      });
      return;
    }

    res.redirect(302, row.long_url);
  }),
);

app.use((req, res) => {
  respondError(req, res, 404, `Route not found: ${req.method} ${req.path}`, { title: "Page not found" });
});

app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (
    error instanceof SyntaxError &&
    "body" in error
  ) {
    respondError(req, res, 400, "Invalid JSON payload", { title: "Invalid request" });
    return;
  }

  if ((error as { type?: string })?.type === "entity.too.large") {
    respondError(req, res, 413, "Request payload too large", { title: "Payload too large" });
    return;
  }

  if (error instanceof ApiError) {
    respondError(req, res, error.statusCode, error.message, { title: "Request failed" });
    return;
  }

  console.error(error);
  respondError(req, res, 500, "Internal server error", { title: "Unexpected error" });
});

const PORT = process.env.PORT || 8000;
app.listen(PORT, () => {
  console.log(`server has started on port ${PORT}`);
});
