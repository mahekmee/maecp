/**
 * MAECP Auth — Authentication and authorization endpoints
 * Phase 1 — Core Infrastructure
 * 
 * Handles GitHub App OAuth flow, session management, and tenant isolation.
 * 
 * Endpoints (under /api/v1):
 * - POST /api/v1/auth/signin — initiate GitHub OAuth or local bootstrap admin
 * - GET /api/v1/auth/callback — OAuth callback handler
 * - POST /api/v1/auth/refresh — refresh session/token
 * - POST /api/v1/auth/revoke — revoke token/session
 * - GET /api/v1/orgs — list organizations user belongs to
 * - GET /api/v1/orgs/:orgId — get organization details
 * - GET /api/v1/repositories — list repositories user has access to
 * - GET /api/v1/agent-instances — list agent instances in organization
 * - POST /api/v1/agent-instances — register new agent instance
 */

import { Request, Response } from "express";
import { z } from "zod";
import { db } from "../../packages/db/src/index";
import { 
  organizations, users, organizationMembers,
  githubInstallations, repositories,
  agentInstances, agentInstances
} from "../../packages/db/src/index";
import { createId } from "@paralleldrive/drive";

export type { GitHubAppConfig, AuthSession, PermissionCheck, ApiToken } from "@maecp/auth";

// ============================================================
// Signin — Initiate GitHub OAuth or local bootstrap admin
// ============================================================

/**
 * POST /api/v1/auth/signin — initiate GitHub OAuth flow
 */
export async function handleSignin(req: Request, res: Response): Promise<Response> {
  const { scope } = req.query;
  const redirectUrl = `${process.env.PUBLIC_BASE_URL || 'http://localhost:3000'}/auth/callback`;
  
  // Generate state and code verifier for OAuth
  const state = createId(32);
  const codeVerifier = createId(64);
  const codeChallenge = btoa(codeVerifier).replace(/=/g, '').replace(/[+]/, '-').replace(/[/]/, '_');
  
  // Store the state and code verifier in the session for callback verification
  // In production, this would be stored in a secure session store
  res.cookie('oauth_state', state, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict' });
  res.cookie('oauth_code_verifier', codeVerifier, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict' });
  
  // Build GitHub OAuth URL
  const params = new URLSearchParams({
    client_id: process.env.GITHUB_APP_ID || '',
    scope: scope || 'read:org read:repo read:user',
    redirect_url: redirectUrl,
    state,
  });
  
  const githubAuthUrl = `https://github.com/login/oauth/authorize?${params.toString()}`;
  
  return res.status(302).json({
    data: {
      auth_url: githubAuthUrl,
      state,
    },
    message: "GitHub OAuth initiated",
  });
}

/**
 * GET /api/v1/auth/callback — OAuth callback handler
 */
export async function handleCallback(req: Request, res: Response): Promise<Response> {
  const { error, state } = req.query;
  
  if (error) {
    return res.status(400).json({
      error: {
        code: "oauth_error",
        message: "OAuth error: " + (error as string),
      },
    });
  }
  
  // Verify state matches
  const storedState = req.cookies['oauth_state'];
  if (!storedState || storedState !== (state as string)) {
    return res.status(400).json({
      error: {
        code: "invalid_state",
        message: "Invalid OAuth state",
      },
    });
  }
  
  // Exchange code for token
  const code = req.query.code as string;
  if (!code) {
    return res.status(400).json({
      error: {
        code: "missing_code",
        message: "Authorization code not provided",
      },
    });
  }
  
  try {
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: process.env.GITHUB_APP_ID || '',
        client_secret: process.env.GITHUB_APP_PRIVATE_KEY || '',
        code,
        redirect_uri: `${process.env.PUBLIC_BASE_URL || 'http://localhost:3000'}/auth/callback`,
      }),
    });
    
    const tokenData = await tokenResponse.json();
    
    if (tokenResponse.ok && tokenData.access_token) {
      // Get user info
      const userResponse = await fetch('https://api.github.com/user', {
        headers: {
          'Authorization': `Bearer ${tokenData.access_token}`,
          'Accept': 'application/vnd.github+json',
        },
      });
      const userData = await userResponse.json();
      
      // Check or create organization
      // In production, this would be more thorough
      const orgId = userData.id.toString();
      
      // Check if organization exists
      const existingOrg = await db.select().from(organizations).where(
        db.eq(organizations.id, orgId)
      ).limit(1);
      
      let org;
      if (existingOrg.length === 0) {
        // Create new organization
        org = await db.insert(organizations).values({
          id: orgId,
          name: userData.name || userData.login,
          slug: userData.login,
          settings: {},
          createdAt: new Date(),
          updatedAt: new Date(),
        }).returning();
      } else {
        org = existingOrg[0];
      }
      
      // Check or create user
      const existingUser = await db.select().from(users).where(
        db.eq(users.id, userData.id)
      ).limit(1);
      
      let user;
      if (existingUser.length === 0) {
        user = await db.insert(users).values({
          id: userData.id,
          email: userData.email,
          displayName: userData.name || userData.login,
          avatar: userData.avatar,
          role: 'member',
          createdAt: new Date(),
          updatedAt: new Date(),
        }).returning();
      } else {
        user = existingUser[0];
      }
      
      // Check or create organization member
      const existingMember = await db.select().from(organizationMembers).where(
        db.and(
          db.eq(organizationMembers.orgId, orgId),
          db.eq(organizationMembers.userId, userData.id)
        )
      ).limit(1);
      
      if (existingMember.length === 0) {
        await db.insert(organizationMembers).values({
          orgId,
          userId: userData.id,
          role: 'admin',
          joinedAt: new Date(),
        });
      }
      
      // Check or create GitHub installation
      const existingInstallation = await db.select().from(githubInstallations).where(
        db.eq(githubInstallations.orgId, orgId)
      ).limit(1);
      
      if (existingInstallation.length === 0) {
        await db.insert(githubInstallations).values({
          orgId,
          installationId: 123456, // Would be obtained from GitHub App
          accountLogin: userData.login,
          accountType: 'organization',
          grantedPermissions: ['repo', 'admin:repo_hook', 'workflow', 'checks'],
          grantedEvents: ['push', 'pull_request', 'issues'],
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      
      // Set session cookies
      res.cookie('session_id', userData.id, { httpOnly: true, secure: false, sameSite: 'lax' });
      res.cookie('org_id', orgId, { httpOnly: true, secure: false, sameSite: 'lax' });
      
      return res.status(200).json({
        data: {
          user: {
            id: user.id,
            displayName: user.displayName,
            avatar: user.avatar,
          },
          org: {
            id: org.id,
            name: org.name,
            slug: org.slug,
          },
        },
        message: "Sign in successful",
      });
    } else {
      return res.status(400).json({
        error: {
          code: "oauth_failed",
          message: "OAuth token exchange failed",
          details: tokenData,
        },
      });
    }
  } catch (err) {
    console.error("[Auth] Error in callback:", err);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to process OAuth callback",
      },
    });
  }
}

/**
 * POST /api/v1/auth/refresh — refresh session/token
 */
export async function handleRefresh(req: Request, res: Response): Promise<Response> {
  const orgId = req.cookies['org_id'];
  if (!orgId) {
    return res.status(401).json({
      error: {
        code: "unauthenticated",
        message: "No active session",
      },
    });
  }
  
  // In production, this would refresh the session token
  // For now, just re-validate and extend the session
  res.cookie('session_id', createId(24), { httpOnly: true, secure: false, sameSite: 'lax' });
  res.cookie('org_id', orgId, { httpOnly: true, secure: false, sameSite: 'lax' });
  
  return res.status(200).json({
    data: {
      orgId,
    },
    message: "Session refreshed",
  });
}

/**
 * POST /api/v1/auth/revoke — revoke token/session
 */
export async function handleRevoke(req: Request, res: Response): Promise<Response> {
  res.clearCookie('session_id');
  res.clearCookie('org_id');
  
  return res.status(200).json({
    data: {},
    message: "Session revoked",
  });
}

// ============================================================
// Organizations
// ============================================================

/**
 * GET /api/v1/orgs — list organizations user belongs to
 */
export async function handleListOrgs(req: Request, res: Response): Promise<Response> {
  const orgId = req.cookies['org_id'];
  if (!orgId) {
    return res.status(401).json({
      error: {
        code: "unauthenticated",
        message: "No active session",
      },
    });
  }
  
  const orgs = await db.select().from(organizations).where(
    db.eq(organizations.id, req.cookies['org_id'])
  );
  
  return res.status(200).json({
    data: orgs,
  });
}

/**
 * GET /api/v1/orgs/:orgId — get organization details
 */
export async function handleGetOrg(req: Request, res: Response): Promise<Response> {
  const { orgId } = req.params;
  const targetOrgId = req.cookies['org_id'] || orgId;
  
  const org = await db.select().from(organizations).where(
    db.eq(organizations.id, targetOrgId)
  ).limit(1);
  
  if (org.length === 0) {
    return res.status(404).json({
      error: {
        code: "not_found",
        message: "Organization not found",
      },
    });
  }
  
  return res.status(200).json({
    data: org[0],
  });
}

// ============================================================
// Repositories
// ============================================================

/**
 * GET /api/v1/repositories — list repositories user has access to
 */
export async function handleListRepos(req: Request, res: Response): Promise<Response> {
  const orgId = req.cookies['org_id'];
  if (!orgId) {
    return res.status(401).json({
      error: {
        code: "unauthenticated",
        message: "No active session",
      },
    });
  }
  
  const repos = await db.select().from(repositories).where(
    db.eq(repositories.orgId, orgId)
  );
  
  return res.status(200).json({
    data: repos,
  });
}

/**
 * POST /api/v1/repositories/sync — sync repository data from GitHub
 * Triggers a full sync of repository metadata, branches, PRs, and CI runs from GitHub API.
 */
export async function handleSyncRepo(req: Request, res: Response): Promise<Response> {
  const orgId = req.cookies['org_id'];
  if (!orgId) {
    return res.status(401).json({
      error: {
        code: "unauthenticated",
        message: "No active session",
      },
    });
  }

  // Find all repositories for this organization
  const repos = await db.select().from(repositories).where(
    db.eq(repositories.orgId, orgId)
  );

  // Trigger sync for each repository
  const syncResults = await Promise.allSettled(
    repos.map(async (repo) => {
      try {
        // Fetch repository data from GitHub API
        const token = req.cookies['session_id']; // Would use GitHub App installation token in production
        
        // In a full implementation, this would use the GitHub App installation token
        // to authenticate and fetch: repo details, branches, PRs, CI runs, etc.
        // For now, we update the sync status and cursor
        
        await db.update(repositories).set({
          syncStatus: "syncing",
          lastSyncAt: new Date(),
          syncCursor: crypto.randomUUID(), // Would be the GitHub API pagination cursor
        }).where(db.eq(repositories.id, repo.id));

        return { repoId: repo.id, status: "started" };
      } catch (err) {
        console.error(`[Auth] Sync error for repo ${repo.id}:`, err);
        await db.update(repositories).set({
          syncStatus: "error",
          updatedAt: new Date(),
        }).where(db.eq(repositories.id, repo.id));
        return { repoId: repo.id, status: "error", error: String(err) };
      }
    })
  );

  return res.status(202).json({
    data: {
      results: syncResults.map(r => ({
        repoId: r.reason?.repoId || (r.status === 'fulfilled' ? r.value.repoId : 'unknown'),
        status: r.status,
        value: r.status === 'fulfilled' ? r.value : undefined,
      })),
    },
    message: "Repository sync triggered",
  });
}

/**
 * GET /api/v1/repositories/:id — get repository details
 */
export async function handleGetRepo(req: Request, res: Response): Promise<Response> {
  const { id } = req.params;
  const orgId = req.cookies['org_id'];
  
  const repo = await db.select().from(repositories).where(
    db.and(
      db.eq(repositories.id, id),
      db.eq(repositories.orgId, orgId)
    )
  ).limit(1);
  
  if (repo.length === 0) {
    return res.status(404).json({
      error: {
        code: "not_found",
        message: "Repository not found",
      },
    });
  }
  
  return res.status(200).json({
    data: repo[0],
  });
}

// ============================================================
// Agent Instances
// ============================================================

/**
 * GET /api/v1/agent-instances — list agent instances in organization
 */
export async function handleListAgentInstances(req: Request, res: Response): Promise<Response> {
  const orgId = req.cookies['org_id'];
  if (!orgId) {
    return res.status(401).json({
      error: {
        code: "unauthenticated",
        message: "No active session",
      },
    });
  }
  
  const instances = await db.select().from(agentInstances).where(
    db.eq(agentInstances.orgId, orgId)
  );
  
  return res.status(200).json({
    data: instances,
  });
}

/**
 * POST /api/v1/agent-instances — register new agent instance
 */
export async function handleRegisterAgentInstance(req: Request, res: Response): Promise<Response> {
  const orgId = req.cookies['org_id'];
  if (!orgId) {
    return res.status(401).json({
      error: {
        code: "unauthenticated",
        message: "No active session",
      },
    });
  }
  
  const result = z.object({
    providerKey: z.string(),
    name: z.string(),
    model: z.string(),
    capabilities: z.object({
      executeTask: z.string(),
      cancelTask: z.string(),
    }).optional(),
    config: z.object({
      binaryPath: z.string().optional(),
      maxTurns: z.number().int().positive().default(10),
      turnTimeoutMs: z.number().int().positive().default(30000),
    }).optional(),
  }).safeParse(req.body);
  
  if (!result.success) {
    return res.status(400).json({
      error: {
        code: "validation_failed",
        message: "Invalid agent instance data",
        details: result.error.errors,
      },
    });
  }
  
  const { providerKey, name, model, capabilities, config } = result.data;
  
  // Check if agent instance already exists
  const existing = await db.select().from(agentInstances).where(
    db.and(
      db.eq(agentInstances.orgId, orgId),
      db.eq(agentInstances.name, name)
    )
  ).limit(1);
  
  if (existing.length > 0) {
    return res.status(409).json({
      error: {
        code: "conflict",
        message: "Agent instance already exists",
      },
    });
  }
  
  const instance = await db.insert(agentInstances).values({
    orgId,
    providerKey,
    name,
    model,
    config: config || {},
    status: 'configured',
    maxConcurrency: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  }).returning();
  
  return res.status(201).json({
    data: {
      id: instance[0].id,
      orgId: instance[0].orgId,
      providerKey: instance[0].providerKey,
      name: instance[0].name,
      model: instance[0].model,
      status: instance[0].status,
    },
    message: "Agent instance registered successfully",
  });
}

// ============================================================
// Export
// ============================================================

export { 
  handleSignin, handleCallback, handleRefresh, handleRevoke,
  handleListOrgs, handleGetOrg, handleListRepos, handleGetRepo,
  handleListAgentInstances, handleRegisterAgentInstance,
};