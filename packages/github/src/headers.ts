/**
 * Safe single-value HTTP header lookup.
 *
 * Node/Express may represent repeated headers as arrays. Duplicate security-
 * relevant headers are ambiguous (header smuggling), so they are treated as
 * absent rather than picking an arbitrary value.
 */

export type HeaderValue = string | string[] | undefined;
export type HeaderMap = Record<string, HeaderValue>;

export function readSingleHeader(headers: HeaderMap | undefined, name: string): string | undefined {
  if (!headers) {
    return undefined;
  }
  const target = name.toLowerCase();
  let raw: HeaderValue;

  if (Object.prototype.hasOwnProperty.call(headers, target)) {
    raw = headers[target];
  } else {
    const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === target);
    if (!key) {
      return undefined;
    }
    raw = headers[key];
  }

  if (Array.isArray(raw)) {
    return raw.length === 1 ? raw[0].trim() : undefined;
  }
  return typeof raw === "string" ? raw.trim() : undefined;
}
