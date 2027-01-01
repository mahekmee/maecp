/**
 * Repository path normalization, glob matching, scope evaluation, and
 * sensitive-path classification.
 *
 * Pure deterministic code. No filesystem access and no Git calls. All
 * repository content and paths are treated as untrusted input.
 *
 * Supported glob syntax: `*` (within one path segment), `**` (across
 * segments, including `**` followed by a slash (matching zero or more
 * directories), and `?`.
 * Brace expansion and shell character classes are deliberately unsupported.
 */

export type PathValidationErrorCode = "empty" | "too_long" | "invalid" | "traversal" | "absolute";

export class PathValidationError extends Error {
  readonly code: PathValidationErrorCode;

  constructor(code: PathValidationErrorCode, message: string) {
    super(message);
    this.name = "PathValidationError";
    this.code = code;
  }
}

const MAX_PATH_LENGTH = 1024;
const MAX_SEGMENT_LENGTH = 255;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const DRIVE_PREFIX_PATTERN = /^[A-Za-z]:/;

/**
 * Normalize a repository-relative POSIX path.
 *
 * - Converts backslashes to forward slashes.
 * - Collapses duplicate slashes and removes `.` segments.
 * - Rejects empty paths, absolute paths, drive-letter paths, control
 *   characters, traversal (`..`), and over-long paths.
 */
export function normalizeRepoPath(input: string): string {
  if (typeof input !== "string") {
    throw new PathValidationError("invalid", "Path must be a string");
  }
  if (input.length === 0) {
    throw new PathValidationError("empty", "Path must not be empty");
  }
  if (input.length > MAX_PATH_LENGTH) {
    throw new PathValidationError("too_long", "Path exceeds the maximum length");
  }
  if (CONTROL_CHAR_PATTERN.test(input)) {
    throw new PathValidationError("invalid", "Path contains control characters");
  }

  const slashNormalized = input.replace(/\\/g, "/");

  if (slashNormalized.startsWith("/")) {
    throw new PathValidationError("absolute", "Path must be repository-relative");
  }
  if (DRIVE_PREFIX_PATTERN.test(slashNormalized)) {
    throw new PathValidationError("absolute", "Path must not contain a drive prefix");
  }

  const segments: string[] = [];
  for (const segment of slashNormalized.split("/")) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment === "..") {
      throw new PathValidationError("traversal", "Path must not contain parent-directory traversal");
    }
    if (segment.length > MAX_SEGMENT_LENGTH) {
      throw new PathValidationError("too_long", "Path segment exceeds the maximum length");
    }
    segments.push(segment);
  }

  if (segments.length === 0) {
    throw new PathValidationError("empty", "Path resolves to an empty repository path");
  }

  return segments.join("/");
}

function escapeRegExpChar(char: string): string {
  return /[\\^$.*+?()[\]{}|]/.test(char) ? `\\${char}` : char;
}

const MAX_CACHE_ENTRIES = 500;
const globCache = new Map<string, RegExp>();

/**
 * Validate a glob pattern and compile it to an anchored regular expression.
 * Throws `PathValidationError` for empty, absolute, traversal, or
 * control-character patterns.
 */
export function compileGlob(pattern: string): RegExp {
  if (typeof pattern !== "string") {
    throw new PathValidationError("invalid", "Glob pattern must be a string");
  }
  if (pattern.length === 0) {
    throw new PathValidationError("empty", "Glob pattern must not be empty");
  }
  if (pattern.length > MAX_PATH_LENGTH) {
    throw new PathValidationError("too_long", "Glob pattern exceeds the maximum length");
  }
  if (CONTROL_CHAR_PATTERN.test(pattern)) {
    throw new PathValidationError("invalid", "Glob pattern contains control characters");
  }

  let normalized = pattern.replace(/\\/g, "/");
  while (normalized.startsWith("./")) {
    normalized = normalized.slice(2);
  }
  if (normalized.startsWith("/")) {
    throw new PathValidationError("absolute", "Glob pattern must be repository-relative");
  }
  if (DRIVE_PREFIX_PATTERN.test(normalized)) {
    throw new PathValidationError("absolute", "Glob pattern must not contain a drive prefix");
  }
  for (const segment of normalized.split("/")) {
    if (segment === "..") {
      throw new PathValidationError("traversal", "Glob pattern must not contain parent-directory traversal");
    }
  }
  if (normalized.length === 0) {
    throw new PathValidationError("empty", "Glob pattern resolves to an empty path");
  }

  const cached = globCache.get(normalized);
  if (cached) {
    return cached;
  }

  let source = "^";
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];

    if (char === "*") {
      if (normalized[index + 1] === "*") {
        while (normalized[index + 1] === "*") {
          index += 1;
        }
        if (normalized[index + 1] === "/") {
          source += "(?:[^/]+/)*";
          index += 1;
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += escapeRegExpChar(char);
    }
  }
  source += "$";

  const compiled = new RegExp(source);
  if (globCache.size >= MAX_CACHE_ENTRIES) {
    globCache.clear();
  }
  globCache.set(normalized, compiled);
  return compiled;
}

/** Return true when a repository-relative path matches a glob pattern. */
export function matchesPathPattern(repoPath: string, pattern: string): boolean {
  const normalizedPath = normalizeRepoPath(repoPath);
  return compileGlob(pattern).test(normalizedPath);
}

export interface ScopeEvaluation {
  /** Normalized files that match at least one declared scope pattern. */
  inScope: string[];
  /** Normalized files that match no declared scope pattern. */
  outOfScope: string[];
  /** Original entries that could not be normalized as safe repository paths. */
  invalidPaths: string[];
}

/**
 * Partition changed files against a declared scope.
 *
 * An empty declared scope means nothing is in scope: every valid changed file
 * is out of scope and therefore requires explicit handling.
 */
export function findOutOfScopeFiles(
  changedFiles: readonly string[],
  declaredScope: readonly string[],
): ScopeEvaluation {
  const compiledScope = declaredScope.map((pattern) => compileGlob(pattern));
  const seen = new Set<string>();
  const inScope: string[] = [];
  const outOfScope: string[] = [];
  const invalidPaths: string[] = [];

  for (const entry of changedFiles) {
    let normalized: string;
    try {
      normalized = normalizeRepoPath(entry);
    } catch {
      invalidPaths.push(typeof entry === "string" ? entry.slice(0, 200) : String(entry));
      continue;
    }
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);

    if (compiledScope.some((pattern) => pattern.test(normalized))) {
      inScope.push(normalized);
    } else {
      outOfScope.push(normalized);
    }
  }

  return { inScope, outOfScope, invalidPaths };
}

/**
 * Default paths where any change is treated as security-sensitive and
 * requires an explicit, revision-bound human approval even when the path is
 * inside the declared task scope.
 */
export const DEFAULT_SENSITIVE_PATTERNS: readonly string[] = [
  ".github/**",
  "CODEOWNERS",
  "**/CODEOWNERS",
  ".env",
  ".env.*",
  "**/.env",
  "**/.env.*",
  "**/*.pem",
  "**/*.key",
  "**/*.p12",
  "**/id_rsa",
  "**/id_ed25519",
  "**/.npmrc",
  "deploy/**",
  "infra/**",
  "Dockerfile",
  "**/Dockerfile",
  "**/Dockerfile.*",
  "docker-compose.yml",
  "docker-compose.yaml",
  "**/docker-compose.yml",
  "**/docker-compose.yaml",
  "migrations/**",
  "packages/db/migrations/**",
  "pnpm-lock.yaml",
  "**/pnpm-lock.yaml",
  "package-lock.json",
  "**/package-lock.json",
  "yarn.lock",
  "**/yarn.lock",
];

/** Non-secret template files that are explicitly safe despite matching a sensitive pattern. */
export const SENSITIVE_PATH_EXCEPTIONS: readonly string[] = [
  ".env.example",
  ".env.sample",
  "**/.env.example",
  "**/.env.sample",
];

const DEFAULT_SENSITIVE_REGEXES: readonly RegExp[] = DEFAULT_SENSITIVE_PATTERNS.map(compileGlob);
const EXCEPTION_REGEXES: readonly RegExp[] = SENSITIVE_PATH_EXCEPTIONS.map(compileGlob);

/**
 * Return true when a repository path is considered sensitive and requires
 * human approval for modification. Additional org-specific patterns are
 * appended to the defaults. `.env.example` / `.env.sample` are allowed.
 */
export function isSensitivePath(repoPath: string, extraPatterns: readonly string[] = []): boolean {
  const normalized = normalizeRepoPath(repoPath);

  if (EXCEPTION_REGEXES.some((pattern) => pattern.test(normalized))) {
    return false;
  }
  if (DEFAULT_SENSITIVE_REGEXES.some((pattern) => pattern.test(normalized))) {
    return true;
  }
  return extraPatterns.some((pattern) => compileGlob(pattern).test(normalized));
}

/** True for paths inside the Git internal directory, which agents must never modify. */
export function isGitInternalPath(repoPath: string): boolean {
  const normalized = normalizeRepoPath(repoPath);
  return normalized === ".git" || normalized.startsWith(".git/");
}
