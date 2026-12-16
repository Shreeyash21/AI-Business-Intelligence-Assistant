import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BarChart3, Database, FileText, MessageSquare, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';

export function LandingPage() {
  const { loginDemo, isAuthenticated } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [loadingDemo, setLoadingDemo] = useState(false);

  const handleLaunchDemo = async () => {
    if (isAuthenticated) {
      navigate('/app/dashboard');
      return;
    }
    setLoadingDemo(true);
    try {
      await loginDemo();
      notify('Loaded CYBER BIA Demo Workspace with sample data.', 'success');
      navigate('/app/dashboard');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to launch demo.', 'error');
    } finally {
      setLoadingDemo(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-800/70 bg-[#0B1120]/95 backdrop-blur sticky top-0 z-30">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-8 px-6 py-4">
          <Link
            to="/"
            className="flex items-center gap-2 text-lg font-display font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
          >
            <BarChart3 className="h-5 w-5 text-indigo-400" />
            <span>CYBER BIA</span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-400">
            <a href="#features" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#security" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Security
            </a>
          </nav>

          <div className="shrink-0">
            <Link
              to={isAuthenticated ? '/app/dashboard' : '/login'}
              className="inline-flex items-center rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0"
            >
              {isAuthenticated ? 'Open Workspace' : 'Sign In'}
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1">
        <section className="mx-auto max-w-5xl px-6 pt-16 pb-16 lg:pt-24 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6">
              <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-50 leading-[1.12]">
                Simple business intelligence powered by natural language.
              </h1>
              <p className="mt-4 text-base leading-relaxed text-slate-400">
                Upload CSV or Excel files, ask questions in plain English, and get verified charts,
                forecasts, and PDF reports in seconds.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleLaunchDemo}
                  disabled={loadingDemo}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <span>{loadingDemo ? 'Opening Demo...' : 'Try Demo Workspace'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <Link
                  to="/register"
                  className="inline-flex items-center rounded-lg border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  Create Account
                </Link>
              </div>
            </div>

            {/* Clean Preview Card */}
            <div className="lg:col-span-6 rounded-xl border border-slate-800 bg-[#0F172A] p-6 space-y-5">
              <div>
                <div className="text-xs text-slate-400">Question asked</div>
                <p className="mt-1 text-sm font-medium text-slate-100">
                  “Which region led profit margin this quarter?”
                </p>
              </div>

              <div className="border-t border-slate-800 pt-4">
                <div className="text-xs text-slate-400">CYBER BIA Answer</div>
                <p className="mt-1 text-sm text-slate-300 leading-relaxed">
                  West region generated ₹1,82,410 in revenue with the highest net margin at 23.4%.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-slate-800 pt-4">
                <div>
                  <div className="text-xs text-slate-400">West</div>
                  <div className="mt-1 text-base font-mono font-semibold text-slate-100 tabular-nums">
                    ₹1,82,410
                  </div>
                  <div className="text-xs text-emerald-400 tabular-nums">23.4%</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">East</div>
                  <div className="mt-1 text-base font-mono font-semibold text-slate-100 tabular-nums">
                    ₹1,49,820
                  </div>
                  <div className="text-xs text-emerald-400 tabular-nums">21.1%</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Central</div>
                  <div className="mt-1 text-base font-mono font-semibold text-slate-100 tabular-nums">
                    ₹1,78,340
                  </div>
                  <div className="text-xs text-amber-400 tabular-nums">16.2%</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Simple 3-Feature Row */}
        <section id="features" className="border-t border-slate-800/70 py-16">
          <div className="mx-auto max-w-5xl px-6 grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-6">
              <Database className="h-5 w-5 text-indigo-400 mb-3" />
              <h2 className="text-base font-semibold text-slate-100">Upload Spreadsheets</h2>
              <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                Import CSV or Excel workbooks with automatic data cleaning, quality checks, and isolated SQL tables.
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-6">
              <MessageSquare className="h-5 w-5 text-indigo-400 mb-3" />
              <h2 className="text-base font-semibold text-slate-100">Ask in Plain English</h2>
              <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                Every question runs validated read-only SQL queries and returns instant charts and clear facts.
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-6">
              <FileText className="h-5 w-5 text-indigo-400 mb-3" />
              <h2 className="text-base font-semibold text-slate-100">Forecasts & Reports</h2>
              <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                Spot revenue trends, anomalies, and customer segments, then export executive PDF briefs in one click.
              </p>
            </div>
          </div>
        </section>

        {/* Simple Security Note */}
        <section id="security" className="border-t border-slate-800/70 py-12">
          <div className="mx-auto max-w-5xl px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm text-slate-400">
            <div className="flex items-center gap-2.5 text-slate-200 font-medium">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Private per-account data isolation with strict read-only query protection.</span>
            </div>
            <Link to="/register" className="text-xs font-medium text-indigo-400 hover:text-indigo-300 whitespace-nowrap">
              Get started free
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-800/70 py-6">
        <div className="mx-auto max-w-5xl px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <span>CYBER BIA — AI Business Intelligence Assistant</span>
          <div className="flex items-center gap-6">
            <Link to="/login" className="hover:text-slate-300 transition-colors">
              Sign In
            </Link>
            <Link to="/register" className="hover:text-slate-300 transition-colors">
              Register
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
