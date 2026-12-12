import React, { useState } from 'react';
import { Cpu, X } from 'lucide-react';

export const DemoBanner: React.FC = () => {
  const [showHelper, setShowHelper] = useState(false);

  return (
    <>
      <div className="bg-amber-50 border-b border-amber-200/80 px-4 py-1.5 text-xs text-amber-900 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center space-x-2">
          <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold font-mono-code tracking-wider bg-amber-200/80 text-amber-900 border border-amber-300">
            DEMO MODE
          </span>
          <span className="font-medium text-slate-700 hidden sm:inline">
            Registrations are simulated and nothing is sent to a real provider. Every simulated record carries an audited SIMULATED tag.
          </span>
          <span className="font-medium text-slate-700 sm:hidden">
            Simulated environment active.
          </span>
        </div>

        <button
          onClick={() => setShowHelper(true)}
          className="inline-flex items-center space-x-1 px-2 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 transition-colors font-medium text-[11px]"
        >
          <Cpu className="w-3 h-3" />
          <span>Simulator Rules (0–9)</span>
        </button>
      </div>

      {showHelper && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 shadow-2xl relative">
            <button
              onClick={() => setShowHelper(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-md hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-2 text-slate-900 mb-2">
              <Cpu className="w-5 h-5 text-blue-700" />
              <h3 className="text-base font-semibold">Deterministic Simulator Outcomes</h3>
            </div>
            <p className="text-xs text-slate-600 mb-4 leading-relaxed">
              Per Section 2, the simulator is deterministic based on the <strong>last digit</strong> of the customer’s Kenyan phone number:
            </p>

            <div className="space-y-2 text-xs">
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-start space-x-2.5">
                <span className="font-mono-code font-bold text-emerald-800 px-1.5 py-0.5 rounded bg-emerald-100">0 to 5</span>
                <div className="text-slate-700">
                  <strong className="text-emerald-800">SUCCESS:</strong> Provisioned on carrier network after 1 to 2.5s delay.
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-orange-50 border border-orange-200 flex items-start space-x-2.5">
                <span className="font-mono-code font-bold text-orange-800 px-1.5 py-0.5 rounded bg-orange-100">6</span>
                <div className="text-slate-700">
                  <strong className="text-orange-800">REJECTED:</strong> Carrier business rule (duplicate customer line already registered).
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 flex items-start space-x-2.5">
                <span className="font-mono-code font-bold text-rose-800 px-1.5 py-0.5 rounded bg-rose-100">7</span>
                <div className="text-slate-700">
                  <strong className="text-rose-800">FAILED:</strong> Upstream carrier technical failure (503 Service Unavailable). Safe retry guidance provided.
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-start space-x-2.5">
                <span className="font-mono-code font-bold text-slate-700 px-1.5 py-0.5 rounded bg-slate-200">8</span>
                <div className="text-slate-700">
                  <strong className="text-slate-900">UNKNOWN (Timeout):</strong> Carrier times out before ACK. Resolves to SUCCESS on background reconciliation!
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-200 flex items-start space-x-2.5">
                <span className="font-mono-code font-bold text-sky-800 px-1.5 py-0.5 rounded bg-sky-100">9</span>
                <div className="text-slate-700">
                  <strong className="text-sky-800">PROCESSING &rarr; Signed Webhook:</strong> Enqueued at carrier, then delivers verified SUCCESS via HMAC-SHA256 signed webhook.
                </div>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => setShowHelper(false)}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
