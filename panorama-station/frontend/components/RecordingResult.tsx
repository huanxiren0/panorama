// frontend/components/RecordingResult.tsx
import React from 'react';
import type { RecordingResult as RecordingResultType } from '../types';

interface RecordingResultProps {
  result: RecordingResultType;
  onClose: () => void;
  onReset: () => void;
}

export function RecordingResult({ result, onClose, onReset }: RecordingResultProps) {
  return (
    <div className="px-6 py-8 space-y-6 animate-fade-in">
      {/* Summary Stats */}
      <div className="grid grid-cols-3 gap-4">
        <div className="p-4 bg-accent-light rounded-xl text-center">
          <div className="text-2xl font-bold text-accent font-mono">
            {result.duration.toFixed(1)}s
          </div>
          <div className="text-xs text-muted mt-0.5">执行时长</div>
        </div>
        <div className="p-4 bg-success-light rounded-xl text-center">
          <div className="text-2xl font-bold text-success font-mono">
            {result.totalInputTokens.toLocaleString()}
          </div>
          <div className="text-xs text-muted mt-0.5">输入 Token</div>
        </div>
        <div className="p-4 bg-running-light rounded-xl text-center">
          <div className="text-2xl font-bold text-running font-mono">
            {result.steps.length}
          </div>
          <div className="text-xs text-muted mt-0.5">执行步骤</div>
        </div>
      </div>

      {/* Final Result */}
      {result.finalResult && (
        <div className="p-4 bg-surface-alt border border-border rounded-xl">
          <div className="text-xs font-medium text-muted mb-1.5 tracking-wide uppercase">执行结果</div>
          <div className="text-sm text-fg leading-relaxed font-mono">{result.finalResult}</div>
        </div>
      )}

      {/* Errors */}
      {result.errors.filter(Boolean).length > 0 && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl">
          <div className="text-xs font-medium text-red-700 mb-1.5 tracking-wide uppercase">错误</div>
          <ul className="text-sm text-red-600 list-disc list-inside font-mono space-y-0.5">
            {result.errors.filter(Boolean).map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Screenshot thumbnails */}
      {result.screenshots.length > 0 && (
        <div>
          <div className="text-xs font-medium text-muted mb-2 tracking-wide uppercase">步骤截图</div>
          <div className="grid grid-cols-4 gap-2">
            {result.screenshots.map((screenshot, i) => (
              <div key={i} className="border border-border rounded-lg overflow-hidden bg-surface">
                <img
                  src={`data:image/jpeg;base64,${screenshot}`}
                  alt={`Screenshot ${i + 1}`}
                  className="w-full h-24 object-cover"
                />
                <div className="text-[11px] text-center text-muted py-1 font-mono">
                  Step {i + 1}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-3 pt-2">
        <button
          onClick={onClose}
          className="flex-1 h-11 text-sm font-semibold text-white bg-accent rounded-lg hover:bg-accent-dark transition-colors duration-150"
        >
          完成
        </button>
        <button
          onClick={onReset}
          className="px-6 h-11 text-sm font-semibold text-muted bg-surface-alt border border-border rounded-lg hover:bg-border transition-colors duration-150"
        >
          重新录制
        </button>
      </div>
    </div>
  );
}