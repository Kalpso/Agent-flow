import React, { useState } from 'react';
import {
  ShieldCheck,
  Zap,
  Lock,
  CheckCircle,
  ArrowRight,
  Activity,
  Layers,
  FileCheck,
} from 'lucide-react';

interface LandingPageProps {
  onLoginClick: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onLoginClick }) => {
  const [accessRequested, setAccessRequested] = useState(false);
  const [requestEmail, setRequestEmail] = useState('');
  const [requestOrg, setRequestOrg] = useState('');

  const handleRequestAccess = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestEmail) return;
    setAccessRequested(true);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col justify-between">
      {/* Navigation */}
      <header className="border-b border-slate-200 bg-white px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-md bg-blue-700 flex items-center justify-center font-bold text-white text-xs shadow-xs">
              AF
            </div>
            <div>
              <span className="font-extrabold text-base tracking-tight text-slate-900">AGENTFLOW</span>
              <span className="ml-2 text-[10px] font-mono-code px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-semibold">
                Enterprise Telecom Gateway
              </span>
            </div>
          </div>

          <div className="flex items-center space-x-4">
            <button
              onClick={onLoginClick}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold shadow-xs transition-all flex items-center space-x-1.5"
            >
              <span>Operator Terminal Login</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main className="max-w-7xl mx-auto px-6 py-16 flex-1 flex flex-col justify-center">
        <div className="max-w-3xl">
          <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold mb-6">
            <Zap className="w-3.5 h-3.5 text-blue-700" />
            <span>Eliminating Manual USSD Navigation for Field Telecom Operations</span>
          </div>

          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 leading-tight mb-6">
            Simplify Registration. <br />
            Automate Operations. <br />
            <span className="text-blue-700">Track Every Transaction.</span>
          </h1>

          <p className="text-base text-slate-600 leading-relaxed mb-8">
            AGENTFLOW digitizes customer mobile onboarding for authorized field agents across Kenya. By replacing repetitive, error-prone USSD sessions with real-time API dispatch, automated deduplication, and an immutable cryptographic audit ledger, agents onboard customers in seconds while organizations maintain absolute regulatory compliance under the Kenya Data Protection Act, 2019.
          </p>

          <div className="flex flex-wrap gap-3.5 items-center">
            <button
              onClick={onLoginClick}
              className="px-6 py-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold text-xs shadow-xs transition-all flex items-center space-x-2"
            >
              <span>Launch Field Agent Portal</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <a
              href="#access"
              className="px-6 py-3 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-semibold text-xs transition-all shadow-xs"
            >
              Request Organization Access
            </a>
          </div>
        </div>

        {/* Core Architectural Pillars */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-16">
          <div className="p-6 rounded-xl bg-white border border-slate-200 shadow-xs">
            <div className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 mb-4">
              <Zap className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 mb-2">Deterministic Simulator &amp; Real Adapters</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Full DEMO mode simulator driven deterministically by terminal digits (0–9) for end-to-end integration testing, with an extensible adapter framework ready for authorized carrier gateways.
            </p>
          </div>

          <div className="p-6 rounded-xl bg-white border border-slate-200 shadow-xs">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 mb-4">
              <Lock className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 mb-2">Kenya DPA 2019 &amp; Cryptography</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              AES-256-GCM phone encryption, HMAC-SHA256 blind indexing against Kenyan number brute-forcing, mandatory consent logging, and permission-gated audited phone unmasking.
            </p>
          </div>

          <div className="p-6 rounded-xl bg-white border border-slate-200 shadow-xs">
            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-300 flex items-center justify-center text-slate-800 mb-4">
              <Activity className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 mb-2">3-Layer Tenant Isolation &amp; Ledger</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Zero cross-tenant leakage guaranteed by API permission guards, strict organization scoping, and append-only database triggers with cryptographic hash chains.
            </p>
          </div>
        </div>

        {/* Access Request Section */}
        <div id="access" className="mt-16 p-8 rounded-xl bg-white border border-slate-200 max-w-2xl shadow-xs">
          <h3 className="text-base font-bold text-slate-900 mb-1">Request Organization Access</h3>
          <p className="text-xs text-slate-500 mb-6">
            Are you a licensed telecom franchise, retail agency, or financial service provider in Kenya? Submit your organization credentials to request authorized staging access.
          </p>

          {accessRequested ? (
            <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center space-x-2.5">
              <CheckCircle className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>Request recorded. An onboarding officer will contact you within 2 business days.</span>
            </div>
          ) : (
            <form onSubmit={handleRequestAccess} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Work Email</label>
                  <input
                    type="email"
                    required
                    value={requestEmail}
                    onChange={e => setRequestEmail(e.target.value)}
                    placeholder="agent.admin@telecom.co.ke"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-slate-900 text-xs focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Organization / Agency Name</label>
                  <input
                    type="text"
                    required
                    value={requestOrg}
                    onChange={e => setRequestOrg(e.target.value)}
                    placeholder="e.g. Apex Communications Ltd"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-slate-900 text-xs focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors shadow-xs"
              >
                Submit Access Request
              </button>
            </form>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white px-6 py-6 text-center text-xs text-slate-500">
        AGENTFLOW &copy; 2026. Designed for Kenya Mobile Operator Field Operations. All rights reserved.
      </footer>
    </div>
  );
};
