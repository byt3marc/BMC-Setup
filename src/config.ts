export type AgentRole = 'planner' | 'implementer' | 'both';

export interface BridgeConfig {
  agentName: string;
  agentRole: AgentRole;
  bridgeDir: string;
  defaultProjectPath?: string;
}

function parseAgentRole(raw: string | undefined): AgentRole {
  const normalized = raw?.trim().toLowerCase();
  if (normalized === 'planner' || normalized === 'implementer' || normalized === 'both') {
    return normalized;
  }
  return 'both';
}

/**
 * Loads bridge configuration from environment variables with safe defaults.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const agentName = env.AGENT_NAME?.trim() || 'unknown';
  const agentRole = parseAgentRole(env.AGENT_ROLE);
  const bridgeDir = env.BRIDGE_DIR?.trim() || '.agent';
  const defaultProjectPath = env.PROJECT_PATH?.trim() || undefined;

  return {
    agentName,
    agentRole,
    bridgeDir,
    defaultProjectPath,
  };
}

/**
 * Resolves the effective agent name from an explicit override or config.
 */
export function resolveAgent(explicitAgent: string | undefined, config: BridgeConfig): string {
  const trimmed = explicitAgent?.trim();
  return trimmed ? trimmed : config.agentName;
}
