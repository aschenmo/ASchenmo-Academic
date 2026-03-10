import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
    children: ReactNode;
    /** Optional label shown in the error UI to identify the failing area */
    label?: string;
    /** If true, "Retry" resets state in-place instead of reloading the page */
    resetOnRetry?: boolean;
}

interface State {
    hasError: boolean;
    error?: Error;
    errorInfo?: ErrorInfo;
}

export default class ErrorBoundary extends Component<Props, State> {
    state: State = { hasError: false };

    static getDerivedStateFromError(error: Error): State {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        this.setState({ errorInfo });
        console.error(`[ErrorBoundary${this.props.label ? ` / ${this.props.label}` : ''}]`, error, errorInfo);
    }

    handleRetry = () => {
        this.setState({ hasError: false, error: undefined, errorInfo: undefined });
        if (!this.props.resetOnRetry) {
            window.location.reload();
        }
    };

    render() {
        if (this.state.hasError) {
            return (
                <div className="flex flex-col items-center justify-center h-full p-8 text-center" style={{ minHeight: 200 }}>
                    <div
                        className="w-16 h-16 rounded-2xl flex items-center justify-center mb-6"
                        style={{ background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.2)' }}
                    >
                        <i className="bi bi-exclamation-triangle text-3xl text-red-400" />
                    </div>
                    <h2 className="text-xl font-bold mb-2" style={{ color: 'var(--text-primary)' }}>
                        {this.props.label ? `${this.props.label} 加载异常` : '应用发生异常'}
                    </h2>
                    <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)', maxWidth: 400 }}>
                        {this.state.error?.message || '未知错误'}
                    </p>
                    <div className="flex gap-3">
                        <button
                            onClick={this.handleRetry}
                            className="px-6 py-2.5 rounded-xl text-sm font-bold text-white transition-all cursor-pointer hover:opacity-90"
                            style={{ background: 'var(--primary-500)' }}
                        >
                            <i className="bi bi-arrow-clockwise mr-1.5" />
                            {this.props.resetOnRetry ? '重试' : '重新加载'}
                        </button>
                    </div>
                    {import.meta.env.DEV && this.state.errorInfo && (
                        <details
                            className="mt-6 text-left w-full max-w-lg"
                            style={{ color: 'var(--text-tertiary)', fontSize: '0.7rem' }}
                        >
                            <summary className="cursor-pointer mb-2">错误堆栈 (开发模式)</summary>
                            <pre className="p-3 rounded-lg overflow-auto whitespace-pre-wrap" style={{
                                background: 'rgba(0,0,0,0.2)',
                                maxHeight: 200, fontSize: '0.65rem'
                            }}>
                                {this.state.error?.stack || ''}
                                {'\n---\n'}
                                {this.state.errorInfo.componentStack || ''}
                            </pre>
                        </details>
                    )}
                </div>
            );
        }
        return this.props.children;
    }
}
