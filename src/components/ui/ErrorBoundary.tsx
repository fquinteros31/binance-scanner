import React, { type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode; resetKey?: unknown; label?: string };
type State = { error: Error | null };

export class ErrorBoundary extends React.Component<Props, State> {
  declare props: Readonly<Props>;
  declare setState: (state: Partial<State>) => void;
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Error en vista diferida:', error, info.componentStack); }
  componentDidUpdate(previous: Props) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-100 space-y-2">
      <p className="font-semibold">No se pudo cargar {this.props.label ?? 'esta vista'}.</p>
      <p className="text-xs text-rose-200/80">{this.state.error.message}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded-lg border border-rose-400 px-3 py-1.5 text-xs" onClick={() => this.setState({ error: null })}>Reintentar</button>
        <button type="button" className="rounded-lg border border-slate-500 px-3 py-1.5 text-xs" onClick={() => window.location.reload()}>Recargar</button>
      </div>
    </div>;
  }
}
