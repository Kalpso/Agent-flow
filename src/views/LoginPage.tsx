import React, { useState } from 'react';
import { User, KeyRound, ArrowRight, AlertCircle, Shield } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

interface LoginPageProps {
  onBackToLanding: () => void;
  onSuccess: (role: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onBackToLanding, onSuccess }) => {
  const { login } = useAuth();
  const [username, setUsername] = useState('agent.mwangi');
  const [password, setPassword] = useState('Agent@12345');
  const [totpCode, setTotpCode] = useState('');
  const [requires2FA, setRequires2FA] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await login(username, password, requires2FA ? totpCode : undefined);
      if (res.requires2FA) {
        setRequires2FA(true);
        setError('Please enter your 6-digit authenticator code to proceed.');
      } else if (!res.success) {
        setError(res.error || 'Authentication failed');
      } else {
        onSuccess(username);
      }
    } catch (err: any) {
      setError(err.message || 'Server connection error');
    } finally {
      setLoading(false);
    }
  };

  const setDemoCredentials = (role: 'agent' | 'orgadmin' | 'superadmin') => {
    setError(null);
    setRequires2FA(false);
    setTotpCode('');
    if (role === 'agent') {
      setUsername('agent.mwangi');
      setPassword('Agent@12345');
    } else if (role === 'orgadmin') {
      setUsername('orgadmin');
      setPassword('Admin@12345');
    } else if (role === 'superadmin') {
      setUsername('superadmin');
      setPassword('Admin@12345');
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Header */}
        <div className="text-center mb-6">
          <button
            onClick={onBackToLanding}
            className="inline-flex items-center space-x-1.5 text-xs text-slate-500 hover:text-slate-800 mb-4 transition-colors font-medium"
          >
            <span>&larr; Return to AGENTFLOW Overview</span>
          </button>

          <div className="w-10 h-10 rounded-lg bg-blue-700 mx-auto flex items-center justify-center font-bold text-white shadow-xs mb-3 text-sm">
            AF
          </div>
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Operator Authentication</h2>
          <p className="text-xs text-slate-500 mt-1">
            Access authorized field agent terminal and operational command center
          </p>
        </div>

        {/* Demo Fast Login Pills */}
        <div className="mb-4 p-3 rounded-lg bg-white border border-slate-200 shadow-xs">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center justify-between">
            <span>Fast Operator Selection</span>
            <span className="text-amber-800 font-mono-code font-semibold text-[10px] bg-amber-100 px-1.5 py-0.5 rounded">
              DEMO MODE
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <button
              type="button"
              onClick={() => setDemoCredentials('agent')}
              className={`p-2 rounded-md border text-left transition-all ${
                username === 'agent.mwangi'
                  ? 'bg-blue-50 border-blue-600 text-blue-900 font-semibold'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <div className="font-semibold text-[11px] text-slate-900">Field Agent</div>
              <div className="text-[10px] text-slate-500 font-mono-code">agent.mwangi</div>
            </button>

            <button
              type="button"
              onClick={() => setDemoCredentials('orgadmin')}
              className={`p-2 rounded-md border text-left transition-all ${
                username === 'orgadmin'
                  ? 'bg-blue-50 border-blue-600 text-blue-900 font-semibold'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <div className="font-semibold text-[11px] text-slate-900">Org Admin</div>
              <div className="text-[10px] text-slate-500 font-mono-code">orgadmin</div>
            </button>

            <button
              type="button"
              onClick={() => setDemoCredentials('superadmin')}
              className={`p-2 rounded-md border text-left transition-all ${
                username === 'superadmin'
                  ? 'bg-blue-50 border-blue-600 text-blue-900 font-semibold'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <div className="font-semibold text-[11px] text-slate-900">Super Admin</div>
              <div className="text-[10px] text-slate-500 font-mono-code">superadmin</div>
            </button>
          </div>
        </div>

        {/* Login Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-7 shadow-xs">
          {error && (
            <div className="mb-4 p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start space-x-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Username or Work Email
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  placeholder="e.g. agent.mwangi"
                  className="w-full pl-9 pr-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-slate-900 text-xs focus:outline-none focus:border-blue-600 transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Account Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <KeyRound className="w-4 h-4" />
                </div>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full pl-9 pr-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-slate-900 text-xs focus:outline-none focus:border-blue-600 transition-colors"
                />
              </div>
            </div>

            {requires2FA && (
              <div className="pt-2 border-t border-slate-100">
                <label className="block text-xs font-semibold text-blue-700 mb-1 flex items-center space-x-1.5">
                  <Shield className="w-3.5 h-3.5" />
                  <span>Two-Factor Authentication Code (6 digits)</span>
                </label>
                <input
                  type="text"
                  maxLength={6}
                  autoFocus
                  value={totpCode}
                  onChange={e => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-blue-600 text-center font-mono-code text-base tracking-widest text-slate-900 focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-semibold text-xs shadow-xs transition-all flex items-center justify-center space-x-1.5"
            >
              {loading ? (
                <span>Authenticating...</span>
              ) : (
                <>
                  <span>Sign In to Terminal</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-5 pt-3 border-t border-slate-100 text-center">
            <p className="text-[11px] text-slate-500">
              5 consecutive failed attempts trigger an automated escalating account lockout per Section 8.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
