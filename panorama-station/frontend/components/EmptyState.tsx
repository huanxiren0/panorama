// frontend/components/EmptyState.tsx
import React from 'react';

interface EmptyStateProps {
  isOptimizing?: boolean;
}

export function EmptyState({ isOptimizing = false }: EmptyStateProps) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-4 text-muted">
      <div className="w-14 h-14 rounded-xl bg-surface-alt border border-dashed border-border flex items-center justify-center">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-6 h-6 text-muted opacity-50"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      </div>
      <div className="text-sm leading-relaxed text-center">
        {isOptimizing ? '正在润色提示词...' : '输入提示词，查看 AI 操作数据流'}
      </div>
      <div className="text-xs text-border font-mono tracking-wide">
        {isOptimizing ? '请稍候' : '支持自然语言指令，如「查询最近活跃用户」'}
      </div>
    </div>
  );
}