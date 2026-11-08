import { Component, type ReactNode } from 'react';

/** Keeps one broken page from blanking the whole game. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card empty empty--big">
        <div className="empty__egg" aria-hidden>
          !
        </div>
        <h2>Oops, something broke.</h2>
        <p>{this.state.error.message}</p>
        <button className="btn btn--sun" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
