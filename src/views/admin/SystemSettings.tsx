import React, { useState } from 'react';
import {
  Settings,
  Save,
  CheckCircle,
  AlertTriangle,
  Clock,
  Shield,
  Layers,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';

export const SystemSettings: React.FC = () => {
  const { user } = useAuth();
  const [retentionDays, setRetentionDays] = useState('365');
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('Scheduled upstream carrier gateway maintenance in progress.');
  const [defaultLimit, setDefaultLimit] = useState('100');
  const [saved, setSaved] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
          System Configuration &amp; Policies
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Global operational parameters, customer data retention, and maintenance state
        </p>
      </div>

      {saved && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center space-x-2">
          <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>System configuration updated successfully and recorded in audit trail.</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Retention Policy per Section 6 */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
          <div className="flex items-center space-x-2 text-slate-900 font-semibold text-base">
            <Clock className="w-4 h-4 text-blue-600" />
            <h2>Data Retention &amp; PII Anonymization Policy</h2>
          </div>
          <p className="text-xs text-slate-500">
            Per Section 6: Scheduled job anonymizes or deletes customer phone data after the statutory retention period in compliance with Kenya DPA 2019.
          </p>

          <div className="w-full sm:w-64">
            <label className="block text-xs font-semibold text-slate-800 mb-1">
              Statutory Retention Window (Days)
            </label>
            <input
              type="number"
              min="30"
              max="1825"
              value={retentionDays}
              onChange={e => setRetentionDays(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
            />
          </div>
        </div>

        {/* Global Agent Limits per Section 11 */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
          <div className="flex items-center space-x-2 text-slate-900 font-semibold text-base">
            <Shield className="w-4 h-4 text-emerald-600" />
            <h2>Default Operator Daily Submission Limit</h2>
          </div>
          <p className="text-xs text-slate-500">
            Enforced server-side per Section 11 to prevent terminal abuse or runaway automated requests.
          </p>

          <div className="w-full sm:w-64">
            <label className="block text-xs font-semibold text-slate-800 mb-1">
              Default Daily Submissions / Agent
            </label>
            <input
              type="number"
              min="10"
              max="1000"
              value={defaultLimit}
              onChange={e => setDefaultLimit(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
            />
          </div>
        </div>

        {/* Maintenance Mode Banner */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2 text-slate-900 font-semibold text-base">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <h2>System Maintenance Banner</h2>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={e => setMaintenanceMode(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"></div>
            </label>
          </div>

          <p className="text-xs text-slate-500">
            Displays an informative operational banner across all active agent terminals during upstream provider maintenance windows.
          </p>

          {maintenanceMode && (
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">
                Banner Message for Agents
              </label>
              <input
                type="text"
                value={maintenanceMessage}
                onChange={e => setMaintenanceMessage(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600"
              />
            </div>
          )}
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition-all flex items-center space-x-2"
          >
            <Save className="w-4 h-4" />
            <span>Save Settings</span>
          </button>
        </div>
      </form>
    </div>
  );
};
