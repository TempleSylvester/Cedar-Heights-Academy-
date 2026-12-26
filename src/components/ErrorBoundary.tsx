import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let friendly = 'Something went wrong while loading this page.';
    if (error.message && !error.message.startsWith('{')) {
      friendly = error.message;
    } else if (error.message.includes('Missing or insufficient permissions')) {
      friendly = 'You do not have permission to view this section right now. Please sign in again or contact the school administrator.';
    }
    return { hasError: true, message: friendly };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App error boundary:', error, info);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0D0620] text-[#F5F2FF] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-8 text-center shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-[#E02E8C]/20 text-[#F472B6] flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-white">Unable to Load Page</h1>
            <p className="text-sm text-[#B6ADD4] mt-2 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold bg-[#F5B71A] text-[#1D0B44] rounded-full hover:bg-[#F8C42F] transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Reload Page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
