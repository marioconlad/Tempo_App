import React from 'react';

interface Props {
  children: React.ReactNode;
  label?: string;
  onBack?: () => void;
  /** Whole-app variant: no Back to Plan, full-height */
  root?: boolean;
}
interface State {
  error: Error | null;
  attempt: number;
}

/** Catches render errors so one broken page never blanks the app. Sidebar and top bar stay usable. */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[Tempo] Error in ${this.props.label || 'app'}:`, error, '\n', error.stack, '\n', info.componentStack);
  }

  render() {
    if (!this.state.error) {
      return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>;
    }
    return (
      <div className={`${this.props.root ? 'h-[100dvh]' : 'h-full'} flex items-center justify-center p-6`}>
        <div className="apple-panel rounded-[22px] p-6 max-w-md w-full text-center">
          <div className="text-base font-semibold text-[var(--text-primary)]">
            {this.props.root ? 'Something went wrong' : 'Something went wrong in this page'}
          </div>
          <p className="mt-2 text-xs text-[var(--text-secondary)] break-words">{this.state.error.message}</p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => this.setState((s) => ({ error: null, attempt: s.attempt + 1 }))}
              className="px-3.5 py-1.5 rounded-full bg-[#0A84FF] text-white text-xs font-medium cursor-pointer"
            >
              Try again
            </button>
            {this.props.onBack && (
              <button
                type="button"
                onClick={() => {
                  this.props.onBack?.();
                  this.setState((s) => ({ error: null, attempt: s.attempt + 1 }));
                }}
                className="px-3.5 py-1.5 rounded-full bg-black/[0.06] dark:bg-white/10 text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Back to Plan
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
