import './lib/zodConfig'; // must run before any schema is parsed
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { refreshAccessToken, ApiError } from './lib/api';
import { useAuth } from './auth/store';
import { startEngine } from './player/engine';
import './lib/theme';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // don't hammer on client errors (4xx); retry transient failures twice
      retry: (n, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && n < 2,
    },
  },
});

/** On load, silently restore the session from the HttpOnly refresh cookie before any route renders. */
function Boot({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    startEngine();
    void refreshAccessToken().finally(() => useAuth.getState().setReady());
  }, []);
  return <>{children}</>;
}

async function main() {
  // E2E builds swap in a test identity provider; this branch is compiled out of normal builds.
  if (import.meta.env.VITE_E2E === 'true') {
    const { installE2EAuth } = await import('./auth/e2e');
    installE2EAuth();
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Boot><App /></Boot>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}
void main();
