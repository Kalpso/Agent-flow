import React, { useState, useEffect } from 'react';
import {
  Users,
  UserPlus,
  Shield,
  CheckCircle,
  AlertTriangle,
  X,
  RefreshCw,
  Copy,
  Check,
  KeyRound,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { User } from '../../types.ts';

export const AgentManagement: React.FC = () => {
  const { token, user } = useAuth();
  const [agents, setAgents] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);

  // Invite Agent Modal
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [dailyLimit, setDailyLimit] = useState(100);
  const [inviteResult, setInviteResult] = useState<{
    temporary_password: string;
    username: string;
  } | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [copiedPass, setCopiedPass] = useState(false);

  const fetchAgents = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/v1/agents', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setAgents(data.agents || []);
    } catch (err) {
      console.error('Failed to load agents:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAgents();
  }, [token]);

  const handleCreateAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setInviteError(null);

    try {
      const res = await fetch('/api/v1/agents', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          full_name: fullName,
          email,
          username,
          daily_limit: Number(dailyLimit),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setInviteError(data.error?.message || 'Failed to create agent');
      } else {
        setInviteResult({
          temporary_password: data.temporary_password,
          username: data.username,
        });
        fetchAgents();
      }
    } catch (err: any) {
      setInviteError(err.message || 'Network error');
    }
  };

  const toggleStatus = async (agentId: string, currentStatus: string) => {
    if (!token) return;
    const newStatus = currentStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      const res = await fetch(`/api/v1/agents/${agentId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) fetchAgents();
    } catch (err) {
      console.error('Failed to update status:', err);
    }
  };

  const copyPassword = () => {
    if (inviteResult?.temporary_password) {
      navigator.clipboard.writeText(inviteResult.temporary_password);
      setCopiedPass(true);
      setTimeout(() => setCopiedPass(false), 2000);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            Field Agent Management
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Authorize operators, allocate daily quotas, and monitor account statuses
          </p>
        </div>

        <div className="flex items-center space-x-3">
          <button
            onClick={fetchAgents}
            className="p-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white border border-slate-700 transition-colors"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={() => {
              setShowInviteModal(true);
              setInviteResult(null);
              setInviteError(null);
              setFullName('');
              setEmail('');
              setUsername('');
            }}
            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs shadow-md shadow-blue-600/20 transition-all flex items-center space-x-1.5"
          >
            <UserPlus className="w-4 h-4" />
            <span>Invite New Agent</span>
          </button>
        </div>
      </div>

      {/* Agents Table */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">Loading agent records...</div>
        ) : agents.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">No field agents found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Operator</th>
                  <th className="py-3 px-4">Username</th>
                  <th className="py-3 px-4">Daily Quota Limit</th>
                  <th className="py-3 px-4">2FA Status</th>
                  <th className="py-3 px-4">Last Login (UTC)</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {agents.map(ag => (
                  <tr key={ag.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${
                          ag.accountStatus === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {ag.accountStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{ag.fullName}</div>
                      <div className="text-[11px] text-slate-500">{ag.email}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-700">
                      {ag.username}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-emerald-700 font-semibold">
                      {ag.dailyLimit} regs / day
                    </td>
                    <td className="py-3 px-4">
                      {ag.totpEnabled ? (
                        <span className="text-emerald-700 font-semibold text-[11px] flex items-center space-x-1">
                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Enabled</span>
                        </span>
                      ) : (
                        <span className="text-slate-400 text-[11px]">Optional</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-500 text-[11px]">
                      {(ag.last_login_at || ag.lastLoginAt) ? new Date(ag.last_login_at || ag.lastLoginAt!).toLocaleString() : 'Never'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => toggleStatus(ag.id, ag.accountStatus)}
                        className={`px-3 py-1 rounded-lg text-[11px] font-medium transition-colors shadow-xs ${
                          ag.accountStatus === 'ACTIVE'
                            ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
                            : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {ag.accountStatus === 'ACTIVE' ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Invite Agent Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-2xl relative">
            <button
              onClick={() => setShowInviteModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-2 text-slate-900 font-semibold text-base mb-1">
              <UserPlus className="w-4 h-4 text-blue-600" />
              <h3>Invite Field Agent</h3>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Per Section 11: Creates agent with a secure temporary password and forced password change on first login. Admins never view passwords after creation.
            </p>

            {inviteResult ? (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3 mb-4">
                <div className="text-xs text-emerald-800 font-semibold flex items-center space-x-1.5">
                  <CheckCircle className="w-4 h-4 text-emerald-600" />
                  <span>Agent Account Successfully Provisioned</span>
                </div>

                <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1">
                  <div className="text-[11px] text-slate-500">Username: <strong className="text-slate-900 font-mono">{inviteResult.username}</strong></div>
                  <div className="text-[11px] text-slate-500">Temporary Password:</div>
                  <div className="flex items-center space-x-2">
                    <span className="font-mono font-bold text-amber-700 text-sm">{inviteResult.temporary_password}</span>
                    <button
                      onClick={copyPassword}
                      className="text-slate-400 hover:text-slate-600"
                      title="Copy credentials"
                    >
                      {copiedPass ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-slate-600">
                  Share this temporary password with the agent securely. They will be required to choose a new password upon first sign-in.
                </p>

                <div className="flex justify-end pt-2">
                  <button
                    onClick={() => setShowInviteModal(false)}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateAgent} className="space-y-4">
                {inviteError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                    {inviteError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">Full Legal Name</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={e => setFullName(e.target.value)}
                    placeholder="e.g. Kelvin Mutiso"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">Work Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="kelvin.mutiso@apextelecom.co.ke"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">Terminal Username</label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    placeholder="agent.mutiso"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">Daily Submission Limit</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={1000}
                    value={dailyLimit}
                    onChange={e => setDailyLimit(parseInt(e.target.value, 10))}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                  />
                </div>

                <div className="flex justify-end space-x-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowInviteModal(false)}
                    className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs hover:bg-slate-50 font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs"
                  >
                    Create Agent &amp; Generate Credentials
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
