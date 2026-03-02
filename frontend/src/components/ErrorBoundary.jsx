import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('ErrorBoundary caught an error:', error, info);
  }

  handleRetry = () => {
    try {
      this.setState({ hasError: false, error: null });
      if (this.props.onRetry) this.props.onRetry();
    } catch {}
  };

  handleHardReload = () => {
    try { window.location.reload(); } catch {}
  };

  render() {
    if (this.state.hasError) {
      const Fallback = this.props.fallback;
      if (Fallback) return <Fallback error={this.state.error} onRetry={this.handleRetry} onReload={this.handleHardReload} />;
      return (
        <div style={{ padding: 20, color: '#fff', background: '#2a2a2a' }}>
          <h2>Something went wrong</h2>
          <pre style={{ whiteSpace: 'pre-wrap', background: '#333', padding: 12, borderRadius: 6 }}>{String(this.state.error)}</pre>
          <div style={{ marginTop: 10, display: 'flex', gap: 8 }}>
            <button onClick={this.handleRetry}>Try Again</button>
            <button onClick={this.handleHardReload}>Reload Page</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
