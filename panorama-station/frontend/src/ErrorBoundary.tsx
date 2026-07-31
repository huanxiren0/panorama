// frontend/src/ErrorBoundary.tsx
import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * 捕获子树渲染期异常，展示友好的兜底 UI 与"重试"按钮，
 * 避免单个渲染错误导致整页白屏。
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || '发生未知错误' };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Uncaught error in recorder UI:', error, errorInfo);
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '2rem',
          }}
        >
          <div style={{ maxWidth: 480, textAlign: 'center' }}>
            <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 12px' }}>界面出现异常</h1>
            <p
              style={{
                color: 'var(--color-text-secondary)',
                fontSize: 14,
                lineHeight: 1.6,
                margin: '0 0 20px',
                wordBreak: 'break-word',
              }}
            >
              {this.state.message}
            </p>
            <button onClick={this.handleRetry}>重试</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
