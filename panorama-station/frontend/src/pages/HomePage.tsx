import React from 'react';
import { useNavigate } from 'react-router-dom';

export default function HomePage() {
  const navigate = useNavigate();

  return (
    <div className="h-full bg-bg flex items-start justify-center">
      <div className="h-full w-full max-w-app bg-surface border-x border-border flex flex-col">
        {/* Header */}
        <header className="flex items-center gap-3 px-6 py-4 border-b border-border bg-surface flex-shrink-0">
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
          <span className="text-[15px] font-semibold tracking-tight text-fg">
            业务录制 Agent
          </span>
          <span className="font-mono text-[11px] font-medium px-2 py-0.5 rounded border border-border bg-surface-alt text-muted tracking-wide ml-2">
            v1.0.0
          </span>
          <div className="ml-auto flex items-center gap-1.5 text-xs text-muted font-mono tracking-wide">
            <span className="w-[7px] h-[7px] rounded-full bg-success" />
            <span>就绪</span>
          </div>
        </header>

        {/* Hero */}
        <div className="flex-1 flex flex-col items-center justify-center gap-6 px-6 -mt-16">
          <div className="w-20 h-20 rounded-2xl bg-accent-light border border-accent/20 flex items-center justify-center">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-10 h-10 text-accent"
            >
              <path d="M12 2L2 7l10 5 10-5-10-5z" />
              <path d="M2 17l10 5 10-5" />
              <path d="M2 12l10 5 10-5" />
            </svg>
          </div>

          <div className="text-center space-y-2">
            <h1 className="text-2xl font-semibold text-fg tracking-tight">
              浏览器业务录制
            </h1>
            <p className="text-sm text-muted max-w-sm leading-relaxed">
              输入自然语言指令，AI 自动执行浏览器操作并记录每一步的截图与执行过程
            </p>
          </div>

          <button
            onClick={() => navigate('/recorder')}
            className="h-12 px-8 text-sm font-semibold text-white bg-accent rounded-xl hover:bg-accent-dark transition-colors duration-150 flex items-center gap-2"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-4 h-4"
            >
              <polygon points="5 3 19 12 5 21 5 3" />
            </svg>
            开始录制
          </button>
        </div>
      </div>
    </div>
  );
}