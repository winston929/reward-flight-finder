import { randomInt } from "crypto";

export const DEFAULT_SLUG_LENGTH = 7;
export const MIN_SLUG_LENGTH = 7;
export const MAX_SLUG_LENGTH = 30;

export function isValidHttpUrl(value: string) {
  if (!value || /\s/.test(value)) {
    return false;
  }

  if (/^https?:\/\/\//i.test(value)) {
    return false;
  }

  try {
    const url = new URL(value);
    const protocol = url.protocol.toLowerCase();
    const hasValidProtocol = protocol === "http:" || protocol === "https:";
    const hasHostname = url.hostname.trim().length > 0;
    const hasNoAuthCredentials = !url.username && !url.password;

    return hasValidProtocol && hasHostname && hasNoAuthCredentials;
  } catch {
    return false;
  }
}

export function randomSlug(length = DEFAULT_SLUG_LENGTH) {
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

export function parseGeneratedSlugLength(rawNumChars: unknown) {
  if (rawNumChars === undefined) {
    return DEFAULT_SLUG_LENGTH;
  }

  const parsedNumChars = Number(rawNumChars);
  const isInt = Number.isInteger(parsedNumChars);

  if (!isInt || parsedNumChars < MIN_SLUG_LENGTH || parsedNumChars > MAX_SLUG_LENGTH) {
    throw new Error(`\`numChars\` must be an integer between ${MIN_SLUG_LENGTH} and ${MAX_SLUG_LENGTH}`);
  }

  return parsedNumChars;
}
