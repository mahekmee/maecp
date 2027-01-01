/**
 * @maecp/runner — environment scrubbing and runner spec builders (pure).
 *
 * Implements ADR-017 boundaries without spawning processes or containers.
 * Actual process/container execution must live behind an injected port and
 * be verified on the target host (Docker/Podman available).
 *
 * - Local mode is labeled `trusted_dev_only` and is NOT a security sandbox.
 * - Container mode enforces non-root user, dropped capabilities, no-new-
 *   privileges, read-only rootfs, bounded resources, tmpfs /tmp, and mounts
 *   only the assigned worktree. Network is `none` by default. The Docker
 *   socket and host environment are never passed through.
 */

export type RunnerMode = "local" | "container";

export const ENV_POLICY_NOTE = "local mode is trusted development only and is not a security boundary";

const ALWAYS_DENIED_ENV_PATTERNS: readonly RegExp[] = [
  /TOKEN$/i,
  /SECRET$/i,
  /SECRET_/i,
  /PASSWORD/i,
  /PASSWD/i,
  /PRIVATE_KEY/i,
  /PRIVATEKEY/i,
  /API_KEY/i,
  /APIKEY/i,
  /CREDENTIAL/i,
  /DATABASE_URL/i,
  /DATABASE_URL_/i,
  /GITHUB_/i,
  /^GH_/i,
  /^AWS_/i,
  /^AZURE_/i,
  /^GOOGLE_/i,
  /^OPENAI_/i,
  /^ANTHROPIC_/i,
  /^MAECP_/i,
  /^DOCKER_/i,
  /^SSH_/i,
  /^SESSION/i,
  /^AUTH/i,
  /^JWT/i,
  /^ENCRYPTION/i,
  /^COOKIE/i,
  /^HOME$/i,
  /^USERPROFILE$/i,
  /^APPDATA$/i,
  /^LOCALAPPDATA$/i,
  /^HOMEDRIVE$/i,
  /^HOMEPATH$/i,
  /^SSH_AUTH_SOCK$/i,
  /^KUBECONFIG$/i,
  /^NPM_TOKEN$/i,
  /^NODE_OPTIONS$/i,
  /^NODE_AUTH/i,
];

const ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface ScrubbedEnvironment {
  env: Record<string, string>;
  droppedKeys: string[];
  warnings: string[];
  isolation: "trusted_dev_only";
}

/**
 * Build a scrubbed environment for a local trusted-dev subprocess.
 * Allowlist-only plus baseline safe keys. Sensitive names are always dropped
 * even if explicitly listed in `allowed`.
 */
export function buildScrubbedEnvironment(input: {
  sourceEnv: Record<string, string | undefined>;
  allowedKeys?: readonly string[];
  extraAllowed?: Record<string, string>;
}): ScrubbedEnvironment {
  const allowed = new Set(
    (input.allowedKeys ?? ["PATH", "SystemRoot", "SYSTEMROOT", "WINDIR", "COMSPEC", "TMP", "TEMP", "TMPDIR", "LANG", "LC_ALL"]).map((k) => k.toUpperCase()),
  );

  const isAlwaysDenied = (key: string): boolean => ALWAYS_DENIED_ENV_PATTERNS.some((pattern) => pattern.test(key));

  const env: Record<string, string> = {};
  const droppedKeys: string[] = [];

  const candidateEntries: Array<[string, string | undefined]> = Object.entries(input.sourceEnv);
  for (const [key, value] of candidateEntries) {
    if (value === undefined) continue;
    if (!ENV_NAME_PATTERN.test(key)) {
      droppedKeys.push(key);
      continue;
    }
    if (!allowed.has(key.toUpperCase()) || isAlwaysDenied(key)) {
      if (isAlwaysDenied(key)) droppedKeys.push(key);
      continue;
    }
    env[key] = value;
  }

  for (const [key, value] of Object.entries(input.extraAllowed ?? {})) {
    if (!ENV_NAME_PATTERN.test(key) || isAlwaysDenied(key)) {
      droppedKeys.push(key);
      continue;
    }
    env[key] = value;
  }

  return {
    env,
    droppedKeys: [...new Set(droppedKeys)].sort(),
    warnings: [ENV_POLICY_NOTE],
    isolation: "trusted_dev_only",
  };
}

export interface ContainerRunnerOptions {
  runtime: "docker" | "podman";
  image: string;
  containerName: string;
  attemptId: string;
  worktreeHostPath: string;
  worktreeContainerPath?: string; // default /workspace
  tmpSizeBytes?: number;
  user?: string; // default "10001:10001"
  cpus?: string; // default "2"
  memory?: string; // default "2g"
  pidsLimit?: number; // default 512
  networkMode?: string; // default "none"
  timeoutSeconds?: number; // default 1800
  env?: Record<string, string>; // explicit non-secret env only
  command: string[];
}

export interface ContainerRunSpec {
  runtime: "docker" | "podman";
  args: string[];
  env: Record<string, string>;
  isolation: "container";
  warnings: string[];
}

const NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const IMAGE_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._\/-]*(?::[a-zA-Z0-9._-]+|@sha256:[0-9a-f]{64})?$/;

/**
 * Build a hardened `docker run` / `podman run` argv array (without shell).
 * Callers must spawn with `shell: false` and `env: spec.env` (never process.env).
 */
export function buildContainerRunSpec(options: ContainerRunnerOptions): ContainerRunSpec {
  if (!IMAGE_PATTERN.test(options.image)) {
    throw new Error("Invalid or unsafe container image reference");
  }
  if (!NAME_PATTERN.test(options.containerName)) {
    throw new Error("Invalid container name");
  }
  if (!options.attemptId || !/^[A-Za-z0-9._-]+$/.test(options.attemptId)) {
    throw new Error("attemptId must be alphanumeric/dash/underscore");
  }
  if (!options.worktreeHostPath || options.worktreeHostPath.includes(",") || options.worktreeHostPath.includes("\0") || options.worktreeHostPath.includes("\n")) {
    throw new Error("worktreeHostPath is missing or contains unsupported characters");
  }
  if (/docker\.sock|podman\.sock|containerd\.sock/i.test(options.worktreeHostPath)) {
    throw new Error("Refusing to mount a container runtime socket into an agent container");
  }
  if (!Array.isArray(options.command) || options.command.length === 0 || options.command.some((part) => typeof part !== "string" || part.includes("\0"))) {
    throw new Error("command must be a non-empty array of strings without NUL bytes");
  }

  const workdir = options.worktreeContainerPath ?? "/workspace";
  if (!workdir.startsWith("/") || workdir === "/" || workdir.includes("..") || workdir.includes(",") || workdir.includes(":")) {
    throw new Error("worktreeContainerPath must be a safe absolute POSIX path other than '/'");
  }

  const user = options.user ?? "10001:10001";
  if (!/^\d+:\d+$/.test(user) || user.startsWith("0:")) {
    throw new Error("Container user must be a non-root uid:gid pair");
  }

  const cpus = options.cpus ?? "2";
  if (!/^\d+(\.\d+)?$/.test(cpus) || Number(cpus) <= 0 || Number(cpus) > 64) {
    throw new Error("Invalid CPU limit");
  }
  const memory = options.memory ?? "2g";
  if (!/^\d+[bkmgKMGT]?$/.test(memory)) {
    throw new Error("Invalid memory limit");
  }
  const pidsLimit = options.pidsLimit ?? 512;
  if (!Number.isInteger(pidsLimit) || pidsLimit < 16 || pidsLimit > 65536) {
    throw new Error("Invalid PID limit");
  }
  const tmpSizeBytes = options.tmpSizeBytes ?? 512 * 1024 * 1024;
  if (!Number.isInteger(tmpSizeBytes) || tmpSizeBytes < 16 * 1024 * 1024 || tmpSizeBytes > 16 * 1024 * 1024 * 1024) {
    throw new Error("Invalid tmpfs size");
  }
  const networkMode = options.networkMode ?? "none";
  if (!/^[a-zA-Z0-9_-]+$/.test(networkMode) || networkMode === "host") {
    throw new Error("Invalid or unsafe network mode");
  }

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(options.env ?? {})) {
    if (!ENV_NAME_PATTERN.test(key)) {
      throw new Error(`Invalid environment variable name: ${key}`);
    }
    if (ALWAYS_DENIED_ENV_PATTERNS.some((pattern) => pattern.test(key))) {
      throw new Error(`Refusing to pass sensitive or platform environment variable into container: ${key}`);
    }
    if (value.includes("\0") || value.includes("\n")) {
      throw new Error(`Environment variable value contains unsafe characters: ${key}`);
    }
    env[key] = value;
  }

  const args: string[] = [
    "run",
    "--rm",
    "--name", options.containerName,
    "--label", `maecp.attempt=${options.attemptId}`,
    "--user", user,
    "--read-only",
    "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges:true",
    "--pids-limit", String(pidsLimit),
    "--cpus", cpus,
    "--memory", memory,
    "--memory-swap", memory,
    "--network", networkMode,
    "--workdir", workdir,
    "--tmpfs", `/tmp:rw,nosuid,nodev,noexec,size=${tmpSizeBytes}`,
    "--mount", `type=bind,source=${options.worktreeHostPath},target=${workdir},rw`,
    "--ipc", "private",
    "--log-opt", "max-size=10m",
    "--log-opt", "max-file=2",
    "--stop-timeout", String(options.timeoutSeconds ?? 1800),
  ];

  for (const [key, value] of Object.entries(env)) {
    args.push("--env", `${key}=${value}`);
  }

  args.push(options.image, ...options.command);

  return {
    runtime: options.runtime,
    args,
    env: { PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" },
    isolation: "container",
    warnings: [
      "Container isolation depends on runtime configuration (rootless Docker/Podman, seccomp, host kernel).",
    ],
  };
}
