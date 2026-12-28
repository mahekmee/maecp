import { describe, expect, it } from "vitest";
import { buildContainerRunSpec, buildScrubbedEnvironment } from "../src/index";

describe("buildScrubbedEnvironment", () => {
  it("keeps baseline system vars and drops secrets and platform config", () => {
    const result = buildScrubbedEnvironment({
      sourceEnv: {
        PATH: "C:\\Windows\\System32",
        SystemRoot: "C:\\Windows",
        TEMP: "C:\\Users\\x\\AppData\\Local\\Temp",
        GITHUB_TOKEN: "ghp_canary",
        MAECP_ENCRYPTION_KEY: "base64-key",
        DATABASE_URL: "postgres://user:pass@host/db",
        OPENAI_API_KEY: "sk-canary",
        HOME: "C:\\Users\\x",
        USERPROFILE: "C:\\Users\\x",
        NODE_OPTIONS: "--require /tmp/evil.js",
        CUSTOM_RANDOM_VAR: "not-allowlisted",
      },
    });

    expect(result.env).toEqual({
      PATH: "C:\\Windows\\System32",
      SystemRoot: "C:\\Windows",
      TEMP: "C:\\Users\\x\\AppData\\Local\\Temp",
    });
    expect(result.droppedKeys).toEqual(
      expect.arrayContaining([
        "GITHUB_TOKEN",
        "MAECP_ENCRYPTION_KEY",
        "DATABASE_URL",
        "OPENAI_API_KEY",
        "HOME",
        "USERPROFILE",
        "NODE_OPTIONS",
      ]),
    );
    expect(result.isolation).toBe("trusted_dev_only");
    expect(result.warnings.join(" ")).toContain("not a security boundary");
  });

  it("never includes denied secrets even when explicitly requested via extraAllowed", () => {
    const result = buildScrubbedEnvironment({
      sourceEnv: {},
      extraAllowed: {
        MY_CUSTOM_TASK_FLAG: "1",
        GITHUB_TOKEN: "ghp_nope",
        API_KEY: "nope",
        SECRET_CUSTOM: "nope",
      },
    });
    expect(result.env).toEqual({ MY_CUSTOM_TASK_FLAG: "1" });
    expect(result.droppedKeys).toEqual(expect.arrayContaining(["GITHUB_TOKEN", "API_KEY", "SECRET_CUSTOM"]));
  });
});

describe("buildContainerRunSpec", () => {
  const base = {
    runtime: "docker" as const,
    image: "ghcr.io/maecp/runner:0.1.0",
    containerName: "maecp-attempt-abc",
    attemptId: "attempt-abc",
    worktreeHostPath: "C:\\maecp\\worktrees\\attempt-abc",
    command: ["/usr/local/bin/maecp-agent", "--headless"],
  };

  it("builds a hardened docker run argv with least privilege and no host env", () => {
    const spec = buildContainerRunSpec(base);

    expect(spec.args[0]).toBe("run");
    expect(spec.args).toContain("--read-only");
    expect(spec.args).toContain("--cap-drop");
    expect(spec.args).toContain("ALL");
    expect(spec.args).toContain("no-new-privileges:true");
    expect(spec.args).toContain("10001:10001");
    expect(spec.args).toContain("--network");
    expect(spec.args).toContain("none");
    expect(spec.args).not.toContain("--privileged");
    expect(spec.args.join(" ")).not.toContain("docker.sock");
    expect(spec.args.join(" ")).not.toContain("GHp_");
    expect(spec.args).toContain("type=bind,source=C:\\maecp\\worktrees\\attempt-abc,target=/workspace,rw");
    expect(spec.env).toEqual({ PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" });
    expect(spec.args.slice(-4)).toEqual([
      "1800",
      "ghcr.io/maecp/runner:0.1.0",
      "/usr/local/bin/maecp-agent",
      "--headless",
    ]);
  });

  it("rejects host network, root user, runtime sockets, and secret env vars", () => {
    expect(() => buildContainerRunSpec({ ...base, networkMode: "host" })).toThrow(/network/i);
    expect(() => buildContainerRunSpec({ ...base, user: "0:0" })).toThrow(/non-root/i);
    expect(() =>
      buildContainerRunSpec({ ...base, worktreeHostPath: "/var/run/docker.sock" }),
    ).toThrow(/socket/i);
    expect(() =>
      buildContainerRunSpec({ ...base, env: { GITHUB_TOKEN: "ghp_x" } }),
    ).toThrow(/sensitive/i);
  });

  it("rejects shell metacharacter flag injection in paths", () => {
    expect(() => buildContainerRunSpec({ ...base, worktreeHostPath: "/tmp/a,ro,z" })).toThrow(/worktreeHostPath/i);
    expect(() => buildContainerRunSpec({ ...base, image: "-evil" })).toThrow(/image/i);
  });
});
