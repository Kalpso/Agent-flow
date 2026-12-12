import React, { useState } from 'react';
import {
  Terminal,
  Play,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Cpu,
  Layers,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';

interface TestResultItem {
  name: string;
  category: string;
  passed: boolean;
  message: string;
}

export const SystemTestRunner: React.FC = () => {
  const { token } = useAuth();
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<{
    allPassed: boolean;
    totalTests: number;
    passedTests: number;
    results: TestResultItem[];
  } | null>(null);

  const runSuite = async () => {
    setRunning(true);
    setResults(null);
    try {
      const res = await fetch('/api/v1/system/run-tests');
      const data = await res.json();
      setResults(data);
    } catch (err) {
      console.error('Test execution failed:', err);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Section 12 Automated Verification Suite
            </h1>
            <span className="px-2 py-0.5 rounded text-[10px] font-mono-code font-bold bg-blue-500/20 text-blue-400 border border-blue-500/30">
              INTEGRATION TEST RUNNER
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Executes full-stack server verification on phone validation, cryptography, simulator outcomes, webhooks, and audit immutability
          </p>
        </div>

        <button
          disabled={running}
          onClick={runSuite}
          className="px-5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-semibold text-xs shadow-xs transition-all flex items-center space-x-2"
        >
          {running ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Executing Test Suite...</span>
            </>
          ) : (
            <>
              <Play className="w-4 h-4 fill-current" />
              <span>Run Automated Tests</span>
            </>
          )}
        </button>
      </div>

      {/* Summary Scorecard if run */}
      {results && (
        <div
          className={`p-6 rounded-xl border shadow-xs flex items-center justify-between ${
            results.allPassed
              ? 'bg-emerald-50 border-emerald-200'
              : 'bg-rose-50 border-rose-200'
          }`}
        >
          <div className="flex items-center space-x-4">
            {results.allPassed ? (
              <div className="w-12 h-12 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-700">
                <CheckCircle2 className="w-6 h-6" />
              </div>
            ) : (
              <div className="w-12 h-12 rounded-xl bg-rose-100 flex items-center justify-center text-rose-700">
                <XCircle className="w-6 h-6" />
              </div>
            )}
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {results.allPassed ? 'All Section 12 Tests Passed Successfully!' : 'Some Tests Failed'}
              </h2>
              <p className="text-xs text-slate-600">
                {results.passedTests} of {results.totalTests} test specifications verified on live backend components
              </p>
            </div>
          </div>

          <div className="text-right">
            <span className="text-2xl font-mono font-bold text-slate-900">
              {Math.round((results.passedTests / results.totalTests) * 100)}%
            </span>
            <div className="text-[10px] text-slate-500">Compliance score</div>
          </div>
        </div>
      )}

      {/* Tests Table */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Specification Test Suites</h3>
          <span className="text-xs text-slate-500">11 test suites covering Section 12</span>
        </div>

        {running ? (
          <div className="py-20 text-center space-y-3">
            <Loader2 className="w-8 h-8 text-blue-600 animate-spin mx-auto" />
            <div className="text-xs text-slate-500">Executing server-side assertions and database triggers...</div>
          </div>
        ) : !results ? (
          <div className="py-20 text-center space-y-2">
            <Terminal className="w-10 h-10 text-slate-400 mx-auto" />
            <div className="text-xs text-slate-500">Click &quot;Run Automated Tests&quot; to execute Section 12 test assertions live.</div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {results.results.map((t, idx) => (
              <div key={idx} className="p-4 flex items-center justify-between hover:bg-slate-50/80 transition-colors">
                <div className="flex items-start space-x-3">
                  {t.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-600 mt-0.5 shrink-0" />
                  )}
                  <div>
                    <div className="font-semibold text-slate-900">{t.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{t.message}</div>
                  </div>
                </div>

                <div className="flex items-center space-x-3">
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                    {t.category}
                  </span>
                  <span
                    className={`font-semibold text-[11px] px-2 py-0.5 rounded border ${
                      t.passed
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {t.passed ? 'PASSED' : 'FAILED'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
