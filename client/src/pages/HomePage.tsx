import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";

const API_BASE_URL = "http://localhost:8000";

// UTM tracking fields that can be appended to the destination URL.
type UTMFields = {
  source: string;
  medium: string;
  campaign: string;
  term: string;
  content: string;
};

// Form model for creating a short link.
type FormFields = {
  longUrl: string;
  customSlug: string;
  numChars: number;
  expiresAt: Date | null;
  utm: UTMFields;
};

// In-memory record model for links created in this session.
type ShortLinkRecord = {
  id: string;
  longUrl: string;
  resolvedUrl: string;
  shortUrl: string;
  slug: string;
  expiresAt?: string;
  createdAt: string;
};

type ApiShortUrl = {
  id: number;
  slug: string;
  longUrl: string;
  shortUrl: string;
  expiresAt: string | null;
  createdAt: string;
};

type ApiErrorResponse = {
  error?: string;
};

// Initial form state used on first render and after submit.
const DEFAULT_FORM: FormFields = {
  longUrl: "",
  customSlug: "",
  numChars: 8,
  expiresAt: null,
  utm: {
    source: "",
    medium: "",
    campaign: "",
    term: "",
    content: "",
  },
};

// Generates an alphanumeric slug using ASCII ranges:
// 48-57 => 0-9, 65-90 => A-Z, 97-122 => a-z.
function randomSlug(length = 8) {
  return Array.from(
    { length },
    () => {
      const index = Math.floor(Math.random() * 62);

      if (index < 10) {
        return String.fromCharCode(48 + index);
      }

      if (index < 36) {
        return String.fromCharCode(65 + (index - 10));
      }

      return String.fromCharCode(97 + (index - 36));
    },
  ).join("");
}

function mapApiShortUrlToRecord(item: ApiShortUrl): ShortLinkRecord {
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

// Returns true only for valid http/https URLs.
function isValidHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function HomePage() {
  // Current form values.
  const [form, setForm] = useState<FormFields>(DEFAULT_FORM);
  // User-facing error message.
  const [error, setError] = useState<string>("");
  // Generated links in current browser session.
  const [links, setLinks] = useState<ShortLinkRecord[]>([]);
  // Tracks the most recently copied short URL.
  const [copiedText, setCopiedText] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingLinks, setIsLoadingLinks] = useState(true);

  // Most recently generated link.
  const latestLink = links[0];

  // UI helper: indicates whether any optional field has a value.
  const hasOptionalValues = useMemo(() => {
    const hasUtmValues = Object.values(form.utm).some((value) => value.trim().length > 0);
    return Boolean(form.customSlug || form.expiresAt || hasUtmValues);
  }, [form]);

  const loadSavedLinks = async () => {
    const response = await fetch(`${API_BASE_URL}/short-urls?limit=50&offset=0`);
    const payload = (await response.json()) as { data?: ApiShortUrl[] };

    if (!response.ok) {
      throw new Error("Failed to load links");
    }

    setLinks((payload.data ?? []).map(mapApiShortUrlToRecord));
  };

  useEffect(() => {
    let active = true;

    const fetchLinks = async () => {
      try {
        await loadSavedLinks();

        if (!active) {
          return;
        }
      } catch {
        if (active) {
          setError("Failed to load saved links");
        }
      } finally {
        if (active) {
          setIsLoadingLinks(false);
        }
      }
    };

    void fetchLinks();

    return () => {
      active = false;
    };
  }, []);

  // Handles submit: validates input, enriches URL with UTM params,
  // creates an in-memory short link, and resets optional form fields.
  const handleCreateShortUrl = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");

    const trimmedUrl = form.longUrl.trim();
    const trimmedSlug = form.customSlug.trim();

    // Validate destination URL protocol and syntax.
    if (!isValidHttpUrl(trimmedUrl)) {
      setError("Enter a valid URL starting with http:// or https://");
      return;
    }

    // Validate custom slug pattern when provided.
    if (trimmedSlug && !/^[a-zA-Z0-9_-]{3,30}$/.test(trimmedSlug)) {
      setError("Custom slug must be 3-30 characters and use letters, numbers, - or _");
      return;
    }

    // Build final destination URL and append non-empty UTM params.
    const resolved = new URL(trimmedUrl);
    const utmEntries = Object.entries(form.utm).filter(([, value]) => value.trim().length > 0);

    utmEntries.forEach(([key, value]) => {
      resolved.searchParams.set(`utm_${key}`, value.trim());
    });

    try {
      setIsSubmitting(true);

      const generatedSlug = trimmedSlug || randomSlug(form.numChars);
      const response = await fetch(`${API_BASE_URL}/short-urls`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          longUrl: resolved.toString(),
          customSlug: generatedSlug,
          expiresAt: form.expiresAt ? form.expiresAt.toISOString() : undefined,
        }),
      });

      const payload = (await response.json()) as { data?: ApiShortUrl } & ApiErrorResponse;

      if (!response.ok) {
        setError(payload.error ?? "Failed to create short URL");
        return;
      }

      if (!payload.data) {
        setError("Unexpected API response");
        return;
      }

      await loadSavedLinks();
      setForm({ ...DEFAULT_FORM, longUrl: trimmedUrl });
    } catch {
      setError("Unable to reach API at http://localhost:8000");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Copies the given text and updates copy state for button feedback.
  const handleCopy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedText(value);
    } catch {
      setError("Clipboard unavailable. Please copy manually.");
    }
  };

  // Removes a generated link from local session state.
  const removeLink = async (id: string) => {
    setError("");

    try {
      const response = await fetch(`${API_BASE_URL}/short-urls/${id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as ApiErrorResponse;
        setError(payload.error ?? "Failed to remove link");
        return;
      }

      await loadSavedLinks();
    } catch {
      setError("Unable to reach API at http://localhost:8000");
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto w-full max-w-6xl px-6 py-10 lg:py-14">
        <header className="mb-8 flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-cyan-300">URL Shortener</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">Create and manage short links</h1>
          </div>
          <Link
            to="/second"
            className="rounded-md border border-slate-700 px-3 py-2 text-sm text-slate-200 transition hover:border-cyan-400 hover:text-cyan-200"
          >
            Secondary page
          </Link>
        </header>

        <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 shadow-lg shadow-slate-950/40">
            <h2 className="text-lg font-medium">URL shortening form</h2>
            <p className="mt-1 text-sm text-slate-400">Paste a long link and optionally customize tracking settings.</p>

            <form onSubmit={handleCreateShortUrl} className="mt-5 space-y-4">
              <div>
                <label htmlFor="long-url" className="mb-1 block text-sm text-slate-300">
                  Long URL
                </label>
                <input
                  id="long-url"
                  type="url"
                  value={form.longUrl}
                  onChange={(event) => setForm((value) => ({ ...value, longUrl: event.target.value }))}
                  placeholder="https://example.com/some/very/long/path"
                  className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm outline-none ring-cyan-400/40 transition placeholder:text-slate-500 focus:ring"
                  required
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="custom-slug" className="mb-1 block text-sm text-slate-300">
                    Custom slug (optional)
                  </label>
                  <input
                    id="custom-slug"
                    type="text"
                    value={form.customSlug}
                    onChange={(event) => setForm((value) => ({ ...value, customSlug: event.target.value }))}
                    placeholder=""
                    className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm outline-none ring-cyan-400/40 transition placeholder:text-slate-500 focus:ring"
                  />
                </div>

                <div>
                  <label htmlFor="num-chars" className="mb-1 block text-sm text-slate-300">
                    Number of characters (optional)
                  </label>
                  <input
                    id="num-chars"
                    type="text"
                    value={form.numChars}
                    onChange={(event) => setForm((value) => ({ ...value, numChars: Number(event.target.value) }))}
                    placeholder="8"
                    className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm outline-none ring-cyan-400/40 transition placeholder:text-slate-500 focus:ring"
                  />
                </div>

                <div>
                  <label htmlFor="expires-at" className="mb-1 block text-sm text-slate-300">
                    Expiration (optional)
                  </label>
                  <DatePicker
                    id="expires-at"
                    selected={form.expiresAt}
                    onChange={(date: Date | null) => setForm((value) => ({ ...value, expiresAt: date }))}
                    showTimeSelect
                    timeIntervals={15}
                    minDate={new Date()}
                    dateFormat="yyyy-MM-dd h:mm aa"
                    placeholderText="Select expiry date"
                    autoComplete="off"
                    isClearable
                    className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm outline-none ring-cyan-400/40 transition placeholder:text-slate-500 focus:ring"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-medium">UTM parameters (optional)</h3>
                  {hasOptionalValues ? (
                    <span className="rounded-full bg-cyan-500/10 px-2 py-1 text-xs text-cyan-300">Optional fields set</span>
                  ) : (
                    <span className="rounded-full bg-slate-800 px-2 py-1 text-xs text-slate-400">No optional fields</span>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {(
                    [
                      ["source", "utm_source"],
                      ["medium", "utm_medium"],
                      ["campaign", "utm_campaign"],
                      ["term", "utm_term"],
                      ["content", "utm_content"],
                    ] as const
                  ).map(([key, placeholder]) => (
                    <input
                      key={key}
                      value={form.utm[key]}
                      onChange={(event) =>
                        setForm((value) => ({
                          ...value,
                          utm: {
                            ...value.utm,
                            [key]: event.target.value,
                          },
                        }))
                      }
                      placeholder={placeholder}
                      className="w-full rounded-md border border-slate-700 bg-slate-900/60 px-3 py-2 text-sm outline-none ring-cyan-400/40 transition placeholder:text-slate-500 focus:ring"
                    />
                  ))}
                </div>
              </div>

              {error && <p className="rounded-md border border-rose-700/60 bg-rose-900/30 px-3 py-2 text-sm text-rose-200">{error}</p>}

              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center rounded-md bg-cyan-500 px-4 py-2 text-sm font-medium text-slate-950 transition hover:bg-cyan-400"
              >
                {isSubmitting ? "Generating..." : "Generate short URL"}
              </button>
            </form>
          </section>

          <section className="space-y-6">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 shadow-lg shadow-slate-950/40">
              <h2 className="text-lg font-medium">Generated short link</h2>
              {!latestLink ? (
                <p className="mt-2 text-sm text-slate-400">Your generated short URL will appear here.</p>
              ) : (
                <div className="mt-3 space-y-3">
                  <div className="rounded-md border border-slate-700 bg-slate-950/70 p-3">
                    <p className="text-xs uppercase tracking-wider text-slate-400">Short URL</p>
                    <p className="mt-1 break-all text-cyan-300">{latestLink.shortUrl}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(latestLink.shortUrl)}
                      className="rounded-md border border-cyan-500/60 px-3 py-2 text-sm text-cyan-200 transition hover:bg-cyan-500/10"
                    >
                      {copiedText === latestLink.shortUrl ? "Copied" : "Copy link"}
                    </button>
                    <a
                      href={latestLink.resolvedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-md border border-slate-700 px-3 py-2 text-sm transition hover:border-slate-500"
                    >
                      Test destination
                    </a>
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 shadow-lg shadow-slate-950/40">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-lg font-medium">Manage links</h2>
                <span className="text-xs text-slate-400">{links.length} total</span>
              </div>

              {isLoadingLinks ? (
                <p className="text-sm text-slate-400">Loading links...</p>
              ) : links.length === 0 ? (
                <p className="text-sm text-slate-400">No links yet. Create your first short URL.</p>
              ) : (
                <ul className="space-y-3">
                  {links.map((link) => {
                    const isExpired = link.expiresAt ? new Date(link.expiresAt).getTime() < Date.now() : false;
                    return (
                      <li key={link.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <p className="truncate text-sm text-cyan-300">{link.shortUrl}</p>
                          <span
                            className={`rounded-full px-2 py-1 text-xs ${
                              isExpired ? "bg-rose-500/15 text-rose-300" : "bg-emerald-500/15 text-emerald-300"
                            }`}
                          >
                            {isExpired ? "Expired" : "Active"}
                          </span>
                        </div>
                        <p className="truncate text-xs text-slate-400">{link.resolvedUrl}</p>
                        <div className="mt-3 flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopy(link.shortUrl)}
                            className="rounded-md border border-slate-700 px-2 py-1 text-xs transition hover:border-slate-500"
                          >
                            {copiedText === link.shortUrl ? "Copied" : "Copy"}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeLink(link.id)}
                            className="rounded-md border border-rose-700/60 px-2 py-1 text-xs text-rose-200 transition hover:bg-rose-900/30"
                          >
                            Remove
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export default HomePage;
