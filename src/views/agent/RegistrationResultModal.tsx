import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  Loader2,
  X,
  Copy,
  Check,
  ArrowRight,
  ShieldAlert,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { RegistrationStatus } from '../../types.ts';

interface RegistrationResultModalProps {
  registrationId: string;
  onClose: () => void;
  onRegisterAnother: () => void;
}

export const RegistrationResultModal: React.FC<RegistrationResultModalProps> = ({
  registrationId,
  onClose,
  onRegisterAnother,
}) => {
  const { token } = useAuth();
  const [data, setData] = useState<{
    id: string;
    status: RegistrationStatus;
    agent_reference: string;
    provider_reference?: string;
    provider_name: string;
    environment: string;
    is_simulated: boolean;
    safe_message?: string;
    submitted_at: string;
    completed_at?: string;
    poll_count: number;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  // Poll every 3 seconds while unresolved (PENDING or PROCESSING or UNKNOWN with poll < 4), then stop!
  useEffect(() => {
    let timer: any = null;
    let isMounted = true;

    const fetchStatus = async () => {
      if (!token) return;
      try {
        const res = await fetch(`/api/v1/registrations/${registrationId}/status`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const result = await res.json();
          if (isMounted) {
            setData(result);
            setLoading(false);

            // Continue polling if status is PENDING or PROCESSING
            if (result.status === 'PENDING' || result.status === 'PROCESSING') {
              timer = setTimeout(fetchStatus, 3000);
            }
          }
        }
      } catch (err) {
        console.error('Polling error:', err);
      }
    };

    fetchStatus();

    return () => {
      isMounted = false;
      if (timer) clearTimeout(timer);
    };
  }, [registrationId, token]);

  const copyRef = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading && !data) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full text-center shadow-2xl">
          <Loader2 className="w-10 h-10 text-blue-600 animate-spin mx-auto mb-4" />
          <h3 className="text-base font-semibold text-slate-900">Connecting with Provider Gateway...</h3>
          <p className="text-xs text-slate-500 mt-1">Dispatching registration through secure carrier adapter</p>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const isSuccess = data.status === 'SUCCESS';
  const isRejected = data.status === 'REJECTED';
  const isFailed = data.status === 'FAILED';
  const isPending = data.status === 'PENDING' || data.status === 'PROCESSING';
  const isUnknown = data.status === 'UNKNOWN';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 sm:p-8 shadow-2xl relative overflow-hidden">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Status Header */}
        <div className="text-center mb-6">
          <div className="mb-3 flex justify-center">
            {isSuccess && (
              <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shadow-xs">
                <CheckCircle2 className="w-8 h-8" />
              </div>
            )}
            {isRejected && (
              <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shadow-xs">
                <AlertTriangle className="w-8 h-8" />
              </div>
            )}
            {isFailed && (
              <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shadow-xs">
                <XCircle className="w-8 h-8" />
              </div>
            )}
            {isPending && (
              <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shadow-xs">
                <Loader2 className="w-8 h-8 animate-spin" />
              </div>
            )}
            {isUnknown && (
              <div className="w-16 h-16 rounded-2xl bg-slate-100 border border-slate-300 border-dashed flex items-center justify-center text-slate-600">
                <HelpCircle className="w-8 h-8" />
              </div>
            )}
          </div>

          <div className="inline-block mb-2">
            <StatusBadge status={data.status} isSimulated={data.is_simulated} size="lg" />
          </div>

          <h3 className="text-lg font-semibold text-slate-900 tracking-tight">
            {isSuccess && 'Customer Line Registration Confirmed'}
            {isRejected && 'Registration Rejected by Carrier Rule'}
            {isFailed && 'Technical Dispatch Failure'}
            {isPending && 'Registration Queued at Carrier Core'}
            {isUnknown && 'Outcome Being Verified (Do Not Resubmit)'}
          </h3>

          <p className="text-xs text-slate-600 mt-1.5 leading-relaxed px-4">
            {data.safe_message || 'Transaction recorded in regulatory audit ledger.'}
          </p>
        </div>

        {/* Transaction Details Box */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Agent Reference</span>
            <div className="flex items-center space-x-1.5">
              <span className="font-mono text-slate-900 font-semibold">{data.agent_reference}</span>
              <button
                onClick={() => copyRef(data.agent_reference)}
                className="text-slate-400 hover:text-slate-600 p-0.5 rounded"
                title="Copy reference"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
              </button>
            </div>
          </div>

          {data.provider_reference && (
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Provider Reference</span>
              <span className="font-mono text-slate-900">{data.provider_reference}</span>
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="text-slate-500">Gateway Provider</span>
            <span className="text-slate-800 font-medium">{data.provider_name}</span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-500">Environment</span>
            <span className="font-mono font-bold text-amber-700 text-[11px] px-2 py-0.5 rounded bg-amber-100/70 border border-amber-200">
              {data.environment}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-500">Timestamp (UTC)</span>
            <span className="font-mono text-slate-600 text-[11px]">
              {new Date(data.completed_at || data.submitted_at).toLocaleString()}
            </span>
          </div>
        </div>

        {/* Plain Language Guidance per Section 4.5 */}
        <div className="mt-4">
          {isRejected && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
              <strong>Retry Guidance:</strong> This phone number is already registered or flagged under provider business rules. Please verify with the customer or check alternative SIM serial allocation.
            </div>
          )}

          {isFailed && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 text-xs">
              <strong>Retry Guidance:</strong> Upstream carrier gateway experienced a temporary timeout. You may safely retry with a new submission in a few moments.
            </div>
          )}

          {isUnknown && (
            <div className="p-3 rounded-lg bg-slate-100 border border-slate-300 text-slate-800 text-xs">
              <strong>Important:</strong> Carrier connection timed out before ACK. The transaction is resolving via background reconciliation. <em>Do not re-submit to avoid duplicate charges or line locks.</em>
            </div>
          )}

          {isPending && (
            <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-center space-x-2">
              <RefreshCw className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
              <span>Awaiting signed carrier webhook. This window is actively polling every 3 seconds...</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="mt-6 flex items-center justify-end space-x-3">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium shadow-xs transition-colors"
          >
            Close Result
          </button>

          <button
            onClick={onRegisterAnother}
            className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition-all flex items-center space-x-1.5"
          >
            <span>Register Another Customer</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
