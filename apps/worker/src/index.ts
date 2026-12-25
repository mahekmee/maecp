/**
 * MAECP Worker Process
 * 
 * Phase 1 — Core Infrastructure
 * 
 * Responsibilities:
 * - Durable job queue processing (PostgreSQL-backed)
 * - Scheduler ticks (task assignment, attempt creation, ownership claims)
 * - Agent attempt lifecycle (start, heartbeat, completion, cancellation)
 * - Lease management and fencing
 * - Crash recovery and interrupted attempt reconciliation
 * - Heartbeat handling and expiry
 * 
 * This process is separate from the API process for isolation of long-running
 * agent execution from HTTP request latency.
 */

import "dotenv/config";
import { createDB } from "@maecp/db";
import { JobQueue, OutboxDispatcher } from "@maecp/queue";
import { Scheduler } from "@maecp/orchestration";
import { RunnerBoundary } from "@maecp/runner";
import { Logger, correlationIdMiddleware } from "@maecp/observability";
import { GithubSync } from "@maecp/github";

// ============================================================
// Bootstrap
// ============================================================

const WORKER_ID = process.env.WORKER_ID || `worker-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const LOG_LEVEL = process.env.MAECP_LOG_LEVEL || "info";

// Initialize structured logger
const logger = new Logger({
  level: LOG_LEVEL,
  correlationId: WORKER_ID,
  service: "worker",
});

// Configure correlation ID propagation for internal events
correlationIdMiddleware.setWorkerId(WORKER_ID);

// Log worker startup
logger.info(`Worker ${WORKER_ID} starting`, {
  workerId: WORKER_ID,
  logLevel: LOG_LEVEL,
  env: process.env.NODE_ENV,
});

// ============================================================
// Database Connection
// ============================================================

try {
  const db = createDB();
  logger.info("Database connected", { dbStatus: "connected" });

  // ============================================================
  // Job Queue Initialization
  // ============================================================

  const jobQueue = new JobQueue(db);
  logger.info("Job queue initialized");

  // ============================================================
  // Outbox Dispatcher
  // ============================================================

  const outboxDispatcher = new OutboxDispatcher(db);
  logger.info("Outbox dispatcher initialized");

  // ============================================================
  // GitHub Sync
  // ============================================================

  const githubSync = new GithubSync(db, logger);
  await githubSync.initialize();
  logger.info("GitHub sync initialized");

  // ============================================================
  // Runner Boundary
  // ============================================================

  const runner = new RunnerBoundary({
    mode: process.env.MAECP_RUNNER_MODE || "local",
    containerImage: process.env.MAECP_RUNNER_CONTAINER_IMAGE,
    cpuLimits: process.env.MAECP_RUNNER_CPU_LIMITS 
      ? parseInt(process.env.MAECP_RUNNER_CPU_LIMITS, 10)
      : undefined,
    memoryLimits: process.env.MAECP_RUNNER_MEMORY_LIMIT 
      ? parseInt(process.env.MAECP_RUNNER_MEMORY_LIMIT, 10)
      : undefined,
    timeLimits: process.env.MAECP_RUNNER_TIME_LIMIT 
      ? parseInt(process.env.MAECP_RUNNER_TIME_LIMIT, 10)
      : undefined,
  });
  logger.info("Runner boundary configured", { mode: runner.getConfig().mode });

  // ============================================================
  // Scheduler
  // ============================================================

  const scheduler = new Scheduler({
    db,
    jobQueue,
    outboxDispatcher,
    runner,
    logger,
    // Configuration from env
    maxConcurrentAttempts: process.env.MAECP_MAX_CONCURRENT_ATTEMPTS 
      ? parseInt(process.env.MAECP_MAX_CONCURRENT_ATTEMPTS, 10)
      : 2,
    heartbeatIntervalMs: process.env.MAECP_HEARTBEAT_INTERVAL_MS 
      ? parseInt(process.env.MAECP_HEARTBEAT_INTERVAL_MS, 10)
      : 30000,
    leaseTimeoutMs: process.env.MAECP_LEASE_TIMEOUT_MS 
      ? parseInt(process.env.MAECP_LEASE_TIMEOUT_MS, 10)
      : 60000,
  });
  logger.info("Scheduler initialized");

  // ============================================================
  // Tick — the scheduler heartbeat
  // ============================================================

  /**
   * The scheduler tick runs at configurable intervals and performs:
   * 1. Claim expired leases and reconcile orphaned agent processes
   * 2. Check for ready tasks with satisfied dependencies
   * 3. Assign eligible agents to tasks (respecting capability, health, concurrency, policy)
   * 4. Enqueue execution jobs with lease acquisition
   * 5. Process outbox events for dispatch
   * 
   * The tick must be idempotent — a missed or duplicated tick must be harmless.
   */
  const TICK_INTERVAL_MS = process.env.SCHEDULER_TICK_INTERVAL_MS 
    ? parseInt(process.env.SCHEDULER_TICK_INTERVAL_MS, 10) 
    : 5000;

  let tickCount = 0;
  let isTickRunning = false;

  async function runTick(): Promise<void> {
    // Prevent overlapping ticks — if a tick is already running, skip this one
    if (isTickRunning) {
      logger.debug("Tick skipped — previous tick still running");
      return;
    }

    isTickRunning = true;
    tickCount++;

    try {
      logger.debug(`Scheduler tick #${tickCount} starting`);

      // 1. Reconcile any orphaned agent processes (leases expired, heartbeats stale)
      const reconciled = await scheduler.reconcileOrphanedAttempts();
      if (reconciled > 0) {
        logger.info(`Reconciled ${reconciled} orphaned agent attempts`);
      }

      // 2. Assign eligible tasks to available agents
      const assignments = await scheduler.assignEligibleTasks();
      if (assignments.length > 0) {
        logger.info(`Assigned ${assignments.length} task(s) to agent(s)`);
        for (const assignment of assignments) {
          logger.info(`Assignment: task=${assignment.taskId}, agent=${assignment.agentInstanceId}`);
        }
      }

      // 2b. Process outbox events for dispatch (e.g., SSE notifications, webhook deliveries)
      const dispatched = await outboxDispatcher.dispatchBatch();
      if (dispatched > 0) {
        logger.debug(`Dispatched ${dispatched} outbox event(s)`);
      }

      // 3. Check for timed-out attempts (no heartbeat within threshold)
      const timedOut = await scheduler.checkTimedOutAttempts();
      if (timedOut.length > 0) {
        logger.warn(`Marked ${timedOut.length} attempt(s) as timed out`);
      }

    } catch (error) {
      logger.error(`Scheduler tick #${tickCount} failed`, { error });
      // Don't re-throw; the tick loop should be resilient
    } finally {
      isTickRunning = false;
    }
  }

// Start the tick loop
  const tickInterval = setInterval(runTick, TICK_INTERVAL_MS);
  logger.info(`Scheduler tick loop started, interval=${TICK_INTERVAL_MS}ms`);

  // Handle graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info(`Worker receiving ${signal}, shutting down gracefully...`);
    
    clearInterval(tickInterval);
    isTickRunning = false;
    
    // Stop claiming new jobs
    await jobQueue.stopClaiming();
    
    // Release all active leases
    await scheduler.releaseAllLeases();
    
    // Wait for in-flight work to complete within grace period, or force release
    // (Application-specific logic)
    
    logger.info("Worker shutdown complete");
    process.exit(0);
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  logger.info("Worker fully initialized and running", {
    workerId: WORKER_ID,
    tickIntervalMs: TICK_INTERVAL_MS,
    maxConcurrentAttempts: scheduler.getMaxConcurrentAttempts(),
  });

} catch (error) {
  logger.error("Failed to initialize worker", { error });
  // Exit with error code so process manager can restart
  process.exit(1);
}