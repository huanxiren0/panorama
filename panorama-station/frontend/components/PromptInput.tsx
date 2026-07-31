// frontend/components/PromptInput.tsx
import React, { useRef, useEffect } from 'react';

interface PromptInputProps {
  prompt: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
  placeholder?: string;
  hideHint?: boolean;
}

export function PromptInput({
  prompt,
  onChange,
  onSubmit,
  disabled = false,
  placeholder = '输入指令，例如：查询最近 7 天的活跃用户...',
  hideHint = false,
}: PromptInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onChange(e.target.value);
    // Auto-resize
    const el = e.target;
    el.style.height = '44px';
    el.style.height = Math.min(el.scrollHeight, 200) + 'px';
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!disabled && prompt.trim()) {
        onSubmit();
      }
    }
  };

  // Reset height when prompt is cleared externally
  useEffect(() => {
    if (textareaRef.current && !prompt) {
      textareaRef.current.style.height = '44px';
    }
  }, [prompt]);

  return (
    <div className="px-6 pb-5 pt-4 border-t border-border bg-surface flex-shrink-0">
      <div className="flex gap-2.5 items-end">
        <textarea
          ref={textareaRef}
          className="flex-1 min-h-[44px] max-h-[200px] px-3.5 py-2.5 font-mono text-[13px] text-fg bg-surface-alt border border-border rounded-lg resize-none outline-none leading-relaxed transition-colors duration-200 focus:border-accent focus:bg-surface disabled:opacity-50 disabled:cursor-not-allowed"
          placeholder={placeholder}
          value={prompt}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
          rows={1}
          disabled={disabled}
        />
        <button
          className="h-11 px-5 text-[13px] font-semibold text-white bg-accent rounded-lg cursor-pointer flex items-center gap-1.5 whitespace-nowrap flex-shrink-0 transition-colors duration-150 active:scale-[0.97] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 hover:bg-accent-dark"
          onClick={onSubmit}
          disabled={disabled || !prompt.trim()}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-[15px] h-[15px]"
          >
            <line x1="22" y1="2" x2="11" y2="13" />
            <polygon points="22 2 15 22 11 13 2 9 22 2" />
          </svg>
          确定
        </button>
      </div>
      {!hideHint && (
        <div className="mt-2 text-[11px] text-muted opacity-50 tracking-wide">
          Enter 发送 · Shift+Enter 换行
        </div>
      )}
    </div>
  );
}