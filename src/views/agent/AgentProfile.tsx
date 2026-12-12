import React, { useState } from 'react';
import {
  Shield,
  KeyRound,
  CheckCircle,
  AlertTriangle,
  Lock,
  Smartphone,
  Copy,
  Check,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';

export const AgentProfile: React.FC = () => {
  const { user, token, refreshProfile } = useAuth();
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauth_url: string } | null>(null);
  const [totpInput, setTotpInput] = useState('');
  const [totpSuccess, setTotpSuccess] = useState(false);
  const [totpError, setTotpError] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const startTotpSetup = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/v1/auth/2fa/setup', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setTotpSetup(data);
      setTotpError(null);
    } catch (err: any) {
      setTotpError('Failed to initiate 2FA setup');
    }
  };

  const verifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !totpInput) return;
    try {
      const res = await fetch('/api/v1/auth/2fa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: totpInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTotpError(data.error?.message || 'Invalid code');
      } else {
        setTotpSuccess(true);
        setTotpSetup(null);
        refreshProfile();
      }
    } catch (err: any) {
      setTotpError(err.message || 'Verification error');
    }
  };

  const copySecret = () => {
    if (totpSetup?.secret) {
      navigator.clipboard.writeText(totpSetup.secret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
          Security &amp; Terminal Credentials
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Manage authentication factors, TOTP 2FA, and operational boundaries
        </p>
      </div>

      {/* User Information Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
        <h2 className="text-base font-semibold text-slate-900 flex items-center space-x-2">
          <Shield className="w-4 h-4 text-blue-600" />
          <span>Operator Profile</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Full Name</span>
            <div className="font-semibold text-slate-900 mt-0.5">{user?.fullName}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Username</span>
            <div className="font-mono text-slate-900 mt-0.5">{user?.username}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Assigned Role</span>
            <div className="font-semibold text-blue-700 mt-0.5">{user?.role}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Daily Registration Limit</span>
            <div className="font-mono font-semibold text-emerald-700 mt-0.5">
              {user?.dailyLimit} submissions / 24h
            </div>
          </div>
        </div>
      </div>

      {/* Two-Factor Authentication (Section 8) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center space-x-2">
              <Smartphone className="w-4 h-4 text-blue-600" />
              <span>Two-Factor Authentication (TOTP)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Mandatory for Admins, recommended for field agents per Section 8 security standards
            </p>
          </div>

          <div>
            {user?.totpEnabled ? (
              <span className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
                <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                <span>2FA Active</span>
              </span>
            ) : (
              <span className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                <span>Not Enabled</span>
              </span>
            )}
          </div>
        </div>

        {totpSuccess && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center space-x-2">
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Two-factor authentication successfully enabled on your account!</span>
          </div>
        )}

        {totpError && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{totpError}</span>
          </div>
        )}

        {!user?.totpEnabled && !totpSetup && (
          <button
            onClick={startTotpSetup}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-all shadow-xs"
          >
            Setup Authenticator App
          </button>
        )}

        {totpSetup && (
          <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
            <h4 className="text-xs font-semibold text-slate-900 uppercase tracking-wider">
              Pair with Authenticator (Google Authenticator, Authy, 1Password)
            </h4>
            <p className="text-xs text-slate-600">
              Enter this Base32 secret key into your authenticator app:
            </p>

            <div className="flex items-center space-x-2">
              <div className="flex-1 p-3 rounded-lg bg-white border border-slate-300 font-mono text-sm text-slate-900 tracking-wider">
                {totpSetup.secret}
              </div>
              <button
                onClick={copySecret}
                className="px-3 py-3 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium flex items-center space-x-1 shadow-xs"
              >
                {copiedSecret ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>Copy</span>
              </button>
            </div>

            <form onSubmit={verifyTotp} className="flex items-center space-x-3 pt-2">
              <input
                type="text"
                required
                maxLength={6}
                value={totpInput}
                onChange={e => setTotpInput(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter 6-digit code"
                className="w-48 px-3.5 py-2 rounded-lg bg-white border border-slate-300 font-mono text-center text-sm text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
              />
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs"
              >
                Verify &amp; Activate
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Kenya DPA Compliance Box */}
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
        <div className="font-semibold text-slate-900">Kenya Data Protection Act, 2019 Notice</div>
        <p>
          You are acting as an authorized data registration agent. All submissions are tied to your operator ID, stamped with UTC timestamps, and stored with encrypted PII. Phone unmasking events are logged and audited.
        </p>
      </div>
    </div>
  );
};
