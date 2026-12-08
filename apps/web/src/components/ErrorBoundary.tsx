import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class AppErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AppErrorBoundary]', error.message, info.componentStack);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          className="mx-auto my-12 max-w-md rounded-xl border p-6 text-center"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
          }}
        >
          <h1 className="text-lg font-semibold">화면을 불러오는 중 문제가 발생했습니다</h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
            새로고침 후 다시 시도해 주세요. 읽던 기록은 안전하게 분리 보관됩니다.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}
