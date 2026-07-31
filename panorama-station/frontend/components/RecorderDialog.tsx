// frontend/components/RecorderDialog.tsx
import React, { useState } from 'react';
import type { RecorderState, RecordingResult, AgentConfig, HeaderStatus } from '../types';
import { useRecorder } from '../hooks/useRecorder';
import { Header } from './Header';
import { PromptInput } from './PromptInput';
import { EmptyState } from './EmptyState';
import { StepTimeline } from './StepTimeline';
import { RecordingResult as RecordingResultComponent } from './RecordingResult';

interface RecorderDialogProps {
  wsUrl: string;
  apiUrl: string;
  onComplete?: (result: RecordingResult) => void;
}

export function RecorderDialog({
  wsUrl,
  apiUrl,
  onComplete,
}: RecorderDialogProps) {
  const recorder = useRecorder({ wsUrl, apiUrl });
  const [helpResponse, setHelpResponse] = useState('');

  // ── Map recorder state to header status ──
  const headerStatus: HeaderStatus =
    recorder.state === 'recording' || recorder.state === 'paused'
      ? 'running'
      : recorder.state === 'completed'
        ? 'completed'
        : recorder.state === 'error'
          ? 'error'
          : 'idle';

  const headerStatusText =
    recorder.state === 'recording'
      ? '录制中'
      : recorder.state === 'paused'
        ? '已暂停'
        : recorder.state === 'completed'
          ? '已完成'
          : recorder.state === 'error'
            ? '出错'
            : '就绪';

  // ── Handlers ──
  const handleStartRecording = () => {
    const config: AgentConfig = {
      task: recorder.optimizedPrompt,
    };
    recorder.startRecording(config);
  };

  const handlePromptSubmit = () => {
    if (recorder.state === 'idle' || recorder.state === 'optimizing') {
      recorder.optimizePrompt();
    }
  };

  const handleDone = () => {
    if (recorder.result && onComplete) {
      onComplete(recorder.result);
    }
  };

  const handleHelpSubmit = () => {
    if (helpResponse.trim()) {
      recorder.respondHelp(helpResponse.trim());
      setHelpResponse('');
    }
  };

  // ── Render flow content based on state ──
  const renderFlowContent = () => {
    switch (recorder.state) {
      // ── Idle ──
      case 'idle':
        return <EmptyState isOptimizing={false} />;

      // ── Optimizing ──
      case 'optimizing':
        return <EmptyState isOptimizing={true} />;

      // ── Ready ──
      case 'ready': {
        const isConnecting = recorder.connectionState === 'connecting' || recorder.connectionState === 'connected';
        return (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Optimized prompt */}
            <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-8">
              <div className="font-mono text-[11px] font-medium text-muted tracking-wider uppercase flex items-center gap-2 mb-4">
                <span>优化后的任务指令</span>
                <span className="flex-1 h-px bg-border" />
              </div>
              <textarea
                className="w-full min-h-[260px] text-sm text-fg bg-surface-alt border border-border rounded-lg px-4 py-3 font-mono leading-relaxed resize-y focus:outline-none focus:border-accent"
                value={recorder.optimizedPrompt}
                onChange={(e) => recorder.setOptimizedPrompt(e.target.value)}
                rows={10}
              />
            </div>

            {/* Start button — fixed at bottom */}
            <div className="px-6 py-4 border-t border-border bg-surface flex-shrink-0">
              <button
                onClick={handleStartRecording}
                disabled={isConnecting}
                className={`w-full h-11 text-sm font-semibold text-white rounded-lg transition-colors duration-150 flex items-center justify-center gap-2 ${
                  isConnecting
                    ? 'bg-accent/60 cursor-not-allowed'
                    : 'bg-accent hover:bg-accent-dark'
                }`}
              >
                {isConnecting ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    连接中…
                  </>
                ) : (
                  '开始录制'
                )}
              </button>
            </div>
          </div>
        );
      }

      // ── Recording / Paused ──
      case 'recording':
      case 'paused': {
        const isPaused = recorder.state === 'paused';
        return (
          <>
            {/* Prompt display */}
            <div className="px-6 pt-6 pb-0">
              <div className="font-mono text-[11px] font-medium text-muted tracking-wider uppercase flex items-center gap-2 mb-3">
                <span>用户指令</span>
                <span className="flex-1 h-px bg-border" />
              </div>
              <div className="text-sm text-fg bg-surface-alt border border-border rounded-lg px-4 py-3 mb-5 leading-relaxed font-mono">
                {recorder.optimizedPrompt || recorder.prompt}
              </div>
              <div className="font-mono text-[11px] font-medium text-muted tracking-wider uppercase flex items-center gap-2 mb-0">
                <span>执行流程</span>
                <span className="flex-1 h-px bg-border" />
              </div>
            </div>
            <StepTimeline
              steps={recorder.steps}
              currentStepNum={recorder.currentStep?.stepNum}
              isPaused={isPaused}
              onPause={recorder.pauseRecording}
              onResume={recorder.resumeRecording}
              onStop={recorder.stopRecording}
            />
          </>
        );
      }

      // ── Completed ──
      case 'completed': {
        return (
          <>
            {/* Prompt display */}
            <div className="px-6 pt-6 pb-0">
              <div className="font-mono text-[11px] font-medium text-muted tracking-wider uppercase flex items-center gap-2 mb-3">
                <span>用户指令</span>
                <span className="flex-1 h-px bg-border" />
              </div>
              <div className="text-sm text-fg bg-surface-alt border border-border rounded-lg px-4 py-3 mb-5 leading-relaxed font-mono">
                {recorder.optimizedPrompt || recorder.prompt}
              </div>
              <div className="font-mono text-[11px] font-medium text-muted tracking-wider uppercase flex items-center gap-2 mb-0">
                <span>执行流程</span>
                <span className="flex-1 h-px bg-border" />
              </div>
            </div>
            <StepTimeline
              steps={recorder.steps}
              currentStepNum={recorder.currentStep?.stepNum}
              isPaused={false}
              onPause={() => {}}
              onResume={() => {}}
              onStop={() => {}}
            />
            {recorder.result && (
              <RecordingResultComponent
                result={recorder.result}
                onClose={handleDone}
                onReset={recorder.reset}
              />
            )}
          </>
        );
      }

      // ── Error ──
      case 'error': {
        return (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 px-6">
            <div className="w-14 h-14 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-6 h-6 text-red-500"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <div className="text-sm text-red-500 font-mono text-center leading-relaxed">
              {recorder.error || '执行出错'}
            </div>
            <button
              onClick={recorder.reset}
              className="h-10 px-5 text-sm font-semibold text-white bg-accent rounded-lg hover:bg-accent-dark transition-colors duration-150"
            >
              重新开始
            </button>
          </div>
        );
      }

      default:
        return null;
    }
  };

  // ── Determine if input area should be shown ──
  const showInputArea = recorder.state === 'idle' || recorder.state === 'optimizing';

  return (
    <div className="h-full bg-bg flex items-start justify-center">
      <div className="h-full w-full max-w-app bg-surface border-x border-border flex flex-col">
        {/* Header */}
        <Header status={headerStatus} statusText={headerStatusText} connectionState={recorder.connectionState} />

        {/* Flow area */}
        <div className="flex-1 flex flex-col min-h-0">
          {renderFlowContent()}
        </div>

        {/* Input area (only shown in idle/optimizing) */}
        {showInputArea && (
          <PromptInput
            prompt={recorder.prompt}
            onChange={recorder.setPrompt}
            onSubmit={handlePromptSubmit}
            disabled={recorder.state === 'optimizing'}
            placeholder="输入指令，例如：查询最近 7 天的活跃用户..."
          />
        )}

        {/* Help dialog overlay */}
        {recorder.helpQuery && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30">
            <div className="bg-surface rounded-xl p-6 w-96 shadow-2xl border border-border">
              <h3 className="font-semibold text-fg mb-2">Agent 需要帮助</h3>
              <p className="text-sm text-muted mb-4 leading-relaxed">{recorder.helpQuery}</p>
              <textarea
                className="w-full border border-border rounded-lg px-3 py-2 mb-4 text-sm font-mono text-fg bg-surface-alt resize-none focus:outline-none focus:border-accent"
                rows={3}
                value={helpResponse}
                onChange={(e) => setHelpResponse(e.target.value)}
                placeholder="输入你的回答..."
              />
              <button
                onClick={handleHelpSubmit}
                className="w-full h-10 text-sm font-semibold text-white bg-accent rounded-lg hover:bg-accent-dark transition-colors duration-150"
              >
                提交回答
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}