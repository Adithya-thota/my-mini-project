import React from 'react';

export default class RenderErrorBoundary extends React.Component {
  state = { error: null, componentStack: '' };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    this.setState({ componentStack: info.componentStack || '' });
    if (import.meta.env.DEV) {
      console.error('[AssignTrack] Uncaught render error', error, info.componentStack);
    }
  }

  render() {
    const { error, componentStack } = this.state;
    if (error) {
      return (
        <main role="alert" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#f7f8fb', color: '#202638', fontFamily: 'system-ui, sans-serif' }}>
          <section style={{ width: 'min(100%, 680px)', padding: 28, border: '1px solid #e1e5ed', borderRadius: 12, background: '#fff', boxShadow: '0 12px 36px #27314a0a' }}>
            <p style={{ margin: '0 0 8px', color: '#a24c4b', fontSize: 12, fontWeight: 700 }}>This page could not be displayed</p>
            <h1 style={{ margin: '0 0 12px', fontSize: 22 }}>Something went wrong</h1>
            <p style={{ margin: '0 0 18px', color: '#697386', lineHeight: 1.6 }}>Reload the page to try again. If the problem continues, share the error details with your AssignTrack administrator.</p>
            {import.meta.env.DEV && (
              <details open style={{ marginBottom: 18, overflowWrap: 'anywhere' }}>
                <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Development error details</summary>
                <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, lineHeight: 1.5 }}>{error.stack || error.message}{componentStack}</pre>
              </details>
            )}
            <button type="button" onClick={() => window.location.reload()} style={{ border: 0, borderRadius: 8, padding: '11px 16px', background: '#3566d6', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Reload page</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
