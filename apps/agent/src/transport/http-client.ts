import * as crypto from 'node:crypto';
import * as http from 'node:http';
import * as https from 'node:https';
import {
  AGENT_CREDENTIAL_HEADER_NAME,
  AGENT_ID_HEADER_NAME,
  AGENT_REQUEST_ID_HEADER_NAME,
  ApiErrorResponse,
  ApiResponse,
} from '@watchtower/shared';
import { AgentConfig, AGENT_VERSION } from '../config/agent-config';

export class AgentHttpError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly retryable: boolean;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = 'AgentHttpError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryable = statusCode >= 500 || statusCode === 429;
  }
}

export class AgentNetworkError extends Error {
  readonly retryable = true;

  constructor(message: string) {
    super(message);
    this.name = 'AgentNetworkError';
  }
}

export interface AgentHttpAuth {
  agentId: string;
  agentCredential: string;
}

export class AgentHttpClient {
  private readonly baseUrl: URL;

  constructor(private readonly config: AgentConfig) {
    this.baseUrl = new URL(config.apiBaseUrl);
  }

  async postJson<T>(
    relativeEndpoint: string,
    payload: unknown,
    auth?: AgentHttpAuth,
    maxRetries = 2,
  ): Promise<T> {
    if (/^https?:\/\//i.test(relativeEndpoint)) {
      throw new Error(
        'Agents must transmit strictly to configured relative Watchtower paths',
      );
    }

    const bodyText = JSON.stringify(payload ?? {});
    const bodyBytes = Buffer.byteLength(bodyText, 'utf8');
    if (bodyBytes > this.config.maxPayloadBytes) {
      throw new AgentHttpError(
        `Payload exceeds configured maxPayloadBytes (${this.config.maxPayloadBytes})`,
        413,
        'PAYLOAD_TOO_LARGE',
      );
    }

    let attempt = 0;
    while (true) {
      try {
        return await this.sendOnce<T>(relativeEndpoint, bodyText, auth);
      } catch (err) {
        const retryable =
          (err instanceof AgentHttpError && err.retryable) ||
          err instanceof AgentNetworkError;

        if (!retryable || attempt >= maxRetries) {
          throw err;
        }

        const baseDelay = Math.min(8000, 300 * Math.pow(2, attempt));
        const jitter = Math.floor(Math.random() * 250);
        await new Promise((r) => setTimeout(r, baseDelay + jitter));
        attempt += 1;
      }
    }
  }

  private sendOnce<T>(
    relativeEndpoint: string,
    bodyText: string,
    auth?: AgentHttpAuth,
  ): Promise<T> {
    const cleanBase = this.baseUrl.pathname.replace(/\/$/, '');
    const cleanRel = relativeEndpoint.startsWith('/')
      ? relativeEndpoint
      : `/${relativeEndpoint}`;
    const fullPath = `${cleanBase}${cleanRel}`;

    const isHttps = this.baseUrl.protocol === 'https:';
    const transport = isHttps ? https : http;
    const port = this.baseUrl.port
      ? Number(this.baseUrl.port)
      : isHttps
        ? 443
        : 80;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Content-Length': String(Buffer.byteLength(bodyText, 'utf8')),
      'User-Agent': `Watchtower-Agent/${AGENT_VERSION}`,
      [AGENT_REQUEST_ID_HEADER_NAME]: crypto.randomUUID(),
    };

    if (auth) {
      headers[AGENT_ID_HEADER_NAME] = auth.agentId;
      headers[AGENT_CREDENTIAL_HEADER_NAME] = auth.agentCredential;
    }

    return new Promise<T>((resolve, reject) => {
      const req = transport.request(
        {
          protocol: this.baseUrl.protocol,
          hostname: this.baseUrl.hostname,
          port,
          path: fullPath,
          method: 'POST',
          headers,
          timeout: this.config.requestTimeoutMs,
          ...(isHttps ? { rejectUnauthorized: this.config.tlsVerify } : {}),
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            const status = res.statusCode ?? 500;
            try {
              const parsed = JSON.parse(raw) as ApiResponse<T> | ApiErrorResponse;
              if (status >= 200 && status < 300 && parsed.success) {
                resolve(parsed.data);
                return;
              }
              const errObj = !parsed.success
                ? parsed.error
                : {
                    code: 'HTTP_ERROR',
                    message: `Unexpected status ${status}`,
                    statusCode: status,
                  };
              reject(new AgentHttpError(errObj.message, status, errObj.code));
            } catch {
              reject(
                new AgentHttpError(
                  `Invalid JSON response (HTTP ${status})`,
                  status,
                  'INVALID_RESPONSE',
                ),
              );
            }
          });
        },
      );

      req.on('timeout', () => {
        req.destroy();
        reject(
          new AgentNetworkError(
            `Request to ${relativeEndpoint} timed out after ${this.config.requestTimeoutMs}ms`,
          ),
        );
      });

      req.on('error', (err) => {
        reject(new AgentNetworkError(err.message));
      });

      req.write(bodyText);
      req.end();
    });
  }
}
