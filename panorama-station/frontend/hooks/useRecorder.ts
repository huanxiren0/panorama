// frontend/hooks/useRecorder.ts
import { useState, useCallback, useRef, useEffect } from 'react';
import type {
  RecorderState,
  StepData,
  DoneData,
  RecordingResult,
  AgentConfig,
  ServerMessage,
} from '../types';
import { useWebSocket } from './useWebSocket';

interface UseRecorderOptions {
  wsUrl: string;
  apiUrl: string;
}

export function useRecorder({ wsUrl, apiUrl }: UseRecorderOptions) {
  const [state, setState] = useState<RecorderState>('idle');
  const [prompt, setPrompt] = useState('');
  const [optimizedPrompt, setOptimizedPrompt] = useState('');
  const [currentStep, setCurrentStep] = useState<StepData | null>(null);
  const [steps, setSteps] = useState<StepData[]>([]);
  const [result, setResult] = useState<RecordingResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [helpQuery, setHelpQuery] = useState<string | null>(null);

  // 用 ref 同步追踪 steps，避免闭包过期问题
  const stepsRef = useRef<StepData[]>([]);
  // 等待 WebSocket 连接成功后发送的 start 配置
  const pendingConfigRef = useRef<AgentConfig | null>(null);

  const handleMessage = useCallback((msg: ServerMessage) => {
    // 轻量运行时校验：过滤畸形消息，避免渲染期崩溃
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      console.error('Invalid WebSocket message received:', msg);
      return;
    }
    switch (msg.type) {
      case 'step': {
        const step: StepData = msg.data;
        setCurrentStep(step);
        setSteps((prev) => {
          const next = [...prev, step];
          stepsRef.current = next;
          return next;
        });
        break;
      }
      case 'done': {
        const data: DoneData = msg.data;
        const currentSteps = stepsRef.current;
        setResult({
          duration: data.duration,
          totalInputTokens: data.totalInputTokens,
          totalOutputTokens: data.totalOutputTokens,
          finalResult: data.finalResult,
          errors: data.errors,
          history: data.history,
          screenshots: currentSteps.map((s) => s.screenshot || '').filter(Boolean),
          steps: currentSteps,
          optimizedPrompt: '',
        });
        setState('completed');
        break;
      }
      case 'error': {
        const errMsg = typeof msg.data === 'string'
          ? msg.data
          : msg.data?.message || '未知错误';
        setError(errMsg);
        setState('error');
        break;
      }
      case 'asking_help': {
        setHelpQuery(msg.data?.query || '');
        break;
      }
    }
  }, []);

  const ws = useWebSocket(wsUrl, {
    onMessage: handleMessage,
    onClose: (clean) => {
      // 连接断开：清理待发送的 start 配置；若已在录制/暂停中则标记错误
      pendingConfigRef.current = null;
      setState((prev) => (prev === 'recording' || prev === 'paused' ? 'error' : prev));
      setError((prev) => prev ?? (clean ? '与后端的连接已断开，请重试' : 'WebSocket 连接已断开'));
    },
    onError: () => {
      setError((prev) => prev ?? 'WebSocket 连接出错');
    },
  });

  const optimizePrompt = useCallback(async () => {
    if (!prompt.trim()) return;
    setState('optimizing');
    try {
      const res = await fetch(`${apiUrl}/prompt/optimize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
        }),
      });

      // 先检查 HTTP 状态码
      if (!res.ok) {
        const text = await res.text();
        // 尝试提取后端返回的错误信息，否则显示状态码
        const msg = text && text.startsWith('{')
          ? (JSON.parse(text).detail || JSON.parse(text).message || text)
          : `服务器错误 (${res.status})`;
        setError(msg);
        setState('error');
        return;
      }

      const data = await res.json();
      setOptimizedPrompt(data.optimizedPrompt);
      setState('ready');
    } catch (e: any) {
      // JSON 解析失败（如后端返回 HTML 错误页）
      const msg = e.message?.includes('not valid JSON')
        ? '服务器返回了非 JSON 格式的错误，请检查后端服务是否正常'
        : e.message || '请求失败';
      setError(msg);
      setState('error');
    }
  }, [prompt, apiUrl]);

  const startRecording = useCallback((config: AgentConfig) => {
    setSteps([]);
    setCurrentStep(null);
    setResult(null);
    setError(null);
    setHelpQuery(null);
    // 先建立 WebSocket，连接成功后再发送 start 并切到 recording，
    // 避免前端已显示“录制中”但实际连接尚未建立，造成无响应的错觉。
    pendingConfigRef.current = config;
    ws.connect();
  }, [ws]);

  // WebSocket 连接成功后，自动发送 pending 的 start 消息
  useEffect(() => {
    if (pendingConfigRef.current && ws.connectionState === 'connected') {
      const config = pendingConfigRef.current;
      pendingConfigRef.current = null;
      setState('recording');
      ws.send({ type: 'start', data: config });
    }
  }, [ws, ws.connectionState]);

  const stopRecording = useCallback(() => {
    ws.send({ type: 'stop' });
    ws.disconnect();
    setState('idle');
  }, [ws]);

  const pauseRecording = useCallback(() => {
    ws.send({ type: 'pause' });
    setState('paused');
  }, [ws]);

  const resumeRecording = useCallback(() => {
    ws.send({ type: 'resume' });
    setState('recording');
  }, [ws]);

  const respondHelp = useCallback((response: string) => {
    ws.send({ type: 'help_response', data: { response } });
    setHelpQuery(null);
  }, [ws]);

  const reset = useCallback(() => {
    ws.disconnect();
    pendingConfigRef.current = null;
    setState('idle');
    setPrompt('');
    setOptimizedPrompt('');
    setCurrentStep(null);
    setSteps([]);
    setResult(null);
    setError(null);
    setHelpQuery(null);
  }, [ws]);

  return {
    state,
    connectionState: ws.connectionState,
    prompt,
    setPrompt,
    optimizedPrompt,
    setOptimizedPrompt,
    currentStep,
    steps,
    result,
    error,
    helpQuery,
    optimizePrompt,
    startRecording,
    stopRecording,
    pauseRecording,
    resumeRecording,
    respondHelp,
    reset,
  };
}