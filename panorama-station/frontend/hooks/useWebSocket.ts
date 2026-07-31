// frontend/hooks/useWebSocket.ts
import { useRef, useCallback, useState, useEffect } from 'react';
import type { ServerMessage, ClientMessage } from '../types';

export type ConnectionState = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error';

interface UseWebSocketOptions {
  onMessage: (msg: ServerMessage) => void;
  onError?: (err: Event) => void;
  onClose?: (clean: boolean) => void;
}

interface UseWebSocketResult {
  connect: () => void;
  disconnect: () => void;
  send: (msg: ClientMessage) => void;
  connectionState: ConnectionState;
}

const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_BASE_DELAY = 1000;
const HEARTBEAT_INTERVAL = 20000;

export function useWebSocket(wsUrl: string, options: UseWebSocketOptions): UseWebSocketResult {
  const wsRef = useRef<WebSocket | null>(null);
  const queueRef = useRef<ClientMessage[]>([]);
  // 用 ref 持有最新的 options，避免重连闭包捕获过期回调
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const reconnectAttemptsRef = useRef(0);
  const manualCloseRef = useRef(false);
  const heartbeatRef = useRef<number | null>(null);

  const [connectionState, setConnectionState] = useState<ConnectionState>('idle');

  const clearHeartbeat = useCallback(() => {
    if (heartbeatRef.current !== null) {
      window.clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
  }, []);

  const startHeartbeat = useCallback(() => {
    clearHeartbeat();
    heartbeatRef.current = window.setInterval(() => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          // ping 帧：后端 starlette 会自动回 pong，保持代理连接不超时
          ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          /* ignore */
        }
      }
    }, HEARTBEAT_INTERVAL);
  }, [clearHeartbeat]);

  const flushQueue = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const pending = queueRef.current.splice(0);
    for (const msg of pending) {
      try {
        ws.send(JSON.stringify(msg));
      } catch {
        /* ignore */
      }
    }
  }, []);

  const doClose = useCallback((manual: boolean) => {
    manualCloseRef.current = manual;
    clearHeartbeat();
    const ws = wsRef.current;
    if (ws) {
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      wsRef.current = null;
    }
    queueRef.current = [];
    setConnectionState('disconnected');
  }, [clearHeartbeat]);

  const connect = useCallback(() => {
    const existing = wsRef.current;
    if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
      return;
    }
    manualCloseRef.current = false;
    setConnectionState('connecting');

    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      setConnectionState('error');
      return;
    }
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectAttemptsRef.current = 0;
      setConnectionState('connected');
      flushQueue();
      startHeartbeat();
    };

    ws.onmessage = (event) => {
      try {
        const msg: ServerMessage = JSON.parse(event.data);
        optionsRef.current.onMessage(msg);
      } catch (e) {
        console.error('Failed to parse WebSocket message:', e);
      }
    };

    ws.onerror = (err) => {
      console.error('WebSocket error:', err);
      setConnectionState('error');
      optionsRef.current.onError?.(err);
    };

    ws.onclose = () => {
      clearHeartbeat();
      wsRef.current = null;
      if (manualCloseRef.current) {
        setConnectionState('disconnected');
        optionsRef.current.onClose?.(true);
        return;
      }
      // 非手动断开：尝试指数退避重连
      if (reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS) {
        const delay = RECONNECT_BASE_DELAY * Math.pow(2, reconnectAttemptsRef.current);
        reconnectAttemptsRef.current += 1;
        setConnectionState('connecting');
        window.setTimeout(() => {
          if (!manualCloseRef.current) connect();
        }, delay);
        return;
      }
      setConnectionState('disconnected');
      optionsRef.current.onClose?.(false);
    };
  }, [wsUrl, flushQueue, startHeartbeat, clearHeartbeat]);

  const disconnect = useCallback(() => {
    doClose(true);
  }, [doClose]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    } else {
      // CONNECTING 或尚未连接时入队，onopen 后自动 flush。
      // 仅在非手动关闭状态下排队，避免向已断开连接堆积消息。
      if (!manualCloseRef.current) {
        queueRef.current.push(msg);
      }
    }
  }, []);

  // 组件卸载时务必关闭连接，避免 WebSocket 泄漏导致后端 Agent 失控
  useEffect(() => {
    return () => {
      const ws = wsRef.current;
      if (ws) {
        ws.onclose = null;
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        wsRef.current = null;
      }
      clearHeartbeat();
      manualCloseRef.current = true;
    };
  }, [clearHeartbeat]);

  return { connect, disconnect, send, connectionState };
}
