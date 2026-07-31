// frontend/types/index.ts

/** Current step data from agent execution */
export interface StepData {
  stepNum: number;
  screenshot: string | null;  // base64 encoded JPEG
  url: string;
  title: string;
  currentState: {
    evaluationPreviousGoal: string;
    memory: string;
    nextGoal: string;
  } | null;
  action: Record<string, any>[];
  isError?: boolean;
  errorMessage?: string;
}

/** Final result when agent completes */
export interface DoneData {
  duration: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  finalResult: string | null;
  errors: (string | null)[];
  history: any;
}

/** WebSocket message from server */
export interface ServerMessage {
  type: 'step' | 'done' | 'error' | 'asking_help';
  data?: any;
}

/** WebSocket message to server */
export interface ClientMessage {
  type: 'start' | 'stop' | 'pause' | 'resume' | 'help_response';
  data?: Record<string, any>;
}

/** Agent configuration sent when starting recording.
 *  LLM settings are configured server-side; frontend only sends the task.
 */
export interface AgentConfig {
  task: string;
}

/** Recording result returned to caller */
export interface RecordingResult {
  duration: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  finalResult: string | null;
  errors: (string | null)[];
  history: any;
  screenshots: string[];
  steps: StepData[];
  optimizedPrompt: string;
}

/** Recorder state machine states */
export type RecorderState =
  | 'idle'
  | 'optimizing'
  | 'ready'
  | 'recording'
  | 'paused'
  | 'completed'
  | 'error';

/** Header status indicator */
export type HeaderStatus = 'idle' | 'running' | 'completed' | 'error';