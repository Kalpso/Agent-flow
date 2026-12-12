import React from 'react';
import {
  CheckCircle2,
  Clock,
  Loader2,
  AlertTriangle,
  XCircle,
  HelpCircle,
} from 'lucide-react';
import { RegistrationStatus } from '../types.ts';

interface StatusBadgeProps {
  status: RegistrationStatus;
  isSimulated?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  isSimulated = false,
  size = 'md',
}) => {
  const sizeClasses = {
    sm: 'text-[10px] px-2 py-0.5 space-x-1 font-medium',
    md: 'text-xs px-2.5 py-1 space-x-1.5 font-medium',
    lg: 'text-sm px-3 py-1.5 space-x-2 font-semibold',
  }[size];

  const iconSizes = {
    sm: 'w-3 h-3',
    md: 'w-3.5 h-3.5',
    lg: 'w-4 h-4',
  }[size];

  const getStatusConfig = () => {
    switch (status) {
      case 'SUCCESS':
        return {
          bg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
          icon: <CheckCircle2 className={`${iconSizes} text-emerald-600 shrink-0`} />,
          label: 'CONFIRMED',
        };
      case 'PROCESSING':
        return {
          bg: 'bg-sky-50 text-sky-800 border-sky-200',
          icon: <Loader2 className={`${iconSizes} text-sky-600 animate-spin shrink-0`} />,
          label: 'PROCESSING',
        };
      case 'PENDING':
        return {
          bg: 'bg-amber-50 text-amber-800 border-amber-200',
          icon: <Clock className={`${iconSizes} text-amber-600 shrink-0`} />,
          label: 'PENDING',
        };
      case 'REJECTED':
        return {
          bg: 'bg-orange-50 text-orange-800 border-orange-200',
          icon: <AlertTriangle className={`${iconSizes} text-orange-600 shrink-0`} />,
          label: 'REJECTED',
        };
      case 'FAILED':
        return {
          bg: 'bg-rose-50 text-rose-800 border-rose-200',
          icon: <XCircle className={`${iconSizes} text-rose-600 shrink-0`} />,
          label: 'FAILED',
        };
      case 'UNKNOWN':
      default:
        return {
          bg: 'bg-slate-50 text-slate-700 border-slate-300 border-dashed',
          icon: <HelpCircle className={`${iconSizes} text-slate-500 shrink-0`} />,
          label: 'UNCERTAIN',
        };
    }
  };

  const config = getStatusConfig();

  return (
    <div className="inline-flex items-center space-x-1.5">
      <span
        className={`inline-flex items-center rounded-md border ${config.bg} ${sizeClasses}`}
      >
        {config.icon}
        <span className="tracking-tight">{config.label}</span>
      </span>

      {isSimulated && (
        <span
          title="Deterministic provider simulator execution"
          className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono-code font-semibold tracking-wider bg-slate-100 text-slate-600 border border-slate-200"
        >
          SIMULATED
        </span>
      )}
    </div>
  );
};
