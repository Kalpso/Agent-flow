import React, { useState, useEffect } from 'react';
import {
  Activity,
  ShieldCheck,
  Search,
  Filter,
  RefreshCw,
  Hash,
  Lock,
  Calendar,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { AuditLogItem } from '../../types.ts';

export const AuditLogsViewer: React.FC = () => {
  const { token } = useAuth();
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterAction, setFilterAction] = useState('');

  const fetchAuditLogs = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/audit-logs', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setLogs(data.logs || []);
    } catch (err) {
      console.error('Failed to load audit logs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAuditLogs();
  }, [token]);

  const filteredLogs = filterAction
    ? logs.filter(l => l.action.toLowerCase().includes(filterAction.toLowerCase()))
    : logs;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            Immutable Regulatory Audit Ledger
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Append-only tamper-evident event log enforced by SQL triggers and SHA-256 hash chains
          </p>
        </div>

        <button
          onClick={fetchAuditLogs}
          className="p-2.5 rounded-lg bg-white text-slate-600 hover:bg-slate-50 border border-slate-200 shadow-xs transition-colors"
          title="Refresh"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Security Info Card */}
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start space-x-3">
        <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <strong className="block text-slate-900 font-semibold">Cryptographic Hash Chaining (Section 6 &amp; 8)</strong>
          Every audit row computes an SHA-256 fingerprint incorporating the prior log's hash (<code className="text-amber-800 font-mono">prev_hash</code> &rarr; <code className="text-emerald-700 font-mono">row_hash</code>). Database triggers permanently prohibit <code className="text-rose-700 font-mono">UPDATE</code> and <code className="text-rose-700 font-mono">DELETE</code> statements.
        </div>
      </div>

      {/* Filter */}
      <div className="flex items-center space-x-3">
        <input
          type="text"
          value={filterAction}
          onChange={e => setFilterAction(e.target.value)}
          placeholder="Filter by action (e.g. UNMASK, LOGIN, REGISTRATION)..."
          className="w-full sm:w-80 px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
        />
      </div>

      {/* Audit Logs Table */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">Loading ledger events...</div>
        ) : filteredLogs.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">No audit records found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Resource</th>
                  <th className="py-3 px-4">Outcome</th>
                  <th className="py-3 px-4">IP Address</th>
                  <th className="py-3 px-4">Hash Verification</th>
                  <th className="py-3 px-4 text-right">Timestamp (UTC)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLogs.map(log => (
                  <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4">
                      <span className="font-mono text-[11px] font-bold text-blue-700 px-2 py-0.5 rounded bg-blue-50 border border-blue-200">
                        {log.action}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{log.user_name || 'System Actor'}</div>
                      <div className="text-[10px] text-slate-500 font-mono">{log.user_email || 'daemon'}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 font-mono text-[11px]">
                      {log.resource_type}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${
                          log.outcome === 'SUCCESS'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {log.outcome}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                      {log.ip_address || '127.0.0.1'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center space-x-1 font-mono text-[10px] text-slate-500">
                        <Hash className="w-3 h-3 text-emerald-600 shrink-0" />
                        <span title={`SHA-256 Hash: ${log.row_hash}`}>
                          {log.row_hash ? `${log.row_hash.slice(0, 8)}...${log.row_hash.slice(-6)}` : 'GENESIS'}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right text-slate-500 text-[11px] font-mono">
                      {new Date(log.created_at).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
