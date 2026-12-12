import React, { useState, useEffect } from 'react';
import {
  UserPlus,
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  Activity,
  ArrowUpRight,
  Radio,
  Bell,
  Sparkles,
  RefreshCw,
  Zap,
  Loader2,
  Phone,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { RegistrationItem, ProviderItem } from '../../types.ts';

interface AgentDashboardProps {
  onQuickRegister: () => void;
  onViewHistory: () => void;
  onSelectRegistration: (id: string) => void;
}

export const AgentDashboard: React.FC<AgentDashboardProps> = ({
  onQuickRegister,
  onViewHistory,
  onSelectRegistration,
}) => {
  const { user, token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [registrations, setRegistrations] = useState<RegistrationItem[]>([]);
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    successful: 0,
    pending: 0,
    failed: 0,
    today: 0,
    successRate: 0,
  });

  // Quick Direct Register bar state
  const [quickPhone, setQuickPhone] = useState('');
  const [quickName, setQuickName] = useState('');
  const [quickConsent, setQuickConsent] = useState(false);
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickOutcome, setQuickOutcome] = useState<{
    transaction_id: string;
    status: string;
    phone_masked?: string;
    phone_formatted?: string;
    customer_name?: string | null;
    provider_name?: string;
    agent_reference?: string;
    safe_message?: string;
    is_simulated?: boolean;
    replaced_existing?: boolean;
    original_conflict?: { phone_masked: string } | null;
    rounds?: Array<{ round: number; outcome: string }>;
    safaricom_profile?: {
      formatted: string;
      customer_name: string;
      tariff_plan: string;
      iccid: string;
      hlr_node: string;
    } | null;
  } | null>(null);

  const fetchData = async () => {
    if (!token) return;
    setLoading(true);
    try {
      // Fetch registrations for this agent
      const res = await fetch('/api/v1/registrations?page=1&page_size=10', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      const items: RegistrationItem[] = data.items || [];
      setRegistrations(items);

      // Compute figures strictly from records
      const total = data.pagination?.total || items.length;
      const successful = items.filter(r => r.status === 'SUCCESS').length;
      const pending = items.filter(r => r.status === 'PENDING' || r.status === 'PROCESSING' || r.status === 'UNKNOWN').length;
      const failed = items.filter(r => r.status === 'FAILED' || r.status === 'REJECTED').length;
      
      const resolved = successful + failed;
      const successRate = resolved > 0 ? Number(((successful / resolved) * 100).toFixed(1)) : 0;

      setStats({
        total,
        successful,
        pending,
        failed,
        today: items.length, // seed/live today items
        successRate,
      });

      // Fetch provider health
      const provRes = await fetch('/api/v1/admin/providers', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (provRes.ok) {
        const provData = await provRes.json();
        setProviders(provData.providers || []);
      }
    } catch (err) {
      console.error('Failed to fetch agent dashboard data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [token]);

  const handleQuickDirectRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !quickPhone.trim() || !quickConsent || quickLoading) return;
    setQuickLoading(true);
    setQuickError(null);
    setQuickOutcome(null);

    try {
      const res = await fetch('/api/v1/registrations/automate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          phone_number: quickPhone.trim(),
          customer_name: quickName.trim() || undefined,
          provider_id: 'AUTO',
          consent_confirmed: true,
          auto_allocate_on_duplicate: true,
          auto_enrich_info: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setQuickError(data.error?.message || data.errorMessage || 'Direct registration could not complete');
      } else {
        setQuickOutcome(data);
        setQuickPhone('');
        setQuickName('');
        await fetchData();
      }
    } catch (err: any) {
      setQuickError(err.message || 'Network communication error');
    } finally {
      setQuickLoading(false);
    }
  };

  const handleQuickNewSafaricom = async () => {
    if (!token || !quickConsent || quickLoading) {
      if (!quickConsent) {
        setQuickError('Please check KDPA Customer Consent first to auto-provision a new Safaricom line.');
      }
      return;
    }
    setQuickLoading(true);
    setQuickError(null);
    setQuickOutcome(null);

    try {
      const res = await fetch('/api/v1/registrations/safaricom/auto-provision', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          phone_number: quickPhone.trim() || 'AUTO',
          customer_name: quickName.trim() || undefined,
          consent_confirmed: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setQuickError(data.error?.message || data.errorMessage || 'Safaricom provisioning failed');
      } else {
        setQuickOutcome(data);
        setQuickPhone('');
        setQuickName('');
        await fetchData();
      }
    } catch (err: any) {
      setQuickError(err.message || 'Network communication error');
    } finally {
      setQuickLoading(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Top Banner: Greeting & Quick Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-6 shadow-xs">
        <div>
          <div className="flex items-center space-x-2">
            <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">
              Karibu, {user?.fullName}
            </h1>
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-blue-50 text-blue-700 border border-blue-200">
              AGENT TERMINAL
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Nairobi Central Hub &bull; Daily Quota Limit: {user?.dailyLimit} submissions
          </p>
        </div>

        <div className="flex items-center space-x-3">
          <button
            onClick={fetchData}
            className="p-2.5 rounded-lg bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 shadow-xs transition-colors"
            title="Refresh status"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={onQuickRegister}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition-all flex items-center space-x-2"
          >
            <UserPlus className="w-4 h-4" />
            <span>Express &amp; Batch Console</span>
          </button>
        </div>
      </div>

      {/* Inline Quick Direct Auto-Registration Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <Zap className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900">Quick Direct Auto-Registration</h2>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
              SAFARICOM AUTO-REPLACE + INFO
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            Automatically allocates a new Safaricom number &amp; subscriber info if an entered number already exists
          </span>
        </div>

        <form onSubmit={handleQuickDirectRegister} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-3 relative">
            <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={quickPhone}
              onChange={e => {
                setQuickPhone(e.target.value);
                setQuickError(null);
              }}
              placeholder="Phone (or click New No.)"
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-50 border border-slate-300 text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="md:col-span-3">
            <input
              type="text"
              value={quickName}
              onChange={e => setQuickName(e.target.value)}
              placeholder="Customer name (auto-filled if blank)"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="md:col-span-2">
            <label className="flex items-center space-x-2 cursor-pointer text-[11px] text-slate-700 select-none">
              <input
                type="checkbox"
                checked={quickConsent}
                onChange={e => setQuickConsent(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              <span>KDPA Consent</span>
            </label>
          </div>

          <div className="md:col-span-4 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleQuickNewSafaricom}
              disabled={quickLoading}
              className="px-3 py-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center space-x-1.5 shrink-0"
              title="Automatically allocate a fresh Safaricom number with info and register"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>New Safaricom No.</span>
            </button>

            <button
              type="submit"
              disabled={!quickPhone.trim() || !quickConsent || quickLoading}
              className="flex-1 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center space-x-1.5"
            >
              {quickLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Running...</span>
                </>
              ) : (
                <>
                  <Zap className="w-3.5 h-3.5" />
                  <span>Auto-Register</span>
                </>
              )}
            </button>
          </div>
        </form>

        {quickError && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{quickError}</span>
          </div>
        )}

        {quickOutcome && (
          <div
            onClick={() => onSelectRegistration(quickOutcome.transaction_id)}
            className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs cursor-pointer hover:bg-slate-100 transition-colors"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center space-x-2.5">
                <StatusBadge status={quickOutcome.status as any} isSimulated={Boolean(quickOutcome.is_simulated)} size="sm" />
                {quickOutcome.replaced_existing && (
                  <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-semibold">
                    {quickOutcome.rounds && quickOutcome.rounds.length > 1
                      ? `Round ${quickOutcome.rounds.length}: New No. & Customer (Replaced ${quickOutcome.original_conflict?.phone_masked})`
                      : `Auto-Replaced Existing ${quickOutcome.original_conflict?.phone_masked}`}
                  </span>
                )}
                <span className="font-mono font-semibold text-slate-900">
                  {quickOutcome.phone_formatted || quickOutcome.phone_masked}
                </span>
                <span className="font-medium text-slate-800">{quickOutcome.customer_name}</span>
                <span className="text-slate-500">{quickOutcome.provider_name}</span>
                <span className="font-mono text-[11px] text-slate-500">{quickOutcome.agent_reference}</span>
              </div>
              <span className="text-[11px] text-blue-600 font-medium">
                View timeline &rarr;
              </span>
            </div>
            {quickOutcome.safaricom_profile && (
              <div className="text-[11px] text-slate-600 font-mono flex flex-wrap gap-3">
                <span>ICCID: {quickOutcome.safaricom_profile.iccid}</span>
                <span>Plan: {quickOutcome.safaricom_profile.tariff_plan}</span>
                <span>Node: {quickOutcome.safaricom_profile.hlr_node}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span className="font-medium">Total Submissions</span>
            <Activity className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono">{stats.total}</div>
          <div className="text-[11px] text-slate-500 mt-1">Stored audit records</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span className="font-medium">Successful</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-semibold text-emerald-700 font-mono">{stats.successful}</div>
          <div className="text-[11px] text-slate-500 mt-1">Carrier core activated</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span className="font-medium">Pending &amp; In-Flight</span>
            <Clock className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-semibold text-blue-700 font-mono">{stats.pending}</div>
          <div className="text-[11px] text-slate-500 mt-1">Processing or polling</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span className="font-medium">Success Rate</span>
            <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
              {stats.successRate}%
            </span>
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono">{stats.successRate}%</div>
          <div className="text-[11px] text-slate-500 mt-1">SUCCESS / (S + R + F)</div>
        </div>
      </div>

      {/* Main Grid: Recent Registrations & Active Provider Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Registrations Table (2 Cols) */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Your Recent Registrations</h2>
              <p className="text-xs text-slate-500">Real-time status synced with carrier gateway</p>
            </div>
            <button
              onClick={onViewHistory}
              className="text-xs text-blue-600 hover:text-blue-700 font-medium flex items-center space-x-1"
            >
              <span>View full history</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="py-12 text-center text-slate-400 text-xs">Loading stored records...</div>
          ) : registrations.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              No registrations recorded yet. Click Register New Customer to start!
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider bg-slate-50/60">
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3">Provider</th>
                    <th className="py-2.5 px-3">Agent Reference</th>
                    <th className="py-2.5 px-3 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {registrations.slice(0, 6).map(reg => (
                    <tr
                      key={reg.id}
                      onClick={() => onSelectRegistration(reg.id)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-3">
                        <StatusBadge status={reg.status} isSimulated={reg.is_simulated} size="sm" />
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900">{reg.customer_name || 'Individual'}</div>
                        <div className="text-[11px] text-slate-500 font-mono">{reg.phone_masked}</div>
                      </td>
                      <td className="py-3 px-3">
                        <span className="text-slate-700">{reg.provider_name}</span>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-500">
                        {reg.agent_reference}
                      </td>
                      <td className="py-3 px-3 text-right text-slate-500 text-[11px]">
                        {new Date(reg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Provider Connection Status & Health (1 Col) */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center space-x-2 text-slate-900 font-semibold text-base mb-1">
              <Radio className="w-4 h-4 text-blue-600" />
              <h2>Provider Gateways</h2>
            </div>
            <p className="text-xs text-slate-500 mb-4">Live health and environment state</p>

            <div className="space-y-3">
              {providers.map(p => (
                <div
                  key={p.id}
                  className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between"
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-900">{p.name}</div>
                    <div className="flex items-center space-x-1.5 mt-0.5">
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                        {p.integration_type}
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100/80 text-amber-800 border border-amber-200">
                        {p.environment}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center space-x-1.5 text-xs text-emerald-700">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="font-semibold text-[11px]">{p.connection_status}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100">
            <div className="text-[11px] text-slate-500">
              <strong className="text-slate-700">Compliance reminder:</strong> Per Section 1, LIVE registrations submit strictly through written authorized provider agreements.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
