/**
 * MAECP Crypto — secret handling primitives for the platform.
 *
 * This package contains the security primitives that every trust boundary
 * depends on. It has no database, network, or provider imports so it can be
 * audited and tested in isolation.
 *
 * Contracts (technical.md §10.2, §13):
 * - GitHub webhook signatures are HMAC-SHA256 over the exact raw body and are
 *   compared in constant time.
 * - Stored credentials use AES-256-GCM with a per-record random nonce, a key
 *   identifier, and authenticated additional data (AAD) binding purpose and
 *   record identity.
 * - API tokens are random (>= 256 bits), shown once, and stored as a
 *   domain-separated hash with a prefix for lookup.
 * - Redaction is defense in depth: known secret shapes and sensitive keys are
 *   removed before values reach logs, events, audit records, or errors.
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";

// ============================================================
// Hashing and constant-time comparison
// ============================================================

/** Lowercase SHA-256 hex digest of a UTF-8 string or binary buffer. */
export function sha256Hex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Constant-time equality for two same-length byte buffers. */
export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

// ============================================================
// GitHub webhook signatures
// ============================================================

export const GITHUB_SIGNATURE_PREFIX = "sha256=";
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/i;

/**
 * Compute the `X-Hub-Signature-256` header value for a raw request body.
 * Exported for tests and verification tooling; never log the result.
 */
export function computeGitHubSignature(rawBody: Uint8Array, secret: string): string {
  const digest = createHmac("sha256", secret).update(rawBody).digest("hex");
  return `${GITHUB_SIGNATURE_PREFIX}${digest}`;
}

/**
 * Verify a GitHub `X-Hub-Signature-256` header against the raw body.
 *
 * Returns false (never throws) for missing/malformed headers, an empty
 * secret, or a mismatch. The caller must pass the exact bytes received on the
 * wire, before any JSON parsing or re-serialization.
 */
export function verifyGitHubSignature(
  rawBody: Uint8Array,
  signatureHeader: string | undefined | null,
  secret: string | undefined | null,
): boolean {
  if (!secret || !signatureHeader || !rawBody) {
    return false;
  }
  if (!signatureHeader.startsWith(GITHUB_SIGNATURE_PREFIX)) {
    return false;
  }
  const providedHex = signatureHeader.slice(GITHUB_SIGNATURE_PREFIX.length);
  if (!SHA256_HEX_PATTERN.test(providedHex)) {
    return false;
  }

  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const provided = Buffer.from(providedHex, "hex");
  return timingSafeEqualBytes(expected, provided);
}

// ============================================================
// API tokens
// ============================================================

const API_TOKEN_PREFIX_PATTERN = /^[a-z][a-z0-9_]{0,15}$/;

export interface GeneratedApiToken {
  /** Full token. Show once to the user and never persist or log it. */
  token: string;
  /** Indexable, non-secret prefix used to locate the stored hash. */
  tokenPrefix: string;
  /** Domain-separated SHA-256 hash to persist. */
  tokenHash: string;
}

/**
 * Hash an API token for storage. Domain separation prevents a token hash from
 * matching a plain SHA-256 of the same bytes used elsewhere.
 */
export function hashApiToken(token: string): string {
  return createHash("sha256")
    .update("maecp.api_token.v1\u0000")
    .update(token, "utf8")
    .digest("hex");
}

/**
 * Generate a random API token with >= 256 bits of entropy by default.
 * `tokenPrefix` is safe to store and display for lookup; `token` is not.
 */
export function generateApiToken(options?: {
  prefix?: string;
  byteLength?: number;
}): GeneratedApiToken {
  const prefix = options?.prefix ?? "maecp_pat";
  const byteLength = options?.byteLength ?? 32;

  if (!API_TOKEN_PREFIX_PATTERN.test(prefix)) {
    throw new Error("API token prefix must be 1-16 lowercase alphanumeric/underscore characters");
  }
  if (!Number.isInteger(byteLength) || byteLength < 32 || byteLength > 128) {
    throw new Error("API token byteLength must be an integer between 32 and 128");
  }

  const body = randomBytes(byteLength).toString("base64url");
  const token = `${prefix}_${body}`;
  return {
    token,
    tokenPrefix: `${prefix}_${body.slice(0, 8)}`,
    tokenHash: hashApiToken(token),
  };
}

// ============================================================
// Authenticated encryption for stored credentials
// ============================================================

export interface EncryptionKey {
  keyId: string;
  /** Exactly 32 bytes (AES-256). */
  key: Buffer;
}

export const EncryptedSecretEnvelopeSchema = z.object({
  v: z.literal(1),
  algorithm: z.literal("aes-256-gcm"),
  keyId: z.string().min(1).max(64),
  nonce: z.string(),
  ciphertext: z.string(),
  authTag: z.string(),
});

export type EncryptedSecretEnvelope = z.infer<typeof EncryptedSecretEnvelopeSchema>;

export type SecretCryptoErrorCode =
  | "invalid_key"
  | "invalid_aad"
  | "invalid_plaintext"
  | "invalid_envelope"
  | "unknown_key"
  | "authentication_failed";

export class SecretCryptoError extends Error {
  readonly code: SecretCryptoErrorCode;

  constructor(code: SecretCryptoErrorCode, message: string) {
    super(message);
    this.name = "SecretCryptoError";
    this.code = code;
  }
}

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]*$/;
const AES_GCM_NONCE_BYTES = 12;
const AES_GCM_TAG_BYTES = 16;
const AES_256_KEY_BYTES = 32;

function assertUsableKey(key: EncryptionKey): void {
  if (!key.keyId || key.keyId.length > 64) {
    throw new SecretCryptoError("invalid_key", "Encryption key identifier must be 1-64 characters");
  }
  if (!Buffer.isBuffer(key.key) || key.key.length !== AES_256_KEY_BYTES) {
    throw new SecretCryptoError("invalid_key", "Encryption key must be exactly 32 bytes");
  }
}

/**
 * Parse a base64-encoded 32-byte key from configuration. Throws a secret-free
 * error when the value is malformed.
 */
export function parseEncryptionKey(base64Key: string, keyId = "v1"): EncryptionKey {
  if (typeof base64Key !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64Key)) {
    throw new SecretCryptoError("invalid_key", "Encryption key must be a base64-encoded 32-byte value");
  }
  const decoded = Buffer.from(base64Key, "base64");
  if (decoded.length !== AES_256_KEY_BYTES) {
    throw new SecretCryptoError("invalid_key", "Encryption key must decode to exactly 32 bytes");
  }
  const key: EncryptionKey = { keyId, key: decoded };
  assertUsableKey(key);
  return key;
}

/**
 * Encrypt a secret with AES-256-GCM.
 *
 * @param plaintext UTF-8 secret value.
 * @param key 32-byte key with its identifier.
 * @param aad Non-empty authenticated context, e.g. `org:<id>:agent_credential:<id>`.
 */
export function encryptSecret(
  plaintext: string,
  key: EncryptionKey,
  aad: string,
): EncryptedSecretEnvelope {
  assertUsableKey(key);
  if (typeof aad !== "string" || aad.length === 0) {
    throw new SecretCryptoError("invalid_aad", "Authenticated additional data must be a non-empty string");
  }
  if (typeof plaintext !== "string" || plaintext.length === 0) {
    throw new SecretCryptoError("invalid_plaintext", "Secret plaintext must be a non-empty string");
  }

  const nonce = randomBytes(AES_GCM_NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key.key, nonce);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    v: 1,
    algorithm: "aes-256-gcm",
    keyId: key.keyId,
    nonce: nonce.toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
    authTag: authTag.toString("base64url"),
  };
}

/**
 * Decrypt an AES-256-GCM secret envelope. Supports key rotation by selecting
 * the key whose `keyId` matches the envelope. Any tampering, AAD mismatch, or
 * wrong key raises a secret-free `SecretCryptoError`.
 */
export function decryptSecret(
  envelope: EncryptedSecretEnvelope,
  keys: readonly EncryptionKey[],
  aad: string,
): string {
  if (typeof aad !== "string" || aad.length === 0) {
    throw new SecretCryptoError("invalid_aad", "Authenticated additional data must be a non-empty string");
  }

  const parsed = EncryptedSecretEnvelopeSchema.safeParse(envelope);
  if (!parsed.success) {
    throw new SecretCryptoError("invalid_envelope", "Encrypted secret envelope is malformed");
  }
  const { keyId, nonce, ciphertext, authTag } = parsed.data;

  if (
    !BASE64URL_PATTERN.test(nonce) ||
    !BASE64URL_PATTERN.test(ciphertext) ||
    !BASE64URL_PATTERN.test(authTag)
  ) {
    throw new SecretCryptoError("invalid_envelope", "Encrypted secret envelope contains invalid encoding");
  }

  const nonceBytes = Buffer.from(nonce, "base64url");
  const tagBytes = Buffer.from(authTag, "base64url");
  const ciphertextBytes = Buffer.from(ciphertext, "base64url");

  if (nonceBytes.length !== AES_GCM_NONCE_BYTES || tagBytes.length !== AES_GCM_TAG_BYTES) {
    throw new SecretCryptoError("invalid_envelope", "Encrypted secret envelope has an invalid nonce or auth tag length");
  }
  if (ciphertextBytes.length === 0) {
    throw new SecretCryptoError("invalid_envelope", "Encrypted secret envelope has no ciphertext");
  }

  const key = keys.find((candidate) => candidate.keyId === keyId);
  if (!key) {
    throw new SecretCryptoError("unknown_key", "No encryption key is available for this ciphertext key identifier");
  }
  assertUsableKey(key);

  try {
    const decipher = createDecipheriv("aes-256-gcm", key.key, nonceBytes);
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tagBytes);
    const plaintext = Buffer.concat([decipher.update(ciphertextBytes), decipher.final()]);
    return plaintext.toString("utf8");
  } catch {
    throw new SecretCryptoError(
      "authentication_failed",
      "Encrypted secret could not be authenticated (wrong key, wrong context, or tampered ciphertext)",
    );
  }
}

// ============================================================
// Redaction
// ============================================================

const SECRET_REPLACEMENT_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  // PEM private key blocks (any label ending in PRIVATE KEY).
  [
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    "[REDACTED_PRIVATE_KEY]",
  ],
  // Credentials embedded in URLs.
  [/\b([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, "$1$2:[REDACTED]@"],
  // GitHub tokens (classic, fine-grained, OAuth, user-to-server, refresh).
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[REDACTED]"],
  // AWS access key identifiers.
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, "[REDACTED]"],
  // Common provider API key shapes.
  [/\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g, "[REDACTED]"],
  // Authorization header values.
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, "$1 [REDACTED]"],
  // JSON-style secret properties: "token": "value".
  [
    /("(?:api[_-]?key|apikey|secret|secret[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|id[_-]?token|token|password|passwd|private[_-]?key|encryption[_-]?key|webhook[_-]?secret|session[_-]?secret)"\s*:\s*")([^"]{4,})(")/gi,
    "$1[REDACTED]$3",
  ],
  // key=value or key: value forms.
  [
    /\b((?:api[_-]?key|apikey|secret(?:[_-]?key)?|client[_-]?secret|access[_-]?token|refresh[_-]?token|token|password|passwd|private[_-]?key|encryption[_-]?key|webhook[_-]?secret|session[_-]?secret)\s*[:=]\s*)(["']?)([^\s"'`,;]{4,})\2/gi,
    "$1$2[REDACTED]$2",
  ],
];

/**
 * Redact known secret shapes from a string. Best-effort defense in depth; do
 * not rely on it as the only control for secrets you should never collect.
 */
export function redactSecrets(input: string): string {
  let result = input;
  for (const [pattern, replacement] of SECRET_REPLACEMENT_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

const DEFAULT_SENSITIVE_KEYS = new Set([
  "accesstoken",
  "apikey",
  "apikeyid",
  "authorization",
  "authtag",
  "clientsecret",
  "cookie",
  "credential",
  "credentials",
  "ciphertext",
  "encryptedpayload",
  "encryptionkey",
  "idtoken",
  "nonce",
  "passphrase",
  "password",
  "passwd",
  "privatekey",
  "proxyauthorization",
  "refreshtoken",
  "secret",
  "secretaccesskey",
  "secretkey",
  "sessionsecret",
  "setcookie",
  "token",
  "webhooksecret",
]);

function isSensitiveKey(key: string, extra: ReadonlySet<string>): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (extra.has(normalized) || DEFAULT_SENSITIVE_KEYS.has(normalized)) {
    return true;
  }
  // Suffix rules catch names like "databasePassword" or "githubToken" while
  // leaving counters such as "inputTokens" / "maxTokens" intact.
  return (
    /(secret|password|passwd|privatekey|credential|credentials|apikey)$/.test(normalized) ||
    /(^|[a-z])(token|secret|password)$/.test(normalized) && !/tokens$/.test(normalized)
  );
}

export interface RedactOptions {
  /** Maximum object/array nesting before values become "[TRUNCATED]". Default 6. */
  maxDepth?: number;
  /** Maximum string length before truncation. Default 4000. */
  maxStringLength?: number;
  /** Maximum array items kept. Default 50. */
  maxArrayItems?: number;
  /** Maximum object keys kept. Default 100. */
  maxObjectKeys?: number;
  /** Additional key names (normalized to lowercase alphanumeric) treated as secret. */
  sensitiveKeys?: readonly string[];
}

/**
 * Recursively redact a value for logs, events, audit metadata, or error
 * details. Handles cycles, caps depth/size, redacts sensitive keys, and
 * scrubs secret shapes from every string.
 */
export function redactValue(value: unknown, options: RedactOptions = {}): unknown {
  const maxDepth = options.maxDepth ?? 6;
  const maxStringLength = options.maxStringLength ?? 4000;
  const maxArrayItems = options.maxArrayItems ?? 50;
  const maxObjectKeys = options.maxObjectKeys ?? 100;
  const extraKeys = new Set(
    (options.sensitiveKeys ?? []).map((key) => key.toLowerCase().replace(/[^a-z0-9]/g, "")),
  );
  const seen = new WeakSet<object>();

  const visit = (current: unknown, depth: number): unknown => {
    if (current === null || current === undefined) {
      return current;
    }
    if (typeof current === "string") {
      const redacted = redactSecrets(current);
      return redacted.length > maxStringLength
        ? `${redacted.slice(0, maxStringLength)}…[TRUNCATED]`
        : redacted;
    }
    if (typeof current === "number" || typeof current === "boolean") {
      return current;
    }
    if (typeof current === "bigint") {
      return current.toString();
    }
    if (typeof current === "function" || typeof current === "symbol") {
      return "[UNSERIALIZABLE]";
    }
    if (current instanceof Date) {
      return current.toISOString();
    }
    if (current instanceof Error) {
      return {
        name: current.name,
        message: redactSecrets(current.message),
      };
    }
    if (depth >= maxDepth) {
      return "[TRUNCATED]";
    }
    if (typeof current === "object") {
      if (seen.has(current)) {
        return "[CIRCULAR]";
      }
      seen.add(current);

      if (Array.isArray(current)) {
        const limited = current.slice(0, maxArrayItems).map((item) => visit(item, depth + 1));
        if (current.length > maxArrayItems) {
          limited.push(`[TRUNCATED ${current.length - maxArrayItems} ITEMS]`);
        }
        return limited;
      }

      const entries = Object.entries(current as Record<string, unknown>);
      const result: Record<string, unknown> = {};
      for (const [key, entry] of entries.slice(0, maxObjectKeys)) {
        result[key] = isSensitiveKey(key, extraKeys) ? "[REDACTED]" : visit(entry, depth + 1);
      }
      if (entries.length > maxObjectKeys) {
        result["[TRUNCATED_KEYS]"] = entries.length - maxObjectKeys;
      }
      return result;
    }
    return "[UNSERIALIZABLE]";
  };

  return visit(value, 0);
}
