import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  computeGitHubSignature,
  decryptSecret,
  encryptSecret,
  generateApiToken,
  hashApiToken,
  parseEncryptionKey,
  redactSecrets,
  redactValue,
  SecretCryptoError,
  sha256Hex,
  timingSafeEqualBytes,
  verifyGitHubSignature,
  type EncryptionKey,
} from "../src/index";

const SECRET_CANARY = "ghp_ThisIsASecretCanaryValue1234567890abcd";
const RAW_BODY = Buffer.from(JSON.stringify({ zen: "Keep it logically awesome.", hook_id: 42 }), "utf8");

function makeKey(keyId = "v1"): EncryptionKey {
  return parseEncryptionKey(randomBytes(32).toString("base64"), keyId);
}

describe("GitHub webhook signatures", () => {
  it("accepts a valid HMAC-SHA256 signature over the exact raw body", () => {
    const secret = "test-webhook-secret";
    const signature = computeGitHubSignature(RAW_BODY, secret);

    expect(signature).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(verifyGitHubSignature(RAW_BODY, signature, secret)).toBe(true);
  });

  it("rejects a signature when the body changes by one byte", () => {
    const secret = "test-webhook-secret";
    const signature = computeGitHubSignature(RAW_BODY, secret);
    const tampered = Buffer.from(RAW_BODY);
    tampered[tampered.length - 1] ^= 0x01;

    expect(verifyGitHubSignature(tampered, signature, secret)).toBe(false);
  });

  it("rejects the wrong secret", () => {
    const signature = computeGitHubSignature(RAW_BODY, "secret-a");
    expect(verifyGitHubSignature(RAW_BODY, signature, "secret-b")).toBe(false);
  });

  it.each([
    ["missing header", undefined],
    ["null header", null],
    ["empty header", ""],
    ["missing prefix", `sha1=${sha256Hex(RAW_BODY)}`],
    ["truncated digest", "sha256=abcd"],
    ["too-long digest", `sha256=${"0".repeat(65)}`],
    ["non-hex digest", `sha256=${"z".repeat(64)}`],
    ["sha256= only", "sha256="],
  ])("returns false for %s", (_label, header) => {
    expect(verifyGitHubSignature(RAW_BODY, header as string | undefined, "secret")).toBe(false);
  });

  it("returns false when the secret is empty or missing", () => {
    const signature = computeGitHubSignature(RAW_BODY, "secret");
    expect(verifyGitHubSignature(RAW_BODY, signature, "")).toBe(false);
    expect(verifyGitHubSignature(RAW_BODY, signature, undefined)).toBe(false);
  });

  it("accepts uppercase hex with the required lowercase prefix, but rejects an uppercase prefix", () => {
    const secret = "case-secret";
    const signature = computeGitHubSignature(RAW_BODY, secret);
    const upperHex = `sha256=${signature.slice("sha256=".length).toUpperCase()}`;
    expect(verifyGitHubSignature(RAW_BODY, upperHex, secret)).toBe(true);
    expect(verifyGitHubSignature(RAW_BODY, signature.toUpperCase(), secret)).toBe(false);
  });

  it("does not accept a JSON re-serialization of the body", () => {
    const secret = "reserialize-secret";
    const signature = computeGitHubSignature(RAW_BODY, secret);
    const reserialized = Buffer.from(JSON.stringify(JSON.parse(RAW_BODY.toString("utf8")), null, 2));
    expect(verifyGitHubSignature(reserialized, signature, secret)).toBe(false);
  });
});

describe("hashing and token generation", () => {
  it("hashes deterministically with SHA-256", () => {
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("compares equal-length buffers in constant time helper", () => {
    expect(timingSafeEqualBytes(Buffer.from([1, 2]), Buffer.from([1, 2]))).toBe(true);
    expect(timingSafeEqualBytes(Buffer.from([1, 2]), Buffer.from([1, 3]))).toBe(false);
    expect(timingSafeEqualBytes(Buffer.from([1, 2]), Buffer.from([1]))).toBe(false);
  });

  it("generates a 256-bit token whose prefix and hash do not reveal the token", () => {
    const generated = generateApiToken();

    expect(generated.token.startsWith("maecp_pat_")).toBe(true);
    expect(generated.token.length).toBeGreaterThanOrEqual(50);
    expect(generated.tokenPrefix.startsWith("maecp_pat_")).toBe(true);
    expect(generated.tokenPrefix.length).toBeLessThan(generated.token.length);
    expect(generated.token.startsWith(generated.tokenPrefix)).toBe(true);
    expect(generated.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(generated.tokenHash).not.toContain(generated.token);
    expect(hashApiToken(generated.token)).toBe(generated.tokenHash);
  });

  it("domain-separates the token hash from a plain SHA-256", () => {
    const token = "maecp_pat_example-token-value";
    expect(hashApiToken(token)).not.toBe(sha256Hex(token));
  });

  it("generates unique tokens", () => {
    const tokens = new Set(Array.from({ length: 20 }, () => generateApiToken().token));
    expect(tokens.size).toBe(20);
  });

  it("rejects weak key sizes and invalid prefixes", () => {
    expect(() => generateApiToken({ byteLength: 8 })).toThrow(/byteLength/);
    expect(() => generateApiToken({ prefix: "Bad Prefix" })).toThrow(/prefix/);
  });
});

describe("AES-256-GCM secret encryption", () => {
  const AAD = "org:org-1:agent_credential:cred-1";

  it("round-trips a secret with matching key and AAD", () => {
    const key = makeKey();
    const envelope = encryptSecret("sk-ant-example-secret", key, AAD);

    expect(envelope.v).toBe(1);
    expect(envelope.algorithm).toBe("aes-256-gcm");
    expect(envelope.keyId).toBe("v1");
    expect(envelope.ciphertext).not.toContain("sk-ant-example-secret");
    expect(decryptSecret(envelope, [key], AAD)).toBe("sk-ant-example-secret");
  });

  it("uses a fresh nonce per encryption", () => {
    const key = makeKey();
    const first = encryptSecret("same-secret", key, AAD);
    const second = encryptSecret("same-secret", key, AAD);

    expect(first.nonce).not.toBe(second.nonce);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it("rejects decryption with the wrong AAD", () => {
    const key = makeKey();
    const envelope = encryptSecret("secret", key, AAD);

    expect(() => decryptSecret(envelope, [key], "org:org-2:agent_credential:cred-1")).toThrow(
      SecretCryptoError,
    );
    try {
      decryptSecret(envelope, [key], "org:org-2:agent_credential:cred-1");
    } catch (error) {
      expect((error as SecretCryptoError).code).toBe("authentication_failed");
    }
  });

  it("rejects tampered ciphertext and tampered auth tags", () => {
    const key = makeKey();
    const envelope = encryptSecret("secret", key, AAD);

    const ciphertextBytes = Buffer.from(envelope.ciphertext, "base64url");
    ciphertextBytes[0] ^= 0x01;
    expect(() =>
      decryptSecret({ ...envelope, ciphertext: ciphertextBytes.toString("base64url") }, [key], AAD),
    ).toThrow(SecretCryptoError);

    const tagBytes = Buffer.from(envelope.authTag, "base64url");
    tagBytes[0] ^= 0x01;
    expect(() =>
      decryptSecret({ ...envelope, authTag: tagBytes.toString("base64url") }, [key], AAD),
    ).toThrow(SecretCryptoError);
  });

  it("supports key rotation: decrypts old ciphertext via keyId while encrypting with the new key", () => {
    const oldKey = makeKey("v1");
    const newKey = makeKey("v2");
    const legacy = encryptSecret("legacy-secret", oldKey, AAD);
    const current = encryptSecret("current-secret", newKey, AAD);

    expect(legacy.keyId).toBe("v1");
    expect(current.keyId).toBe("v2");
    expect(decryptSecret(legacy, [newKey, oldKey], AAD)).toBe("legacy-secret");
    expect(decryptSecret(current, [newKey, oldKey], AAD)).toBe("current-secret");
  });

  it("fails cleanly for an unknown key identifier", () => {
    const envelope = encryptSecret("secret", makeKey("v1"), AAD);
    try {
      decryptSecret(envelope, [makeKey("v2")], AAD);
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(SecretCryptoError);
      expect((error as SecretCryptoError).code).toBe("unknown_key");
    }
  });

  it("rejects empty AAD, empty plaintext, and invalid envelope shapes", () => {
    const key = makeKey();

    expect(() => encryptSecret("secret", key, "")).toThrow(/additional data/i);
    expect(() => encryptSecret("", key, AAD)).toThrow(/plaintext/i);
    expect(() => decryptSecret({ ...encryptSecret("secret", key, AAD), v: 2 as never }, [key], AAD)).toThrow(
      /malformed/i,
    );
    expect(() =>
      decryptSecret({ ...encryptSecret("secret", key, AAD), nonce: "not-base64!!" }, [key], AAD),
    ).toThrow(/encoding/i);
  });

  it("does not leak plaintext through error messages", () => {
    const key = makeKey();
    const envelope = encryptSecret(SECRET_CANARY, key, AAD);
    try {
      decryptSecret(envelope, [makeKey("v2")], AAD);
    } catch (error) {
      expect((error as Error).message).not.toContain(SECRET_CANARY);
    }
  });

  it("parses only base64 values that decode to exactly 32 bytes", () => {
    expect(() => parseEncryptionKey("not base64")).toThrow(SecretCryptoError);
    expect(() => parseEncryptionKey(randomBytes(16).toString("base64"))).toThrow(/32 bytes/);
    expect(parseEncryptionKey(randomBytes(32).toString("base64"), "v7").keyId).toBe("v7");
  });

  it("rejects keys that are not 32 bytes at use time", () => {
    const badKey: EncryptionKey = { keyId: "v1", key: randomBytes(16) };
    expect(() => encryptSecret("secret", badKey, AAD)).toThrow(/32 bytes/);
  });
});

describe("secret redaction", () => {
  it("redacts GitHub tokens, bearer headers, PEM blocks, and key/value secrets", () => {
    const input = [
      `token=${SECRET_CANARY}`,
      "Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345",
      "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAexample\n-----END RSA PRIVATE KEY-----",
      "postgres://user:supersecret@db.internal:5432/maecp",
      '{"client_secret":"very-secret-value"}',
    ].join("\n");

    const output = redactSecrets(input);

    expect(output).not.toContain(SECRET_CANARY);
    expect(output).not.toContain("abcdefghijklmnopqrstuvwxyz012345");
    expect(output).not.toContain("MIIEowIBAAKCAQEAexample");
    expect(output).not.toContain("supersecret");
    expect(output).not.toContain("very-secret-value");
    expect(output).toContain("[REDACTED]");
    expect(output).toContain("[REDACTED_PRIVATE_KEY]");
    expect(output).toContain("postgres://user:[REDACTED]@db.internal:5432/maecp");
  });

  it("leaves ordinary text untouched", () => {
    const text = "Attempt 3 failed: 2 tests failed in packages/policy. Retry queued for 12:00 UTC.";
    expect(redactSecrets(text)).toBe(text);
  });

  it("redacts sensitive object keys recursively while preserving safe metadata", () => {
    const redacted = redactValue({
      deliveryId: "delivery-123",
      event: "pull_request",
      authorization: `Bearer ${SECRET_CANARY}`,
      nested: {
        accessToken: "access-token-value",
        password: "hunter2-password",
        inputTokens: 1234,
        outputTokens: 567,
        message: `failed with ${SECRET_CANARY}`,
      },
      list: [{ webhookSecret: "hidden" }, "safe"],
    }) as Record<string, any>;

    expect(redacted.deliveryId).toBe("delivery-123");
    expect(redacted.authorization).toBe("[REDACTED]");
    expect(redacted.nested.accessToken).toBe("[REDACTED]");
    expect(redacted.nested.password).toBe("[REDACTED]");
    expect(redacted.nested.inputTokens).toBe(1234);
    expect(redacted.nested.outputTokens).toBe(567);
    expect(redacted.nested.message).not.toContain(SECRET_CANARY);
    expect(redacted.list[0].webhookSecret).toBe("[REDACTED]");
    expect(redacted.list[1]).toBe("safe");
  });

  it("guards against cycles, deep nesting, and oversized values", () => {
    const cyclic: Record<string, unknown> = { name: "root" };
    cyclic.self = cyclic;

    expect((redactValue(cyclic) as Record<string, unknown>).self).toBe("[CIRCULAR]");

    const deep = { a: { b: { c: { d: { e: { f: { g: "deep-value" } } } } } } };
    expect(JSON.stringify(redactValue(deep, { maxDepth: 3 }))).toContain("[TRUNCATED]");

    const long = "x".repeat(100);
    const truncated = redactValue(long, { maxStringLength: 10 }) as string;
    expect(truncated).toBe("xxxxxxxxxx…[TRUNCATED]");
  });

  it("never emits a secret canary for nested error objects", () => {
    const error = new Error(`upstream rejected ${SECRET_CANARY}`);
    const output = JSON.stringify(redactValue({ error }));
    expect(output).not.toContain(SECRET_CANARY);
  });
});
