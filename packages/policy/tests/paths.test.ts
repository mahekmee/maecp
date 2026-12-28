import { describe, expect, it } from "vitest";
import {
  compileGlob,
  findOutOfScopeFiles,
  isGitInternalPath,
  isSensitivePath,
  matchesPathPattern,
  normalizeRepoPath,
  PathValidationError,
} from "../src/index";

describe("normalizeRepoPath", () => {
  it.each([
    ["src/index.ts", "src/index.ts"],
    ["src\\utils\\file.ts", "src/utils/file.ts"],
    ["./src/./index.ts", "src/index.ts"],
    ["src//nested///file.ts", "src/nested/file.ts"],
    ["README.md", "README.md"],
    ["docs/.env.example", "docs/.env.example"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(normalizeRepoPath(input)).toBe(expected);
  });

  it.each([
    ["empty", ""],
    ["absolute POSIX", "/etc/passwd"],
    ["absolute Windows", "C:\\Windows\\system.ini"],
    ["drive-relative", "C:secret.txt"],
    ["traversal", "src/../../etc/passwd"],
    ["leading traversal", "../secret"],
    ["dot-dot segment", "src/.."],
    ["NUL byte", "src/index.ts\u0000.png"],
    ["newline", "src/index.ts\n"],
  ])("rejects %s", (_label, input) => {
    expect(() => normalizeRepoPath(input)).toThrow(PathValidationError);
  });

  it("rejects empty and over-long paths with distinct codes", () => {
    try {
      normalizeRepoPath("./");
    } catch (error) {
      expect((error as PathValidationError).code).toBe("empty");
    }
    try {
      normalizeRepoPath(`${"a".repeat(1025)}`);
    } catch (error) {
      expect((error as PathValidationError).code).toBe("too_long");
    }
  });
});

describe("glob matching", () => {
  it.each([
    ["src/a.ts", "src/**", true],
    ["src/deep/a.ts", "src/**", true],
    ["src2/a.ts", "src/**", false],
    ["src/a.ts", "src/*.ts", true],
    ["src/deep/a.ts", "src/*.ts", false],
    ["a.ts", "**/*.ts", true],
    ["x/y/a.ts", "**/*.ts", true],
    ["a.tsx", "**/*.ts", false],
    ["README.md", "*.md", true],
    ["docs/README.md", "*.md", false],
    ["docs/README.md", "**/*.md", true],
    ["docs/guide/setup.md", "docs/**/*.md", true],
    ["docs/setup.md", "docs/**/*.md", true],
    ["docs/setup.md", "docs/*.md", true],
    ["docs/a/setup.md", "docs/*.md", false],
    ["src/a1.ts", "src/a?.ts", true],
    ["src/a10.ts", "src/a?.ts", false],
    ["src/a.b.ts", "src/a.b.ts", true],
    ["src/axb.ts", "src/a.b.ts", false],
    ["anything/file.txt", "**", true],
    ["src/a.ts", "src/{a,b}.ts", false],
  ])("%s matches %s -> %s", (path, pattern, expected) => {
    expect(matchesPathPattern(path, pattern)).toBe(expected);
  });

  it("rejects unsafe or invalid glob patterns", () => {
    expect(() => compileGlob("")).toThrow(PathValidationError);
    expect(() => compileGlob("../**")).toThrow(PathValidationError);
    expect(() => compileGlob("/etc/**")).toThrow(PathValidationError);
    expect(() => compileGlob("src/\u0000/**")).toThrow(PathValidationError);
  });
});

describe("findOutOfScopeFiles", () => {
  it("partitions in-scope and out-of-scope files", () => {
    const result = findOutOfScopeFiles(
      ["src/components/Header.tsx", "README.md", "src/index.ts"],
      ["src/**"],
    );

    expect(result.inScope).toEqual(["src/components/Header.tsx", "src/index.ts"]);
    expect(result.outOfScope).toEqual(["README.md"]);
    expect(result.invalidPaths).toEqual([]);
  });

  it("treats an empty declared scope as nothing in scope", () => {
    const result = findOutOfScopeFiles(["src/index.ts"], []);
    expect(result.inScope).toEqual([]);
    expect(result.outOfScope).toEqual(["src/index.ts"]);
  });

  it("deduplicates normalized paths and reports invalid paths", () => {
    const result = findOutOfScopeFiles(
      ["src/a.ts", "./src/a.ts", "../etc/passwd", "src/b.ts"],
      ["src/**"],
    );

    expect(result.inScope).toEqual(["src/a.ts", "src/b.ts"]);
    expect(result.invalidPaths).toEqual(["../etc/passwd"]);
  });

  it("throws on an invalid scope pattern", () => {
    expect(() => findOutOfScopeFiles(["src/a.ts"], ["../outside/**"])).toThrow(PathValidationError);
  });
});

describe("sensitive path classification", () => {
  it.each([
    [".github/workflows/ci.yml", true],
    [".github/actions/checkout/action.yml", true],
    ["CODEOWNERS", true],
    ["docs/CODEOWNERS", true],
    [".env", true],
    ["apps/api/.env.production", true],
    ["deploy/compose/docker-compose.yml", true],
    ["infra/main.tf", true],
    ["Dockerfile", true],
    ["apps/api/Dockerfile", true],
    ["packages/db/migrations/002_add.sql", true],
    ["pnpm-lock.yaml", true],
    ["packages/web/pnpm-lock.yaml", true],
    [".npmrc", true],
    ["certs/server.pem", true],
    ["keys/private.key", true],
    ["src/index.ts", false],
    ["README.md", false],
    [".env.example", false],
    ["apps/api/.env.sample", false],
    [".github/README.md", true],
  ])("%s sensitive -> %s", (path, expected) => {
    expect(isSensitivePath(path)).toBe(expected);
  });

  it("supports additional org-specific sensitive patterns", () => {
    expect(isSensitivePath("billing/rates.ts")).toBe(false);
    expect(isSensitivePath("billing/rates.ts", ["billing/**"])).toBe(true);
  });

  it("flags .git internals", () => {
    expect(isGitInternalPath(".git/config")).toBe(true);
    expect(isGitInternalPath(".git")).toBe(true);
    expect(isGitInternalPath("src/.gitignore")).toBe(false);
    expect(isGitInternalPath(".github/workflows/ci.yml")).toBe(false);
  });
});
