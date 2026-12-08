import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AdminLayout } from './layouts/AdminLayout';
import { OverviewPage } from './pages/OverviewPage';
import { VoiceSettingsPage } from './pages/VoiceSettingsPage';

const queryClient = new QueryClient();

function PlaceholderSection({ title, phase }: { title: string; phase: string }) {
  return (
    <div className="bg-payme-surface rounded-xl p-6 border border-[#E2E8E4]">
      <h2 className="text-xl font-bold text-payme-text">{title}</h2>
      <p className="text-sm text-payme-muted mt-2">
        Scheduled for {phase}. Admin RBAC, live data tables, and audit logs will connect to{' '}
        <code className="font-mono">/api/v1/admin</code>.
      </p>
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AdminLayout>
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/voice-settings" element={<VoiceSettingsPage />} />
            <Route
              path="/merchants"
              element={<PlaceholderSection title="Merchant Management" phase="Phase 7" />}
            />
            <Route
              path="/transactions"
              element={<PlaceholderSection title="Transaction Monitoring" phase="Phase 7" />}
            />
            <Route path="/health" element={<OverviewPage />} />
          </Routes>
        </AdminLayout>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
