import { FormEvent, useEffect, useMemo, useState } from "react";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import {
  type ApiShortUrl,
  type ShortLinkRecord,
  isValidHttpUrl,
  mapApiShortUrlToRecord,
} from "./home-page-utils";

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

const MAX_URL_DISPLAY_LENGTH = 60;
const TOAST_POSITION = "top-center";
const TOAST_AUTO_CLOSE_MS = 1500;

function truncateUrlDisplay(value: string, maxLength = MAX_URL_DISPLAY_LENGTH) {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength - 3)}...`;
}

function HomePage() {
  // Current form values.
  const [form, setForm] = useState<FormFields>(DEFAULT_FORM);
  // User-facing error message.
  const [error, setError] = useState<string>("");
  // Generated links in current browser session.
  const [links, setLinks] = useState<ShortLinkRecord[]>([]);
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

    return (payload.data ?? []).map(mapApiShortUrlToRecord);
  };

  useEffect(() => {
    let active = true;

    const fetchLinks = async () => {
      try {
        const savedLinks = await loadSavedLinks();

        if (!active) {
          return;
        }

        setLinks(savedLinks);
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
    const hasProtocol = /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmedUrl);
    const normalizedUrl = hasProtocol ? trimmedUrl : `https://${trimmedUrl}`;
    const trimmedSlug = form.customSlug.trim();

    // Validate destination URL protocol and syntax.
    if (!isValidHttpUrl(normalizedUrl)) {
      setError("Enter a valid URL starting with http:// or https://");
      return;
    }

    // Validate custom slug pattern when provided.
    if (trimmedSlug && !/^[a-zA-Z0-9_-]{3,30}$/.test(trimmedSlug)) {
      setError("Custom slug must be 3-30 characters and use letters, numbers, - or _");
      return;
    }

    // Build final destination URL and append non-empty UTM params.
    const resolved = new URL(normalizedUrl);
    const utmEntries = Object.entries(form.utm).filter(([, value]) => value.trim().length > 0);

    utmEntries.forEach(([key, value]) => {
      resolved.searchParams.set(`utm_${key}`, value.trim());
    });

    try {
      setIsSubmitting(true);

      const response = await fetch(`${API_BASE_URL}/short-urls`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          longUrl: resolved.toString(),
          customSlug: trimmedSlug || undefined,
          numChars: form.numChars,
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

      const savedLinks = await loadSavedLinks();
      setLinks(savedLinks);
      setForm({ ...DEFAULT_FORM, longUrl: normalizedUrl });

      toast.success(<>
        <div>Short URL created successfully</div>
        <a href={payload.data.shortUrl} target="_blank" rel="noreferrer" className="ml-1 underline">
          {payload.data.shortUrl}
        </a>
      </>, {
        position: TOAST_POSITION,
        autoClose: TOAST_AUTO_CLOSE_MS,
      });
    } catch {
      setError("Unable to reach API");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Copies the given text and updates copy state for button feedback.
  const handleCopy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Copied to clipboard", {
        position: TOAST_POSITION,
        autoClose: TOAST_AUTO_CLOSE_MS,
      });
    } catch {
      toast.error("Failed to copy to clipboard", {
        position: TOAST_POSITION,
        autoClose: TOAST_AUTO_CLOSE_MS,
      });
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
        toast.error(payload.error ?? "Failed to remove link", {
          position: TOAST_POSITION,
          autoClose: TOAST_AUTO_CLOSE_MS,
        });
        return;
      }

      const savedLinks = await loadSavedLinks();
      setLinks(savedLinks);
      toast.success("Link removed successfully", {
        position: TOAST_POSITION,
        autoClose: TOAST_AUTO_CLOSE_MS,
      });
    } catch {
      setError("Unable to reach API at http://localhost:8000");
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <ToastContainer theme="dark" />
      <div className="mx-auto w-full max-w-6xl px-6 py-10 lg:py-14">
        <header className="mb-8 flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-cyan-300">URL Shortener</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">Create and manage short links</h1>
          </div>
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
                  type="text"
                  inputMode="url"
                  value={form.longUrl}
                  onChange={(event) => setForm((value) => ({ ...value, longUrl: event.target.value }))}
                  onBlur={(event) => {
                    const value = event.target.value.trim();
                    if (!value) {
                      return;
                    }

                    const hasProtocol = /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value);
                    if (!hasProtocol) {
                      setForm((current) => ({
                        ...current,
                        longUrl: `https://${value}`,
                      }));
                    }
                  }}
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
                    Number of characters (8-30, optional)
                  </label>
                  <input
                    id="num-chars"
                    type="number"
                    min={8}
                    max={30}
                    value={form.numChars}
                    onChange={(event) =>
                      setForm((value) => ({
                        ...value,
                        numChars: Number(event.target.value),
                      }))
                    }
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
                    <a href={latestLink.shortUrl} title={latestLink.shortUrl} className="mt-1 block truncate text-cyan-300">
                      {latestLink.shortUrl}
                    </a>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(latestLink.shortUrl)}
                      className="rounded-md border border-cyan-500/60 px-3 py-2 text-sm text-cyan-200 transition hover:bg-cyan-500/10"
                    >
                      Copy link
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
                          <a
                            href={link.shortUrl}
                            target="_blank"
                            rel="noreferrer"
                            title={link.shortUrl}
                            className="mt-1 block max-w-[75%] truncate text-cyan-300"
                          >
                            {link.shortUrl}
                          </a>
                          <span
                            className={`rounded-full px-2 py-1 text-xs ${
                              isExpired ? "bg-rose-500/15 text-rose-300" : "bg-emerald-500/15 text-emerald-300"
                            }`}
                          >
                            {isExpired ? "Expired" : "Active"}
                          </span>
                        </div>
                        <p title={link.resolvedUrl} className="truncate text-xs text-slate-400">
                          {truncateUrlDisplay(link.resolvedUrl)}
                        </p>
                        <div className="mt-3 flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopy(link.shortUrl)}
                            className="rounded-md border border-slate-700 px-2 py-1 text-xs transition hover:border-slate-500"
                          >
                            Copy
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
