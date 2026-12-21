import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

class AppErrorBoundary extends React.Component<React.PropsWithChildren, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  private isCopyAllowed = (node: EventTarget | null): boolean => {
    const element = node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
    if (!element) return false;
    if (element.closest('[data-copy-allowed], .team-page')) return true;
    const cell = element.closest('td, th');
    if (cell) {
      const table = cell.closest('table');
      const header = table?.querySelectorAll('thead th')?.[cell.cellIndex]?.textContent?.trim() || '';
      if (/employee|sales officer|\bso\b|db point|distributor/i.test(header)) return true;
    }
    const label = element.closest('label')?.textContent || '';
    return /employee|sales officer|\bso\b|db point|distributor/i.test(label);
  };

  componentDidMount() {
    document.addEventListener('copy', this.guardClipboard, true);
    document.addEventListener('cut', this.guardClipboard, true);
    document.addEventListener('contextmenu', this.guardContextMenu, true);
    document.addEventListener('selectstart', this.guardSelection, true);
    document.addEventListener('keydown', this.guardShortcut, true);
  }

  componentWillUnmount() {
    document.removeEventListener('copy', this.guardClipboard, true);
    document.removeEventListener('cut', this.guardClipboard, true);
    document.removeEventListener('contextmenu', this.guardContextMenu, true);
    document.removeEventListener('selectstart', this.guardSelection, true);
    document.removeEventListener('keydown', this.guardShortcut, true);
  }

  private selectionIsCopyAllowed = (): boolean => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return false;
    const range = selection.getRangeAt(0);
    const cells = Array.from(document.querySelectorAll('td, th')).filter(cell => {
      try { return range.intersectsNode(cell); } catch { return false; }
    });
    if (cells.length) return cells.every(cell => this.isCopyAllowed(cell));
    return !!selection.anchorNode && !!selection.focusNode &&
      this.isCopyAllowed(selection.anchorNode) && this.isCopyAllowed(selection.focusNode);
  };

  private guardClipboard = (event: ClipboardEvent) => {
    if (this.isCopyAllowed(event.target) || this.selectionIsCopyAllowed()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private guardContextMenu = (event: MouseEvent) => {
    if (this.isCopyAllowed(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private guardSelection = (event: Event) => {
    if (this.isCopyAllowed(event.target)) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    event.preventDefault();
  };

  private guardShortcut = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || !['c', 'x'].includes(event.key.toLowerCase())) return;
    const selection = window.getSelection();
    const target = event.target;
    if (this.isCopyAllowed(target) || this.selectionIsCopyAllowed()) return;
    if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA)$/.test(target.tagName))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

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
