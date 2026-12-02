export interface BridgeConfig {
  agentName: string;
  bridgeDir: string;
  defaultProjectPath?: string;
}

/**
 * Loads bridge configuration from environment variables with safe defaults.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const agentName = env.AGENT_NAME?.trim() || 'unknown';
  const bridgeDir = env.BRIDGE_DIR?.trim() || '.agent';
  const defaultProjectPath = env.PROJECT_PATH?.trim() || undefined;

  return {
    agentName,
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
