import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, CheckCircle2, Database, Server } from 'lucide-react';
import { fetchSystemHealth } from '../services/api';

export function OverviewPage() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['system-health'],
    queryFn: fetchSystemHealth,
    retry: false,
  });

  const health = data?.data;

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-2xl font-bold text-payme-text">Platform Overview</h2>
        <p className="text-sm text-payme-muted mt-1">
          PayMe Operations &amp; Infrastructure Foundation (Phase 1)
        </p>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-payme-surface rounded-xl p-5 border border-[#DCECE2] border-t-4 border-t-payme-primary">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-payme-muted">API Service</span>
            <Server className="w-4 h-4 text-payme-orange" />
          </div>
          <div className="mt-3 flex items-center gap-2">
            {isLoading ? (
              <span className="text-sm text-payme-muted">Checking API...</span>
            ) : isError || !health ? (
              <>
                <AlertTriangle className="w-5 h-5 text-payme-warning" />
                <span className="font-semibold text-payme-text">Offline / Unreachable</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-5 h-5 text-payme-accent" />
                <span className="font-semibold text-payme-text capitalize">{health.status}</span>
              </>
            )}
          </div>
        </div>

        <div className="bg-payme-surface rounded-xl p-5 border border-[#DCECE2] border-t-4 border-t-payme-accent">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-payme-muted">PostgreSQL Ledger</span>
            <Database className="w-4 h-4 text-payme-primary" />
          </div>
          <div className="mt-3 text-lg font-semibold text-payme-text">
            {health ? health.dependencies.database.status.toUpperCase() : '—'}
          </div>
        </div>

        <div className="bg-payme-surface rounded-xl p-5 border border-[#DCECE2] border-t-4 border-t-payme-orange">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-payme-muted">Redis Cache</span>
            <Activity className="w-4 h-4 text-payme-orange" />
          </div>
          <div className="mt-3 text-lg font-semibold text-payme-text">
            {health ? health.dependencies.redis.status.toUpperCase() : '—'}
          </div>
        </div>
      </section>

      <section className="bg-payme-surface rounded-xl p-6 border border-[#DCECE2]">
        <h3 className="text-base font-semibold text-payme-text">Payment Integration Status</h3>
        <p className="text-sm text-payme-muted mt-1">
          Active provider:{' '}
          <span className="font-mono px-2 py-0.5 rounded bg-payme-orangeSoft text-payme-orangeDark">
            {health?.paymentProvider.name ?? 'direct_upi_dev'}
          </span>{' '}
          —{' '}
          {health?.paymentProvider.configured
            ? 'Authorized provider credentials configured.'
            : 'Pending authorized provider onboarding (development QR mode only).'}
        </p>
      </section>
    </div>
  );
}
