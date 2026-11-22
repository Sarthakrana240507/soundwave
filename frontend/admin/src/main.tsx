import './lib/zodConfig'; // must run before any schema is parsed
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { ApiError, refreshAccessToken } from './lib/api';
import { useAuth } from './auth/store';
import './lib/theme';
import './index.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 20_000, refetchOnWindowFocus: false, retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2 } } });

function Boot({ children }: { children: React.ReactNode }) {
  useEffect(() => { void refreshAccessToken().finally(() => useAuth.getState().setReady()); }, []);
  return <>{children}</>;
}

async function main() {
  if (import.meta.env.VITE_E2E === 'true') (await import('./auth/e2e')).installE2EAuth();
  createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={queryClient}><BrowserRouter><Boot><App /></Boot></BrowserRouter></QueryClientProvider></StrictMode>);
}
void main();
