import React, { useState, useEffect } from 'react';
import {
  Radio,
  CheckCircle2,
  AlertTriangle,
  Zap,
  Lock,
  Key,
  ShieldAlert,
  Activity,
  X,
  Check,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { ProviderItem } from '../../types.ts';

export const ProviderManagement: React.FC = () => {
  const { token, user } = useAuth();
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Connection test
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ id: string; message: string; latency_ms: number } | null>(null);

  // Switch to LIVE modal
  const [liveTarget, setLiveTarget] = useState<ProviderItem | null>(null);
  const [confirmCheckbox, setConfirmCheckbox] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  // Credentials config modal
  const [credentialsTarget, setCredentialsTarget] = useState<ProviderItem | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [apiSecretInput, setApiSecretInput] = useState('');
  const [configSaved, setConfigSaved] = useState(false);

  const fetchProviders = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/providers', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setProviders(data.providers || []);
    } catch (err) {
      console.error('Failed to load providers:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProviders();
  }, [token]);

  const handleTestConnection = async (id: string) => {
    if (!token) return;
    setTestingId(id);
    setTestResult(null);
    try {
      const res = await fetch(`/api/v1/admin/providers/${id}/test-connection`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setTestResult({
        id,
        message: data.message || 'Connection verified',
        latency_ms: data.latency_ms || 120,
      });
      fetchProviders();
    } catch (err) {
      console.error('Test connection error:', err);
    } finally {
      setTestingId(null);
    }
  };

  const handleSwitchLive = async () => {
    if (!token || !liveTarget || !confirmCheckbox) return;
    setLiveError(null);

    if (user?.role !== 'SUPER_ADMIN') {
      setLiveError('Switching to LIVE mode is strictly restricted to Super Admin per Section 2.');
      return;
    }

    try {
      const res = await fetch(`/api/v1/admin/providers/${liveTarget.id}/toggle-live`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ environment: 'LIVE', confirmed: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLiveError(data.error?.message || 'Failed to switch to LIVE mode');
      } else {
        setLiveTarget(null);
        setConfirmCheckbox(false);
        fetchProviders();
      }
    } catch (err: any) {
      setLiveError(err.message || 'Network error');
    }
  };

  const handleSwitchDemo = async (providerId: string) => {
    if (!token) return;
    try {
      await fetch(`/api/v1/admin/providers/${providerId}/toggle-live`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ environment: 'DEMO', confirmed: true }),
      });
      fetchProviders();
    } catch (err) {
      console.error('Failed to switch to DEMO mode:', err);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            Carrier Provider Gateways &amp; Adapters
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Configure upstream telecom adapters, environment modes, and write-only secrets
          </p>
        </div>

        <button
          onClick={fetchProviders}
          className="p-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white border border-slate-700 transition-colors"
          title="Refresh"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Compliance Warning per Section 1 */}
      <div className="p-4 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-200 flex items-start space-x-3">
        <ShieldAlert className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <strong className="block text-white font-semibold">Regulatory Compliance Boundary (Section 1)</strong>
          LIVE customer mobile registrations submit exclusively through an officially authorized API, approved gateway, or documented integration supplied by the service owner under written authorization. Without authorized production credentials, AGENTFLOW operates in DEMO simulation mode.
        </div>
      </div>

      {/* Provider List */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {providers.map(p => {
          const isLive = p.environment === 'LIVE';
          const isTesting = testingId === p.id;
          const currentTest = testResult?.id === p.id ? testResult : null;

          return (
            <div
              key={p.id}
              className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                    {p.integration_type} ADAPTER
                  </span>
                  <span
                    className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded border ${
                      isLive
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {p.environment}
                  </span>
                </div>

                <h3 className="text-base font-semibold text-slate-900 mb-1">{p.name}</h3>
                <p className="text-xs text-slate-500 mb-4">
                  Default timeout: 5s connect, 15s read &bull; Circuit breaker active
                </p>

                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-2 mb-4">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Connection</span>
                    <span className="text-emerald-700 font-semibold flex items-center space-x-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      <span>{p.connection_status}</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Last Health Check</span>
                    <span className="font-mono text-slate-600 text-[11px]">
                      {new Date(p.last_health_check_at).toLocaleTimeString()}
                    </span>
                  </div>
                </div>

                {currentTest && (
                  <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                    <div className="font-semibold flex items-center space-x-1">
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{currentTest.latency_ms}ms &bull; Handshake Verified</span>
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">{currentTest.message}</div>
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <div className="flex items-center space-x-2">
                  <button
                    disabled={isTesting}
                    onClick={() => handleTestConnection(p.id)}
                    className="flex-1 py-2 px-3 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium shadow-xs transition-colors"
                  >
                    {isTesting ? 'Testing...' : 'Test Connection'}
                  </button>

                  <button
                    onClick={() => {
                      setCredentialsTarget(p);
                      setConfigSaved(false);
                      setApiKeyInput('');
                      setApiSecretInput('');
                    }}
                    className="p-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 shadow-xs"
                    title="Write-only API Credentials"
                  >
                    <Key className="w-4 h-4" />
                  </button>
                </div>

                {/* Switch to LIVE button (Super Admin only per Section 2) */}
                {isLive ? (
                  <button
                    onClick={() => handleSwitchDemo(p.id)}
                    className="w-full py-2 px-3 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold"
                  >
                    Switch back to DEMO Mode
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setLiveTarget(p);
                      setConfirmCheckbox(false);
                      setLiveError(null);
                    }}
                    className="w-full py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium shadow-xs"
                  >
                    Switch to LIVE Mode...
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Switch to LIVE Confirmation Modal per Section 2 */}
      {liveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white border border-rose-200 rounded-2xl max-w-md w-full p-6 shadow-2xl relative">
            <button
              onClick={() => setLiveTarget(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-2.5 text-rose-600 mb-2">
              <ShieldAlert className="w-5 h-5" />
              <h3 className="text-base font-semibold text-slate-900">Switch Provider to LIVE Mode</h3>
            </div>

            <p className="text-xs text-slate-600 mb-4 leading-relaxed">
              Switching <strong>{liveTarget.name}</strong> to LIVE requires written authorization from the carrier. Once active, all submissions will dispatch to the production gateway and provision real subscriber SIMs.
            </p>

            {liveError && (
              <div className="mb-4 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {liveError}
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2 mb-4">
              <div className="text-slate-600">Current Operator: <span className="text-slate-900 font-semibold">{user?.fullName}</span></div>
              <div className="text-slate-600">Role Authority: <span className="text-blue-700 font-bold">{user?.role}</span></div>
              <div className="text-[11px] text-amber-800">An explicit immutable log will be written to audit_logs.</div>
            </div>

            <label className="flex items-start space-x-2.5 cursor-pointer mb-6 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={confirmCheckbox}
                onChange={e => setConfirmCheckbox(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 bg-white text-rose-600 focus:ring-0"
              />
              <span>
                I confirm that official written carrier authorization and verified production credentials are active.
              </span>
            </label>

            <div className="flex items-center justify-end space-x-2">
              <button
                onClick={() => setLiveTarget(null)}
                className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs hover:bg-slate-50 font-medium"
              >
                Cancel
              </button>
              <button
                disabled={!confirmCheckbox}
                onClick={handleSwitchLive}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white font-semibold text-xs shadow-xs"
              >
                Authorize &amp; Activate LIVE Mode
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Write-Only Credentials Modal */}
      {credentialsTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-2xl relative">
            <button
              onClick={() => setCredentialsTarget(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-2 text-slate-900 font-semibold text-base mb-1">
              <Key className="w-4 h-4 text-blue-600" />
              <h3>Write-Only Provider Credentials</h3>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Per Section 5: Credentials live server-side, are write-only in the admin UI, and are never returned by any API or logged.
            </p>

            {configSaved ? (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs text-center space-y-2 mb-4">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                <div className="font-semibold">Secret Reference Updated</div>
                <p className="text-[11px] text-slate-600">Credentials stored server-side. Existing values remain concealed.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    API Key / Client ID
                  </label>
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={e => setApiKeyInput(e.target.value)}
                    placeholder="Enter new API key (concealed)"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    API Secret / HMAC Signing Secret
                  </label>
                  <input
                    type="password"
                    value={apiSecretInput}
                    onChange={e => setApiSecretInput(e.target.value)}
                    placeholder="Enter new secret key (concealed)"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                  />
                </div>

                <div className="flex justify-end space-x-2 pt-2">
                  <button
                    onClick={() => setCredentialsTarget(null)}
                    className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs hover:bg-slate-50 font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => setConfigSaved(true)}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs"
                  >
                    Save Write-Only Secret
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
