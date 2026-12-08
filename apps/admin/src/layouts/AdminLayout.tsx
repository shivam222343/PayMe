import { PropsWithChildren } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Activity, LayoutDashboard, Mic, ShieldCheck, Store, ArrowLeftRight } from 'lucide-react';
import splashLogo from '../assets/SplashLogo.png';

const navItems = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/voice-settings', label: 'Android Voice (Groq)', icon: Mic },
  { to: '/merchants', label: 'Merchants', icon: Store },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/health', label: 'System Health', icon: Activity },
];

export function AdminLayout({ children }: PropsWithChildren) {
  const location = useLocation();

  return (
    <div className="min-h-screen flex bg-payme-bg">
      <aside className="w-64 bg-payme-primary text-white flex flex-col border-r-4 border-payme-orange">
        <div className="px-6 py-6 border-b border-payme-orange/40">
          <div className="flex items-center gap-3">
            <img
              src={splashLogo}
              alt="PayMe"
              className="w-11 h-11 rounded-xl bg-white object-contain p-0.5 shrink-0"
            />
            <div>
              <h1 className="text-lg font-bold tracking-tight">PayMe</h1>
              <p className="text-xs text-white/70">Admin Console</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-payme-secondary text-white border-l-4 border-payme-orange'
                    : 'text-white/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 text-xs text-white/70 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-payme-accent" />
          <span>RBAC & Audit Active</span>
        </div>
      </aside>

      <main className="flex-1 p-8 overflow-y-auto">{children}</main>
    </div>
  );
}
