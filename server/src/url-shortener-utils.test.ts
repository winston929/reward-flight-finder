import { describe, expect, it } from "@jest/globals";
import {
  DEFAULT_SLUG_LENGTH,
  MAX_SLUG_LENGTH,
  MIN_SLUG_LENGTH,
  isValidHttpUrl,
  parseGeneratedSlugLength,
  randomSlug,
} from "./url-shortener-utils";

describe("url-shortener-utils", () => {
  it("validates http/https URLs", () => {
    expect(isValidHttpUrl("https://example.com")).toBe(true);
    expect(isValidHttpUrl("http://example.com/path")).toBe(true);
    expect(isValidHttpUrl("HTTP://EXAMPLE.COM")).toBe(true);
    expect(isValidHttpUrl("ftp://example.com")).toBe(false);
    expect(isValidHttpUrl("not-a-url")).toBe(false);
    expect(isValidHttpUrl("https://exa mple.com")).toBe(false);
    expect(isValidHttpUrl("http:///missing-host")).toBe(false);
    expect(isValidHttpUrl("https://user:pass@example.com")).toBe(false);
  });

  it("generates alphanumeric slugs with requested length", () => {
    const slug = randomSlug(12);
    expect(slug).toHaveLength(12);
    expect(slug).toMatch(/^[a-zA-Z0-9]+$/);
  });

  it("uses default slug length when numChars is undefined", () => {
    expect(parseGeneratedSlugLength(undefined)).toBe(DEFAULT_SLUG_LENGTH);
  });

  it("accepts valid numChars bounds", () => {
    expect(parseGeneratedSlugLength(MIN_SLUG_LENGTH)).toBe(MIN_SLUG_LENGTH);
    expect(parseGeneratedSlugLength(MAX_SLUG_LENGTH)).toBe(MAX_SLUG_LENGTH);
  });

  it("throws for invalid numChars values", () => {
    expect(() => parseGeneratedSlugLength(MIN_SLUG_LENGTH - 1)).toThrow();
    expect(() => parseGeneratedSlugLength(MAX_SLUG_LENGTH + 1)).toThrow();
    expect(() => parseGeneratedSlugLength("abc")).toThrow();
    expect(() => parseGeneratedSlugLength(7.5)).toThrow();
  });
});
