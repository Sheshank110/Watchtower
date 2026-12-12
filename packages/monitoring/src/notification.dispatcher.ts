import * as crypto from 'node:crypto';
import * as dns from 'node:dns/promises';
import * as http from 'node:http';
import * as https from 'node:https';
import * as net from 'node:net';
import { MonitorType } from '@watchtower/shared';
import {
  createPinnedLookup,
  isProhibitedIpAddress,
  ResolvedAddress,
} from './target-validator';

export interface SignedWebhookDispatchInput {
  url: string;
  secret: string;
  eventType: string;
  payload: Record<string, unknown>;
  customHeaders?: Record<string, string>;
  timeoutMs?: number;
  allowPrivateNetworkTargets?: boolean;
}

export interface DispatchOutcome {
  ok: boolean;
  httpStatus: number | null;
  errorMessage: string | null;
  responseTimeMs: number;
}

export function signWebhookPayload(
  rawBody: string,
  secret: string,
  timestampSeconds: number = Math.floor(Date.now() / 1000),
): string {
  const signedContent = `${timestampSeconds}.${rawBody}`;
  const hmac = crypto
    .createHmac('sha256', secret)
    .update(signedContent, 'utf8')
    .digest('hex');
  return `t=${timestampSeconds},v1=${hmac}`;
}

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
  toleranceSeconds = 300,
): boolean {
  const parts = signatureHeader.split(',').map((p) => p.trim());
  let timestampStr: string | undefined;
  let signatureHex: string | undefined;
  for (const part of parts) {
    if (part.startsWith('t=')) timestampStr = part.slice(2);
    if (part.startsWith('v1=')) signatureHex = part.slice(3);
  }
  if (!timestampStr || !signatureHex) return false;
  const ts = Number(timestampStr);
  if (!Number.isFinite(ts)) return false;

  const age = Math.abs(Math.floor(Date.now() / 1000) - ts);
  if (age > toleranceSeconds) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.${rawBody}`, 'utf8')
    .digest('hex');

  const a = Buffer.from(signatureHex, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function validateWebhookDestination(
  rawUrl: string,
  allowPrivateNetworkTargets = false,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid webhook destination URL');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials inside webhook URL are not allowed');
  }

  if (!allowPrivateNetworkTargets && parsed.protocol !== 'https:') {
    throw new Error('Production outbound webhooks require HTTPS');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Webhook URL must use https:// or http://');
  }

  if (!allowPrivateNetworkTargets) {
    if (isProhibitedIpAddress(parsed.hostname)) {
      throw new Error('Private, loopback, or reserved webhook IPs are prohibited by SSRF policy');
    }
    const resolved = await dns.lookup(parsed.hostname, { all: true });
    if (resolved.some((r) => isProhibitedIpAddress(r.address))) {
      throw new Error('Resolved webhook address violates SSRF policy');
    }
  }

  return parsed;
}

function postJsonWithTimeout(
  url: URL,
  rawBody: string,
  headers: Record<string, string>,
  timeoutMs: number,
  lookup?: http.RequestOptions['lookup'],
): Promise<{ statusCode: number; bodyText: string }> {
  return new Promise((resolve, reject) => {
    const isHttps = url.protocol === 'https:';
    const transport = isHttps ? https : http;
    const req = transport.request(
      url,
      {
        method: 'POST',
        timeout: timeoutMs,
        ...(lookup ? { lookup } : {}),
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(rawBody, 'utf8')),
          'User-Agent': 'Watchtower-Webhook/1.0',
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (c: Buffer) => {
          total += c.length;
          if (total <= 16_384) chunks.push(c);
        });
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            bodyText: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
    });
    req.on('error', (err) => reject(err));
    req.write(rawBody);
    req.end();
  });
}

export async function sendSignedWebhookNotification(
  input: SignedWebhookDispatchInput,
): Promise<DispatchOutcome> {
  const start = Date.now();
  const timeoutMs = input.timeoutMs ?? 8000;

  try {
    const parsedUrl = await validateWebhookDestination(
      input.url,
      Boolean(input.allowPrivateNetworkTargets),
    );
    let pinnedLookup: http.RequestOptions['lookup'] | undefined;
    if (!input.allowPrivateNetworkTargets) {
      const cleanHost = parsedUrl.hostname.replace(/^\[|\]$/g, '').toLowerCase();
      const ipVersion = net.isIP(cleanHost);
      const resolvedAddresses: ResolvedAddress[] = ipVersion
        ? [{ address: cleanHost, family: ipVersion as 4 | 6 }]
        : (await dns.lookup(cleanHost, { all: true })).map((entry) => ({
            address: entry.address,
            family: entry.family as 4 | 6,
          }));
      if (resolvedAddresses.some((entry) => isProhibitedIpAddress(entry.address))) {
        throw new Error('Resolved webhook address violates SSRF policy');
      }
      pinnedLookup = createPinnedLookup({
        type: MonitorType.HTTP,
        originalTarget: input.url,
        hostname: cleanHost,
        port: parsedUrl.port ? Number(parsedUrl.port) : null,
        url: parsedUrl,
        resolvedAddresses,
      }) as http.RequestOptions['lookup'];
    }
    const bodyObject = {
      eventType: input.eventType,
      deliveredAt: new Date().toISOString(),
      data: input.payload,
    };
    const rawBody = JSON.stringify(bodyObject);
    const sig = signWebhookPayload(rawBody, input.secret);

    const res = await postJsonWithTimeout(
      parsedUrl,
      rawBody,
      {
        ...(input.customHeaders ?? {}),
        'X-Watchtower-Signature': sig,
        'X-Watchtower-Event': input.eventType,
      },
      timeoutMs,
      pinnedLookup,
    );

    const ok = res.statusCode >= 200 && res.statusCode < 300;
    return {
      ok,
      httpStatus: res.statusCode,
      errorMessage: ok ? null : `HTTP ${res.statusCode}: ${res.bodyText.slice(0, 200)}`,
      responseTimeMs: Date.now() - start,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: null,
      errorMessage: (err as Error).message,
      responseTimeMs: Date.now() - start,
    };
  }
}

export async function sendTelegramNotification(params: {
  botToken: string;
  chatId: string;
  title: string;
  message: string;
  apiBaseUrl?: string;
  isTestFixture?: boolean;
  timeoutMs?: number;
}): Promise<DispatchOutcome> {
  const start = Date.now();
  if (params.isTestFixture) {
    return {
      ok: true,
      httpStatus: 200,
      errorMessage: null,
      responseTimeMs: Date.now() - start,
    };
  }

  try {
    const base = (params.apiBaseUrl || 'https://api.telegram.org').replace(/\/$/, '');
    const endpoint = new URL(`${base}/bot${encodeURIComponent(params.botToken)}/sendMessage`);
    const rawBody = JSON.stringify({
      chat_id: params.chatId,
      text: `[WATCHTOWER] ${params.title}\n\n${params.message}`,
      disable_web_page_preview: true,
    });
    const res = await postJsonWithTimeout(
      endpoint,
      rawBody,
      {},
      params.timeoutMs ?? 8000,
    );
    const ok = res.statusCode >= 200 && res.statusCode < 300;
    return {
      ok,
      httpStatus: res.statusCode,
      errorMessage: ok ? null : `Telegram API HTTP ${res.statusCode}`,
      responseTimeMs: Date.now() - start,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: null,
      errorMessage: (err as Error).message,
      responseTimeMs: Date.now() - start,
    };
  }
}
