import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

interface BoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Swadwise UI error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="error-boundary-shell">
          <section className="error-boundary-card" role="alert">
            <span className="eyebrow">SWADWISE RECOVERY</span>
            <h1>Something went wrong while loading this view.</h1>
            <p>{this.state.errorMessage}</p>
            <div className="scanner-btn-row">
              <button
                type="button"
                className="primary"
                onClick={() => window.location.reload()}
              >
                Reload Swadwise
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  try {
                    localStorage.removeItem('swadwise-basket');
                    localStorage.removeItem('swadwise-prefs');
                    localStorage.removeItem('swadwise-language');
                  } catch {
                    // Ignore storage errors in restricted browsing modes.
                  }
                  window.location.reload();
                }}
              >
                Reset saved data &amp; reload
              </button>
            </div>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  );
}
