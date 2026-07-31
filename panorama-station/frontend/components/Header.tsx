// frontend/components/Header.tsx
import React from 'react';

export type HeaderStatus = 'idle' | 'running' | 'completed' | 'error';
export type ConnectionState = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error';

interface HeaderProps {
  status: HeaderStatus;
  statusText?: string;
  connectionState?: ConnectionState;
}

const statusDotColor: Record<HeaderStatus, string> = {
  idle: 'bg-success',
  running: 'bg-running animate-status-dot',
  completed: 'bg-success',
  error: 'bg-red-500',
};

const connectionDotColor: Record<ConnectionState, string> = {
  idle: 'bg-border',
  connecting: 'bg-warn animate-status-dot',
  connected: 'bg-success',
  disconnected: 'bg-border',
  error: 'bg-red-500',
};

const connectionLabel: Record<ConnectionState, string> = {
  idle: '未连接',
  connecting: '连接中',
  connected: '已连接',
  disconnected: '已断开',
  error: '连接失败',
};

export function Header({ status, statusText = '就绪', connectionState = 'idle' }: HeaderProps) {
  return (
    <header className="flex items-center gap-3 px-6 py-4 border-b border-border bg-surface flex-shrink-0">
      {/* Icon */}
      <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center flex-shrink-0">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-[18px] h-[18px] text-white"
        >
          <path d="M12 2L2 7l10 5 10-5-10-5z" />
          <path d="M2 17l10 5 10-5" />
          <path d="M2 12l10 5 10-5" />
        </svg>
      </div>

      {/* Title */}
      <span className="text-[15px] font-semibold tracking-tight text-fg">
        业务录制 Agent
      </span>

      {/* Version badge */}
      <span className="font-mono text-[11px] font-medium px-2 py-0.5 rounded border border-border bg-surface-alt text-muted tracking-wide">
        v1.0.0
      </span>

      {/* Status indicators */}
      <div className="ml-auto flex items-center gap-4 text-xs text-muted font-mono tracking-wide">
        <div className="flex items-center gap-1.5" title="WebSocket 连接状态">
          <span className={`w-[7px] h-[7px] rounded-full ${connectionDotColor[connectionState]}`} />
          <span>{connectionLabel[connectionState]}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`w-[7px] h-[7px] rounded-full ${statusDotColor[status]}`} />
          <span>{statusText}</span>
        </div>
      </div>
    </header>
  );
}