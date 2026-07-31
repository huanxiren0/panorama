// frontend/components/StepTimeline.tsx
import React, { useEffect, useRef, useState } from 'react';
import type { StepData } from '../types';

interface StepTimelineProps {
  steps: StepData[];
  currentStepNum?: number;
  isPaused: boolean;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
}

interface StepItemProps {
  step: StepData;
  stepNum: number;
  isCurrent: boolean;
  isLast: boolean;
  isPaused: boolean;
  onImageClick: (src: string) => void;
}

function formatAction(action: Record<string, any>): string {
  // browser-use 0.1.48 ActionModel 序列化为 { "<action_name>": {params} }
  // 例如 {"click_element": {"index": 3}}；无参数时为 {"done": null}。
  const keys = Object.keys(action);
  if (keys.length === 0) return '(空动作)';
  const name = keys[0];
  const params = action[name];
  if (params == null) return `${name}()`;
  if (typeof params !== 'object') return `${name}(${String(params)})`;
  const paramStr = Object.entries(params)
    .map(([k, v]) => {
      const display = typeof v === 'object' ? JSON.stringify(v) : String(v);
      return `${k}=${display.length > 90 ? display.slice(0, 90) + '…' : display}`;
    })
    .join(', ');
  return paramStr ? `${name}(${paramStr})` : `${name}()`;
}

/** 将截图数据规范为可直接用于 <img src> 的完整 data URL。*/
function toDataUrl(screenshot: string | null): string | null {
  if (!screenshot) return null;
  return screenshot.startsWith('data:')
    ? screenshot
    : `data:image/jpeg;base64,${screenshot}`;
}

function StepItem({ step, stepNum, isCurrent, isLast, isPaused, onImageClick }: StepItemProps) {
  const status = isCurrent
    ? isPaused ? 'paused' : 'running'
    : step.isError ? 'error' : 'done';

  const statusLabel: Record<string, string> = {
    running: '执行中',
    paused: '已暂停',
    done: '完成',
    error: '失败',
    pending: '等待',
  };

  const dotClass = {
    running: 'border-running bg-running animate-dot-pulse',
    paused: 'border-warn bg-warn',
    done: 'border-success bg-success',
    error: 'border-red-500 bg-red-500',
    pending: 'border-border bg-surface',
  };

  const statusBadgeClass = {
    running: 'bg-running-light text-running',
    paused: 'bg-warn-light text-warn',
    done: 'bg-success-light text-success',
    error: 'bg-red-50 text-red-500',
    pending: 'bg-surface-alt text-muted',
  };

  const connectorClass = isLast
    ? ''
    : status === 'done'
      ? 'bg-success'
      : status === 'running'
        ? 'bg-gradient-to-b from-running to-border'
        : status === 'paused'
          ? 'bg-gradient-to-b from-warn to-border'
          : 'bg-border';

  const actionList = Array.isArray(step.action) ? step.action : [];
  const hasScreenshot = !!step.screenshot;
  const hasDetails = !!step.url || actionList.length > 0 || !!step.currentState;

  return (
    <div className="animate-step-in" style={{ animationDelay: `${stepNum * 0.05}s` }}>
      <div className="flex gap-4">
        {/* Timeline line */}
        <div className="flex flex-col items-center w-6 flex-shrink-0 relative">
          <div className={`w-2.5 h-2.5 rounded-full border-2 ${dotClass[status]} relative z-10 transition-all duration-300`} />
          {!isLast && (
            <div className={`w-0.5 flex-1 min-h-[20px] transition-colors duration-300 ${connectorClass}`} />
          )}
        </div>

        {/* Content */}
        <div className="flex-1 pb-6 min-w-0">
          {/* Header */}
          <div className="flex items-center gap-2 mb-2">
            <span className="text-[13px] font-semibold text-fg tracking-tight">
              {step.action?.[0]?.description || step.currentState?.nextGoal || `Step ${stepNum + 1}`}
            </span>
            <span className={`font-mono text-[10px] font-medium px-1.5 py-0.5 rounded-sm tracking-wide uppercase ${statusBadgeClass[status]}`}>
              {statusLabel[status]}
            </span>
          </div>

          {hasDetails && (
            <div className="mt-1.5 text-xs bg-surface-alt border border-border rounded-lg overflow-hidden">
              {/* URL */}
              {step.url && (
                <div className="px-3 py-2 border-b border-border/60">
                  <div className="text-[10px] font-medium text-muted uppercase tracking-wider mb-0.5">页面 URL</div>
                  <div className="font-mono text-fg truncate" title={step.url}>{step.url}</div>
                </div>
              )}

              {/* Actions */}
              {actionList.length > 0 && (
                <div className="px-3 py-2 border-b border-border/60">
                  <div className="text-[10px] font-medium text-muted uppercase tracking-wider mb-1">执行动作 / API</div>
                  <div className="space-y-1">
                    {actionList.map((action, i) => (
                      <div key={i} className="font-mono text-accent break-all leading-relaxed">
                        {formatAction(action)}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Current state */}
              {step.currentState && (
                <div className="px-3 py-2">
                  {step.currentState.evaluationPreviousGoal && (
                    <div className="text-muted leading-relaxed mb-1">
                      {step.currentState.evaluationPreviousGoal}
                    </div>
                  )}
                  {step.currentState.nextGoal && (
                    <div className="text-fg font-medium leading-relaxed">
                      → {step.currentState.nextGoal}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Screenshot */}
          {hasScreenshot && (
            <div className="mt-2">
              <div className="text-[10px] font-medium text-muted uppercase tracking-wider mb-1">页面截图</div>
              <button
                type="button"
                onClick={() => onImageClick(toDataUrl(step.screenshot)!)}
                className="block w-full max-w-md rounded-lg border border-border overflow-hidden hover:border-accent hover:shadow-sm transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-accent/40"
              >
                <img
                  src={toDataUrl(step.screenshot) || undefined}
                  alt={`Step ${stepNum + 1} screenshot`}
                  className="w-full h-auto object-contain bg-surface-alt"
                  loading="lazy"
                />
              </button>
            </div>
          )}

          {isCurrent && status === 'running' && (
            <div className="text-[11px] text-muted font-mono mt-2 tracking-wide">
              执行中…
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute top-4 right-4 text-white/80 hover:text-white text-sm font-medium"
      >
        关闭
      </button>
      <img
        src={toDataUrl(src) || undefined}
        alt="截图放大"
        className="max-w-full max-h-full rounded-lg shadow-2xl object-contain"
        onClick={(e) => e.stopPropagation()}
      />
    </div>
  );
}

export function StepTimeline({
  steps,
  currentStepNum,
  isPaused,
  onPause,
  onResume,
  onStop,
}: StepTimelineProps) {
  const flowRef = useRef<HTMLDivElement>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  useEffect(() => {
    if (flowRef.current) {
      flowRef.current.scrollTop = flowRef.current.scrollHeight;
    }
  }, [steps]);

  return (
    <>
      <div className="flex-1 overflow-y-auto custom-scrollbar" ref={flowRef}>
        <div className="px-6 py-8">
          {steps.length === 0 && (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="w-8 h-8 rounded-full border-2 border-border border-t-running animate-spin mb-3" />
              <div className="text-sm text-muted font-mono">等待 Agent 返回第一步…</div>
              <div className="text-[11px] text-muted/70 mt-1">若长时间无响应，请检查后端日志与 LLM 配置</div>
            </div>
          )}
          <div className="flow-steps">
            {steps.map((step, i) => (
              <StepItem
                key={step.stepNum ?? i}
                step={step}
                stepNum={i}
                isCurrent={step.stepNum === currentStepNum}
                isLast={i === steps.length - 1}
                isPaused={isPaused}
                onImageClick={setLightboxSrc}
              />
            ))}
          </div>
        </div>

        {/* Controls */}
        <div className="px-6 pb-6 pt-2 border-t border-border">
          <div className="flex gap-2">
            <button
              onClick={isPaused ? onResume : onPause}
              className="flex-1 h-10 text-xs font-semibold text-white rounded-lg transition-colors duration-150"
              style={{ background: isPaused ? 'var(--success)' : 'var(--warn)' }}
            >
              {isPaused ? '▶ 继续执行' : '⏸ 暂停'}
            </button>
            <button
              onClick={onStop}
              className="flex-1 h-10 text-xs font-semibold text-white rounded-lg transition-colors duration-150"
              style={{ background: '#dc2626' }}
            >
              ⏹ 停止
            </button>
          </div>
        </div>
      </div>

      {lightboxSrc && <Lightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />}
    </>
  );
}
