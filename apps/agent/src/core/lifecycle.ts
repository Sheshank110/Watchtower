import { AgentLogger } from '../logging/agent-logger';
import { AgentRunner } from './agent-runner';

export function registerGracefulShutdown(
  runner: AgentRunner,
  logger: AgentLogger,
): void {
  let shuttingDown = false;

  const handleSignal = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('agent_signal_received', { signal });
    runner.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));
}
