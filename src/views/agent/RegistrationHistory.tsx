import React, { useState, useEffect } from 'react';
import {
  Search,
  Filter,
  Download,
  Calendar,
  RefreshCw,
  Eye,
  ChevronLeft,
  ChevronRight,
  Clock,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { RegistrationItem, TransactionEvent } from '../../types.ts';

export const RegistrationHistory: React.FC = () => {
  const { token, user } = useAuth();
  const [items, setItems] = useState<RegistrationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [envFilter, setEnvFilter] = useState('DEMO');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  // Detail Modal
  const [selectedReg, setSelectedReg] = useState<{
    registration: RegistrationItem;
    events: TransactionEvent[];
  } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const fetchHistory = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const q = new URLSearchParams({
        page: page.toString(),
        page_size: '15',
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
      setTotalRecords(data.pagination?.total || 0);
    } catch (err) {
      console.error('Failed to fetch history:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, [page, statusFilter, envFilter, token]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchHistory();
  };

  const openDetails = async (id: string) => {
    if (!token) return;
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/v1/registrations/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setSelectedReg(data);
    } catch (err) {
      console.error('Failed to fetch registration details:', err);
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            Registration History &amp; Audit Log
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Complete records computed strictly from stored database entities ({totalRecords} records)
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={fetchHistory}
            className="p-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white border border-slate-700 transition-colors"
            title="Refresh records"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-col md:flex-row gap-3 items-center justify-between">
        <form onSubmit={handleSearchSubmit} className="relative w-full md:w-80">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search className="w-4 h-4" />
          </div>
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search reference, phone last 4, name..."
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
            <option value="UNKNOWN">Unknown</option>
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

      {/* Table (Collapses to cards on mobile <768px per Section 9) */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">Loading registration history...</div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            No registrations found matching the specified filters.
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Provider</th>
                    <th className="py-3 px-4">Agent Reference</th>
                    <th className="py-3 px-4">Provider Reference</th>
                    <th className="py-3 px-4">Submitted (UTC)</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04] text-xs">
                  {items.map(reg => (
                    <tr key={reg.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4">
                        <StatusBadge status={reg.status} isSimulated={reg.is_simulated} size="sm" />
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-200">{reg.customer_name || 'Individual'}</div>
                        <div className="text-[11px] text-slate-400 font-mono-code">{reg.phone_masked}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-300">
                        {reg.provider_name}
                      </td>
                      <td className="py-3 px-4 font-mono-code text-[11px] text-slate-300">
                        {reg.agent_reference}
                      </td>
                      <td className="py-3 px-4 font-mono-code text-[11px] text-slate-400">
                        {reg.provider_reference || '-'}
                      </td>
                      <td className="py-3 px-4 text-slate-400 text-[11px]">
                        {new Date(reg.submitted_at).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => openDetails(reg.id)}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-[11px] font-medium transition-colors"
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards View (<768px) */}
            <div className="md:hidden divide-y divide-white/[0.04]">
              {items.map(reg => (
                <div key={reg.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <StatusBadge status={reg.status} isSimulated={reg.is_simulated} size="sm" />
                    <span className="text-[10px] text-slate-400">
                      {new Date(reg.submitted_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-semibold text-white">{reg.customer_name || 'Individual'}</div>
                      <div className="text-[11px] font-mono-code text-slate-400">{reg.phone_masked}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-slate-300">{reg.provider_name}</div>
                      <div className="text-[10px] font-mono-code text-slate-500">{reg.agent_reference}</div>
                    </div>
                  </div>
                  <div className="pt-2 flex justify-end">
                    <button
                      onClick={() => openDetails(reg.id)}
                      className="w-full py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium"
                    >
                      View Details &amp; Timeline
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Pagination Controls */}
            <div className="px-4 py-3 bg-slate-900/40 border-t border-white/[0.06] flex items-center justify-between text-xs text-slate-400">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex items-center space-x-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  className="p-1.5 rounded bg-slate-800 disabled:opacity-30 text-slate-300 hover:text-white"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded bg-slate-800 disabled:opacity-30 text-slate-300 hover:text-white"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Detail & Status Timeline Modal */}
      {selectedReg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-xl w-full p-6 sm:p-8 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setSelectedReg(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 mb-4">
              <StatusBadge
                status={selectedReg.registration.status}
                isSimulated={selectedReg.registration.is_simulated}
                size="md"
              />
              <span className="text-xs font-mono text-slate-500">
                {selectedReg.registration.agent_reference}
              </span>
            </div>

            <h3 className="text-lg font-semibold text-slate-900 mb-2">Transaction Detail &amp; Audit Trail</h3>
            <p className="text-xs text-slate-500 mb-6">
              {selectedReg.registration.safe_message || 'Customer registration lifecycle'}
            </p>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs mb-6">
              <div className="flex justify-between">
                <span className="text-slate-500">Phone (Masked)</span>
                <span className="font-mono text-slate-900 font-semibold">{selectedReg.registration.phone_masked}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Customer Name</span>
                <span className="text-slate-900">{selectedReg.registration.customer_name || 'Individual'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Gateway Provider</span>
                <span className="text-slate-800 font-medium">{selectedReg.registration.provider_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Provider Ref</span>
                <span className="font-mono text-slate-900">{selectedReg.registration.provider_reference || '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Submitted At</span>
                <span className="text-slate-700 font-mono">{new Date(selectedReg.registration.submitted_at).toUTCString()}</span>
              </div>
            </div>

            {/* Status State Machine Timeline Events */}
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600 mb-3 flex items-center space-x-1.5">
              <Clock className="w-3.5 h-3.5 text-blue-600" />
              <span>State Transition Events (Append-Only)</span>
            </h4>

            <div className="space-y-3 relative before:absolute before:inset-y-0 before:left-2.5 before:w-0.5 before:bg-slate-200">
              {selectedReg.events.map((evt, idx) => (
                <div key={evt.id || idx} className="relative pl-7 text-xs">
                  <div className="absolute left-1.5 top-1.5 w-2.5 h-2.5 rounded-full bg-blue-600 ring-4 ring-white shadow-xs" />
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{evt.event_type}</span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      {new Date(evt.event_timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    Transition: <span className="font-mono text-slate-800">{evt.previous_status || 'INIT'}</span> &rarr; <span className="font-mono text-blue-700 font-semibold">{evt.new_status}</span>
                  </div>
                  {evt.safe_response_metadata && (
                    <div className="mt-1 p-2 rounded bg-slate-50 border border-slate-200 font-mono text-[10px] text-slate-700 overflow-x-auto">
                      {evt.safe_response_metadata}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => setSelectedReg(null)}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
