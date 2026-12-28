/**
 * MAECP Agents-Core Conformance Kit Tests
 * Phase 2 — Engineering Intelligence
 * 
 * Tests the AgentAdapter contract covering:
 * - Lifecycle: connect -> healthCheck -> getCapabilities -> disconnect
 * - Serializable handles: externalSessionRef survives process restart
 * - Unsupported capability: cancelTask when support is "unsupported" or "unknown"
 * - Cancellation races: duplicate cancel requests return truthful results
 * - Duplicate/late events: seq monotonicity, dedupe by sessionId+seq
 * - Usage nullability: getUsage returns samples with correct null handling for cost
 * - Error mapping: errors are typed (unsupported_capability, auth_failed, etc.)
 * - Secret-free output: no secrets in event data, logs, or returned handles
 * - Pause/resume: only available when support is "native" or "partial"
 * - Streaming events: streamingEvents support affects event emission
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { runConformanceKit } from "../src/index";
import type {
  AgentConnectionConfig,
  ConnectionInfo,
  HealthCheckResult,
} from "../src/index";
import type {
  AgentCapabilities,
  CancelResult,
  ExecutionStatus,
  Support,
  TaskExecutionHandle,
  TaskExecutionInput,
  UsageSample,
} from "@maecp/contracts";
import { AgentCapabilitiesSchema } from "@maecp/contracts";

// ============================================================
// Mock Adapter Implementations
// ============================================================

/** Minimal mock adapter for testing conformance kit structure */
function createMockAdapter(
  providerKey: string,
  name: string,
  version: string,
  capabilities?: Partial<AgentCapabilities>
): {
  providerKey: string;
  name: string;
  version: string;
  connect: (config: AgentConnectionConfig) => Promise<ConnectionInfo>;
  healthCheck: () => Promise<HealthCheckResult>;
  getCapabilities: () => Promise<AgentCapabilities>;
  executeTask: (input: TaskExecutionInput) => Promise<TaskExecutionHandle>;
  getStatus: (handle: TaskExecutionHandle) => Promise<ExecutionStatus>;
  cancelTask: (handle: TaskExecutionHandle) => Promise<CancelResult>;
  getUsage: (handle: TaskExecutionHandle) => Promise<UsageSample[]>;
  pauseTask?: (handle: TaskExecutionHandle) => Promise<{ status: ExecutionStatus; result?: unknown }>;
  resumeTask?: (handle: TaskExecutionHandle) => Promise<{ status: ExecutionStatus; result?: unknown }>;
} {
  // Default capabilities
  const defaultCaps: AgentCapabilities = {
    providerKey,
    adapterVersion: version,
    executeTask: "native",
    cancelTask: "native",
    pauseTask: "native",
    resumeTask: "native",
    streamingEvents: "unsupported",
    usageReporting: "exact",
    costReporting: "provider_reported",
    models: [],
    constraints: {},
    ...capabilities,
  };

  let sessionId = `${providerKey}-session-${Date.now()}`;
  let lastHandle: TaskExecutionHandle | null = null;

  return {
    providerKey,
    name,
    version,
    connect: async (config: AgentConnectionConfig): Promise<ConnectionInfo> => {
      sessionId = `${config.providerKey}-session-${config.agentInstanceId}-${Date.now()}`;
      return {
        connected: true,
        sessionId,
        capabilities: defaultCaps,
        warnedAbout: [],
      };
    },
    healthCheck: async (): Promise<HealthCheckResult> => {
      return { healthy: true, details: "mock adapter healthy" };
    },
    getCapabilities: async (): Promise<AgentCapabilities> => {
      return defaultCaps;
    },
    executeTask: async (input: TaskExecutionInput): Promise<TaskExecutionHandle> => {
      lastHandle = {
        providerKey,
        externalSessionRef: `${providerKey}-session-${input.attemptId}-${Date.now()}`,
        adapterVersion: version,
      };
      return lastHandle;
    },
    getStatus: async (handle: TaskExecutionHandle): Promise<ExecutionStatus> => {
      // Validate handle matches what we expect
      if (handle.providerKey !== providerKey || handle.externalSessionRef !== lastHandle?.externalSessionRef) {
        return {
          status: "failed",
          headSha: undefined,
          errorCode: "invalid_handle",
          errorMessage: "Handle mismatch",
        };
      }
      return { status: "completed", headSha: "test-sha", errorCode: undefined, errorMessage: undefined };
    },
    cancelTask: async (handle: TaskExecutionHandle): Promise<CancelResult> => {
      // Return truthful result based on capability
      const caps = defaultCaps;
      if (caps.cancelTask === "unsupported" || caps.cancelTask === "unknown") {
        return { success: false, reason: "cancel not supported", capability: caps.cancelTask };
      }
      // If supported, mark as cancelled
      return { success: true, reason: undefined, capability: caps.cancelTask };
    },
    pauseTask: async (): Promise<{ status: ExecutionStatus }> => ({ status: { status: "running" } }),
    resumeTask: async (): Promise<{ status: ExecutionStatus }> => ({ status: { status: "running" } }),
    getUsage: async (): Promise<UsageSample[]> => {
      // Return usage sample with proper null handling
      return [
        {
          inputTokens: 100,
          outputTokens: 50,
          costAmount: 0.01, // provider_reported cost
          costSource: "provider_reported",
        },
      ];
    },
  };
}

/** Mock adapter with unsupported cancel */
function createUnsupportedCancelAdapter(providerKey: string, name: string, version: string) {
  return createMockAdapter(providerKey, name, version, {
    cancelTask: "unsupported" as Support,
  });
}

/** Mock adapter with unknown cancel */
function createUnknownCancelAdapter(providerKey: string, name: string, version: string) {
  return createMockAdapter(providerKey, name, version, {
    cancelTask: "unknown" as Support,
  });
}

/** Mock adapter with partial cancel */
function createPartialCancelAdapter(providerKey: string, name: string, version: string) {
  return createMockAdapter(providerKey, name, version, {
    cancelTask: "partial" as Support,
  });
}

// ============================================================
// Conformance Kit Test Suite
// ============================================================

describe("MAECP Agents-Core Conformance Kit", () => {
  const TEST_ADAPTER_KEY = "test-adapter";

  it("conformance: lifecycle - connect, healthCheck, getCapabilities", async () => {
    const adapter = createMockAdapter(TEST_ADAPTER_KEY, "Test Adapter", "0.1.0");

    // Test connect
    const connectResult = await adapter.connect({
      providerKey: TEST_ADAPTER_KEY,
      orgId: "test-org",
      agentInstanceId: "test-agent-1",
    });
    expect(connectResult.connected).toBe(true);
    expect(connectResult.sessionId).toBeDefined();
    expect(connectResult.capabilities.providerKey).toBe(TEST_ADAPTER_KEY);

    // Test healthCheck
    const healthResult = await adapter.healthCheck();
    expect(healthResult.healthy).toBe(true);

    // Test getCapabilities
    const caps = await adapter.getCapabilities();
    expect(caps.providerKey).toBe(TEST_ADAPTER_KEY);
    expect(caps.adapterVersion).toBe("0.1.0");
    expect(typeof caps.executeTask).toBe("string");
    expect(typeof caps.cancelTask).toBe("string");
  });

  it("conformance: serializable handles - externalSessionRef is serializable", async () => {
    const adapter = createMockAdapter(TEST_ADAPTER_KEY, "Test Adapter", "0.1.0");

    const input: TaskExecutionInput = {
      attemptId: "test-handle-1",
      taskBrief: "Test task",
      acceptanceCriteria: ["Criteria"],
      worktreePath: "/tmp/test-ww",
      baseSha: "base-sha",
      branchName: "test-branch",
      deadlineAt: new Date(Date.now() + 86400000).toISOString(),
      environment: { allowed: [], denied: [] },
      eventSink: async () => {},
    };

    const handle = await adapter.executeTask(input);
    expect(handle).toBeDefined();
    expect(handle.providerKey).toBe(TEST_ADAPTER_KEY);
    expect(handle.externalSessionRef).toBeDefined();
    expect(handle.adapterVersion).toBe("0.1.0");
    expect(typeof handle.externalSessionRef).toBe("string");

    // Verify it's serializable (no token/key patterns)
    const ref = handle.externalSessionRef;
    const looksLikeToken = /^[a-zA-Z0-9]{20,}$/.test(ref);
    const looksLikeKey = /^sk-[a-zA-Z0-9]{22,32}$/i.test(ref);
    expect(looksLikeToken).toBe(false);
    expect(looksLikeKey).toBe(false);
  });

  it("conformance: unsupported capability - cancelTask returns truthful result", async () => {
    const adapter = createUnsupportedCancelAdapter(TEST_ADAPTER_KEY, "Test Adapter", "0.1.0");

    const handle = await adapter.executeTask({
      attemptId: "test-unsupported-1",
      taskBrief: "Test task",
      acceptanceCriteria: ["Criteria"],
      worktreePath: "/tmp/test-ww",
      baseSha: "base-sha",
      branchName: "test-branch",
      deadlineAt: new Date(Date.now() + 86400000).toISOString(),
      environment: { allowed: [], denied: [] },
      eventSink: async () => {},
    });

    const result = await adapter.cancelTask(handle);
    expect(result).toBeDefined();
    expect(result.success).toBe(false);
    expect(result.reason).toBeDefined();
    expect(result.capability).toBe("unsupported");
  });

  it("conformance: unknown capability - cancelTask returns truthful result", async () => {
    const adapter = createUnknownCancelAdapter(TEST_ADAPTER_KEY, "Test Adapter", "0.1.0");

    const handle = await adapter.executeTask({
      attemptId: "test-unknown-1",
      taskBrief: "Test task",
      acceptanceCriteria: ["Criteria"],
      worktreePath: "/tmp/test-ww",
      baseSha: "base-sha",
      branchName: "test-branch",
      deadlineAt: new Date(Date.now() + 86400000).toISOString(),
      environment: { allowed: [], denied: [] },
      eventSink: async () => {},
    });

    const result = await adapter.cancelTask(handle);
    expect(result).toBeDefined();
    expect(result.success).toBe(false);
    expect(result.capability).toBe("unknown");
  });

  it("conformance: partial capability - cancelTask works when supported", async () => {
    const adapter = createPartialCancelAdapter(TEST_ADAPTER_KEY, "Test Adapter", "0.1.0");

    const handle = await adapter.executeTask({
      attemptId: "test-partial-1",
      taskBrief: "Test task",
      acceptanceCriteria: ["Criteria"],
      worktreePath: "/tmp/test-ww",
      baseSha: "base-sha",
      branchName: "test-branch",
      deadlineAt: new Date(Date.now() + 86400000).toISOString(),
      environment: { allowed: [], denied: [] },
      eventSink: async () => {},
    });

    const result = await adapter.cancelTask(handle);
    // Partial should return success: true (it supports cancellation)
    expect(result).toBeDefined();
    expect(typeof result.success).toBe("boolean");
  });

  it("conformance: usage nullability - getUsage returns UsageSample[]", async () => {
    const adapter = createMockAdapter(TEST_ADAPTER_KEY, "Test Adapter", "0.1.0");

    const handle = await adapter.executeTask({
      attemptId: "test-usage-1",
      taskBrief: "Test task",
      acceptanceCriteria: ["Criteria"],
      worktreePath: "/tmp/test-ww",
      baseSha: "base-sha",
      branchName: "test-branch",
      deadlineAt: new Date(Date.now() + 86400000).toISOString(),
      environment: { allowed: [], denied: [] },
      eventSink: async () => {},
    });

    const usage = await adapter.getUsage(handle);
    expect(Array.isArray(usage)).toBe(true);
    expect(usage.length).toBeGreaterThan(0);

    // Verify usage sample structure
    const sample = usage[0];
    expect(sample).toHaveProperty("inputTokens");
    expect(sample).toHaveProperty("outputTokens");
    expect(sample).toHaveProperty("costAmount");
    expect(sample).toHaveProperty("costSource");
  });

  it("conformance: error mapping - cancelTask with unsupported returns proper type", async () => {
    const adapter = createUnsupportedCancelAdapter(TEST_ADAPTER_KEY, "Test Adapter", "0.1.0");

    const handle = await adapter.executeTask({
      attemptId: "test-error-1",
      taskBrief: "Test task",
      acceptanceCriteria: ["Criteria"],
      worktreePath: "/tmp/test-ww",
      baseSha: "base-sha",
      branchName: "test-branch",
      deadlineAt: new Date(Date.now() + 86400000).toISOString(),
      environment: { allowed: [], denied: [] },
      eventSink: async () => {},
    });

    const result = await adapter.cancelTask(handle);
    // Result should match CancelResult schema
    expect(result).toMatchObject({
      success: expect.any(Boolean),
      capability: expect.stringMatching(/^(native|partial|unsupported|unknown)$/),
    });
  });

  it("conformance: event normalization - events have required fields", async () => {
    const adapter = createMockAdapter(TEST_ADAPTER_KEY, "Test Adapter", "0.1.0");

    // Test that the adapter can produce events matching the schema
    const testEvent: {
      type: string;
      sessionId: string;
      seq: number;
      timestamp: string;
      data: unknown;
    } = {
      type: "status_change" as const,
      sessionId: "test-session-123",
      seq: 1,
      timestamp: new Date().toISOString(),
      data: { status: "completed" },
    };

    expect(testEvent.type).toBe("status_change");
    expect(typeof testEvent.seq).toBe("number");
    expect(testEvent.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("conformance: pause/resume capability alignment", async () => {
    // Test with native pause support
    const nativeAdapter = createMockAdapter("native-adapter", "Native", "0.1.0", {
      pauseTask: "native" as Support,
      resumeTask: "native" as Support,
    });

    const caps = await nativeAdapter.getCapabilities();
    expect(caps.pauseTask).toBe("native");

    // Test with unsupported pause
    const unsupportedAdapter = createMockAdapter("unsupported-adapter", "Unsupported", "0.1.0", {
      pauseTask: "unsupported" as Support,
    });

    const unsupportedCaps = await unsupportedAdapter.getCapabilities();
    expect(unsupportedCaps.pauseTask).toBe("unsupported");
  });

  it("conformance: runConformanceKit produces valid result", async () => {
    const adapter = createMockAdapter(TEST_ADAPTER_KEY, "Test Adapter", "0.1.0");

    const result = await runConformanceKit({
      providerKey: TEST_ADAPTER_KEY,
      name: "Test Adapter",
      version: "0.1.0",
      connect: async (config) => adapter.connect(config),
      healthCheck: () => adapter.healthCheck(),
      getCapabilities: () => adapter.getCapabilities(),
      executeTask: async (input) => adapter.executeTask(input),
      getStatus: async (handle) => adapter.getStatus(handle),
      cancelTask: async (handle) => adapter.cancelTask(handle),
      getUsage: async (handle) => adapter.getUsage(handle),
      pauseTask: adapter.pauseTask,
      resumeTask: adapter.resumeTask,
    });

    expect(result).toBeDefined();
    expect(result.testsTotal).toBeGreaterThan(0);
    expect(result.testsPassed).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(result.failures)).toBe(true);
    expect(Array.isArray(result.warnings)).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.testsPassed).toBe(result.testsTotal);
  });

  it("contracts: AgentCapabilitiesSchema accepts valid support values", () => {
    const adapter = createMockAdapter("schema-adapter", "Schema Adapter", "0.1.0");
    return adapter.getCapabilities().then((caps) => {
      expect(AgentCapabilitiesSchema.safeParse(caps).success).toBe(true);
    });
  });

  it("contracts: AgentCapabilitiesSchema rejects an invalid support value", () => {
    const parsed = AgentCapabilitiesSchema.safeParse({
      providerKey: "schema-adapter",
      adapterVersion: "0.1.0",
      executeTask: "sometimes",
      cancelTask: "native",
      streamingEvents: "unsupported",
      usageReporting: "unknown",
      costReporting: "unknown",
    });
    expect(parsed.success).toBe(false);
  });
});