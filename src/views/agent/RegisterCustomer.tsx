import React, { useState, useEffect, useRef } from 'react';
import {
  Phone,
  CheckCircle,
  AlertTriangle,
  Radio,
  Shield,
  ArrowRight,
  Loader2,
  Sparkles,
  History,
  Zap,
  Layers,
  CheckCircle2,
  XCircle,
  Clock,
  RotateCcw,
  Play,
  Square,
  Users,
  Upload,
  FileSpreadsheet,
  Download,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { ProviderItem, RegistrationItem } from '../../types.ts';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import {
  CsvColumnMapping,
  buildSampleCsvContent,
  detectCsvColumnMapping,
  downloadCsvFile,
  extractBatchItemsFromCsv,
  parseCsvMatrix,
  sanitizeCsvCell,
} from '../../utils/csvBatch.ts';

interface RegisterCustomerProps {
  onSuccess: (registrationId: string) => void;
  onCancel: () => void;
  onSelectRecent: (id: string) => void;
}

interface AutomationStep {
  step: string;
  label: string;
  status: 'COMPLETED' | 'SKIPPED' | 'FAILED' | 'PENDING';
  detail: string;
  durationMs: number;
}

interface SafaricomSubscriberProfile {
  msisdn: string;
  local_format: string;
  formatted: string;
  customer_name: string;
  network_operator: string;
  prefix_band: string;
  iccid: string;
  imsi: string;
  tariff_plan: string;
  kyc_tier: string;
  mpesa_status: string;
  hlr_node: string;
  sim_status: string;
  is_simulated: boolean;
}

interface OriginalConflictSummary {
  canonical_phone: string;
  phone_masked: string;
  existing_status: string;
  existing_agent_reference?: string;
  existing_customer_name?: string | null;
  reason: string;
}

export interface DirectAutomationRound {
  round: number;
  attempted_phone: string;
  attempted_phone_formatted: string;
  attempted_phone_masked: string;
  attempted_customer_name: string | null;
  provider_name: string;
  outcome:
    | 'ELIGIBLE_CONFIRMED'
    | 'CONFLICT_PHONE_EXISTS'
    | 'CONFLICT_CUSTOMER_EXISTS'
    | 'CARRIER_REJECTED_DUPLICATE'
    | 'BLOCKED'
    | 'FAILED';
  reason: string;
  new_allocated_phone?: string;
  new_allocated_customer_name?: string;
}

interface DirectAutomationResponse {
  success: boolean;
  eligible_confirmed?: boolean;
  errorCode?: string;
  errorMessage?: string;
  transaction_id?: string;
  status?: string;
  agent_reference?: string;
  provider_reference?: string;
  provider_id?: string;
  provider_name?: string;
  environment?: string;
  carrier?: string;
  canonical_phone?: string;
  phone_local?: string;
  phone_formatted?: string;
  phone_masked?: string;
  customer_name?: string | null;
  safe_message?: string;
  is_simulated?: boolean;
  routing_reason?: string;
  replaced_existing?: boolean;
  original_conflict?: OriginalConflictSummary | null;
  safaricom_profile?: SafaricomSubscriberProfile | null;
  rounds?: DirectAutomationRound[];
  steps?: AutomationStep[];
}

interface BatchResultItem {
  line: number;
  input_phone: string;
  original_phone_masked?: string;
  customer_name?: string | null;
  reference_field?: string | null;
  status: string;
  carrier?: string;
  provider_name?: string;
  environment?: string;
  agent_reference?: string;
  provider_reference?: string;
  transaction_id?: string;
  phone_masked?: string;
  phone_formatted?: string;
  replaced_existing?: boolean;
  rounds_count?: number;
  message: string;
  is_simulated?: boolean;
}

interface BatchPrecheckRow {
  line: number;
  rowNumber: number;
  input_phone: string;
  canonical_phone?: string;
  formatted_phone?: string;
  customer_name?: string | null;
  reference_field?: string | null;
  is_valid: boolean;
  status: 'READY' | 'DUPLICATE_IN_CSV' | 'PHONE_EXISTS' | 'CUSTOMER_EXISTS' | 'INVALID';
  carrier?: string | null;
  provider_name?: string | null;
  environment?: string | null;
  conflict_reason?: string | null;
}

interface BatchPrecheckResponse {
  summary: {
    total: number;
    valid: number;
    ready: number;
    conflicts: number;
    invalid: number;
  };
  rows: BatchPrecheckRow[];
}

interface BatchAutomationResponse {
  batch_id: string;
  source_filename?: string | null;
  summary: {
    total: number;
    succeeded: number;
    processing: number;
    rejected: number;
    failed: number;
    duplicates: number;
    replaced?: number;
    invalid: number;
  };
  results: BatchResultItem[];
}

interface AutoPilotEntry {
  slot: number;
  phase: 'CHECKING_ELIGIBILITY' | 'REGISTERING' | 'DONE' | 'FAILED';
  initial_candidate_phone: string;
  target_carrier?: string;
  eligible_initial: boolean | null;
  final_phone_formatted?: string;
  final_phone_masked?: string;
  carrier?: string;
  customer_name?: string | null;
  status?: string;
  agent_reference?: string;
  transaction_id?: string;
  provider_name?: string;
  is_simulated?: boolean;
  replaced_existing?: boolean;
  rounds?: DirectAutomationRound[];
  detail: string;
  timestamp?: string;
}

const KENYAN_PHONE_REGEX = /^(?:\+?254|0)([17]\d{8})$/;

function parseClientKenyanPhone(val: string) {
  const cleaned = val.replace(/[\s\-\(\)\.]/g, '');
  if (!cleaned) return { isValid: false as const };
  if (/[^\d+]/.test(cleaned)) {
    return { isValid: false as const, error: 'Digits only (optional leading +)' };
  }
  const match = cleaned.match(KENYAN_PHONE_REGEX);
  if (!match) {
    if (cleaned.length < 9) {
      return { isValid: false as const, error: 'Too short (enter full 9-12 digits)' };
    }
    if (cleaned.length > 13) {
      return { isValid: false as const, error: 'Too long' };
    }
    return {
      isValid: false as const,
      error: 'Must start with 07, 01, 2547, or 2541 followed by 8 digits',
    };
  }
  const core = match[1];
  const canonical = `+254${core}`;
  const formatted = `0${core.slice(0, 3)} ${core.slice(3, 6)} ${core.slice(6)}`;

  let carrier = 'Other';
  const prefix = core.slice(0, 2);
  const prefix3 = core.slice(0, 3);
  if (
    ['70', '71', '72', '79'].includes(prefix) ||
    ['110', '111', '112', '113', '114', '115'].includes(prefix3) ||
    ['740', '741', '742', '743', '745', '746', '747', '748', '757', '758', '759', '768', '769'].includes(prefix3)
  ) {
    carrier = 'Safaricom';
  } else if (
    ['73', '75', '78'].includes(prefix) ||
    ['100', '101', '102', '103', '104', '105', '106'].includes(prefix3)
  ) {
    carrier = 'Airtel';
  } else if (['77'].includes(prefix)) {
    carrier = 'Telkom';
  }

  return { isValid: true as const, canonical, formatted, carrier };
}

export const RegisterCustomer: React.FC<RegisterCustomerProps> = ({
  onSuccess,
  onCancel,
  onSelectRecent,
}) => {
  const { token } = useAuth();
  const [mode, setMode] = useState<'DIRECT' | 'AUTOPILOT' | 'BATCH'>('DIRECT');

  // Shared providers & recent
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState<string>('AUTO');
  const [recentRegistrations, setRecentRegistrations] = useState<RegistrationItem[]>([]);

  // Single Direct Automation state
  const [phoneNumber, setPhoneNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [autoSubmitOnValid, setAutoSubmitOnValid] = useState(true);
  const [autoReplaceOnDuplicate, setAutoReplaceOnDuplicate] = useState(true);

  const [validationInfo, setValidationInfo] = useState<{
    isValid: boolean;
    canonical?: string;
    formatted?: string;
    carrier?: string;
    error?: string;
  }>({ isValid: false });

  const [precheckLoading, setPrecheckLoading] = useState(false);
  const [precheckResult, setPrecheckResult] = useState<{
    exists: boolean;
    eligible?: boolean;
    phone_exists?: boolean;
    customer_exists?: boolean;
    status?: string;
    existing_agent_reference?: string;
    existing_customer_name?: string | null;
    suggested_customer_name?: string;
    message?: string;
    resolved_provider?: {
      id: string;
      name: string;
      environment: string;
      routing_reason: string;
    } | null;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [directResult, setDirectResult] = useState<DirectAutomationResponse | null>(null);

  // Guard so the exact same valid canonical number doesn't fire twice in auto-submit mode
  const lastAutoSubmittedRef = useRef<string | null>(null);

  // Batch & CSV Upload Automation state
  const [batchText, setBatchText] = useState('');
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [csvFileSize, setCsvFileSize] = useState<number>(0);
  const [csvMatrix, setCsvMatrix] = useState<string[][]>([]);
  const [csvMapping, setCsvMapping] = useState<CsvColumnMapping>({
    hasHeader: false,
    phoneCol: 0,
    nameCol: 1,
    refCol: null,
  });
  const [csvDragging, setCsvDragging] = useState(false);
  const [csvParseError, setCsvParseError] = useState<string | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);

  const [batchPrecheckLoading, setBatchPrecheckLoading] = useState(false);
  const [batchPrecheckResult, setBatchPrecheckResult] = useState<BatchPrecheckResponse | null>(null);

  const [batchConsent, setBatchConsent] = useState(false);
  const [batchAutoReplace, setBatchAutoReplace] = useState(true);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<BatchAutomationResponse | null>(null);

  // Full Auto-Pilot state (0 = continuous run until stopped)
  const [autoPilotCount, setAutoPilotCount] = useState<number>(0);
  const [autoPilotPattern, setAutoPilotPattern] = useState<'ALTERNATE_ALL' | 'SAFARICOM_ONLY' | 'AIRTEL_ONLY'>('ALTERNATE_ALL');
  const [autoPilotPaceMs, setAutoPilotPaceMs] = useState<number>(1500);
  const [autoPilotConsent, setAutoPilotConsent] = useState(false);
  const [autoPilotTestConflictFirst, setAutoPilotTestConflictFirst] = useState(true);
  const [autoPilotRunning, setAutoPilotRunning] = useState(false);
  const [autoPilotStopping, setAutoPilotStopping] = useState(false);
  const [autoPilotLoopStatus, setAutoPilotLoopStatus] = useState<string | null>(null);
  const [autoPilotError, setAutoPilotError] = useState<string | null>(null);
  const [autoPilotEntries, setAutoPilotEntries] = useState<AutoPilotEntry[]>([]);
  const [autoPilotStats, setAutoPilotStats] = useState<{
    totalCycles: number;
    succeeded: number;
    extraRounds: number;
    safaricomCount: number;
    airtelCount: number;
  }>({
    totalCycles: 0,
    succeeded: 0,
    extraRounds: 0,
    safaricomCount: 0,
    airtelCount: 0,
  });
  const autoPilotStopRef = useRef(false);
  const clearAutoPilotSleepRef = useRef<(() => void) | null>(null);

  const loadSidebarAndProviders = async () => {
    if (!token) return;
    try {
      const [provRes, regRes] = await Promise.all([
        fetch('/api/v1/admin/providers', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/v1/registrations?page=1&page_size=5', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);
      const provData = await provRes.json();
      setProviders(provData.providers || []);

      const regData = await regRes.json();
      setRecentRegistrations(regData.items || []);
    } catch (err) {
      console.error('Failed to load register prerequisites:', err);
    }
  };

  useEffect(() => {
    loadSidebarAndProviders();
  }, [token]);

  // Cleanly stop any active continuous automation loop if component unmounts
  useEffect(() => {
    return () => {
      autoPilotStopRef.current = true;
      clearAutoPilotSleepRef.current?.();
    };
  }, []);

  // Poll live status inline if direct automation ended in async PROCESSING or UNKNOWN
  useEffect(() => {
    if (
      !token ||
      !directResult?.transaction_id ||
      (directResult.status !== 'PROCESSING' && directResult.status !== 'UNKNOWN')
    ) {
      return;
    }

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/v1/registrations/${directResult.transaction_id}/status`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.status !== directResult.status) {
          setDirectResult(prev =>
            prev
              ? {
                  ...prev,
                  status: data.status,
                  provider_reference: data.provider_reference || prev.provider_reference,
                  safe_message: data.safe_message || prev.safe_message,
                  steps: [
                    ...(prev.steps || []).slice(0, -1),
                    {
                      step: 'PROVIDER_CONFIRMATION',
                      label: 'Carrier Outcome & Audit Sync',
                      status:
                        data.status === 'SUCCESS'
                          ? 'COMPLETED'
                          : data.status === 'FAILED' || data.status === 'REJECTED'
                          ? 'FAILED'
                          : 'PENDING',
                      detail: `${data.status}: ${data.safe_message}`,
                      durationMs: 0,
                    },
                  ],
                }
              : prev
          );
          loadSidebarAndProviders();
        }
      } catch {}
    }, 2500);

    return () => clearInterval(interval);
  }, [token, directResult?.transaction_id, directResult?.status]);

  const handlePhoneChange = (val: string) => {
    setPhoneNumber(val);
    setPrecheckResult(null);
    setSubmitError(null);
    const parsed = parseClientKenyanPhone(val);
    setValidationInfo(parsed);
    if (!parsed.isValid || parsed.canonical !== lastAutoSubmittedRef.current) {
      if (directResult && parsed.canonical !== directResult.canonical_phone) {
        setDirectResult(null);
      }
    }
  };

  // Run automated precheck + gateway resolution when valid number or name changes
  useEffect(() => {
    if (!validationInfo.isValid || !validationInfo.canonical || !token) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setPrecheckLoading(true);
      try {
        const res = await fetch('/api/v1/registrations/precheck', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            phone_number: validationInfo.canonical,
            provider_id: selectedProviderId || 'AUTO',
            customer_name: customerName.trim() || undefined,
          }),
        });
        const data = await res.json();
        if (!cancelled) {
          setPrecheckResult(data);
        }
      } catch (err) {
        console.error('Precheck error:', err);
      } finally {
        if (!cancelled) setPrecheckLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [validationInfo.canonical, customerName, selectedProviderId, token]);

  const executeDirectAutomation = async () => {
    if (!validationInfo.isValid || !validationInfo.canonical || !consentConfirmed || submitting) {
      return;
    }

    const idempotencyKey = crypto.randomUUID();
    lastAutoSubmittedRef.current = validationInfo.canonical;
    setSubmitting(true);
    setSubmitError(null);
    setDirectResult(null);

    try {
      const res = await fetch('/api/v1/registrations/automate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          phone_number: validationInfo.canonical,
          provider_id: selectedProviderId || 'AUTO',
          consent_confirmed: true,
          customer_name: customerName.trim() || undefined,
          auto_allocate_on_duplicate: autoReplaceOnDuplicate,
          auto_enrich_info: true,
        }),
      });

      const data: DirectAutomationResponse & { error?: { message: string } } = await res.json();
      if (!res.ok) {
        setSubmitError(data.error?.message || data.errorMessage || 'Automated registration blocked');
        if (data.steps) {
          setDirectResult(data);
        }
      } else {
        if (data.replaced_existing && data.phone_formatted) {
          setPhoneNumber(data.phone_formatted);
          setValidationInfo(parseClientKenyanPhone(data.phone_formatted));
          lastAutoSubmittedRef.current = data.canonical_phone || null;
        }
        // Keep customerName clean so subsequent auto-provisions/submissions always get distinct names
        if (customerName.trim()) {
          setCustomerName('');
        }
        setDirectResult(data);
        loadSidebarAndProviders();
      }
    } catch (err: any) {
      setSubmitError(err.message || 'Network communication error');
    } finally {
      setSubmitting(false);
    }
  };

  // Direct one-click Safaricom MSISDN Auto-Provision (gets a fresh number + distinct customer name & registers immediately)
  const handleAutoProvisionNewSafaricom = async () => {
    if (submitting) return;
    if (!consentConfirmed) {
      setSubmitError('Please check Mandatory Customer Consent Confirmation below before provisioning a new Safaricom line.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setDirectResult(null);

    try {
      const res = await fetch('/api/v1/registrations/safaricom/auto-provision', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          phone_number: validationInfo.isValid && validationInfo.canonical ? validationInfo.canonical : 'AUTO',
          customer_name: customerName.trim() || undefined,
          consent_confirmed: true,
        }),
      });

      const data: DirectAutomationResponse & { error?: { message: string } } = await res.json();
      if (!res.ok) {
        setSubmitError(data.error?.message || data.errorMessage || 'Safaricom provisioning failed');
      } else {
        if (data.phone_formatted) {
          setPhoneNumber(data.phone_formatted);
          setValidationInfo(parseClientKenyanPhone(data.phone_formatted));
          lastAutoSubmittedRef.current = data.canonical_phone || null;
        }
        // Clear any typed customerName after registration so the next customer gets a guaranteed different name
        if (customerName.trim()) {
          setCustomerName('');
        }
        setDirectResult(data);
        loadSidebarAndProviders();
      }
    } catch (err: any) {
      setSubmitError(err.message || 'Network communication error');
    } finally {
      setSubmitting(false);
    }
  };

  // Auto-dispatch immediately once valid number passes eligibility precheck and consent is active
  // When autoReplaceOnDuplicate is ON, even existing numbers/customers trigger multi-round replacement automatically
  useEffect(() => {
    if (
      mode === 'DIRECT' &&
      autoSubmitOnValid &&
      consentConfirmed &&
      validationInfo.isValid &&
      validationInfo.canonical &&
      !precheckLoading &&
      precheckResult &&
      (precheckResult.eligible !== false || !precheckResult.exists || autoReplaceOnDuplicate) &&
      !submitting &&
      lastAutoSubmittedRef.current !== validationInfo.canonical
    ) {
      executeDirectAutomation();
    }
  }, [
    mode,
    autoSubmitOnValid,
    autoReplaceOnDuplicate,
    consentConfirmed,
    validationInfo.isValid,
    validationInfo.canonical,
    precheckLoading,
    precheckResult,
    submitting,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeDirectAutomation();
  };

  const handleResetNext = () => {
    setPhoneNumber('');
    setCustomerName('');
    setValidationInfo({ isValid: false });
    setPrecheckResult(null);
    setDirectResult(null);
    setSubmitError(null);
    lastAutoSubmittedRef.current = null;
  };

  // Continuous & Bounded Auto-Pilot:
  // Alternates new Kenyan mobile numbers & distinct customers automatically on each cycle
  // until the operator clicks Stop (when autoPilotCount === 0) or reaches target count.
  const handleStopAutoPilot = () => {
    autoPilotStopRef.current = true;
    setAutoPilotStopping(true);
    setAutoPilotLoopStatus('Stopping cleanly after active registration settles...');
    clearAutoPilotSleepRef.current?.();
  };

  const handleExportAutoPilotCsv = () => {
    if (autoPilotEntries.length === 0) return;
    const headers = [
      'Cycle',
      'Status',
      'Carrier',
      'Final Phone',
      'Customer Name',
      'Gateway',
      'Agent Reference',
      'Rounds',
      'Detail',
      'Timestamp',
    ];
    const csvRows = [headers.join(',')];
    for (const entry of [...autoPilotEntries].reverse()) {
      csvRows.push(
        [
          sanitizeCsvCell(entry.slot),
          sanitizeCsvCell(entry.status || entry.phase),
          sanitizeCsvCell(entry.carrier || entry.target_carrier || ''),
          sanitizeCsvCell(entry.final_phone_formatted || entry.initial_candidate_phone),
          sanitizeCsvCell(entry.customer_name || ''),
          sanitizeCsvCell(entry.provider_name || ''),
          sanitizeCsvCell(entry.agent_reference || ''),
          sanitizeCsvCell(entry.rounds?.length || 1),
          sanitizeCsvCell(entry.detail),
          sanitizeCsvCell(entry.timestamp || ''),
        ].join(',')
      );
    }
    downloadCsvFile(`agentflow_autopilot_${Date.now()}.csv`, csvRows.join('\n'));
  };

  const handleStartAutoPilot = async () => {
    if (!token || !autoPilotConsent || autoPilotRunning) return;
    setAutoPilotRunning(true);
    setAutoPilotStopping(false);
    setAutoPilotError(null);
    setAutoPilotEntries([]);
    setAutoPilotStats({
      totalCycles: 0,
      succeeded: 0,
      extraRounds: 0,
      safaricomCount: 0,
      airtelCount: 0,
    });
    autoPilotStopRef.current = false;

    const safPrefixes = ['0712', '0722', '0790', '0112', '0740', '0114'];
    const airtelPrefixes = ['0733', '0750', '0780', '0100'];

    const manualProv =
      selectedProviderId !== 'AUTO' ? providers.find(p => p.id === selectedProviderId) : null;
    const effectivePattern: 'ALTERNATE_ALL' | 'SAFARICOM_ONLY' | 'AIRTEL_ONLY' = manualProv
      ? manualProv.name.toLowerCase().includes('airtel')
        ? 'AIRTEL_ONLY'
        : 'SAFARICOM_ONLY'
      : autoPilotPattern;

    const sessionPhones = new Set<string>();
    const sessionNames = new Set<string>();

    const abortableWait = (ms: number) =>
      new Promise<void>(resolve => {
        if (autoPilotStopRef.current) {
          resolve();
          return;
        }
        const timer = setTimeout(() => {
          clearAutoPilotSleepRef.current = null;
          resolve();
        }, ms);
        clearAutoPilotSleepRef.current = () => {
          clearTimeout(timer);
          clearAutoPilotSleepRef.current = null;
          resolve();
        };
      });

    const genCandidate = (slotNumber: number, forceConflictDigit = false) => {
      let targetCarrier: 'Safaricom' | 'Airtel' = 'Safaricom';
      if (effectivePattern === 'ALTERNATE_ALL') {
        targetCarrier = slotNumber % 2 === 1 ? 'Safaricom' : 'Airtel';
      } else if (effectivePattern === 'AIRTEL_ONLY') {
        targetCarrier = 'Airtel';
      }

      const pool = targetCarrier === 'Airtel' ? airtelPrefixes : safPrefixes;
      const prefixIndex =
        effectivePattern === 'ALTERNATE_ALL'
          ? Math.floor((slotNumber - 1) / 2) % pool.length
          : (slotNumber - 1) % pool.length;
      const pref = pool[prefixIndex];

      for (let attempt = 0; attempt < 30; attempt++) {
        const mid = Math.floor(10000 + Math.random() * 89999);
        const end = forceConflictDigit ? 6 : Math.floor(Math.random() * 6);
        const candidate = `${pref}${mid}${end}`;
        const canonical = `+254${candidate.slice(1)}`;
        if (!sessionPhones.has(canonical)) {
          sessionPhones.add(canonical);
          return { candidate, targetCarrier };
        }
      }

      const fallback = `${pref}${String(Date.now()).slice(-5)}${forceConflictDigit ? 6 : 2}`;
      return { candidate: fallback, targetCarrier };
    };

    let slot = 0;
    let safCounter = 0;
    let airtelCounter = 0;
    let completedSuccess = 0;
    let extraRoundCounter = 0;

    try {
      while (!autoPilotStopRef.current && (autoPilotCount === 0 || slot < autoPilotCount)) {
        slot += 1;
        const shouldTestConflict =
          autoPilotTestConflictFirst && (slot === 1 || (autoPilotCount === 0 && slot % 6 === 1));
        const { candidate: candidatePhone, targetCarrier } = genCandidate(slot, shouldTestConflict);

        setAutoPilotLoopStatus(
          `Cycle #${slot} · Checking eligibility for ${targetCarrier} (${candidatePhone})...`
        );

        setAutoPilotEntries(prev =>
          [
            {
              slot,
              phase: 'CHECKING_ELIGIBILITY' as const,
              initial_candidate_phone: candidatePhone,
              target_carrier: targetCarrier,
              eligible_initial: null,
              detail: `Verifying ${targetCarrier} line ${candidatePhone} & assigning distinct subscriber...`,
              timestamp: new Date().toLocaleTimeString(),
            },
            ...prev,
          ].slice(0, 100)
        );

        // Step 1: Confirm eligibility via /registrations/precheck
        const preRes = await fetch('/api/v1/registrations/precheck', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            phone_number: candidatePhone,
            provider_id: selectedProviderId || 'AUTO',
            excluded_customer_names: Array.from(sessionNames).slice(-80),
          }),
        });
        const preData = await preRes.json();
        const isEligiblePrecheck = Boolean(preData.eligible ?? !preData.exists);
        const plannedName = preData.suggested_customer_name as string | undefined;

        if (autoPilotStopRef.current) {
          setAutoPilotEntries(prev =>
            prev.map(item =>
              item.slot === slot
                ? {
                    ...item,
                    phase: 'DONE',
                    status: 'CANCELLED',
                    detail: 'Stopped before dispatch to carrier gateway.',
                  }
                : item
            )
          );
          break;
        }

        setAutoPilotLoopStatus(
          `Cycle #${slot} · Auto-registering ${targetCarrier} subscriber${plannedName ? ` (${plannedName})` : ''}...`
        );

        setAutoPilotEntries(prev =>
          prev.map(item =>
            item.slot === slot
              ? {
                  ...item,
                  phase: 'REGISTERING',
                  eligible_initial: isEligiblePrecheck,
                  customer_name: plannedName || item.customer_name,
                  detail: isEligiblePrecheck
                    ? `Eligibility confirmed (${plannedName || 'Distinct Subscriber'}) — Registering on ${preData.resolved_provider?.name || targetCarrier}...`
                    : `Existing conflict detected — Running extra round for new number & distinct name...`,
                }
              : item
          )
        );

        // Step 2: Execute /registrations/automate with multi-round recovery & distinct customer name guarantee
        const autoRes = await fetch('/api/v1/registrations/automate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': crypto.randomUUID(),
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            phone_number: candidatePhone,
            provider_id: selectedProviderId || 'AUTO',
            customer_name: plannedName,
            consent_confirmed: true,
            auto_allocate_on_duplicate: true,
            auto_enrich_info: true,
            excluded_customer_names: Array.from(sessionNames).slice(-80),
            excluded_phones: Array.from(sessionPhones).slice(-80),
          }),
        });

        // Graceful backoff if server throttle ever hits during sustained rapid runs
        if (autoRes.status === 429) {
          setAutoPilotLoopStatus(`Pacing pause (gateway throttle) before retrying cycle #${slot}...`);
          setAutoPilotEntries(prev => prev.filter(item => item.slot !== slot));
          slot -= 1;
          await abortableWait(2500);
          continue;
        }

        const autoData: DirectAutomationResponse = await autoRes.json();
        if (autoData.canonical_phone) sessionPhones.add(autoData.canonical_phone);
        if (autoData.customer_name) sessionNames.add(autoData.customer_name);

        const resolvedCarrier = autoData.carrier || targetCarrier;
        const triggeredExtraRound = (autoData.rounds?.length || 1) > 1 || Boolean(autoData.replaced_existing);
        if (autoRes.ok && autoData.status !== 'FAILED') {
          completedSuccess += 1;
        }
        if (triggeredExtraRound) extraRoundCounter += 1;
        if (resolvedCarrier.toLowerCase().includes('airtel')) airtelCounter += 1;
        else safCounter += 1;

        setAutoPilotStats({
          totalCycles: slot,
          succeeded: completedSuccess,
          extraRounds: extraRoundCounter,
          safaricomCount: safCounter,
          airtelCount: airtelCounter,
        });

        setAutoPilotEntries(prev =>
          prev.map(item =>
            item.slot === slot
              ? {
                  ...item,
                  phase: autoRes.ok && autoData.status !== 'FAILED' ? 'DONE' : 'FAILED',
                  final_phone_formatted: autoData.phone_formatted || candidatePhone,
                  final_phone_masked: autoData.phone_masked,
                  carrier: resolvedCarrier,
                  customer_name: autoData.customer_name,
                  status: autoData.status || 'FAILED',
                  agent_reference: autoData.agent_reference,
                  transaction_id: autoData.transaction_id,
                  provider_name: autoData.provider_name,
                  is_simulated: autoData.is_simulated,
                  replaced_existing: autoData.replaced_existing,
                  rounds: autoData.rounds,
                  detail: autoData.replaced_existing
                    ? `Completed after ${autoData.rounds?.length || 2} rounds with new number ${autoData.phone_formatted} & distinct name "${autoData.customer_name}"`
                    : `${autoData.status}: Registered ${autoData.phone_formatted} (${resolvedCarrier}) to "${autoData.customer_name}"`,
                  timestamp: new Date().toLocaleTimeString(),
                }
              : item
          )
        );

        loadSidebarAndProviders();

        if (autoPilotStopRef.current) break;
        if (autoPilotCount > 0 && slot >= autoPilotCount) break;

        const nextSlot = slot + 1;
        const nextPreviewCarrier =
          effectivePattern === 'ALTERNATE_ALL'
            ? nextSlot % 2 === 1
              ? 'Safaricom'
              : 'Airtel'
            : effectivePattern === 'AIRTEL_ONLY'
            ? 'Airtel'
            : 'Safaricom';

        setAutoPilotLoopStatus(
          `Cycle #${slot} done · Next: ${nextPreviewCarrier} (waiting ${(autoPilotPaceMs / 1000).toFixed(1)}s)...`
        );
        await abortableWait(autoPilotPaceMs);
      }

      if (autoPilotStopRef.current) {
        setAutoPilotLoopStatus(`Stopped by operator after ${slot} cycle${slot === 1 ? '' : 's'}.`);
      } else {
        setAutoPilotLoopStatus(`Completed ${slot} scheduled registration cycle${slot === 1 ? '' : 's'}.`);
      }
      loadSidebarAndProviders();
    } catch (err: any) {
      setAutoPilotError(err.message || 'Auto-pilot pipeline stopped due to network error');
      setAutoPilotLoopStatus('Interrupted due to connection error.');
    } finally {
      setAutoPilotRunning(false);
      setAutoPilotStopping(false);
      clearAutoPilotSleepRef.current = null;
    }
  };

  // Derive structured items from either uploaded CSV file or manual textarea lines
  const activeBatchItems = React.useMemo(() => {
    if (csvMatrix.length > 0) {
      return extractBatchItemsFromCsv(csvMatrix, csvMapping);
    }
    if (!batchText.trim()) return [];
    const pastedMatrix = parseCsvMatrix(batchText);
    if (pastedMatrix.length === 0) return [];
    const autoMap = detectCsvColumnMapping(pastedMatrix);
    return extractBatchItemsFromCsv(pastedMatrix, autoMap);
  }, [csvMatrix, csvMapping, batchText]);

  const parsedBatchPreview = activeBatchItems.map(item =>
    parseClientKenyanPhone(item.phone_number)
  );
  const validBatchCount = parsedBatchPreview.filter(p => p.isValid).length;
  const invalidBatchCount = parsedBatchPreview.length - validBatchCount;

  // Automatic server-side precheck of CSV / batch items for deduplication & validation preview
  useEffect(() => {
    if (mode !== 'BATCH' || !token || activeBatchItems.length === 0 || activeBatchItems.length > 100) {
      setBatchPrecheckResult(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setBatchPrecheckLoading(true);
      try {
        const res = await fetch('/api/v1/registrations/precheck-batch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            items: activeBatchItems,
            provider_id: selectedProviderId || 'AUTO',
          }),
        });
        if (!res.ok) return;
        const data: BatchPrecheckResponse = await res.json();
        if (!cancelled) {
          setBatchPrecheckResult(data);
        }
      } catch (err) {
        console.error('Batch precheck error:', err);
      } finally {
        if (!cancelled) setBatchPrecheckLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, token, activeBatchItems, selectedProviderId]);

  const handleCsvFileLoad = async (file: File) => {
    setCsvParseError(null);
    setBatchError(null);
    setBatchResult(null);

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.txt') && !lower.endsWith('.tsv') && file.type !== 'text/csv') {
      setCsvParseError('Please upload a .csv, .tsv, or .txt file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setCsvParseError('CSV file exceeds 2 MB size limit.');
      return;
    }

    try {
      const content = await file.text();
      const matrix = parseCsvMatrix(content);
      if (matrix.length === 0) {
        setCsvParseError('The uploaded CSV file has no readable rows.');
        return;
      }

      const detected = detectCsvColumnMapping(matrix);
      const extracted = extractBatchItemsFromCsv(matrix, detected);
      if (extracted.length === 0) {
        setCsvParseError('No customer data rows found beneath the CSV header.');
        return;
      }
      if (extracted.length > 100) {
        setCsvParseError(`CSV contains ${extracted.length} customer rows. Maximum 100 rows per batch upload.`);
        return;
      }

      setCsvFileName(file.name);
      setCsvFileSize(file.size);
      setCsvMatrix(matrix);
      setCsvMapping(detected);
      setBatchText('');
    } catch (err: any) {
      setCsvParseError(err?.message || 'Failed to read CSV file.');
    }
  };

  const handleClearCsv = () => {
    setCsvFileName(null);
    setCsvFileSize(0);
    setCsvMatrix([]);
    setCsvParseError(null);
    setBatchPrecheckResult(null);
    setBatchResult(null);
    setBatchError(null);
    if (csvFileInputRef.current) {
      csvFileInputRef.current.value = '';
    }
  };

  const handleDownloadSampleCsv = () => {
    downloadCsvFile('agentflow_batch_template.csv', buildSampleCsvContent());
  };

  const handleExportBatchResultsCsv = () => {
    if (!batchResult) return;
    const headers = [
      'Line',
      'Input Phone',
      'Final Phone',
      'Customer Name',
      'Reference',
      'Carrier',
      'Gateway',
      'Status',
      'Replaced Conflict',
      'Rounds',
      'Agent Reference',
      'Provider Reference',
      'Message',
    ];
    const csvRows = [headers.join(',')];
    for (const r of batchResult.results) {
      csvRows.push(
        [
          sanitizeCsvCell(r.line),
          sanitizeCsvCell(r.input_phone),
          sanitizeCsvCell(r.phone_formatted || r.phone_masked || ''),
          sanitizeCsvCell(r.customer_name || ''),
          sanitizeCsvCell(r.reference_field || ''),
          sanitizeCsvCell(r.carrier || ''),
          sanitizeCsvCell(r.provider_name || ''),
          sanitizeCsvCell(r.status),
          sanitizeCsvCell(r.replaced_existing ? 'YES' : 'NO'),
          sanitizeCsvCell(r.rounds_count || 1),
          sanitizeCsvCell(r.agent_reference || ''),
          sanitizeCsvCell(r.provider_reference || ''),
          sanitizeCsvCell(r.message),
        ].join(',')
      );
    }
    downloadCsvFile(`${batchResult.batch_id}_results.csv`, csvRows.join('\n'));
  };

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchConsent || activeBatchItems.length === 0 || activeBatchItems.length > 100 || batchRunning) return;

    setBatchRunning(true);
    setBatchError(null);
    setBatchResult(null);

    try {
      const res = await fetch('/api/v1/registrations/automate-batch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          items: activeBatchItems,
          source_filename: csvFileName || undefined,
          provider_id: selectedProviderId || 'AUTO',
          consent_confirmed: true,
          auto_allocate_on_duplicate: batchAutoReplace,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBatchError(data.error?.message || 'Batch automation failed');
      } else {
        setBatchResult(data);
        loadSidebarAndProviders();
      }
    } catch (err: any) {
      setBatchError(err.message || 'Network communication error');
    } finally {
      setBatchRunning(false);
    }
  };

  const loadSampleBatch = () => {
    const sampleCsv = buildSampleCsvContent();
    const matrix = parseCsvMatrix(sampleCsv);
    const detected = detectCsvColumnMapping(matrix);
    setCsvFileName('sample_kenyan_customers.csv');
    setCsvFileSize(sampleCsv.length);
    setCsvMatrix(matrix);
    setCsvMapping(detected);
    setBatchText('');
    setCsvParseError(null);
    setBatchResult(null);
    setBatchError(null);
  };

  const manualProvider =
    selectedProviderId !== 'AUTO'
      ? providers.find(p => p.id === selectedProviderId)
      : null;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">
              Direct Registration Automation
            </h1>
            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-mono font-semibold">
              <Zap className="w-3 h-3" />
              <span>ZERO-FRICTION PIPELINE</span>
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Automatic Kenyan carrier routing, pre-check deduplication &amp; immediate gateway execution &bull; KDPA 2019 compliant
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => setMode('DIRECT')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center space-x-1.5 transition-all ${
                mode === 'DIRECT'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Zap className="w-3.5 h-3.5 text-blue-600" />
              <span>Direct Express</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('AUTOPILOT')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center space-x-1.5 transition-all ${
                mode === 'AUTOPILOT'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Play className="w-3.5 h-3.5 text-emerald-600" />
              <span>Full Auto-Pilot</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('BATCH')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center space-x-1.5 transition-all ${
                mode === 'BATCH'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
              <span>CSV &amp; Batch</span>
            </button>
          </div>

          <button
            onClick={onCancel}
            className="px-3.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-medium shadow-xs"
          >
            Back
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Column (2 Cols) */}
        <div className="lg:col-span-2 space-y-6">
          {mode === 'DIRECT' ? (
            <>
              <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-xs">
                {submitError && (
                  <div className="mb-6 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start space-x-3">
                    <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600 mt-0.5" />
                    <div>
                      <strong className="block font-semibold">Automation Guard Triggered</strong>
                      <span>{submitError}</span>
                    </div>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-5">
                  {/* Automation Control Toggles */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex items-center justify-between gap-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          Auto-Dispatch on Valid Input
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Submits immediately once number &amp; consent are ready.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAutoSubmitOnValid(v => !v)}
                        className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold border transition-colors shrink-0 ${
                          autoSubmitOnValid
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-600 border-slate-300'
                        }`}
                      >
                        {autoSubmitOnValid ? 'ON' : 'OFF'}
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          Safaricom Auto-Replace Conflict
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Gets a new Safaricom number + info if number exists.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAutoReplaceOnDuplicate(v => !v)}
                        className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold border transition-colors shrink-0 ${
                          autoReplaceOnDuplicate
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-600 border-slate-300'
                        }`}
                      >
                        {autoReplaceOnDuplicate ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>

                  {/* 1. Large Phone Input */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="flex items-center space-x-2">
                        <label className="block text-xs font-semibold text-slate-800">
                          Customer Mobile Number (Kenya)
                        </label>
                        {validationInfo.carrier && validationInfo.carrier !== 'Other' && (
                          <span className="inline-flex items-center space-x-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                            <Radio className="w-3 h-3" />
                            <span>{validationInfo.carrier} Auto-Detected</span>
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleAutoProvisionNewSafaricom}
                        disabled={submitting}
                        className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-semibold transition-colors"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Get &amp; Register New Safaricom No.</span>
                      </button>
                    </div>

                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                        <Phone className="w-5 h-5" />
                      </div>
                      <input
                        type="text"
                        required
                        autoFocus
                        value={phoneNumber}
                        onChange={e => handlePhoneChange(e.target.value)}
                        placeholder="0712 345 678 or 0112 345 678"
                        className={`
                          w-full pl-12 pr-12 py-3.5 rounded-xl border text-lg sm:text-xl font-mono font-semibold tracking-wide
                          focus:outline-none transition-all
                          ${
                            validationInfo.isValid
                              ? 'bg-emerald-50/40 border-emerald-500 text-slate-900 ring-1 ring-emerald-500/20'
                              : phoneNumber.length > 3
                              ? 'bg-rose-50/40 border-rose-400 text-slate-900 ring-1 ring-rose-400/20'
                              : 'bg-slate-50/60 border-slate-300 text-slate-900 focus:bg-white focus:border-blue-600 focus:ring-1 focus:ring-blue-600'
                          }
                        `}
                      />

                      <div className="absolute inset-y-0 right-0 pr-4 flex items-center">
                        {precheckLoading || submitting ? (
                          <Loader2 className="w-5 h-5 text-blue-600 animate-spin" />
                        ) : validationInfo.isValid ? (
                          <CheckCircle className="w-5 h-5 text-emerald-600" />
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      {validationInfo.isValid ? (
                        <div className="text-emerald-700 flex items-center space-x-1.5 font-mono text-[11px]">
                          <span className="text-slate-500">E.164:</span>
                          <strong className="underline decoration-emerald-400">
                            {validationInfo.canonical}
                          </strong>
                        </div>
                      ) : validationInfo.error ? (
                        <div className="text-rose-600 flex items-center space-x-1 text-[11px] font-medium">
                          <AlertTriangle className="w-3 h-3" />
                          <span>{validationInfo.error}</span>
                        </div>
                      ) : (
                        <div className="text-slate-500 text-[11px]">
                          Accepts 07XX, 01XX, 2547XX, 2541XX variants — or click Get &amp; Register New Safaricom No.
                        </div>
                      )}

                      {precheckResult && (
                        <div className="text-[11px]">
                          {precheckResult.exists ? (
                            autoReplaceOnDuplicate ? (
                              <span className="text-blue-700 font-semibold flex items-center space-x-1 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                                <Sparkles className="w-3 h-3 text-blue-600" />
                                <span>
                                  Already registered ({precheckResult.existing_agent_reference || precheckResult.status}) &rarr; Will go another round with new number &amp; distinct customer
                                </span>
                              </span>
                            ) : (
                              <span className="text-amber-700 font-semibold flex items-center space-x-1 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                                <AlertTriangle className="w-3 h-3 text-amber-600" />
                                <span>{precheckResult.message}</span>
                              </span>
                            )
                          ) : consentConfirmed && autoSubmitOnValid ? (
                            <span className="text-emerald-700 font-semibold flex items-center space-x-1 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                              <CheckCircle className="w-3 h-3 text-emerald-600" />
                              <span>
                                Eligibility confirmed &rarr; Auto-registering immediately
                              </span>
                            </span>
                          ) : (
                            <span className="text-emerald-700 font-semibold flex items-center space-x-1 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                              <CheckCircle className="w-3 h-3 text-emerald-600" />
                              <span>
                                Eligible for registration{!consentConfirmed ? ' (tick consent below to auto-register)' : ''}
                              </span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 2. Carrier Auto-Routing & Name */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                        Gateway Routing Policy
                      </label>
                      <select
                        value={selectedProviderId}
                        onChange={e => setSelectedProviderId(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                      >
                        <option value="AUTO">
                          Auto-Route by Carrier Prefix (Recommended)
                        </option>
                        {providers.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.environment})
                          </option>
                        ))}
                      </select>
                      <div className="text-[11px] text-slate-500 mt-1">
                        {selectedProviderId === 'AUTO'
                          ? precheckResult?.resolved_provider
                            ? `Resolved: ${precheckResult.resolved_provider.name} (${precheckResult.resolved_provider.environment})`
                            : 'Selects optimal authorized gateway from phone prefix'
                          : `Manual override: ${manualProvider?.name || ''}`}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                        Customer Full Name <span className="text-slate-400 font-normal">(Optional)</span>
                      </label>
                      <input
                        type="text"
                        value={customerName}
                        onChange={e => setCustomerName(e.target.value)}
                        placeholder="e.g. Samuel Mutua"
                        className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        Optional under KDPA data minimization rules.
                      </p>
                    </div>
                  </div>

                  {/* 3. Mandatory Consent Checkbox */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <label className="flex items-start space-x-3 cursor-pointer">
                      <input
                        type="checkbox"
                        required
                        checked={consentConfirmed}
                        onChange={e => setConsentConfirmed(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 bg-white cursor-pointer"
                      />
                      <div className="text-xs">
                        <span className="font-semibold text-slate-900">
                          Mandatory Customer Consent Confirmation
                        </span>
                        <p className="text-slate-600 text-[11px] mt-0.5 leading-relaxed">
                          Customer has explicitly agreed to mobile registration under KDPA 2019. Automated consent audit timestamp is recorded on dispatch.
                        </p>
                      </div>
                    </label>
                  </div>

                  {/* Action Row */}
                  <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4">
                    <div className="text-[11px] text-slate-500 flex items-center space-x-1.5">
                      <Shield className="w-3.5 h-3.5 text-blue-600" />
                      <span>AES-256-GCM Encrypted &bull; Idempotent Pipeline</span>
                    </div>

                    <div className="flex items-center space-x-2 w-full sm:w-auto">
                      {directResult && (
                        <button
                          type="button"
                          onClick={handleResetNext}
                          className="px-4 py-2.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center space-x-1.5 shadow-xs"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Next Line</span>
                        </button>
                      )}

                      <button
                        type="submit"
                        disabled={!validationInfo.isValid || !consentConfirmed || submitting}
                        className="flex-1 sm:flex-initial px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-xs transition-all flex items-center justify-center space-x-2"
                      >
                        {submitting ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Automating Pipeline...</span>
                          </>
                        ) : (
                          <>
                            <Zap className="w-3.5 h-3.5" />
                            <span>Execute Direct Registration</span>
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </form>
              </div>

              {/* Inline Direct Automation Execution Trace */}
              {(submitting || directResult) && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Automated Pipeline Execution
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        {directResult?.routing_reason || 'Executing carrier verification and dispatch...'}
                      </p>
                    </div>
                    {directResult?.status && (
                      <StatusBadge
                        status={directResult.status as any}
                        isSimulated={Boolean(directResult.is_simulated)}
                      />
                    )}
                  </div>

                  {submitting && !directResult ? (
                    <div className="py-6 flex items-center justify-center space-x-3 text-xs text-slate-600">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                      <span>
                        Normalizing line, routing carrier gateway, encrypting PII Vault &amp; awaiting confirmation...
                      </span>
                    </div>
                  ) : directResult ? (
                    <>
                      {/* Replacement Notice when existing number triggered Safaricom auto-allocation */}
                      {directResult.replaced_existing && directResult.original_conflict && (
                        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs flex items-start space-x-2.5">
                          <Sparkles className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                          <div>
                            <div className="font-semibold text-blue-950">
                              Existing Number Auto-Replaced on Safaricom Network
                            </div>
                            <div className="text-blue-800 text-[11px] mt-0.5">
                              Submitted line <span className="font-mono font-semibold">{directResult.original_conflict.phone_masked}</span> already existed ({directResult.original_conflict.existing_status}). Automatically issued &amp; activated fresh Safaricom line <span className="font-mono font-semibold">{directResult.phone_formatted || directResult.canonical_phone}</span> with full subscriber profile below.
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Provisioned Safaricom Subscriber & SIM Information Card */}
                      {directResult.safaricom_profile && (
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center space-x-2">
                              <Radio className="w-4 h-4 text-emerald-600" />
                              <span className="text-xs font-semibold text-slate-900">
                                Safaricom Provisioned Line &amp; Subscriber Information
                              </span>
                            </div>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                              {directResult.safaricom_profile.sim_status} &bull; {directResult.safaricom_profile.is_simulated ? 'SIMULATED' : 'LIVE'}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                            <div className="p-2.5 rounded-lg bg-white border border-slate-200/80">
                              <div className="text-[10px] text-slate-500">Allocated MSISDN</div>
                              <div className="font-mono font-semibold text-slate-900 mt-0.5">
                                {directResult.safaricom_profile.formatted}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500">
                                {directResult.safaricom_profile.msisdn}
                              </div>
                            </div>

                            <div className="p-2.5 rounded-lg bg-white border border-slate-200/80">
                              <div className="text-[10px] text-slate-500">Subscriber Name</div>
                              <div className="font-semibold text-slate-900 mt-0.5 truncate">
                                {directResult.safaricom_profile.customer_name}
                              </div>
                              <div className="text-[10px] text-emerald-700 font-medium">
                                {directResult.safaricom_profile.kyc_tier}
                              </div>
                            </div>

                            <div className="p-2.5 rounded-lg bg-white border border-slate-200/80">
                              <div className="text-[10px] text-slate-500">SIM ICCID / IMSI</div>
                              <div className="font-mono text-[11px] font-semibold text-slate-900 mt-0.5 truncate">
                                {directResult.safaricom_profile.iccid}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500 truncate">
                                {directResult.safaricom_profile.imsi}
                              </div>
                            </div>

                            <div className="p-2.5 rounded-lg bg-white border border-slate-200/80">
                              <div className="text-[10px] text-slate-500">Tariff &amp; M-PESA</div>
                              <div className="font-medium text-slate-900 mt-0.5 truncate">
                                {directResult.safaricom_profile.tariff_plan}
                              </div>
                              <div className="text-[10px] text-slate-600 font-mono">
                                {directResult.safaricom_profile.hlr_node} &bull; M-PESA {directResult.safaricom_profile.mpesa_status === 'ELIGIBLE_ACTIVE' ? 'READY' : 'PENDING'}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Multi-Round Conflict Recovery Trace (when conflicts triggered extra rounds) */}
                      {directResult.rounds && directResult.rounds.length > 1 && (
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-900">
                              Multi-Round Eligibility &amp; Conflict Recovery ({directResult.rounds.length} Rounds)
                            </span>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                              DISTINCT NAME &amp; NUMBER PER ROUND
                            </span>
                          </div>
                          <div className="space-y-2">
                            {directResult.rounds.map(rd => (
                              <div
                                key={rd.round}
                                className="p-2.5 rounded-lg bg-white border border-slate-200 text-[11px] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                              >
                                <div className="flex items-start space-x-2">
                                  <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-semibold shrink-0">
                                    R{rd.round}
                                  </span>
                                  <div>
                                    <div className="font-medium text-slate-900">
                                      <span className="font-mono">{rd.attempted_phone_formatted}</span>
                                      {rd.attempted_customer_name ? (
                                        <span className="text-slate-600"> &bull; {rd.attempted_customer_name}</span>
                                      ) : null}
                                    </div>
                                    <div className="text-slate-500 mt-0.5">{rd.reason}</div>
                                  </div>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold shrink-0 border ${
                                    rd.outcome === 'ELIGIBLE_CONFIRMED'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}
                                >
                                  {rd.outcome === 'ELIGIBLE_CONFIRMED'
                                    ? 'ELIGIBLE & REGISTERED'
                                    : 'ALREADY REGISTERED -> NEXT ROUND'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="space-y-2">
                        {(directResult.steps || []).map((st, idx) => (
                          <div
                            key={idx}
                            className="flex items-start justify-between gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-xs"
                          >
                            <div className="flex items-start space-x-2.5">
                              {st.status === 'COMPLETED' ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                              ) : st.status === 'FAILED' ? (
                                <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                              ) : (
                                <Clock className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                              )}
                              <div>
                                <div className="font-semibold text-slate-900">{st.label}</div>
                                <div className="text-[11px] text-slate-600 mt-0.5">{st.detail}</div>
                              </div>
                            </div>
                            <span className="font-mono text-[10px] text-slate-500 shrink-0">
                              {st.durationMs}ms
                            </span>
                          </div>
                        ))}
                      </div>

                      {directResult.transaction_id && (
                        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 text-xs border-t border-slate-100">
                          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
                            <span>
                              Ref:{' '}
                              <strong className="font-mono text-slate-900">
                                {directResult.agent_reference}
                              </strong>
                            </span>
                            {directResult.provider_reference && (
                              <span>
                                Provider Ref:{' '}
                                <strong className="font-mono text-slate-900">
                                  {directResult.provider_reference}
                                </strong>
                              </span>
                            )}
                            <span>
                              Gateway:{' '}
                              <strong className="text-slate-900">{directResult.provider_name}</strong>
                            </span>
                          </div>

                          <div className="flex items-center space-x-2">
                            <button
                              type="button"
                              onClick={() => onSuccess(directResult.transaction_id!)}
                              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold"
                            >
                              Full Event Timeline
                            </button>
                            <button
                              type="button"
                              onClick={handleResetNext}
                              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold"
                            >
                              Register Next Customer
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              )}
            </>
          ) : mode === 'AUTOPILOT' ? (
            /* CONTINUOUS & BOUNDED ALTERNATING AUTO-PILOT REGISTRATION */
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-xs space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Continuous Alternating Auto-Pilot
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Automatically alternates new mobile numbers, carrier bands, and distinct customer identities cycle after cycle until stopped.
                    </p>
                  </div>
                </div>

                {autoPilotError && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center space-x-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{autoPilotError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                      Execution Mode
                    </label>
                    <select
                      value={autoPilotCount}
                      disabled={autoPilotRunning}
                      onChange={e => setAutoPilotCount(Number(e.target.value))}
                      className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                    >
                      <option value={0}>Continuous (Until Stopped)</option>
                      <option value={4}>4 Customers</option>
                      <option value={8}>8 Customers</option>
                      <option value={12}>12 Customers</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                      Alternation Pattern
                    </label>
                    <select
                      value={autoPilotPattern}
                      disabled={autoPilotRunning || selectedProviderId !== 'AUTO'}
                      onChange={e => setAutoPilotPattern(e.target.value as any)}
                      className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                    >
                      <option value="ALTERNATE_ALL">Safaricom ↔ Airtel + Distinct Customers</option>
                      <option value="SAFARICOM_ONLY">Safaricom Bands + Distinct Customers</option>
                      <option value="AIRTEL_ONLY">Airtel Bands + Distinct Customers</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                      Cycle Pacing
                    </label>
                    <select
                      value={autoPilotPaceMs}
                      disabled={autoPilotRunning}
                      onChange={e => setAutoPilotPaceMs(Number(e.target.value))}
                      className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                    >
                      <option value={600}>Fast (0.6s interval)</option>
                      <option value={1500}>Standard (1.5s interval)</option>
                      <option value={3000}>Steady (3.0s interval)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                      Gateway Policy
                    </label>
                    <select
                      value={selectedProviderId}
                      disabled={autoPilotRunning}
                      onChange={e => setSelectedProviderId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                    >
                      <option value="AUTO">Auto-Route by Carrier Prefix</option>
                      {providers.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.environment})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <label className="flex items-start space-x-3 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={autoPilotConsent}
                      disabled={autoPilotRunning}
                      onChange={e => setAutoPilotConsent(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                    />
                    <div>
                      <span className="font-semibold text-slate-900">
                        Confirm KDPA 2019 Customer Consent for Automated Queue
                      </span>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        Each subscriber registered during this automated session has provided verified consent prior to eligibility check and dispatch.
                      </p>
                    </div>
                  </label>

                  <label className="flex items-start space-x-3 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={autoPilotTestConflictFirst}
                      disabled={autoPilotRunning}
                      onChange={e => setAutoPilotTestConflictFirst(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-600 cursor-pointer"
                    />
                    <div>
                      <span className="font-medium text-slate-800">
                        Test Automatic Conflict Recovery (Cycle #1 &amp; every 6th cycle)
                      </span>
                      <p className="text-[11px] text-slate-500">
                        Simulates an already-registered number so the pipeline automatically advances another round with a fresh Safaricom line and distinct customer name without stopping.
                      </p>
                    </div>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="text-[11px] text-slate-500 flex items-center space-x-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>
                      {autoPilotLoopStatus || 'Alternates new numbers & distinct customers automatically until stopped'}
                    </span>
                  </div>

                  {autoPilotRunning ? (
                    <button
                      type="button"
                      disabled={autoPilotStopping}
                      onClick={handleStopAutoPilot}
                      className="px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center space-x-2 whitespace-nowrap shrink-0"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>{autoPilotStopping ? 'Stopping...' : 'Stop Automation'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!autoPilotConsent}
                      onClick={handleStartAutoPilot}
                      className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold shadow-xs flex items-center space-x-2 whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>
                        {autoPilotCount === 0
                          ? 'Start Continuous Automation'
                          : `Start Auto-Pilot (${autoPilotCount})`}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {autoPilotEntries.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div>
                      <div className="flex items-center space-x-2">
                        <h3 className="text-sm font-semibold text-slate-900">
                          Live Alternating Stream
                        </h3>
                        {autoPilotRunning && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        Cycles: <strong className="text-slate-800">{autoPilotStats.totalCycles}</strong>
                        {autoPilotCount > 0 ? `/${autoPilotCount}` : ''}
                        {' · '}Confirmed: <strong className="text-emerald-700">{autoPilotStats.succeeded}</strong>
                        {' · '}Safaricom: <strong className="text-slate-800">{autoPilotStats.safaricomCount}</strong>
                        {' · '}Airtel: <strong className="text-slate-800">{autoPilotStats.airtelCount}</strong>
                        {' · '}Extra Rounds: <strong className="text-slate-800">{autoPilotStats.extraRounds}</strong>
                      </p>
                    </div>

                    <div className="flex items-center space-x-2">
                      <button
                        type="button"
                        onClick={handleExportAutoPilotCsv}
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-semibold flex items-center space-x-1.5 whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3.5 h-3.5 text-slate-500" />
                        <span>Export CSV</span>
                      </button>
                      {!autoPilotRunning && (
                        <button
                          type="button"
                          onClick={() => {
                            setAutoPilotEntries([]);
                            setAutoPilotLoopStatus(null);
                            setAutoPilotStats({
                              totalCycles: 0,
                              succeeded: 0,
                              extraRounds: 0,
                              safaricomCount: 0,
                              airtelCount: 0,
                            });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 text-[11px] font-semibold flex items-center space-x-1 whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                    {autoPilotEntries.map(entry => (
                      <div
                        key={entry.slot}
                        onClick={() => entry.transaction_id && onSelectRecent(entry.transaction_id)}
                        className={`p-3.5 rounded-xl border text-xs transition-all ${
                          entry.transaction_id ? 'cursor-pointer hover:bg-slate-50' : ''
                        } ${
                          entry.phase === 'DONE'
                            ? 'bg-white border-slate-200'
                            : entry.phase === 'FAILED'
                            ? 'bg-rose-50/40 border-rose-200'
                            : 'bg-blue-50/40 border-blue-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-500">
                              #{entry.slot}
                            </span>
                            {entry.phase === 'CHECKING_ELIGIBILITY' || entry.phase === 'REGISTERING' ? (
                              <span className="inline-flex items-center space-x-1 text-blue-700 font-semibold">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>
                                  {entry.phase === 'CHECKING_ELIGIBILITY' ? 'Checking Eligibility' : 'Auto-Registering'}
                                </span>
                              </span>
                            ) : (
                              <StatusBadge
                                status={(entry.status || 'FAILED') as any}
                                isSimulated={Boolean(entry.is_simulated)}
                                size="sm"
                              />
                            )}
                            {entry.customer_name && (
                              <span className="font-semibold text-slate-900">{entry.customer_name}</span>
                            )}
                            {entry.final_phone_formatted && (
                              <span className="font-mono tabular-nums text-slate-700">
                                {entry.final_phone_formatted}
                              </span>
                            )}
                            {(entry.carrier || entry.target_carrier) && (
                              <span className="text-[11px] text-slate-500">
                                {entry.carrier || entry.target_carrier}
                              </span>
                            )}
                            {(entry.rounds?.length || 1) > 1 && (
                              <span className="text-[11px] font-mono text-amber-700 font-semibold">
                                {entry.rounds?.length} rounds · new number &amp; name
                              </span>
                            )}
                          </div>
                          <div className="flex items-center space-x-3 text-[11px] font-mono text-slate-500">
                            {entry.agent_reference && <span>{entry.agent_reference}</span>}
                            {entry.timestamp && <span className="tabular-nums">{entry.timestamp}</span>}
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-600 mt-1.5">{entry.detail}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* CSV UPLOAD & BATCH AUTOMATION PIPELINE */
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-xs space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center space-x-2">
                      <h2 className="text-base font-semibold text-slate-900">
                        CSV Upload &amp; Batch Registration Queue
                      </h2>
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-mono font-semibold">
                        UP TO 100 ROWS
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Upload a CSV file (or paste lines below) to validate numbers, detect duplicates, and register multiple customers automatically in one batch.
                    </p>
                  </div>
                  <div className="flex items-center space-x-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleDownloadSampleCsv}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-semibold flex items-center space-x-1.5 shadow-xs"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-500" />
                      <span>Template CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={loadSampleBatch}
                      className="px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold"
                    >
                      Load Sample CSV
                    </button>
                  </div>
                </div>

                {(batchError || csvParseError) && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center space-x-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{csvParseError || batchError}</span>
                  </div>
                )}

                <form onSubmit={handleBatchSubmit} className="space-y-5">
                  {/* CSV File Dropzone */}
                  <div>
                    <input
                      ref={csvFileInputRef}
                      type="file"
                      accept=".csv,.tsv,.txt,text/csv"
                      className="hidden"
                      onChange={e => {
                        const file = e.target.files?.[0];
                        if (file) handleCsvFileLoad(file);
                      }}
                    />

                    {!csvFileName ? (
                      <div
                        onDragOver={e => {
                          e.preventDefault();
                          setCsvDragging(true);
                        }}
                        onDragLeave={() => setCsvDragging(false)}
                        onDrop={e => {
                          e.preventDefault();
                          setCsvDragging(false);
                          const file = e.dataTransfer.files?.[0];
                          if (file) handleCsvFileLoad(file);
                        }}
                        onClick={() => csvFileInputRef.current?.click()}
                        className={`p-6 rounded-xl border-2 border-dashed cursor-pointer transition-all flex flex-col sm:flex-row items-center justify-between gap-4 ${
                          csvDragging
                            ? 'border-blue-500 bg-blue-50/70'
                            : 'border-slate-300 bg-slate-50/60 hover:bg-slate-50 hover:border-blue-400'
                        }`}
                      >
                        <div className="flex items-center space-x-3.5">
                          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
                            <Upload className="w-5 h-5" />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-slate-900">
                              Drop a CSV file here, or click to browse
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Supports headers like <span className="font-mono">phone_number, customer_name, reference</span> &bull; Auto-detects delimiter &amp; columns
                            </div>
                          </div>
                        </div>
                        <span className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-800 text-xs font-semibold shadow-xs shrink-0">
                          Choose CSV File
                        </span>
                      </div>
                    ) : (
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center space-x-3">
                            <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                              <FileSpreadsheet className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="text-xs font-semibold text-slate-900 font-mono">
                                {csvFileName}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {activeBatchItems.length} customer rows &bull; {(csvFileSize / 1024).toFixed(1)} KB
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center space-x-2">
                            <button
                              type="button"
                              onClick={() => csvFileInputRef.current?.click()}
                              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold"
                            >
                              Replace File
                            </button>
                            <button
                              type="button"
                              onClick={handleClearCsv}
                              className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-600 hover:text-rose-700 text-[11px] font-semibold flex items-center space-x-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Clear</span>
                            </button>
                          </div>
                        </div>

                        {/* CSV Column Mapping Bar */}
                        {csvMatrix.length > 0 && (
                          <div className="pt-3 border-t border-slate-200/80 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
                            <label className="flex items-center space-x-2 text-slate-700 font-medium cursor-pointer self-end pb-1.5">
                              <input
                                type="checkbox"
                                checked={csvMapping.hasHeader}
                                onChange={e =>
                                  setCsvMapping(prev => ({ ...prev, hasHeader: e.target.checked }))
                                }
                                className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600"
                              />
                              <span>First row is header</span>
                            </label>

                            <div>
                              <span className="block text-[10px] font-semibold text-slate-500 uppercase mb-1">
                                Phone Column
                              </span>
                              <select
                                value={csvMapping.phoneCol}
                                onChange={e =>
                                  setCsvMapping(prev => ({ ...prev, phoneCol: Number(e.target.value) }))
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900"
                              >
                                {csvMatrix[0].map((col, idx) => (
                                  <option key={idx} value={idx}>
                                    Col {idx + 1}{csvMapping.hasHeader ? `: ${col || '(empty)'}` : ''}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <span className="block text-[10px] font-semibold text-slate-500 uppercase mb-1">
                                Name Column
                              </span>
                              <select
                                value={csvMapping.nameCol === null ? '' : String(csvMapping.nameCol)}
                                onChange={e =>
                                  setCsvMapping(prev => ({
                                    ...prev,
                                    nameCol: e.target.value === '' ? null : Number(e.target.value),
                                  }))
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900"
                              >
                                <option value="">None (Auto-assign distinct names)</option>
                                {csvMatrix[0].map((col, idx) => (
                                  <option key={idx} value={idx}>
                                    Col {idx + 1}{csvMapping.hasHeader ? `: ${col || '(empty)'}` : ''}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <span className="block text-[10px] font-semibold text-slate-500 uppercase mb-1">
                                Reference Column
                              </span>
                              <select
                                value={csvMapping.refCol === null ? '' : String(csvMapping.refCol)}
                                onChange={e =>
                                  setCsvMapping(prev => ({
                                    ...prev,
                                    refCol: e.target.value === '' ? null : Number(e.target.value),
                                  }))
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900"
                              >
                                <option value="">None</option>
                                {csvMatrix[0].map((col, idx) => (
                                  <option key={idx} value={idx}>
                                    Col {idx + 1}{csvMapping.hasHeader ? `: ${col || '(empty)'}` : ''}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Manual Paste Fallback when no CSV file is mounted */}
                  {!csvFileName && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5 text-xs">
                        <label className="font-semibold text-slate-800">
                          Or Paste Customer Lines Directly
                        </label>
                        <div className="flex items-center space-x-3 text-[11px] font-mono">
                          <span className="text-emerald-700">{validBatchCount} valid</span>
                          {invalidBatchCount > 0 && (
                            <span className="text-rose-600">{invalidBatchCount} invalid</span>
                          )}
                        </div>
                      </div>
                      <textarea
                        rows={5}
                        value={batchText}
                        onChange={e => setBatchText(e.target.value)}
                        placeholder={'0712345681, Grace Achieng\n0733556612, Peter Kamau\n254722889903'}
                        className="w-full p-3.5 rounded-xl bg-slate-50/70 border border-slate-300 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                      />
                    </div>
                  )}

                  {/* Live Validation & Duplicate Conflict Pre-Check Preview Table */}
                  {activeBatchItems.length > 0 && (
                    <div className="rounded-xl border border-slate-200 overflow-hidden">
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center space-x-2 text-xs font-semibold text-slate-800">
                          <span>Pre-Flight Validation &amp; Conflict Check</span>
                          {batchPrecheckLoading && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                          )}
                        </div>

                        {batchPrecheckResult && (
                          <div className="flex flex-wrap gap-2 text-[10px] font-mono font-semibold">
                            <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              READY: {batchPrecheckResult.summary.ready}
                            </span>
                            {batchPrecheckResult.summary.conflicts > 0 && (
                              <span
                                className={`px-2 py-0.5 rounded border ${
                                  batchAutoReplace
                                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                                }`}
                              >
                                {batchAutoReplace
                                  ? `CONFLICTS (AUTO-REPLACE): ${batchPrecheckResult.summary.conflicts}`
                                  : `DUPLICATES (SKIP): ${batchPrecheckResult.summary.conflicts}`}
                              </span>
                            )}
                            {batchPrecheckResult.summary.invalid > 0 && (
                              <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                                INVALID: {batchPrecheckResult.summary.invalid}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="max-h-60 overflow-y-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="sticky top-0 bg-white border-b border-slate-200 text-[10px] font-semibold text-slate-500 uppercase">
                            <tr>
                              <th className="py-2 px-3">Row</th>
                              <th className="py-2 px-3">Phone</th>
                              <th className="py-2 px-3">Customer Name</th>
                              <th className="py-2 px-3">Gateway</th>
                              <th className="py-2 px-3">Validation / Conflict</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(batchPrecheckResult?.rows ||
                              activeBatchItems.map((it, idx) => {
                                const parsed = parseClientKenyanPhone(it.phone_number);
                                return {
                                  line: idx + 1,
                                  rowNumber: it.rowNumber,
                                  input_phone: it.phone_number,
                                  formatted_phone: parsed.isValid ? parsed.formatted : undefined,
                                  customer_name: it.customer_name || null,
                                  is_valid: parsed.isValid,
                                  status: parsed.isValid ? ('READY' as const) : ('INVALID' as const),
                                  carrier: parsed.isValid ? parsed.carrier : null,
                                  provider_name: null,
                                  conflict_reason: parsed.isValid ? null : parsed.error || 'Invalid format',
                                };
                              })
                            ).map(row => (
                              <tr key={row.line} className="hover:bg-slate-50/70">
                                <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                                  {row.rowNumber}
                                </td>
                                <td className="py-2 px-3">
                                  <div className="font-mono font-medium text-slate-900">
                                    {row.formatted_phone || row.input_phone || '—'}
                                  </div>
                                  {row.carrier && (
                                    <div className="text-[10px] text-slate-500">{row.carrier}</div>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-slate-800">
                                  {row.customer_name || (
                                    <span className="text-slate-400 italic">Auto-assigned distinct name</span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-[11px] text-slate-600">
                                  {row.provider_name || 'Auto'}
                                </td>
                                <td className="py-2 px-3">
                                  {row.status === 'READY' ? (
                                    <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-mono font-semibold">
                                      <CheckCircle2 className="w-3 h-3" />
                                      <span>ELIGIBLE</span>
                                    </span>
                                  ) : row.status === 'INVALID' ? (
                                    <div className="space-y-0.5">
                                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-mono font-semibold">
                                        <XCircle className="w-3 h-3" />
                                        <span>INVALID</span>
                                      </span>
                                      <div className="text-[10px] text-rose-600">{row.conflict_reason}</div>
                                    </div>
                                  ) : (
                                    <div className="space-y-0.5">
                                      <span
                                        className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${
                                          batchAutoReplace
                                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                                            : 'bg-amber-50 text-amber-800 border-amber-200'
                                        }`}
                                      >
                                        <Sparkles className="w-3 h-3" />
                                        <span>
                                          {batchAutoReplace
                                            ? `${row.status} -> AUTO-REPLACE`
                                            : `${row.status} -> WILL SKIP`}
                                        </span>
                                      </span>
                                      {row.conflict_reason && (
                                        <div className="text-[10px] text-slate-600">{row.conflict_reason}</div>
                                      )}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                        Gateway Routing Policy
                      </label>
                      <select
                        value={selectedProviderId}
                        onChange={e => setSelectedProviderId(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                      >
                        <option value="AUTO">Auto-Route Each Line by Carrier</option>
                        {providers.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.environment})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-col justify-center space-y-2">
                      <label className="flex items-start space-x-2.5 cursor-pointer text-xs">
                        <input
                          type="checkbox"
                          checked={batchConsent}
                          onChange={e => setBatchConsent(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600"
                        />
                        <span className="text-slate-700 text-[11px] leading-snug">
                          Confirm lawful KDPA 2019 customer consent for all rows in this CSV batch.
                        </span>
                      </label>
                      <label className="flex items-start space-x-2.5 cursor-pointer text-xs">
                        <input
                          type="checkbox"
                          checked={batchAutoReplace}
                          onChange={e => setBatchAutoReplace(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-600"
                        />
                        <span className="text-slate-700 text-[11px] leading-snug">
                          Auto-allocate new Safaricom number &amp; distinct name on duplicate conflicts.
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={!batchConsent || activeBatchItems.length === 0 || activeBatchItems.length > 100 || batchRunning}
                      className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold shadow-xs flex items-center space-x-2"
                    >
                      {batchRunning ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Automating {activeBatchItems.length} CSV Rows...</span>
                        </>
                      ) : (
                        <>
                          <Layers className="w-4 h-4" />
                          <span>
                            {csvFileName
                              ? `Register CSV Batch (${activeBatchItems.length})`
                              : `Run Batch Auto-Pipeline (${activeBatchItems.length})`}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </div>

              {batchResult && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Batch Summary &bull; <span className="font-mono">{batchResult.batch_id}</span>
                        {batchResult.source_filename ? (
                          <span className="ml-2 text-xs font-normal text-slate-500 font-mono">
                            ({batchResult.source_filename})
                          </span>
                        ) : null}
                      </h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Confirmed: {batchResult.summary.succeeded}
                      </span>
                      {(batchResult.summary.replaced || 0) > 0 && (
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                          Auto-Replaced: {batchResult.summary.replaced}
                        </span>
                      )}
                      {batchResult.summary.processing > 0 && (
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                          Async: {batchResult.summary.processing}
                        </span>
                      )}
                      {batchResult.summary.duplicates > 0 && (
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                          Duplicates Skipped: {batchResult.summary.duplicates}
                        </span>
                      )}
                      {(batchResult.summary.rejected + batchResult.summary.failed + batchResult.summary.invalid) > 0 && (
                        <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                          Rejected/Invalid: {batchResult.summary.rejected + batchResult.summary.failed + batchResult.summary.invalid}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={handleExportBatchResultsCsv}
                        className="ml-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-sans font-semibold flex items-center space-x-1"
                      >
                        <Download className="w-3 h-3" />
                        <span>Export Results CSV</span>
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase bg-slate-50/70">
                          <th className="py-2 px-3">#</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3">Customer / Line</th>
                          <th className="py-2 px-3">Gateway</th>
                          <th className="py-2 px-3">Outcome Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {batchResult.results.map(r => (
                          <tr
                            key={r.line}
                            onClick={() => r.transaction_id && onSelectRecent(r.transaction_id)}
                            className={r.transaction_id ? 'hover:bg-slate-50 cursor-pointer' : ''}
                          >
                            <td className="py-2.5 px-3 font-mono text-slate-500">{r.line}</td>
                            <td className="py-2.5 px-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {['PENDING', 'PROCESSING', 'SUCCESS', 'REJECTED', 'FAILED', 'UNKNOWN'].includes(r.status) ? (
                                  <StatusBadge status={r.status as any} isSimulated={Boolean(r.is_simulated)} size="sm" />
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-mono font-semibold">
                                    {r.status}
                                  </span>
                                )}
                                {r.replaced_existing && (
                                  <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-mono font-semibold">
                                    R{r.rounds_count || 2} REPLACED
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-mono font-medium text-slate-900">
                                {r.phone_formatted || r.phone_masked || r.input_phone}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {r.customer_name || 'Individual'} {r.carrier ? `• ${r.carrier}` : ''}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-slate-700">
                              {r.provider_name || '—'}
                              {r.agent_reference && (
                                <div className="text-[10px] font-mono text-slate-500">{r.agent_reference}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-[11px] text-slate-600">{r.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Side Card: Agent's Recent Registrations */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs flex flex-col justify-between h-fit">
          <div>
            <div className="flex items-center space-x-2 text-slate-900 font-semibold text-base mb-1">
              <History className="w-4 h-4 text-blue-600" />
              <h2>Recent Registrations</h2>
            </div>
            <p className="text-xs text-slate-500 mb-4">Latest line registrations from your terminal</p>

            {recentRegistrations.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No previous registrations today.
              </div>
            ) : (
              <div className="space-y-2.5">
                {recentRegistrations.map(r => (
                  <div
                    key={r.id}
                    onClick={() => onSelectRecent(r.id)}
                    className="p-3 rounded-lg bg-slate-50/80 border border-slate-200/80 hover:bg-slate-100 hover:border-slate-300 cursor-pointer transition-all"
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono text-xs text-slate-900 font-medium">
                        {r.phone_masked}
                      </span>
                      <StatusBadge status={r.status} isSimulated={r.is_simulated} size="sm" />
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                      <span>{r.customer_name || 'Individual'}</span>
                      <span className="font-mono">{r.agent_reference}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100">
            <div className="text-[11px] text-slate-600 flex items-center space-x-1.5">
              <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span>
                Tip: Phone ending in <strong>0–5</strong> gives SUCCESS, <strong>6</strong> duplicate REJECTED, <strong>7</strong> FAILED, <strong>8</strong> timeout, <strong>9</strong> webhook.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

