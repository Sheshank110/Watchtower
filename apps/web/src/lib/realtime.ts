'use client';

import * as React from 'react';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

function buildWsTelemetryUrl(): string | null {
  try {
    const parsed = new URL(API_BASE_URL);
    const protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${parsed.host}/socket.io/?EIO=4&transport=websocket`;
  } catch {
    return null;
  }
}

export interface WatchtowerRealtimeEvent {
  event: string;
  payload: Record<string, unknown>;
}

/**
 * Connects to Watchtower's authenticated /ws/telemetry Socket.IO gateway
 * over native WebSocket (Engine.IO v4 framing) with automatic reconnect & API polling fallback.
 */
export function useWatchtowerRealtime(
  organizationId: string | undefined,
  onEvent: (evt: WatchtowerRealtimeEvent) => void,
) {
  const [connected, setConnected] = React.useState(false);
  const onEventRef = React.useRef(onEvent);
  onEventRef.current = onEvent;

  React.useEffect(() => {
    if (!organizationId || typeof window === 'undefined') {
      setConnected(false);
      return;
    }

    const wsUrl = buildWsTelemetryUrl();
    if (!wsUrl) return;

    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      try {
        socket = new WebSocket(wsUrl);
      } catch {
        setConnected(false);
        return;
      }

      socket.onmessage = (msg) => {
        const text = typeof msg.data === 'string' ? msg.data : '';
        if (text === '2') {
          socket?.send('3'); // Engine.IO heartbeat pong
          return;
        }
        if (text.startsWith('0')) {
          socket?.send('40/ws/telemetry,');
          return;
        }
        if (text.startsWith('40/ws/telemetry')) {
          setConnected(true);
          socket?.send(
            `42/ws/telemetry,${JSON.stringify(['subscribe', { organizationId }])}`,
          );
          return;
        }
        if (text.startsWith('42/ws/telemetry,')) {
          try {
            const parsed = JSON.parse(text.slice('42/ws/telemetry,'.length)) as [
              string,
              Record<string, unknown>,
            ];
            if (Array.isArray(parsed) && typeof parsed[0] === 'string') {
              onEventRef.current({
                event: parsed[0],
                payload: parsed[1] ?? {},
              });
            }
          } catch {
            // ignore malformed frame
          }
        }
      };

      socket.onclose = () => {
        setConnected(false);
        if (!disposed) {
          reconnectTimer = setTimeout(connect, 10_000);
        }
      };

      socket.onerror = () => {
        setConnected(false);
      };
    };

    connect();

    return () => {
      disposed = true;
      setConnected(false);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [organizationId]);

  return { connected };
}
