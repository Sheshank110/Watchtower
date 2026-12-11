const SENSITIVE_KEY_PATTERN =
  /secret|token|credential|password|authorization|key/i;

function sanitizeObject(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map(sanitizeObject);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeObject(v);
      }
    }
    return out;
  }
  if (typeof value === 'string') {
    return value
      .replace(/wt_(agt|enr|live|test)_[A-Za-z0-9]+/g, 'wt_$1_[REDACTED]')
      .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]');
  }
  return value;
}

export interface AgentLogger {
  info: (event: string, data?: Record<string, unknown>) => void;
  warn: (event: string, data?: Record<string, unknown>) => void;
  error: (event: string, data?: Record<string, unknown>) => void;
}

export function createAgentLogger(serviceName = 'watchtower-agent'): AgentLogger {
  const emit = (
    level: 'info' | 'warn' | 'error',
    event: string,
    data: Record<string, unknown> = {},
  ) => {
    const sanitized = sanitizeObject(data) as Record<string, unknown>;
    const payload = JSON.stringify({
      level,
      service: serviceName,
      event,
      timestamp: new Date().toISOString(),
      ...sanitized,
    });
    if (level === 'error') {
      console.error(payload);
    } else if (level === 'warn') {
      console.warn(payload);
    } else {
      console.log(payload);
    }
  };

  return {
    info: (event, data) => emit('info', event, data),
    warn: (event, data) => emit('warn', event, data),
    error: (event, data) => emit('error', event, data),
  };
}
