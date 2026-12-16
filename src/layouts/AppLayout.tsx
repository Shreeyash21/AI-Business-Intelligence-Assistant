import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Clock,
  Database,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  Table2,
  TrendingUp,
  Upload,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import type { Dataset } from '../types/bi.ts';

const NAV_GROUPS = [
  {
    label: 'Workspace',
    items: [
      { to: '/app/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/app/chat', label: 'Ask AI', icon: MessageSquare },
      { to: '/app/insights', label: 'Insights', icon: Lightbulb },
      { to: '/app/upload', label: 'Upload Data', icon: Upload },
      { to: '/app/datasets', label: 'Datasets', icon: Database },
      { to: '/app/explorer', label: 'Data Explorer', icon: Table2 },
    ],
  },
  {
    label: 'Analysis',
    items: [
      { to: '/app/forecast', label: 'Forecast', icon: TrendingUp },
      { to: '/app/anomalies', label: 'Anomalies', icon: Activity },
      { to: '/app/segmentation', label: 'Segments', icon: Users },
      { to: '/app/reports', label: 'Reports', icon: FileText },
      { to: '/app/history', label: 'History', icon: Clock },
    ],
  },
];

const ROUTE_TITLES: Record<string, string> = {
  '/app/dashboard': 'Dashboard',
  '/app/chat': 'Ask AI',
  '/app/upload': 'Upload Data',
  '/app/datasets': 'Datasets',
  '/app/explorer': 'Data Explorer',
  '/app/forecast': 'Revenue Forecast',
  '/app/anomalies': 'Anomaly Detection',
  '/app/segmentation': 'Customer Segments',
  '/app/insights': 'Business Insights',
  '/app/reports': 'Executive Reports',
  '/app/history': 'Chat History',
  '/app/profile': 'Profile',
  '/app/settings': 'Settings',
};

export function AppLayout() {
  const { user, activeDatasetId, setActiveDatasetId, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const { data: datasetsData } = useQuery({
    queryKey: ['datasets', user?.id],
    queryFn: () => apiRequest<{ datasets: Dataset[] }>('/api/datasets'),
    enabled: Boolean(user),
  });

  const datasets = datasetsData?.datasets ?? [];

  useEffect(() => {
    if (datasets.length > 0 && (!activeDatasetId || !datasets.some((d) => d.id === activeDatasetId))) {
      setActiveDatasetId(datasets[0].id);
    }
  }, [datasets, activeDatasetId, setActiveDatasetId]);

  const currentPageTitle = ROUTE_TITLES[location.pathname] ?? 'CYBER BIA';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0D1322] border-r border-slate-800/70">
      <div className="flex items-center justify-between px-5 h-14 border-b border-slate-800/70 shrink-0">
        <Link
          to="/app/dashboard"
          className="flex items-center gap-2 text-slate-100 font-display font-bold tracking-tight whitespace-nowrap shrink-0"
        >
          <BarChart3 className="h-4 w-4 text-indigo-400" />
          <span>CYBER BIA</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden text-slate-400 hover:text-slate-200 p-1"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-3 mb-1.5 text-[11px] font-medium text-slate-500">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-slate-800/85 text-white font-medium'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/40'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-800/70 p-3 space-y-2">
        <div className="px-2">
          <div className="text-xs font-medium text-slate-200 truncate">{user?.name}</div>
          <div className="text-[11px] text-slate-500 truncate">{user?.organization}</div>
        </div>
        <div className="flex items-center gap-1">
          <NavLink
            to="/app/profile"
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                isActive ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
              }`
            }
          >
            <UserCircle2 className="h-3.5 w-3.5" />
            <span>Profile</span>
          </NavLink>
          <NavLink
            to="/app/settings"
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                isActive ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
              }`
            }
          >
            <Settings className="h-3.5 w-3.5" />
            <span>Settings</span>
          </NavLink>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-800 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800/70 hover:text-white transition-colors whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-56 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 w-56 max-w-[80vw] h-full">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 border-b border-slate-800/70 bg-[#0B1120]/95 backdrop-blur px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-900"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="text-sm font-semibold text-slate-100 truncate">{currentPageTitle}</h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {datasets.length > 0 && (
              <div className="hidden sm:flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0F172A] px-2.5 py-1.5">
                <FileSpreadsheet className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <select
                  aria-label="Active dataset"
                  value={activeDatasetId ?? datasets[0]?.id ?? ''}
                  onChange={(e) => setActiveDatasetId(Number(e.target.value))}
                  className="bg-transparent text-xs font-medium text-slate-200 focus:outline-none max-w-[180px] truncate"
                >
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id} className="bg-slate-900 text-slate-100">
                      {d.name} ({d.row_count})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <Link
              to="/app/upload"
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1360px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
