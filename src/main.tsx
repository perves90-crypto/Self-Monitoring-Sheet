import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import './video-inspired-ui.css';

class AppErrorBoundary extends React.Component<React.PropsWithChildren, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Self Monitoring Sheet runtime error:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <main style={{ minHeight: '100vh', padding: 24, boxSizing: 'border-box', background: '#f4f7fb', color: '#17212b', fontFamily: 'Arial, sans-serif' }}>
          <section style={{ maxWidth: 640, margin: '48px auto', padding: 24, background: '#fff', borderRadius: 12, boxShadow: '0 4px 24px rgba(0,0,0,.08)' }}>
            <h1 style={{ fontSize: 20 }}>App could not start</h1>
            <p>The app encountered a runtime error. Please send this error message to support.</p>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: 12, background: '#f1f3f5', borderRadius: 8 }}>{this.state.error.message}</pre>
            <button onClick={() => window.location.reload()} style={{ padding: '10px 16px', border: 0, borderRadius: 8, background: '#1769aa', color: '#fff' }}>Reload App</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><AppErrorBoundary><App /></AppErrorBoundary></React.StrictMode>
);
