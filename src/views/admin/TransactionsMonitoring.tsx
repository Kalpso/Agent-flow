import React, { useState, useEffect } from 'react';
import {
  Search,
  Filter,
  Download,
  RefreshCw,
  Eye,
  Lock,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  AlertTriangle,
  CheckCircle,
  X,
  FileSpreadsheet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { RegistrationItem } from '../../types.ts';

export const TransactionsMonitoring: React.FC = () => {
  const { token, user } = useAuth();
  const [items, setItems] = useState<RegistrationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [envFilter, setEnvFilter] = useState('DEMO');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  // Unmask modal
  const [unmaskTarget, setUnmaskTarget] = useState<RegistrationItem | null>(null);
  const [unmaskReason, setUnmaskReason] = useState('');
  const [unmaskedResult, setUnmaskedResult] = useState<string | null>(null);
  const [unmaskLoading, setUnmaskLoading] = useState(false);
  const [unmaskError, setUnmaskError] = useState<string | null>(null);

  // Reconcile status
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);

  const fetchTransactions = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const q = new URLSearchParams({
        page: page.toString(),
        page_size: '20',
        environment: envFilter,
      });
      if (statusFilter) q.set('status', statusFilter);
      if (search) q.set('search', search);

      const res = await fetch(`/api/v1/registrations?${q.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setItems(data.items || []);
      setTotalPages(data.pagination?.total_pages || 1);
      setTotal(data.pagination?.total || 0);
    } catch (err) {
      console.error('Failed to load transactions:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTransactions();
  }, [page, statusFilter, envFilter, token]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchTransactions();
  };

  const exportCsv = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/v1/admin/reports/export', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `agentflow_registrations_${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      console.error('Export failed:', err);
    }
  };

  const handleUnmaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !unmaskTarget) return;
    setUnmaskLoading(true);
    setUnmaskError(null);

    try {
      // First get registration to find customerId
      const regRes = await fetch(`/api/v1/registrations/${unmaskTarget.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const regData = await regRes.json();
      const customerId = regData.registration?.customer_id;

      if (!customerId) {
        throw new Error('Customer ID missing');
      }

      const res = await fetch(`/api/v1/customers/${customerId}/unmask`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason: unmaskReason }),
      });
      const data = await res.json();
      if (!res.ok) {
        setUnmaskError(data.error?.message || 'Unmasking permission denied');
      } else {
        setUnmaskedResult(data.unmasked_phone);
      }
    } catch (err: any) {
      setUnmaskError(err.message || 'Failed to unmask phone number');
    } finally {
      setUnmaskLoading(false);
    }
  };

  const handleReconcile = async (id: string) => {
    if (!token) return;
    setReconcilingId(id);
    try {
      const res = await fetch(`/api/v1/registrations/${id}/reconcile`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        fetchTransactions();
      }
    } catch (err) {
      console.error('Reconcile error:', err);
    } finally {
      setReconcilingId(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            Transaction Surveillance &amp; Audit Log
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Real-time monitoring across all agent terminals &bull; {total} transactions recorded
          </p>
        </div>

        <div className="flex items-center space-x-3">
          <button
            onClick={fetchTransactions}
            className="p-2.5 rounded-lg bg-white text-slate-600 hover:bg-slate-50 border border-slate-200 shadow-xs transition-colors"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={exportCsv}
            className="px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs shadow-xs transition-all flex items-center space-x-1.5"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-col md:flex-row gap-3 items-center justify-between">
        <form onSubmit={handleSearch} className="relative w-full md:w-80">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search className="w-4 h-4" />
          </div>
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search reference, customer, last 4..."
            className="w-full pl-9 pr-3.5 py-2 rounded-lg bg-slate-50 border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
          />
        </form>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <select
            value={statusFilter}
            onChange={e => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs text-slate-800 focus:outline-none focus:border-blue-600"
          >
            <option value="">All Statuses</option>
            <option value="SUCCESS">Success</option>
            <option value="PROCESSING">Processing</option>
            <option value="PENDING">Pending</option>
            <option value="REJECTED">Rejected</option>
            <option value="FAILED">Failed</option>
            <option value="UNKNOWN">Unknown (Timeout)</option>
          </select>

          <select
            value={envFilter}
            onChange={e => {
              setEnvFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs text-slate-800 focus:outline-none focus:border-blue-600 font-mono"
          >
            <option value="DEMO">DEMO Environment</option>
            <option value="SANDBOX">SANDBOX Environment</option>
            <option value="LIVE">LIVE Environment</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">Loading records...</div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">No transactions found.</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Customer Phone</th>
                    <th className="py-3 px-4">Agent Reference</th>
                    <th className="py-3 px-4">Provider Ref</th>
                    <th className="py-3 px-4">Agent</th>
                    <th className="py-3 px-4">Gateway</th>
                    <th className="py-3 px-4">Submitted (UTC)</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {items.map(reg => (
                    <tr key={reg.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4">
                        <StatusBadge status={reg.status} isSimulated={reg.is_simulated} size="sm" />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center space-x-2">
                          <span className="font-mono text-slate-900 font-medium">{reg.phone_masked}</span>
                          <button
                            onClick={() => {
                              setUnmaskTarget(reg);
                              setUnmaskedResult(null);
                              setUnmaskError(null);
                              setUnmaskReason('');
                            }}
                            className="p-1 rounded text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition-colors"
                            title="Unmask phone number (Audited)"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="text-[10px] text-slate-500">{reg.customer_name || 'Individual'}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-700">
                        {reg.agent_reference}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                        {reg.provider_reference || '-'}
                      </td>
                      <td className="py-3 px-4 text-slate-800">
                        {reg.agent_name || 'Operator'}
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {reg.provider_name}
                      </td>
                      <td className="py-3 px-4 text-slate-500 text-[11px]">
                        {new Date(reg.submitted_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="py-3 px-4 text-right space-x-1.5">
                        {(reg.status === 'UNKNOWN' || reg.status === 'PROCESSING') && (
                          <button
                            disabled={reconcilingId === reg.id}
                            onClick={() => handleReconcile(reg.id)}
                            className="px-2.5 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[10px] font-semibold"
                            title="Query provider status check and resolve state"
                          >
                            {reconcilingId === reg.id ? 'Reconciling...' : 'Reconcile'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span>Page {page} of {totalPages}</span>
              <div className="flex items-center space-x-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  className="p-1.5 rounded bg-white border border-slate-200 shadow-xs disabled:opacity-30 text-slate-700 hover:bg-slate-50"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded bg-white border border-slate-200 shadow-xs disabled:opacity-30 text-slate-700 hover:bg-slate-50"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Customer Unmasking Modal (Section 3 & Kenya DPA 2019) */}
      {unmaskTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-2xl relative">
            <button
              onClick={() => setUnmaskTarget(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-2.5 text-amber-600 mb-2">
              <ShieldAlert className="w-5 h-5" />
              <h3 className="text-base font-semibold text-slate-900">Audited Customer PII Unmasking</h3>
            </div>

            <p className="text-xs text-slate-600 mb-4 leading-relaxed">
              Per Section 3 of AGENTFLOW specifications and Kenya Data Protection Act 2019, customer phone numbers are masked by default. Unmasking is restricted to authorized Admins and permanently recorded in the immutable audit trail with your IP address and justification.
            </p>

            {unmaskedResult ? (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-center space-y-2 mb-4">
                <div className="text-xs text-slate-600">Decrypted Phone Number (AES-256-GCM):</div>
                <div className="text-xl font-mono font-bold text-emerald-800 tracking-wider">
                  {unmaskedResult}
                </div>
                <div className="text-[10px] text-emerald-700 flex items-center justify-center space-x-1">
                  <CheckCircle className="w-3.5 h-3.5" />
                  <span>Unmasking event logged to audit_logs</span>
                </div>
              </div>
            ) : (
              <form onSubmit={handleUnmaskSubmit} className="space-y-4">
                {unmaskError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                    {unmaskError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                    Justification / Support Ticket Ref
                  </label>
                  <input
                    type="text"
                    required
                    value={unmaskReason}
                    onChange={e => setUnmaskReason(e.target.value)}
                    placeholder="e.g. Customer dispute resolution / SIM swap check"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600"
                  />
                </div>

                <div className="flex items-center justify-end space-x-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setUnmaskTarget(null)}
                    className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs hover:bg-slate-50 font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={unmaskLoading}
                    className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs shadow-xs"
                  >
                    {unmaskLoading ? 'Decrypting...' : 'Authorize & Unmask'}
                  </button>
                </div>
              </form>
            )}

            {unmaskedResult && (
              <div className="flex justify-end pt-2">
                <button
                  onClick={() => setUnmaskTarget(null)}
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-xs"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
