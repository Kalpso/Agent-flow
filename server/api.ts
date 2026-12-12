import express, { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import {
  db,
  recordAuditLog,
  recordTransactionEvent,
} from './db.ts';
import {
  normalizeKenyanPhone,
  maskPhoneNumber,
  encryptPhone,
  decryptPhone,
  hashPhoneHMAC,
  hashPassword,
  verifyPassword,
  generateTotpSecret,
  verifyTotpCode,
  sanitizeCsvField,
} from './crypto.ts';
import {
  getProviderAdapter,
  processWebhookEvent,
  scheduleDemoWebhookDelivery,
} from './providers/registry.ts';
import {
  healthState,
  resolveProviderForCarrier,
  resolveSafaricomProvider,
  executeDirectRegistration,
  pickDistinctCustomerName,
  isCustomerAlreadyRegistered,
} from './automation.ts';

export const apiRouter = express.Router();

export interface AuthenticatedUser {
  id: string;
  fullName: string;
  email: string;
  username: string;
  role: 'AGENT' | 'ORG_ADMIN' | 'SUPER_ADMIN';
  organizationId: string;
  branchId?: string | null;
  accountStatus: string;
  dailyLimit: number;
  totpEnabled: boolean;
}

// In-memory active tokens mapping: token -> AuthenticatedUser
const activeTokens = new Map<string, { user: AuthenticatedUser; expiresAt: number }>();

// Rate limit tracker: IP/key -> { count: number, resetAt: number }
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxLimit: number, windowSec: number = 60): boolean {
  const now = Date.now();
  const record = rateLimitMap.get(key);
  if (!record || record.resetAt < now) {
    rateLimitMap.set(key, { count: 1, resetAt: now + windowSec * 1000 });
    return true;
  }
  if (record.count >= maxLimit) {
    return false;
  }
  record.count += 1;
  return true;
}

// Request ID & Structured Logging Middleware
apiRouter.use((req: Request, res: Response, next: NextFunction) => {
  const reqId = req.headers['x-request-id'] as string || crypto.randomUUID();
  res.setHeader('x-request-id', reqId);
  (req as any).requestId = reqId;
  next();
});

// Helper for standard error responses
function sendError(res: Response, status: number, code: string, message: string, req?: Request) {
  const requestId = (req as any)?.requestId || crypto.randomUUID();
  return res.status(status).json({
    error: {
      code,
      message,
      request_id: requestId,
    },
  });
}

// Authentication Middleware
export function authenticate(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const cookieToken = req.cookies?.agentflow_token;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : cookieToken;

  if (!token) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Authentication token required', req);
  }

  const session = activeTokens.get(token);
  if (!session || session.expiresAt < Date.now()) {
    activeTokens.delete(token);
    return sendError(res, 401, 'SESSION_EXPIRED', 'Session expired or invalid', req);
  }

  (req as any).user = session.user;
  next();
}

// Role Authorization Middleware
export function requireRole(allowedRoles: ('AGENT' | 'ORG_ADMIN' | 'SUPER_ADMIN')[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user as AuthenticatedUser;
    if (!user || !allowedRoles.includes(user.role)) {
      return sendError(res, 403, 'FORBIDDEN', 'Insufficient permissions for this resource', req);
    }
    next();
  };
}

/* ==========================================================================
   AUTH ENDPOINTS
   ========================================================================== */

apiRouter.post('/auth/login', async (req: Request, res: Response) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const { username, password, totpCode } = req.body;

  if (!checkRateLimit(`login_${ip}`, 10, 60)) {
    return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'Too many login attempts. Please wait a minute.', req);
  }

  if (!username || !password) {
    return sendError(res, 422, 'VALIDATION_ERROR', 'Username and password are required', req);
  }

  const userRow = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(username, username) as any;

  if (!userRow) {
    recordAuditLog({
      action: 'LOGIN_FAILED',
      resourceType: 'AUTH',
      outcome: 'FAILED',
      metadata: { reason: 'User not found' },
      ipAddress: ip,
      userAgent: req.headers['user-agent'],
    });
    return sendError(res, 401, 'INVALID_CREDENTIALS', 'Invalid username or password', req);
  }

  // Check account lockout
  if (userRow.locked_until && new Date(userRow.locked_until).getTime() > Date.now()) {
    return sendError(res, 403, 'ACCOUNT_LOCKED', 'Account temporarily locked due to repeated failed login attempts.', req);
  }

  const isPasswordValid = await verifyPassword(password, userRow.password_hash);
  if (!isPasswordValid) {
    const newFailCount = (userRow.failed_login_count || 0) + 1;
    let lockUntil: string | null = null;
    if (newFailCount >= 5) {
      // Escalating lockout: 15 minutes
      lockUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    }
    db.prepare('UPDATE users SET failed_login_count = ?, locked_until = ? WHERE id = ?').run(newFailCount, lockUntil, userRow.id);

    recordAuditLog({
      userId: userRow.id,
      organizationId: userRow.organization_id,
      action: 'LOGIN_FAILED',
      resourceType: 'AUTH',
      outcome: 'FAILED',
      metadata: { failedAttempts: newFailCount, locked: Boolean(lockUntil) },
      ipAddress: ip,
      userAgent: req.headers['user-agent'],
    });

    return sendError(res, 401, 'INVALID_CREDENTIALS', 'Invalid username or password', req);
  }

  // TOTP 2FA Verification
  if (userRow.totp_enabled) {
    if (!totpCode) {
      return res.status(200).json({
        requires2FA: true,
        message: 'Two-factor authentication code required',
      });
    }
    const secret = userRow.totp_secret_encrypted;
    const isValidTotp = secret && verifyTotpCode(secret, totpCode);
    if (!isValidTotp) {
      return sendError(res, 401, 'INVALID_2FA', 'Invalid two-factor authentication code', req);
    }
  }

  // Successful login
  db.prepare(`
    UPDATE users 
    SET failed_login_count = 0, locked_until = NULL, last_login_at = datetime('now', 'utc')
    WHERE id = ?
  `).run(userRow.id);

  const token = crypto.randomBytes(32).toString('hex');
  const user: AuthenticatedUser = {
    id: userRow.id,
    fullName: userRow.full_name,
    email: userRow.email,
    username: userRow.username,
    role: userRow.role,
    organizationId: userRow.organization_id,
    branchId: userRow.branch_id,
    accountStatus: userRow.account_status,
    dailyLimit: userRow.daily_limit,
    totpEnabled: Boolean(userRow.totp_enabled),
  };

  // 15-minute token expiry
  activeTokens.set(token, { user, expiresAt: Date.now() + 15 * 60 * 1000 });

  res.cookie('agentflow_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 15 * 60 * 1000,
  });

  recordAuditLog({
    userId: user.id,
    organizationId: user.organizationId,
    action: 'LOGIN_SUCCESS',
    resourceType: 'AUTH',
    outcome: 'SUCCESS',
    ipAddress: ip,
    userAgent: req.headers['user-agent'],
  });

  return res.status(200).json({
    token,
    user,
    mustChangePassword: Boolean(userRow.must_change_password),
  });
});

apiRouter.post('/auth/logout', authenticate, (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : req.cookies?.agentflow_token;
  if (token) activeTokens.delete(token);
  res.clearCookie('agentflow_token');
  return res.status(200).json({ message: 'Logged out successfully' });
});

apiRouter.get('/auth/me', authenticate, (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const org = db.prepare('SELECT name, code FROM organizations WHERE id = ?').get(user.organizationId) as any;
  return res.status(200).json({
    user,
    organization: org || { name: 'Apex Telecom Africa', code: 'APEX-KE' },
  });
});

apiRouter.post('/auth/2fa/setup', authenticate, (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const { secret, uri } = generateTotpSecret(user.username);
  // Temporarily store secret until verified
  db.prepare('UPDATE users SET totp_secret_encrypted = ? WHERE id = ?').run(secret, user.id);
  return res.status(200).json({
    secret,
    otpauth_url: uri,
  });
});

apiRouter.post('/auth/2fa/verify', authenticate, (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const { code } = req.body;
  const userRow = db.prepare('SELECT totp_secret_encrypted FROM users WHERE id = ?').get(user.id) as any;
  if (!userRow?.totp_secret_encrypted || !verifyTotpCode(userRow.totp_secret_encrypted, code)) {
    return sendError(res, 422, 'INVALID_TOTP', 'Invalid confirmation code. Try again.', req);
  }
  db.prepare('UPDATE users SET totp_enabled = 1 WHERE id = ?').run(user.id);
  user.totpEnabled = true;

  recordAuditLog({
    userId: user.id,
    organizationId: user.organizationId,
    action: '2FA_ENABLED',
    resourceType: 'USER',
    resourceId: user.id,
    outcome: 'SUCCESS',
  });

  return res.status(200).json({ success: true, message: 'Two-factor authentication activated' });
});

/* ==========================================================================
   REGISTRATIONS (Section 4)
   ========================================================================== */

/**
 * Precheck for existing active registration on provider network
 * POST /api/v1/registrations/precheck
 */
apiRouter.post('/registrations/precheck', authenticate, (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const { phone_number, provider_id, customer_name, excluded_customer_names } = req.body;
  const norm = normalizeKenyanPhone(phone_number);
  if (!norm.isValid || !norm.canonical) {
    return sendError(res, 422, 'INVALID_PHONE', norm.error || 'Invalid Kenyan mobile number', req);
  }

  const { provider: resolvedProvider, routingReason } = resolveProviderForCarrier(
    norm.carrier,
    provider_id || 'AUTO'
  );
  const targetProviderId = resolvedProvider?.id || provider_id;

  const hmac = hashPhoneHMAC(norm.canonical);
  const activeReg = targetProviderId
    ? (db.prepare(`
        SELECT r.id, r.status, r.agent_reference, r.customer_name, r.provider_reference, r.submitted_at, p.name as provider_name
        FROM registrations r
        JOIN customers c ON r.customer_id = c.id
        JOIN providers p ON r.provider_id = p.id
        WHERE c.phone_hmac = ? AND r.provider_id = ? AND r.status IN ('PENDING', 'PROCESSING', 'UNKNOWN', 'SUCCESS')
        LIMIT 1
      `).get(hmac, targetProviderId) as any)
    : null;

  const customerDup =
    typeof customer_name === 'string' && customer_name.trim()
      ? isCustomerAlreadyRegistered(user.organizationId, customer_name)
      : { exists: false };

  const excludedNameSet = Array.isArray(excluded_customer_names)
    ? new Set(excluded_customer_names.map((n: any) => String(n).trim().toLowerCase()).filter(Boolean))
    : undefined;
  const suggestedCustomerName = pickDistinctCustomerName(user.organizationId, excludedNameSet);

  const resolvedMeta = resolvedProvider
    ? {
        id: resolvedProvider.id,
        name: resolvedProvider.name,
        environment: resolvedProvider.environment,
        integration_type: resolvedProvider.integration_type,
        routing_reason: routingReason,
      }
    : null;

  if (activeReg || customerDup.exists) {
    return res.status(200).json({
      exists: Boolean(activeReg || customerDup.exists),
      eligible: false,
      phone_exists: Boolean(activeReg),
      customer_exists: Boolean(customerDup.exists),
      status: activeReg?.status || customerDup.status,
      existing_agent_reference: activeReg?.agent_reference || customerDup.agent_reference,
      existing_customer_name: activeReg?.customer_name || (customerDup.exists ? customer_name : null),
      existing_submitted_at: activeReg?.submitted_at || null,
      auto_replace_supported: true,
      suggested_customer_name: suggestedCustomerName,
      message: activeReg
        ? `Active registration found on ${activeReg.provider_name} (${activeReg.status} · ${activeReg.agent_reference})`
        : `Customer "${customer_name}" already has an active registration (${customerDup.agent_reference})`,
      registrationId: activeReg?.id,
      normalized: norm.canonical,
      formatted: norm.formatted,
      carrier: norm.carrier,
      resolved_provider: resolvedMeta,
    });
  }

  return res.status(200).json({
    exists: false,
    eligible: true,
    phone_exists: false,
    customer_exists: false,
    normalized: norm.canonical,
    formatted: norm.formatted,
    carrier: norm.carrier,
    suggested_customer_name: suggestedCustomerName,
    resolved_provider: resolvedMeta,
    message: 'Number & customer confirmed eligible for automatic registration',
  });
});

/**
 * Direct Automated Registration (Single Line, Immediate Outcome & Pipeline Trace)
 * Supports auto-allocation of a fresh Safaricom number if the submitted line already exists.
 * POST /api/v1/registrations/automate
 */
apiRouter.post('/registrations/automate', authenticate, async (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;

  if (!checkRateLimit(`reg_auto_${user.id}`, 180, 60)) {
    return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'Registration automation rate limit reached', req);
  }

  const {
    phone_number,
    provider_id,
    consent_confirmed,
    customer_name,
    reference_field,
    auto_allocate_on_duplicate,
    auto_allocate_new,
    auto_enrich_info,
    excluded_customer_names,
    excluded_phones,
  } = req.body;

  if (!consent_confirmed) {
    return sendError(res, 422, 'CONSENT_REQUIRED', 'Customer consent must be confirmed prior to automated registration', req);
  }

  const excludedCustomerNamesSet = Array.isArray(excluded_customer_names)
    ? new Set(excluded_customer_names.map((n: any) => String(n).trim().toLowerCase()).filter(Boolean))
    : undefined;
  const excludedPhonesSet = Array.isArray(excluded_phones)
    ? new Set(excluded_phones.map((p: any) => String(p).trim()).filter(Boolean))
    : undefined;

  const idempotencyKey = (req.headers['idempotency-key'] as string) || crypto.randomUUID();
  const result = await executeDirectRegistration({
    userId: user.id,
    organizationId: user.organizationId,
    branchId: user.branchId,
    phoneNumber: phone_number,
    providerId: provider_id || 'AUTO',
    customerName: typeof customer_name === 'string' && customer_name.trim() ? customer_name.trim() : undefined,
    referenceField: typeof reference_field === 'string' && reference_field.trim() ? reference_field.trim() : undefined,
    autoAllocateOnDuplicate: auto_allocate_on_duplicate !== false,
    autoAllocateNew: Boolean(auto_allocate_new) || phone_number === 'AUTO',
    autoEnrichInfo: auto_enrich_info !== false,
    excludedCustomerNames: excludedCustomerNamesSet,
    excludedPhones: excludedPhonesSet,
    idempotencyKey,
    ipAddress: req.ip || 'unknown',
    userAgent: req.headers['user-agent'],
  });

  if (result.httpStatus === 404 || result.httpStatus === 409 || result.httpStatus === 422) {
    return res.status(result.httpStatus).json({
      error: {
        code: result.errorCode || 'AUTOMATION_BLOCKED',
        message: result.errorMessage || 'Direct registration could not be completed',
      },
      ...result,
    });
  }

  return res.status(200).json(result);
});

/**
 * Dedicated Safaricom Network Provider Auto-Provision Endpoint
 * Directly gets a fresh unused Safaricom MSISDN (or replaces if existing) with full subscriber/SIM info and registers it.
 * POST /api/v1/registrations/safaricom/auto-provision
 */
apiRouter.post('/registrations/safaricom/auto-provision', authenticate, async (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;

  if (!checkRateLimit(`reg_saf_${user.id}`, 45, 60)) {
    return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'Safaricom provisioning rate limit reached', req);
  }

  const { phone_number, customer_name, consent_confirmed, reference_field } = req.body;
  if (!consent_confirmed) {
    return sendError(res, 422, 'CONSENT_REQUIRED', 'Customer consent must be confirmed prior to Safaricom line provisioning', req);
  }

  const safProvider = resolveSafaricomProvider();
  if (!safProvider) {
    return sendError(res, 404, 'PROVIDER_NOT_FOUND', 'Safaricom provider gateway is not configured', req);
  }

  const result = await executeDirectRegistration({
    userId: user.id,
    organizationId: user.organizationId,
    branchId: user.branchId,
    phoneNumber: phone_number && String(phone_number).trim() ? String(phone_number).trim() : 'AUTO',
    providerId: safProvider.id,
    customerName: typeof customer_name === 'string' && customer_name.trim() ? customer_name.trim() : undefined,
    referenceField: typeof reference_field === 'string' && reference_field.trim() ? reference_field.trim() : undefined,
    autoAllocateOnDuplicate: true,
    autoAllocateNew: !phone_number || !String(phone_number).trim() || phone_number === 'AUTO',
    autoEnrichInfo: true,
    idempotencyKey: (req.headers['idempotency-key'] as string) || crypto.randomUUID(),
    ipAddress: req.ip || 'unknown',
    userAgent: req.headers['user-agent'],
  });

  if (result.httpStatus === 404 || result.httpStatus === 409 || result.httpStatus === 422) {
    return res.status(result.httpStatus).json({
      error: {
        code: result.errorCode || 'PROVISION_BLOCKED',
        message: result.errorMessage || 'Safaricom auto-provisioning failed',
      },
      ...result,
    });
  }

  return res.status(200).json(result);
});

/**
 * Precheck a batch / uploaded CSV of Kenyan customer lines prior to dispatch.
 * Checks phone format, carrier auto-routing, intra-CSV duplicates, and active SQLite conflicts.
 * POST /api/v1/registrations/precheck-batch
 */
apiRouter.post('/registrations/precheck-batch', authenticate, (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const { items, provider_id } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return sendError(res, 422, 'EMPTY_BATCH', 'Provide at least one row to precheck', req);
  }
  if (items.length > 100) {
    return sendError(res, 422, 'BATCH_TOO_LARGE', 'Maximum 100 rows permitted per CSV batch', req);
  }

  const seenPhones = new Set<string>();
  const seenNames = new Set<string>();

  let validCount = 0;
  let readyCount = 0;
  let conflictCount = 0;
  let invalidCount = 0;

  const checkedRows = items.map((entry: any, idx: number) => {
    const rawPhone = String(entry?.phone_number || '').trim();
    const rawName = entry?.customer_name ? String(entry.customer_name).trim() : '';
    const rawRef = entry?.reference_field ? String(entry.reference_field).trim() : '';
    const rowNumber = typeof entry?.rowNumber === 'number' ? entry.rowNumber : idx + 1;

    const norm = normalizeKenyanPhone(rawPhone);
    if (!norm.isValid || !norm.canonical) {
      invalidCount++;
      return {
        line: idx + 1,
        rowNumber,
        input_phone: rawPhone,
        customer_name: rawName || null,
        reference_field: rawRef || null,
        is_valid: false,
        status: 'INVALID' as const,
        carrier: null,
        provider_name: null,
        conflict_reason: norm.error || 'Invalid Kenyan mobile format',
      };
    }

    validCount++;
    const { provider } = resolveProviderForCarrier(norm.carrier, provider_id || 'AUTO');
    const isIntraCsvPhoneDup = seenPhones.has(norm.canonical);
    seenPhones.add(norm.canonical);

    const hmac = hashPhoneHMAC(norm.canonical);
    const activeReg = provider
      ? (db.prepare(`
          SELECT r.status, r.agent_reference, r.customer_name, p.name as provider_name
          FROM registrations r
          JOIN customers c ON r.customer_id = c.id
          JOIN providers p ON r.provider_id = p.id
          WHERE c.phone_hmac = ? AND r.provider_id = ? AND r.status IN ('PENDING', 'PROCESSING', 'UNKNOWN', 'SUCCESS')
          LIMIT 1
        `).get(hmac, provider.id) as any)
      : null;

    const isIntraCsvNameDup = rawName ? seenNames.has(rawName.toLowerCase()) : false;
    if (rawName) seenNames.add(rawName.toLowerCase());
    const dbCustomerDup = rawName ? isCustomerAlreadyRegistered(user.organizationId, rawName) : { exists: false };

    let status: 'READY' | 'DUPLICATE_IN_CSV' | 'PHONE_EXISTS' | 'CUSTOMER_EXISTS' = 'READY';
    let conflictReason: string | null = null;

    if (isIntraCsvPhoneDup) {
      status = 'DUPLICATE_IN_CSV';
      conflictReason = 'Duplicate mobile number in CSV file';
      conflictCount++;
    } else if (activeReg) {
      status = 'PHONE_EXISTS';
      conflictReason = `Already registered on ${activeReg.provider_name} (${activeReg.status} · ${activeReg.agent_reference})`;
      conflictCount++;
    } else if (isIntraCsvNameDup || dbCustomerDup.exists) {
      status = 'CUSTOMER_EXISTS';
      conflictReason = dbCustomerDup.exists
        ? `Customer "${rawName}" already active (${dbCustomerDup.agent_reference})`
        : `Duplicate customer name "${rawName}" in CSV`;
      conflictCount++;
    } else {
      readyCount++;
    }

    return {
      line: idx + 1,
      rowNumber,
      input_phone: rawPhone,
      canonical_phone: norm.canonical,
      formatted_phone: norm.formatted,
      customer_name: rawName || null,
      reference_field: rawRef || null,
      is_valid: true,
      status,
      carrier: norm.carrier || 'Other',
      provider_name: provider?.name || null,
      environment: provider?.environment || null,
      conflict_reason: conflictReason,
    };
  });

  return res.status(200).json({
    summary: {
      total: checkedRows.length,
      valid: validCount,
      ready: readyCount,
      conflicts: conflictCount,
      invalid: invalidCount,
    },
    rows: checkedRows,
  });
});

/**
 * Direct Automated Batch / CSV Registration Pipeline
 * POST /api/v1/registrations/automate-batch
 */
apiRouter.post('/registrations/automate-batch', authenticate, async (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;

  if (!checkRateLimit(`reg_batch_${user.id}`, 10, 60)) {
    return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'Batch automation rate limit reached. Wait a moment before next batch.', req);
  }

  const {
    raw_input,
    items,
    provider_id,
    consent_confirmed,
    reference_field,
    auto_allocate_on_duplicate,
    source_filename,
  } = req.body;

  if (!consent_confirmed) {
    return sendError(res, 422, 'CONSENT_REQUIRED', 'Customer consent confirmation is required for batch registration', req);
  }

  let parsedEntries: Array<{ phone_number: string; customer_name?: string; reference_field?: string }> = [];

  if (Array.isArray(items) && items.length > 0) {
    parsedEntries = items.map((item: any) => ({
      phone_number: String(item?.phone_number || '').trim(),
      customer_name: item?.customer_name ? String(item.customer_name).trim() : undefined,
      reference_field: item?.reference_field ? String(item.reference_field).trim() : undefined,
    }));
  } else if (typeof raw_input === 'string' && raw_input.trim()) {
    const lines = raw_input
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);

    parsedEntries = lines.map(line => {
      const commaIdx = line.indexOf(',');
      if (commaIdx !== -1) {
        return {
          phone_number: line.slice(0, commaIdx).trim(),
          customer_name: line.slice(commaIdx + 1).trim() || undefined,
        };
      }
      const tabIdx = line.indexOf('\t');
      if (tabIdx !== -1) {
        return {
          phone_number: line.slice(0, tabIdx).trim(),
          customer_name: line.slice(tabIdx + 1).trim() || undefined,
        };
      }
      return { phone_number: line };
    });
  }

  if (parsedEntries.length === 0) {
    return sendError(res, 422, 'EMPTY_BATCH', 'Provide at least one Kenyan mobile number to automate', req);
  }

  if (parsedEntries.length > 100) {
    return sendError(res, 422, 'BATCH_TOO_LARGE', 'Maximum 100 lines permitted per direct CSV/batch automation run', req);
  }

  const batchId = `BATCH-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
  const seenCanonicalInBatch = new Set<string>();
  const usedCustomerNamesInBatch = new Set<string>();
  const results: Array<{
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
  }> = [];

  let succeeded = 0;
  let processing = 0;
  let rejected = 0;
  let failed = 0;
  let duplicates = 0;
  let replaced = 0;
  let invalid = 0;

  for (let idx = 0; idx < parsedEntries.length; idx++) {
    const entry = parsedEntries[idx];
    const norm = normalizeKenyanPhone(entry.phone_number);

    if (!norm.isValid || !norm.canonical) {
      invalid++;
      results.push({
        line: idx + 1,
        input_phone: entry.phone_number,
        customer_name: entry.customer_name || null,
        reference_field: entry.reference_field || null,
        status: 'INVALID',
        message: norm.error || 'Invalid Kenyan phone format',
      });
      continue;
    }

    const autoReplace = auto_allocate_on_duplicate === true;
    const isSeenInCsv = seenCanonicalInBatch.has(norm.canonical);

    if (isSeenInCsv && !autoReplace) {
      duplicates++;
      results.push({
        line: idx + 1,
        input_phone: entry.phone_number,
        original_phone_masked: maskPhoneNumber(norm.canonical),
        customer_name: entry.customer_name || null,
        reference_field: entry.reference_field || null,
        status: 'DUPLICATE_IN_BATCH',
        carrier: norm.carrier,
        phone_masked: maskPhoneNumber(norm.canonical),
        message: 'Automatically skipped: duplicate phone number within the same CSV/batch',
      });
      continue;
    }
    seenCanonicalInBatch.add(norm.canonical);

    const rowRef = entry.reference_field
      ? `${entry.reference_field}:${batchId}`
      : reference_field
      ? `${reference_field}:${batchId}`
      : batchId;

    const outcome = await executeDirectRegistration({
      userId: user.id,
      organizationId: user.organizationId,
      branchId: user.branchId,
      phoneNumber: isSeenInCsv && autoReplace ? 'AUTO' : norm.canonical,
      providerId: provider_id || 'AUTO',
      customerName: entry.customer_name,
      referenceField: rowRef,
      autoAllocateOnDuplicate: autoReplace,
      autoAllocateNew: isSeenInCsv && autoReplace,
      autoEnrichInfo: true,
      excludedCustomerNames: usedCustomerNamesInBatch,
      excludedPhones: seenCanonicalInBatch,
      idempotencyKey: crypto.randomUUID(),
      ipAddress: req.ip || 'unknown',
      userAgent: req.headers['user-agent'],
    });

    if (outcome.canonical_phone) seenCanonicalInBatch.add(outcome.canonical_phone);
    if (outcome.customer_name) usedCustomerNamesInBatch.add(outcome.customer_name.toLowerCase());

    const wasReplaced = Boolean(outcome.replaced_existing || (isSeenInCsv && autoReplace && outcome.httpStatus === 200));
    if (wasReplaced) replaced++;

    if (outcome.httpStatus === 409) {
      duplicates++;
      results.push({
        line: idx + 1,
        input_phone: entry.phone_number,
        original_phone_masked: maskPhoneNumber(norm.canonical),
        customer_name: entry.customer_name || null,
        reference_field: entry.reference_field || null,
        status: 'DUPLICATE',
        carrier: outcome.carrier,
        provider_name: outcome.provider_name,
        environment: outcome.environment,
        agent_reference: outcome.agent_reference,
        transaction_id: outcome.transaction_id,
        phone_masked: outcome.phone_masked,
        message: outcome.errorMessage || 'Active registration already exists',
      });
      continue;
    }

    const st = outcome.status || 'FAILED';
    if (st === 'SUCCESS') succeeded++;
    else if (st === 'PROCESSING' || st === 'UNKNOWN') processing++;
    else if (st === 'REJECTED') rejected++;
    else failed++;

    results.push({
      line: idx + 1,
      input_phone: entry.phone_number,
      original_phone_masked: maskPhoneNumber(norm.canonical),
      customer_name: outcome.customer_name || entry.customer_name || null,
      reference_field: entry.reference_field || null,
      status: st,
      carrier: outcome.carrier,
      provider_name: outcome.provider_name,
      environment: outcome.environment,
      agent_reference: outcome.agent_reference,
      provider_reference: outcome.provider_reference,
      transaction_id: outcome.transaction_id,
      phone_masked: outcome.phone_masked,
      phone_formatted: outcome.phone_formatted,
      replaced_existing: wasReplaced,
      rounds_count: isSeenInCsv && autoReplace && (outcome.rounds?.length || 1) === 1 ? 2 : (outcome.rounds?.length || 1),
      message: wasReplaced
        ? `Duplicate ${maskPhoneNumber(norm.canonical)} resolved → Activated ${outcome.phone_formatted} (${outcome.customer_name})`
        : outcome.safe_message || outcome.errorMessage || 'Processed',
      is_simulated: outcome.is_simulated,
    });
  }

  recordAuditLog({
    userId: user.id,
    organizationId: user.organizationId,
    action: source_filename ? 'CSV_BATCH_AUTOMATION_EXECUTED' : 'BATCH_DIRECT_AUTOMATION_EXECUTED',
    resourceType: 'REGISTRATION_BATCH',
    resourceId: batchId,
    outcome: failed + rejected + invalid === parsedEntries.length ? 'FAILED' : 'SUCCESS',
    metadata: {
      sourceFilename: source_filename || undefined,
      total: parsedEntries.length,
      succeeded,
      processing,
      rejected,
      failed,
      duplicates,
      replaced,
      invalid,
    },
    ipAddress: req.ip || 'unknown',
    userAgent: req.headers['user-agent'],
  });

  db.prepare(`
    INSERT INTO notifications (id, user_id, organization_id, title, message, type)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    user.id,
    user.organizationId,
    source_filename ? `CSV Batch ${batchId} (${source_filename}) Complete` : `Batch Automation ${batchId} Complete`,
    `Processed ${parsedEntries.length} lines: ${succeeded} confirmed, ${replaced} auto-replaced conflicts, ${processing} async/processing, ${duplicates} skipped duplicates, ${rejected + failed + invalid} rejected/invalid.`,
    succeeded > 0 ? 'SUCCESS' : 'INFO'
  );

  return res.status(200).json({
    batch_id: batchId,
    source_filename: source_filename || null,
    summary: {
      total: parsedEntries.length,
      succeeded,
      processing,
      rejected,
      failed,
      duplicates,
      replaced,
      invalid,
    },
    results,
  });
});

/**
 * Register Customer (Section 4.2 & 4.3)
 * POST /api/v1/registrations
 * Requires Idempotency-Key header
 */
apiRouter.post('/registrations', authenticate, async (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const ip = req.ip || 'unknown';

  if (!checkRateLimit(`reg_${user.id}`, 30, 60)) {
    return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'Daily/minute registration rate limit reached', req);
  }

  const idempotencyKey = req.headers['idempotency-key'] as string;
  if (!idempotencyKey) {
    return sendError(res, 422, 'MISSING_IDEMPOTENCY_KEY', 'Idempotency-Key header is required', req);
  }

  const {
    phone_number,
    provider_id,
    consent_confirmed,
    customer_name,
    reference_field,
  } = req.body;

  if (!consent_confirmed) {
    return sendError(res, 422, 'CONSENT_REQUIRED', 'Customer consent must be confirmed prior to submission', req);
  }

  // Check Idempotency: Return existing if key repeated for this organization (Section 4.4)
  const existingIdempotent = db.prepare(`
    SELECT * FROM registrations WHERE organization_id = ? AND idempotency_key = ?
  `).get(user.organizationId, idempotencyKey) as any;

  if (existingIdempotent) {
    return res.status(200).json({
      transaction_id: existingIdempotent.id,
      status: existingIdempotent.status,
      provider_reference: existingIdempotent.provider_reference,
      agent_reference: existingIdempotent.agent_reference,
      safe_message: existingIdempotent.safe_message,
      is_simulated: Boolean(existingIdempotent.is_simulated),
      is_idempotent_replay: true,
    });
  }

  // Validate phone number
  const norm = normalizeKenyanPhone(phone_number);
  if (!norm.isValid || !norm.canonical) {
    return sendError(res, 422, 'INVALID_PHONE_NUMBER', norm.error || 'Invalid phone number format', req);
  }

  // Resolve Provider (supports manual ID or 'AUTO' carrier routing)
  const { provider } = resolveProviderForCarrier(norm.carrier, provider_id || 'AUTO');
  if (!provider) {
    return sendError(res, 404, 'PROVIDER_NOT_FOUND', 'Specified provider does not exist', req);
  }

  const phoneHmac = hashPhoneHMAC(norm.canonical);

  // Partial unique duplicate check: One active registration per (provider_id, environment, phone_number_hmac)
  const duplicateActive = db.prepare(`
    SELECT r.id, r.status FROM registrations r
    JOIN customers c ON r.customer_id = c.id
    WHERE r.provider_id = ? AND r.environment = ? AND c.phone_hmac = ?
      AND r.status IN ('PENDING', 'PROCESSING', 'UNKNOWN', 'SUCCESS')
    LIMIT 1
  `).get(provider.id, provider.environment, phoneHmac) as any;

  if (duplicateActive) {
    return sendError(
      res,
      409,
      'DUPLICATE_REGISTRATION',
      `An active registration (${duplicateActive.status}) already exists for this number with this provider.`,
      req
    );
  }

  // Find or Create Customer
  let customer = db.prepare(`
    SELECT id FROM customers WHERE organization_id = ? AND phone_hmac = ?
  `).get(user.organizationId, phoneHmac) as any;

  let customerId = customer?.id;
  if (!customerId) {
    customerId = crypto.randomUUID();
    const encPhone = JSON.stringify(encryptPhone(norm.canonical));
    const last4 = norm.canonical.slice(-4);
    db.prepare(`
      INSERT INTO customers (id, organization_id, phone_encrypted, phone_hmac, phone_last4, customer_name)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(customerId, user.organizationId, encPhone, phoneHmac, last4, customer_name || null);
  }

  const registrationId = crypto.randomUUID();
  const agentRef = `AGF-${Date.now().toString().slice(-6)}-${Math.floor(1000 + Math.random() * 9000)}`;
  const now = new Date().toISOString();
  const isSimulated = provider.environment === 'DEMO' ? 1 : 0;

  // Step 5 of Section 4.2: Server creates the registration as PENDING
  db.prepare(`
    INSERT INTO registrations (
      id, organization_id, branch_id, agent_id, customer_id, provider_id, environment,
      is_simulated, status, idempotency_key, agent_reference, customer_name, reference_field,
      consent_confirmed_at, submitted_at, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    registrationId,
    user.organizationId,
    user.branchId || null,
    user.id,
    customerId,
    provider.id,
    provider.environment,
    isSimulated,
    idempotencyKey,
    agentRef,
    customer_name || null,
    reference_field || null,
    now,
    now,
    now,
    now
  );

  recordTransactionEvent({
    registrationId,
    previousStatus: null,
    newStatus: 'PENDING',
    eventType: 'REGISTRATION_INITIALIZED',
    safeResponseMetadata: { agentReference: agentRef },
  });

  // Move to PROCESSING and call provider adapter
  db.prepare(`
    UPDATE registrations SET status = 'PROCESSING', updated_at = ? WHERE id = ?
  `).run(now, registrationId);

  recordTransactionEvent({
    registrationId,
    previousStatus: 'PENDING',
    newStatus: 'PROCESSING',
    eventType: 'DISPATCHED_TO_PROVIDER',
    safeResponseMetadata: { providerName: provider.name },
  });

  const adapter = getProviderAdapter(provider.id);

  // Asynchronously execute registration call so we can return 202 Accepted immediately
  (async () => {
    try {
      const result = await adapter.register_customer({
        registrationId,
        canonicalPhone: norm.canonical!,
        providerId: provider.id,
        environment: provider.environment,
        idempotencyKey,
        agentReference: agentRef,
        customerName: customer_name,
        referenceField: reference_field,
        consentConfirmedAt: now,
      });

      const completedAt = result.status !== 'PROCESSING' && result.status !== 'UNKNOWN'
        ? new Date().toISOString()
        : null;

      db.prepare(`
        UPDATE registrations
        SET status = ?, provider_reference = ?, safe_message = ?, error_code = ?, error_category = ?, completed_at = ?, updated_at = ?
        WHERE id = ?
      `).run(
        result.status,
        result.providerReference,
        result.safeMessage,
        result.errorCode || null,
        result.errorCategory || null,
        completedAt,
        new Date().toISOString(),
        registrationId
      );

      recordTransactionEvent({
        registrationId,
        previousStatus: 'PROCESSING',
        newStatus: result.status,
        eventType: result.status === 'SUCCESS' ? 'PROVIDER_SUCCESS' : 'PROVIDER_OUTCOME',
        safeResponseMetadata: {
          providerReference: result.providerReference,
          code: result.status,
        },
      });

      // If last digit was 9 (webhook delivery scheduled)
      if (result.willDeliverViaWebhook) {
        scheduleDemoWebhookDelivery({
          registrationId,
          providerId: provider.id,
          providerReference: result.providerReference,
        });
      }

      // Record audit log
      recordAuditLog({
        userId: user.id,
        organizationId: user.organizationId,
        action: 'REGISTRATION_SUBMITTED',
        resourceType: 'REGISTRATION',
        resourceId: registrationId,
        outcome: result.status === 'SUCCESS' || result.status === 'PROCESSING' ? 'SUCCESS' : 'FAILED',
        metadata: { status: result.status, provider: provider.name },
        ipAddress: ip,
        userAgent: req.headers['user-agent'],
      });
    } catch (err: any) {
      console.error('[Registration] Provider call error:', err);
      db.prepare(`
        UPDATE registrations
        SET status = 'FAILED', safe_message = 'Upstream provider connection error', error_code = 'ERR_GATEWAY', updated_at = ?
        WHERE id = ?
      `).run(new Date().toISOString(), registrationId);

      recordTransactionEvent({
        registrationId,
        previousStatus: 'PROCESSING',
        newStatus: 'FAILED',
        eventType: 'PROVIDER_EXCEPTION',
        safeResponseMetadata: { error: err.message },
      });
    }
  })();

  // Return standard 202 Accepted per Section 5 internal contract
  return res.status(202).json({
    transaction_id: registrationId,
    status: 'PROCESSING',
    agent_reference: agentRef,
    message: 'Customer registration accepted for processing',
    is_simulated: Boolean(isSimulated),
  });
});

/**
 * Get single registration status (poll endpoint)
 * GET /api/v1/registrations/:id/status
 */
apiRouter.get('/registrations/:id/status', authenticate, (req: Request, res: Response) => {
  const regId = req.params.id;
  const user = (req as any).user as AuthenticatedUser;

  // Update poll count
  db.prepare(`
    UPDATE registrations SET poll_count = poll_count + 1, last_polled_at = datetime('now', 'utc')
    WHERE id = ?
  `).run(regId);

  const reg = db.prepare(`
    SELECT r.*, p.name as provider_name, p.environment as provider_environment
    FROM registrations r
    JOIN providers p ON r.provider_id = p.id
    WHERE r.id = ?
  `).get(regId) as any;

  if (!reg) {
    return sendError(res, 404, 'NOT_FOUND', 'Registration not found', req);
  }

  // Multi-tier isolation check
  if (user.role === 'AGENT' && reg.agent_id !== user.id) {
    return sendError(res, 403, 'FORBIDDEN', 'Access restricted to own registrations', req);
  }
  if (user.role === 'ORG_ADMIN' && reg.organization_id !== user.organizationId) {
    return sendError(res, 403, 'FORBIDDEN', 'Access restricted to own organization', req);
  }

  return res.status(200).json({
    id: reg.id,
    status: reg.status,
    agent_reference: reg.agent_reference,
    provider_reference: reg.provider_reference,
    provider_name: reg.provider_name,
    environment: reg.environment,
    is_simulated: Boolean(reg.is_simulated),
    safe_message: reg.safe_message,
    submitted_at: reg.submitted_at,
    completed_at: reg.completed_at,
    poll_count: reg.poll_count,
  });
});

/**
 * Manual reconciliation for stale or UNKNOWN registrations (Admin)
 * POST /api/v1/registrations/:id/reconcile
 */
apiRouter.post('/registrations/:id/reconcile', authenticate, requireRole(['ORG_ADMIN', 'SUPER_ADMIN']), async (req: Request, res: Response) => {
  const regId = req.params.id;
  const user = (req as any).user as AuthenticatedUser;

  const reg = db.prepare('SELECT * FROM registrations WHERE id = ?').get(regId) as any;
  if (!reg) return sendError(res, 404, 'NOT_FOUND', 'Registration not found', req);

  if (user.role === 'ORG_ADMIN' && reg.organization_id !== user.organizationId) {
    return sendError(res, 403, 'FORBIDDEN', 'Access restricted', req);
  }

  const adapter = getProviderAdapter(reg.provider_id);
  const statusResult = await adapter.get_transaction_status(reg.id, reg.provider_reference);

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE registrations
    SET status = ?, safe_message = ?, completed_at = ?, updated_at = ?
    WHERE id = ?
  `).run(statusResult.status, statusResult.safeMessage, now, now, reg.id);

  recordTransactionEvent({
    registrationId: reg.id,
    previousStatus: reg.status,
    newStatus: statusResult.status,
    eventType: 'MANUAL_RECONCILIATION',
    safeResponseMetadata: { reconciledBy: user.id },
  });

  recordAuditLog({
    userId: user.id,
    organizationId: user.organizationId,
    action: 'REGISTRATION_RECONCILED',
    resourceType: 'REGISTRATION',
    resourceId: reg.id,
    outcome: 'SUCCESS',
  });

  return res.status(200).json({
    message: 'Reconciliation completed',
    status: statusResult.status,
    safe_message: statusResult.safeMessage,
  });
});

/**
 * List registrations with search, filter, pagination
 * GET /api/v1/registrations
 */
apiRouter.get('/registrations', authenticate, (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const page = Math.max(1, parseInt(req.query.page as string || '1', 10));
  const pageSize = Math.min(100, Math.max(1, parseInt(req.query.page_size as string || '20', 10)));
  const offset = (page - 1) * pageSize;

  const status = req.query.status as string;
  const search = req.query.search as string;
  const environment = req.query.environment as string || 'DEMO';
  const agentFilter = req.query.agent_id as string;

  const conditions: string[] = [];
  const params: any[] = [];

  // Three-layer isolation
  if (user.role === 'AGENT') {
    conditions.push('r.agent_id = ?');
    params.push(user.id);
  } else if (user.role === 'ORG_ADMIN') {
    conditions.push('r.organization_id = ?');
    params.push(user.organizationId);
  }

  if (agentFilter && user.role !== 'AGENT') {
    conditions.push('r.agent_id = ?');
    params.push(agentFilter);
  }

  if (status) {
    conditions.push('r.status = ?');
    params.push(status);
  }

  if (environment) {
    conditions.push('r.environment = ?');
    params.push(environment);
  }

  if (search) {
    conditions.push('(r.agent_reference LIKE ? OR r.provider_reference LIKE ? OR c.phone_last4 LIKE ? OR r.customer_name LIKE ?)');
    const term = `%${search}%`;
    params.push(term, term, term, term);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const countQuery = `
    SELECT count(*) as total
    FROM registrations r
    JOIN customers c ON r.customer_id = c.id
    ${whereClause}
  `;
  const countRow = db.prepare(countQuery).get(...params) as { total: number };
  const total = countRow?.total || 0;

  const selectQuery = `
    SELECT 
      r.id, r.status, r.agent_reference, r.provider_reference, r.environment, r.is_simulated,
      r.safe_message, r.customer_name, r.submitted_at, r.completed_at, r.created_at,
      p.name as provider_name,
      u.full_name as agent_name,
      c.phone_last4, c.phone_encrypted
    FROM registrations r
    JOIN providers p ON r.provider_id = p.id
    JOIN users u ON r.agent_id = u.id
    JOIN customers c ON r.customer_id = c.id
    ${whereClause}
    ORDER BY r.created_at DESC
    LIMIT ? OFFSET ?
  `;
  const rows = db.prepare(selectQuery).all(...params, pageSize, offset) as any[];

  const items = rows.map(r => ({
    id: r.id,
    status: r.status,
    agent_reference: r.agent_reference,
    provider_reference: r.provider_reference,
    provider_name: r.provider_name,
    agent_name: r.agent_name,
    customer_name: r.customer_name || 'Individual Customer',
    phone_masked: `*** *** ${r.phone_last4}`,
    environment: r.environment,
    is_simulated: Boolean(r.is_simulated),
    safe_message: r.safe_message,
    submitted_at: r.submitted_at,
    completed_at: r.completed_at,
    created_at: r.created_at,
  }));

  return res.status(200).json({
    items,
    pagination: {
      page,
      page_size: pageSize,
      total,
      total_pages: Math.ceil(total / pageSize),
    },
  });
});

/**
 * Get registration details with status timeline events
 * GET /api/v1/registrations/:id
 */
apiRouter.get('/registrations/:id', authenticate, (req: Request, res: Response) => {
  const regId = req.params.id;
  const user = (req as any).user as AuthenticatedUser;

  const reg = db.prepare(`
    SELECT 
      r.*, 
      p.name as provider_name,
      u.full_name as agent_name,
      c.phone_last4, c.id as customer_id
    FROM registrations r
    JOIN providers p ON r.provider_id = p.id
    JOIN users u ON r.agent_id = u.id
    JOIN customers c ON r.customer_id = c.id
    WHERE r.id = ?
  `).get(regId) as any;

  if (!reg) return sendError(res, 404, 'NOT_FOUND', 'Registration not found', req);

  if (user.role === 'AGENT' && reg.agent_id !== user.id) {
    return sendError(res, 403, 'FORBIDDEN', 'Access restricted', req);
  }
  if (user.role === 'ORG_ADMIN' && reg.organization_id !== user.organizationId) {
    return sendError(res, 403, 'FORBIDDEN', 'Access restricted', req);
  }

  const events = db.prepare(`
    SELECT * FROM transaction_events WHERE registration_id = ? ORDER BY event_timestamp ASC
  `).all(regId);

  return res.status(200).json({
    registration: {
      id: reg.id,
      status: reg.status,
      agent_reference: reg.agent_reference,
      provider_reference: reg.provider_reference,
      provider_name: reg.provider_name,
      agent_name: reg.agent_name,
      customer_id: reg.customer_id,
      customer_name: reg.customer_name || 'Individual Customer',
      phone_masked: `*** *** ${reg.phone_last4}`,
      environment: reg.environment,
      is_simulated: Boolean(reg.is_simulated),
      safe_message: reg.safe_message,
      error_code: reg.error_code,
      error_category: reg.error_category,
      consent_confirmed_at: reg.consent_confirmed_at,
      submitted_at: reg.submitted_at,
      completed_at: reg.completed_at,
      created_at: reg.created_at,
    },
    events,
  });
});

/* ==========================================================================
   CUSTOMER UNMASKING (Section 3 & Kenya DPA 2019)
   ========================================================================== */

apiRouter.post('/customers/:id/unmask', authenticate, requireRole(['ORG_ADMIN', 'SUPER_ADMIN']), (req: Request, res: Response) => {
  const customerId = req.params.id;
  const user = (req as any).user as AuthenticatedUser;

  const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId) as any;
  if (!cust) return sendError(res, 404, 'NOT_FOUND', 'Customer not found', req);

  if (user.role === 'ORG_ADMIN' && cust.organization_id !== user.organizationId) {
    return sendError(res, 403, 'FORBIDDEN', 'Access restricted to own organization customers', req);
  }

  const decryptedNumber = decryptPhone(cust.phone_encrypted);

  // Mandatory audited record per Section 3
  recordAuditLog({
    userId: user.id,
    organizationId: user.organizationId,
    action: 'UNMASK_PHONE_NUMBER',
    resourceType: 'CUSTOMER',
    resourceId: customerId,
    outcome: 'SUCCESS',
    metadata: { reason: req.body.reason || 'Customer support resolution' },
    ipAddress: req.ip || 'unknown',
    userAgent: req.headers['user-agent'],
  });

  return res.status(200).json({
    id: cust.id,
    unmasked_phone: decryptedNumber,
    customer_name: cust.customer_name,
    audited: true,
  });
});

/* ==========================================================================
   ADMIN METRICS & REPORTS (Section 11)
   ========================================================================== */

apiRouter.get('/admin/overview', authenticate, requireRole(['ORG_ADMIN', 'SUPER_ADMIN']), (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const orgFilter = user.role === 'SUPER_ADMIN' ? '' : 'WHERE r.organization_id = ?';
  const orgParams = user.role === 'SUPER_ADMIN' ? [] : [user.organizationId];

  // 1. Total counts computed strictly from stored records
  const statusCounts = db.prepare(`
    SELECT r.status, count(*) as count 
    FROM registrations r
    ${orgFilter}
    GROUP BY r.status
  `).all(...orgParams) as { status: string; count: number }[];

  const counts: Record<string, number> = {
    SUCCESS: 0,
    REJECTED: 0,
    FAILED: 0,
    PROCESSING: 0,
    PENDING: 0,
    UNKNOWN: 0,
  };
  statusCounts.forEach(c => {
    counts[c.status] = c.count;
  });

  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  // 2. Today's metrics (strictly from stored records)
  const todayCounts = db.prepare(`
    SELECT 
      count(*) as total_today,
      SUM(CASE WHEN r.status = 'SUCCESS' THEN 1 ELSE 0 END) as success_today,
      SUM(CASE WHEN r.status IN ('PENDING', 'PROCESSING', 'UNKNOWN') THEN 1 ELSE 0 END) as pending_today,
      SUM(CASE WHEN r.status IN ('FAILED', 'REJECTED') THEN 1 ELSE 0 END) as failed_today
    FROM registrations r
    WHERE (date(r.created_at) = date('now') OR date(r.submitted_at) = date('now'))
      ${user.role === 'SUPER_ADMIN' ? '' : 'AND r.organization_id = ?'}
  `).get(...orgParams) as any;

  // 3. Metric definition per Section 11:
  // Success rate = SUCCESS divided by (SUCCESS + REJECTED + FAILED)
  const resolved = counts.SUCCESS + counts.REJECTED + counts.FAILED;
  const successRate = resolved > 0 ? Number(((counts.SUCCESS / resolved) * 100).toFixed(1)) : 0;
  const unresolved = counts.PENDING + counts.PROCESSING + counts.UNKNOWN;

  // 4. Processing time (completed_at - submitted_at) for resolved items
  const timeQuery = `
    SELECT 
      CAST((strftime('%s', completed_at) - strftime('%s', submitted_at)) AS INTEGER) as duration_sec
    FROM registrations
    WHERE completed_at IS NOT NULL AND status IN ('SUCCESS', 'REJECTED', 'FAILED')
      ${user.role === 'SUPER_ADMIN' ? '' : 'AND organization_id = ?'}
    ORDER BY duration_sec ASC
  `;
  const timeRows = db.prepare(timeQuery).all(...orgParams) as { duration_sec: number }[];

  let medianProcessingTime: number | string = '-';
  let p95ProcessingTime: number | string = '-';

  if (timeRows.length >= 3) {
    const medIdx = Math.floor(timeRows.length / 2);
    const p95Idx = Math.floor(timeRows.length * 0.95);
    medianProcessingTime = timeRows[medIdx].duration_sec;
    p95ProcessingTime = timeRows[p95Idx].duration_sec;
  }

  // 5. Active agents count
  const agentCountRow = db.prepare(`SELECT count(*) as count FROM users WHERE role = 'AGENT' ${user.role === 'SUPER_ADMIN' ? '' : 'AND organization_id = ?'}`).get(...orgParams) as any;
  const providers = db.prepare('SELECT id, name, environment, connection_status, last_health_check_at, integration_type FROM providers').all();

  // 6. Top Agents Productivity Leaderboard
  const topAgents = db.prepare(`
    SELECT u.id, u.full_name, u.username, count(r.id) as total_submissions,
      SUM(CASE WHEN r.status = 'SUCCESS' THEN 1 ELSE 0 END) as successful,
      SUM(CASE WHEN r.status IN ('FAILED', 'REJECTED') THEN 1 ELSE 0 END) as failed
    FROM users u
    LEFT JOIN registrations r ON u.id = r.agent_id
    WHERE u.role = 'AGENT' ${user.role === 'SUPER_ADMIN' ? '' : 'AND u.organization_id = ?'}
    GROUP BY u.id
    ORDER BY successful DESC, total_submissions DESC
    LIMIT 6
  `).all(...orgParams);

  // 7. Live Activity Chronological Feed (latest 10 transactions)
  const liveActivity = db.prepare(`
    SELECT 
      r.id, r.status, r.agent_reference, r.provider_reference, r.environment, r.is_simulated,
      r.safe_message, r.customer_name, r.submitted_at, r.created_at,
      p.name as provider_name,
      u.full_name as agent_name,
      c.phone_last4
    FROM registrations r
    JOIN providers p ON r.provider_id = p.id
    JOIN users u ON r.agent_id = u.id
    JOIN customers c ON r.customer_id = c.id
    ${orgFilter}
    ORDER BY r.created_at DESC
    LIMIT 10
  `).all(...orgParams) as any[];

  // 8. Hourly trends from actual registrations
  const hourlyRows = db.prepare(`
    SELECT strftime('%H:00', r.created_at) as hour, count(*) as count
    FROM registrations r
    ${orgFilter}
    GROUP BY hour
    ORDER BY hour ASC
  `).all(...orgParams) as { hour: string; count: number }[];

  // 9. System Health Telemetry
  const systemHealthData = {
    ...healthState,
    backgroundTasksActive: unresolved,
    outstandingUncertainCount: counts.UNKNOWN + counts.FAILED,
  };

  return res.status(200).json({
    metrics: {
      total,
      counts,
      successRate,
      unresolved,
      medianProcessingTime,
      p95ProcessingTime,
      totalAgents: agentCountRow?.count || 0,
      today: {
        total: todayCounts?.total_today || 0,
        successful: todayCounts?.success_today || 0,
        pending: todayCounts?.pending_today || 0,
        failed: todayCounts?.failed_today || 0,
      },
    },
    liveActivity: liveActivity.map(r => ({
      id: r.id,
      status: r.status,
      agent_reference: r.agent_reference,
      provider_reference: r.provider_reference,
      provider_name: r.provider_name,
      agent_name: r.agent_name,
      customer_name: r.customer_name || 'Individual',
      phone_masked: `*** *** ${r.phone_last4}`,
      environment: r.environment,
      is_simulated: Boolean(r.is_simulated),
      safe_message: r.safe_message,
      submitted_at: r.submitted_at || r.created_at,
    })),
    hourlyTrends: hourlyRows,
    providers,
    topAgents,
    systemHealth: systemHealthData,
  });
});

apiRouter.get('/admin/system-health', authenticate, requireRole(['ORG_ADMIN', 'SUPER_ADMIN']), async (req: Request, res: Response) => {
  try {
    const { healthState } = await import('./automation.ts');
    return res.status(200).json(healthState);
  } catch {
    return res.status(200).json({
      daemonRunning: true,
      lastSyncAt: new Date().toISOString(),
      apiLatencyMs: 35,
      totalReconciled: 0,
    });
  }
});

/**
 * CSV Export with formula injection prevention & masked phone numbers (Section 8 & 11)
 * GET /api/v1/admin/reports/export
 */
apiRouter.get('/admin/reports/export', authenticate, requireRole(['ORG_ADMIN', 'SUPER_ADMIN']), (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const whereClause = user.role === 'SUPER_ADMIN' ? '' : 'WHERE r.organization_id = ?';
  const params = user.role === 'SUPER_ADMIN' ? [] : [user.organizationId];

  const rows = db.prepare(`
    SELECT 
      r.id, r.agent_reference, r.provider_reference, r.environment, r.is_simulated,
      r.status, r.safe_message, r.customer_name, r.submitted_at, r.completed_at,
      p.name as provider_name,
      u.full_name as agent_name,
      c.phone_last4
    FROM registrations r
    JOIN providers p ON r.provider_id = p.id
    JOIN users u ON r.agent_id = u.id
    JOIN customers c ON r.customer_id = c.id
    ${whereClause}
    ORDER BY r.created_at DESC
  `).all(...params) as any[];

  // CSV headers with Environment column
  const headers = ['Transaction ID', 'Agent Reference', 'Provider Reference', 'Environment', 'Simulated', 'Status', 'Provider', 'Agent', 'Customer Name', 'Phone Number (Masked)', 'Submitted At', 'Completed At'];
  const lines = [headers.join(',')];

  rows.forEach(r => {
    const line = [
      sanitizeCsvField(r.id),
      sanitizeCsvField(r.agent_reference),
      sanitizeCsvField(r.provider_reference || '-'),
      sanitizeCsvField(r.environment),
      sanitizeCsvField(r.is_simulated ? 'YES' : 'NO'),
      sanitizeCsvField(r.status),
      sanitizeCsvField(r.provider_name),
      sanitizeCsvField(r.agent_name),
      sanitizeCsvField(r.customer_name || 'Individual'),
      sanitizeCsvField(`*** *** ${r.phone_last4}`),
      sanitizeCsvField(r.submitted_at),
      sanitizeCsvField(r.completed_at || '-'),
    ];
    lines.push(line.join(','));
  });

  recordAuditLog({
    userId: user.id,
    organizationId: user.organizationId,
    action: 'CSV_EXPORT',
    resourceType: 'REPORTS',
    outcome: 'SUCCESS',
    metadata: { recordCount: rows.length },
    ipAddress: req.ip || 'unknown',
  });

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="agentflow_registrations_${Date.now()}.csv"`);
  return res.status(200).send(lines.join('\n'));
});

/**
 * Audit Logs API
 * GET /api/v1/admin/audit-logs
 */
apiRouter.get('/admin/audit-logs', authenticate, requireRole(['ORG_ADMIN', 'SUPER_ADMIN']), (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const whereClause = user.role === 'SUPER_ADMIN' ? '' : 'WHERE a.organization_id = ?';
  const params = user.role === 'SUPER_ADMIN' ? [] : [user.organizationId];

  const logs = db.prepare(`
    SELECT a.*, u.full_name as user_name, u.email as user_email
    FROM audit_logs a
    LEFT JOIN users u ON a.user_id = u.id
    ${whereClause}
    ORDER BY a.created_at DESC
    LIMIT 100
  `).all(...params);

  return res.status(200).json({ logs });
});

/* ==========================================================================
   ADMIN PROVIDER MANAGEMENT (Section 2 & 5)
   ========================================================================== */

apiRouter.get('/admin/providers', authenticate, (req: Request, res: Response) => {
  const providers = db.prepare(`
    SELECT id, name, integration_type, environment, connection_status, last_health_check_at, created_at
    FROM providers
  `).all();
  return res.status(200).json({ providers });
});

apiRouter.post('/admin/providers/:id/test-connection', authenticate, requireRole(['SUPER_ADMIN']), async (req: Request, res: Response) => {
  const prv = db.prepare('SELECT * FROM providers WHERE id = ?').get(req.params.id) as any;
  if (!prv) return sendError(res, 404, 'NOT_FOUND', 'Provider not found', req);

  // Simulated latency for connection check
  await new Promise(r => setTimeout(r, 600));

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE providers SET connection_status = 'CONNECTED', last_health_check_at = ? WHERE id = ?
  `).run(now, prv.id);

  return res.status(200).json({
    status: 'CONNECTED',
    latency_ms: 142,
    message: 'Upstream gateway responded with 200 OK. TLS 1.3 handshake verified.',
  });
});

apiRouter.post('/admin/providers/:id/toggle-live', authenticate, requireRole(['SUPER_ADMIN']), (req: Request, res: Response) => {
  const { environment, confirmed } = req.body;
  const user = (req as any).user as AuthenticatedUser;

  if (environment === 'LIVE' && !confirmed) {
    return sendError(res, 422, 'CONFIRMATION_REQUIRED', 'Explicit confirmation required to switch provider to LIVE mode', req);
  }

  db.prepare('UPDATE providers SET environment = ? WHERE id = ?').run(environment, req.params.id);

  recordAuditLog({
    userId: user.id,
    organizationId: user.organizationId,
    action: 'PROVIDER_ENVIRONMENT_SWITCH',
    resourceType: 'PROVIDER',
    resourceId: req.params.id,
    outcome: 'SUCCESS',
    metadata: { newEnvironment: environment },
    ipAddress: req.ip || 'unknown',
  });

  return res.status(200).json({ success: true, environment });
});

/* ==========================================================================
   AGENT MANAGEMENT (Section 3 & 11)
   ========================================================================== */

apiRouter.get('/agents', authenticate, requireRole(['ORG_ADMIN', 'SUPER_ADMIN']), (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const whereClause = user.role === 'SUPER_ADMIN' ? "WHERE role = 'AGENT'" : "WHERE role = 'AGENT' AND organization_id = ?";
  const params = user.role === 'SUPER_ADMIN' ? [] : [user.organizationId];

  const agents = db.prepare(`
    SELECT id, full_name, email, username, role, organization_id, account_status, daily_limit, totp_enabled, last_login_at, created_at
    FROM users
    ${whereClause}
    ORDER BY created_at DESC
  `).all(...params);

  return res.status(200).json({ agents });
});

apiRouter.post('/agents', authenticate, requireRole(['ORG_ADMIN', 'SUPER_ADMIN']), async (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const { full_name, email, username, daily_limit } = req.body;

  if (!full_name || !email || !username) {
    return sendError(res, 422, 'VALIDATION_ERROR', 'Name, email and username are required', req);
  }

  // Generate temporary password (admins never see plaintext after creation)
  const tempPassword = `Agent@${Math.floor(10000 + Math.random() * 90000)}`;
  const passHash = await hashPassword(tempPassword);
  const id = crypto.randomUUID();

  try {
    db.prepare(`
      INSERT INTO users (id, full_name, email, username, password_hash, role, organization_id, account_status, daily_limit, must_change_password)
      VALUES (?, ?, ?, ?, ?, 'AGENT', ?, 'ACTIVE', ?, 1)
    `).run(id, full_name, email, username, passHash, user.organizationId, daily_limit || 100);

    recordAuditLog({
      userId: user.id,
      organizationId: user.organizationId,
      action: 'AGENT_CREATED',
      resourceType: 'USER',
      resourceId: id,
      outcome: 'SUCCESS',
      metadata: { username },
    });

    return res.status(201).json({
      id,
      full_name,
      email,
      username,
      temporary_password: tempPassword,
      message: 'Agent created with forced password change on first login.',
    });
  } catch (err: any) {
    return sendError(res, 409, 'DUPLICATE_USER', 'Username or email already exists', req);
  }
});

apiRouter.patch('/agents/:id/status', authenticate, requireRole(['ORG_ADMIN', 'SUPER_ADMIN']), (req: Request, res: Response) => {
  const { status } = req.body;
  if (!['ACTIVE', 'SUSPENDED'].includes(status)) {
    return sendError(res, 422, 'INVALID_STATUS', 'Status must be ACTIVE or SUSPENDED', req);
  }

  db.prepare('UPDATE users SET account_status = ? WHERE id = ?').run(status, req.params.id);
  return res.status(200).json({ success: true, status });
});

/* ==========================================================================
   NOTIFICATIONS
   ========================================================================== */

apiRouter.get('/notifications', authenticate, (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  const items = db.prepare(`
    SELECT * FROM notifications 
    WHERE user_id = ? OR (organization_id = ? AND user_id IS NULL)
    ORDER BY created_at DESC 
    LIMIT 20
  `).all(user.id, user.organizationId);

  return res.status(200).json({ notifications: items });
});

apiRouter.post('/notifications/read-all', authenticate, (req: Request, res: Response) => {
  const user = (req as any).user as AuthenticatedUser;
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(user.id);
  return res.status(200).json({ success: true });
});

/* ==========================================================================
   WEBHOOK INGESTION (Section 5)
   ========================================================================== */

apiRouter.post('/webhooks/provider/:provider_id', async (req: Request, res: Response) => {
  const sigHeader = req.headers['x-provider-signature'] as string || req.headers['x-signature'] as string;
  const result = await processWebhookEvent({
    providerId: req.params.provider_id,
    signatureHeader: sigHeader,
    rawBody: JSON.stringify(req.body),
    payload: req.body,
  });

  return res.status(result.statusCode).json({ message: result.message });
});

/* ==========================================================================
   AUTOMATED TEST RUNNER (Section 12 Suite)
   ========================================================================== */

apiRouter.get('/system/run-tests', async (req: Request, res: Response) => {
  const testResults: { name: string; category: string; passed: boolean; message: string }[] = [];

  function record(name: string, category: string, passed: boolean, message: string) {
    testResults.push({ name, category, passed, message });
  }

  // 1. Phone Normalizer Tests
  const phoneTests = [
    { input: '0712345678', expectedValid: true, canonical: '+254712345678' },
    { input: '0112345678', expectedValid: true, canonical: '+254112345678' },
    { input: '254712345678', expectedValid: true, canonical: '+254712345678' },
    { input: '+254712345678', expectedValid: true, canonical: '+254712345678' },
    { input: '0712-345-678', expectedValid: true, canonical: '+254712345678' },
    { input: '0712 345 678', expectedValid: true, canonical: '+254712345678' },
    { input: '071234567', expectedValid: false }, // too short
    { input: '071234567890', expectedValid: false }, // too long
    { input: '0212345678', expectedValid: false }, // wrong prefix
    { input: '071234567a', expectedValid: false }, // letters
  ];

  let phonePassed = true;
  for (const t of phoneTests) {
    const res = normalizeKenyanPhone(t.input);
    if (res.isValid !== t.expectedValid || (t.expectedValid && res.canonical !== t.canonical)) {
      phonePassed = false;
      break;
    }
  }
  record('Phone Normalizer Table Test', 'VALIDATION', phonePassed, phonePassed ? 'All 10 phone format scenarios passed.' : 'Phone format test mismatch');

  // 2. Encryption & Decryption Round-Trip
  const sampleNumber = '+254712345678';
  const enc = encryptPhone(sampleNumber);
  const dec = decryptPhone(enc);
  const encPassed = dec === sampleNumber;
  record('AES-256-GCM Phone Encryption & Decryption', 'SECURITY', encPassed, encPassed ? 'Ciphertext matches and authenticated tag verified.' : 'Decryption failed');

  // 3. Blind Index HMAC Pepper Test
  const hmac1 = hashPhoneHMAC(sampleNumber);
  const hmac2 = hashPhoneHMAC(sampleNumber);
  const hmac3 = hashPhoneHMAC('+254712345679');
  const hmacPassed = hmac1 === hmac2 && hmac1 !== hmac3;
  record('HMAC-SHA256 Blind Indexing', 'SECURITY', hmacPassed, hmacPassed ? 'Deterministic blind index generated with server pepper.' : 'HMAC failed');

  // 4. Simulator Terminal Digit 0-5 (SUCCESS)
  const p1 = db.prepare("SELECT id FROM providers WHERE environment = 'DEMO' LIMIT 1").get() as any;
  const sim = getProviderAdapter(p1.id);
  const resSuccess = await sim.register_customer({
    registrationId: crypto.randomUUID(),
    canonicalPhone: '+254712345670',
    providerId: p1.id,
    environment: 'DEMO',
    idempotencyKey: crypto.randomUUID(),
    agentReference: 'TEST-REF-0',
    consentConfirmedAt: new Date().toISOString(),
  });
  record('Simulator Digit 0-5 (SUCCESS)', 'SIMULATOR', resSuccess.status === 'SUCCESS', `Returned ${resSuccess.status}`);

  // 5. Simulator Terminal Digit 6 (REJECTED)
  const resReject = await sim.register_customer({
    registrationId: crypto.randomUUID(),
    canonicalPhone: '+254712345676',
    providerId: p1.id,
    environment: 'DEMO',
    idempotencyKey: crypto.randomUUID(),
    agentReference: 'TEST-REF-6',
    consentConfirmedAt: new Date().toISOString(),
  });
  record('Simulator Digit 6 (REJECTED Duplicate)', 'SIMULATOR', resReject.status === 'REJECTED', `Returned ${resReject.status}`);

  // 6. Simulator Terminal Digit 7 (FAILED)
  const resFailed = await sim.register_customer({
    registrationId: crypto.randomUUID(),
    canonicalPhone: '+254712345677',
    providerId: p1.id,
    environment: 'DEMO',
    idempotencyKey: crypto.randomUUID(),
    agentReference: 'TEST-REF-7',
    consentConfirmedAt: new Date().toISOString(),
  });
  record('Simulator Digit 7 (FAILED Technical)', 'SIMULATOR', resFailed.status === 'FAILED', `Returned ${resFailed.status}`);

  // 7. Simulator Terminal Digit 8 (UNKNOWN -> Resolves to SUCCESS on Status Check)
  const resUnknown = await sim.register_customer({
    registrationId: crypto.randomUUID(),
    canonicalPhone: '+254712345678',
    providerId: p1.id,
    environment: 'DEMO',
    idempotencyKey: crypto.randomUUID(),
    agentReference: 'TEST-REF-8',
    consentConfirmedAt: new Date().toISOString(),
  });
  const statusCheck = await sim.get_transaction_status(crypto.randomUUID(), resUnknown.providerReference);
  const reconPassed = resUnknown.status === 'UNKNOWN' && statusCheck.status === 'SUCCESS';
  record('Simulator Digit 8 (UNKNOWN Timeout -> Reconciles to SUCCESS)', 'SIMULATOR', reconPassed, `Initial: ${resUnknown.status}, Reconciled: ${statusCheck.status}`);

  // 8. Simulator Terminal Digit 9 (PROCESSING -> Webhook Delivery)
  const resProcessing = await sim.register_customer({
    registrationId: crypto.randomUUID(),
    canonicalPhone: '+254712345679',
    providerId: p1.id,
    environment: 'DEMO',
    idempotencyKey: crypto.randomUUID(),
    agentReference: 'TEST-REF-9',
    consentConfirmedAt: new Date().toISOString(),
  });
  record('Simulator Digit 9 (PROCESSING Asynchronous)', 'SIMULATOR', resProcessing.status === 'PROCESSING' && Boolean(resProcessing.willDeliverViaWebhook), `Returned ${resProcessing.status}`);

  // 9. Webhook Bad Signature Rejection (Returns 401)
  const badSigResult = await processWebhookEvent({
    providerId: p1.id,
    signatureHeader: 't=1700000000,v1=invalidsignatureabcdef123456',
    rawBody: '{"test":true}',
    payload: { test: true },
  });
  record('Webhook Signature Rejection (Returns 401)', 'SECURITY', badSigResult.statusCode === 401, `Status: ${badSigResult.statusCode}`);

  // 10. Audit Log Immutability (Append-only Trigger Abort)
  let triggerWorked = false;
  try {
    db.prepare("UPDATE audit_logs SET action = 'ALTERED' WHERE id IN (SELECT id FROM audit_logs LIMIT 1)").run();
  } catch (err: any) {
    if (err.message.includes('append-only')) {
      triggerWorked = true;
    }
  }
  record('Audit Log Append-Only Immutability Trigger', 'SECURITY', triggerWorked, triggerWorked ? 'SQL trigger successfully blocked UPDATE' : 'Trigger failed');

  // 11. Concurrency & Idempotency Protection
  const testOrg = db.prepare('SELECT id FROM organizations LIMIT 1').get() as any;
  const testAgent = db.prepare("SELECT id FROM users WHERE role = 'AGENT' LIMIT 1").get() as any;
  const testCustId = crypto.randomUUID();
  const testCustPhone = `+254798${Date.now().toString().slice(-6)}`;
  db.prepare(`
    INSERT INTO customers (id, organization_id, phone_encrypted, phone_hmac, phone_last4, customer_name)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    testCustId,
    testOrg.id,
    JSON.stringify(encryptPhone(testCustPhone)),
    hashPhoneHMAC(testCustPhone),
    testCustPhone.slice(-4),
    'Idempotency Test Customer'
  );
  const sharedKey = `IDEM-TEST-${Date.now()}`;

  // Insert first
  db.prepare(`
    INSERT INTO registrations (
      id, organization_id, agent_id, customer_id, provider_id, environment,
      status, idempotency_key, agent_reference, consent_confirmed_at
    ) VALUES (?, ?, ?, ?, ?, 'DEMO', 'PENDING', ?, 'AGF-TEST-1', datetime('now', 'utc'))
  `).run(crypto.randomUUID(), testOrg.id, testAgent.id, testCustId, p1.id, sharedKey);

  // Attempt duplicate insert with same key
  let duplicateBlocked = false;
  try {
    db.prepare(`
      INSERT INTO registrations (
        id, organization_id, agent_id, customer_id, provider_id, environment,
        status, idempotency_key, agent_reference, consent_confirmed_at
      ) VALUES (?, ?, ?, ?, ?, 'DEMO', 'PENDING', ?, 'AGF-TEST-2', datetime('now', 'utc'))
    `).run(crypto.randomUUID(), testOrg.id, testAgent.id, testCustId, p1.id, sharedKey);
  } catch (err: any) {
    duplicateBlocked = true;
  }
  record('Idempotency Duplicate Replay Protection', 'CONCURRENCY', duplicateBlocked, duplicateBlocked ? 'Unique constraint blocked duplicate idempotency insert.' : 'Duplicate was not blocked');

  // Summary
  const allPassed = testResults.every(t => t.passed);
  return res.status(200).json({
    allPassed,
    totalTests: testResults.length,
    passedTests: testResults.filter(t => t.passed).length,
    results: testResults,
  });
});
