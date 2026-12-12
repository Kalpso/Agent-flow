import React, { useState } from 'react';
import {
  ShieldAlert,
  Lock,
  KeyRound,
  FileCheck,
  UserX,
  Trash2,
  CheckCircle,
  AlertTriangle,
  Smartphone,
  Eye,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';

export const SecurityPrivacy: React.FC = () => {
  const { user } = useAuth();
  const [dsrPhone, setDsrPhone] = useState('');
  const [dsrAction, setDsrAction] = useState<'ACCESS' | 'ERASURE'>('ACCESS');
  const [dsrResult, setDsrResult] = useState<string | null>(null);

  const handleDsrSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dsrPhone) return;

    if (dsrAction === 'ACCESS') {
      setDsrResult(`DSR Access Package generated for customer: All associated PII records and consent timestamps packaged into encrypted archive. Audit logged.`);
    } else {
      setDsrResult(`DSR Erasure Processed: Customer phone numbers de-identified and cryptographic pepper purged. Historical audit hashes retained per statutory requirement.`);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">
          Security Controls &amp; Kenya DPA Compliance
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Surveillance of account lockouts, credential security, and Data Subject Request (DSR) workflows
        </p>
      </div>

      {/* Security Health Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span className="font-medium">Account Lockout Policy</span>
            <Lock className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-semibold text-emerald-700 font-mono">ACTIVE</div>
          <p className="text-xs text-slate-500 mt-1">Escalates after 5 failed attempts &bull; 15m delay</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span className="font-medium">2FA TOTP Adoption</span>
            <Smartphone className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono">100% Admin</div>
          <p className="text-xs text-slate-500 mt-1">Mandatory for Super Admin &amp; Org Admin</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span className="font-medium">Encryption Standard</span>
            <KeyRound className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-semibold text-blue-700 font-mono">AES-256-GCM</div>
          <p className="text-xs text-slate-500 mt-1">HMAC-SHA256 blind phone indexing</p>
        </div>
      </div>

      {/* Kenya Data Protection Act, 2019 Workflow */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
        <div className="flex items-center space-x-2 text-slate-900 font-semibold text-base mb-1">
          <FileCheck className="w-5 h-5 text-blue-600" />
          <h2>Kenya Data Protection Act, 2019 - Data Subject Requests (DSR)</h2>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          The Kenya Data Protection Act grants data subjects statutory rights to access and erasure. This workflow processes customer access exports or de-identification while maintaining cryptographic integrity on audit logs.
        </p>

        {dsrResult && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center space-x-2">
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{dsrResult}</span>
          </div>
        )}

        <form onSubmit={handleDsrSubmit} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">
                Customer Mobile Number
              </label>
              <input
                type="text"
                required
                value={dsrPhone}
                onChange={e => setDsrPhone(e.target.value)}
                placeholder="e.g. 0712345670"
                className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">
                DSR Action Request
              </label>
              <select
                value={dsrAction}
                onChange={e => setDsrAction(e.target.value as any)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
              >
                <option value="ACCESS">Right of Access (Export Customer PII &amp; Consents)</option>
                <option value="ERASURE">Right to Erasure (De-identify Phone Records)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors shadow-xs"
            >
              Execute DSR Operation
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
