import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {
  hashPasswordSync,
  encryptPhone,
  hashPhoneHMAC,
  normalizeKenyanPhone,
} from './crypto.ts';

const DB_PATH = process.env.DATABASE_FILE || path.resolve(process.cwd(), 'agentflow.db');

export const db = new Database(DB_PATH);

// Enable WAL mode and foreign keys for high concurrency and relational integrity
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase() {
  db.exec(`
    -- Organizations
    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      contact_email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    );

    -- Branches
    CREATE TABLE IF NOT EXISTS branches (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    );

    -- Users (Agents, Org Admins, Super Admins)
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('AGENT', 'ORG_ADMIN', 'SUPER_ADMIN')),
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
      account_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(account_status IN ('ACTIVE', 'SUSPENDED', 'PENDING_SETUP')),
      totp_secret_encrypted TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      daily_limit INTEGER NOT NULL DEFAULT 100,
      failed_login_count INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      last_login_at TEXT,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    );

    -- Customers (Encrypted PII, blind index HMAC, last 4 digits)
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      phone_encrypted TEXT NOT NULL,
      phone_hmac TEXT NOT NULL,
      phone_last4 TEXT NOT NULL,
      customer_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    );
    CREATE INDEX IF NOT EXISTS idx_cust_org_hmac ON customers(organization_id, phone_hmac);

    -- Providers (DEMO, SANDBOX, LIVE)
    CREATE TABLE IF NOT EXISTS providers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      integration_type TEXT NOT NULL CHECK(integration_type IN ('DEMO', 'REST', 'GATEWAY', 'WEBHOOK')),
      environment TEXT NOT NULL CHECK(environment IN ('DEMO', 'SANDBOX', 'LIVE')),
      config_json TEXT NOT NULL DEFAULT '{}',
      secret_ref TEXT,
      connection_status TEXT NOT NULL DEFAULT 'CONNECTED' CHECK(connection_status IN ('CONNECTED', 'DEGRADED', 'DISCONNECTED')),
      last_health_check_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
      webhook_secret TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    );

    -- Registrations (Core state machine)
    CREATE TABLE IF NOT EXISTS registrations (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
      agent_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      environment TEXT NOT NULL CHECK(environment IN ('DEMO', 'SANDBOX', 'LIVE')),
      is_simulated INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL CHECK(status IN ('PENDING', 'PROCESSING', 'SUCCESS', 'REJECTED', 'FAILED', 'UNKNOWN')),
      idempotency_key TEXT NOT NULL,
      provider_reference TEXT,
      agent_reference TEXT NOT NULL,
      error_code TEXT,
      error_category TEXT,
      safe_message TEXT,
      customer_name TEXT,
      reference_field TEXT,
      consent_confirmed_at TEXT NOT NULL,
      submitted_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
      completed_at TEXT,
      poll_count INTEGER NOT NULL DEFAULT 0,
      last_polled_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    );

    -- Partial unique index for active registration duplicates (Section 4.4)
    CREATE UNIQUE INDEX IF NOT EXISTS idx_active_registrations 
    ON registrations (provider_id, environment, customer_id) 
    WHERE status IN ('PENDING', 'PROCESSING', 'UNKNOWN', 'SUCCESS');

    -- Unique idempotency key per organization (Section 4.4)
    CREATE UNIQUE INDEX IF NOT EXISTS idx_reg_idempotency 
    ON registrations (organization_id, idempotency_key);

    CREATE INDEX IF NOT EXISTS idx_reg_org_created ON registrations(organization_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_reg_agent_created ON registrations(agent_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_reg_status_created ON registrations(status, created_at);

    -- Transaction Events (Append-only state machine ledger)
    CREATE TABLE IF NOT EXISTS transaction_events (
      id TEXT PRIMARY KEY,
      registration_id TEXT NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      event_type TEXT NOT NULL,
      safe_response_metadata TEXT,
      event_timestamp TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    );

    -- Audit Logs (Append-only with SHA256 tamper-evident hash chain)
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      outcome TEXT NOT NULL DEFAULT 'SUCCESS',
      metadata TEXT,
      ip_address TEXT,
      user_agent TEXT,
      prev_hash TEXT,
      row_hash TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    );

    -- Webhook Events (Replay protection & signature audit)
    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      external_event_id TEXT NOT NULL,
      signature_valid INTEGER NOT NULL DEFAULT 1,
      payload_redacted TEXT,
      received_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
      processed_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
      UNIQUE(provider_id, external_event_id)
    );

    -- Notifications
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'INFO' CHECK(type IN ('INFO', 'SUCCESS', 'WARNING', 'ERROR')),
      is_read INTEGER NOT NULL DEFAULT 0,
      link TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    );

    -- Refresh Sessions
    CREATE TABLE IF NOT EXISTS refresh_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    );

    -- System Settings
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    );

    -- Enforce Append-Only triggers on audit_logs and transaction_events
    CREATE TRIGGER IF NOT EXISTS prevent_audit_logs_update
    BEFORE UPDATE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is append-only: updates are strictly forbidden');
    END;

    CREATE TRIGGER IF NOT EXISTS prevent_audit_logs_delete
    BEFORE DELETE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is append-only: deletes are strictly forbidden');
    END;

    CREATE TRIGGER IF NOT EXISTS prevent_tx_events_update
    BEFORE UPDATE ON transaction_events
    BEGIN
      SELECT RAISE(ABORT, 'transaction_events is append-only: updates are strictly forbidden');
    END;

    CREATE TRIGGER IF NOT EXISTS prevent_tx_events_delete
    BEFORE DELETE ON transaction_events
    BEGIN
      SELECT RAISE(ABORT, 'transaction_events is append-only: deletes are strictly forbidden');
    END;
  `);

  seedInitialData();
}

/**
 * Creates append-only audit log with SHA256 hash chaining
 */
export function recordAuditLog(params: {
  userId?: string | null;
  organizationId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  outcome?: 'SUCCESS' | 'FAILED' | 'BLOCKED';
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}) {
  const lastLog = db.prepare(`SELECT row_hash FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 1`).get() as { row_hash?: string } | undefined;
  const prevHash = lastLog?.row_hash || 'GENESIS_HASH_AGENTFLOW_2026';
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const metadataStr = params.metadata ? JSON.stringify(params.metadata) : null;
  
  // Row hash computation
  const rawString = `${id}|${params.userId || ''}|${params.action}|${params.resourceType}|${params.resourceId || ''}|${params.outcome || 'SUCCESS'}|${metadataStr || ''}|${now}|${prevHash}`;
  const rowHash = crypto.createHash('sha256').update(rawString).digest('hex');

  const stmt = db.prepare(`
    INSERT INTO audit_logs (id, user_id, organization_id, action, resource_type, resource_id, outcome, metadata, ip_address, user_agent, prev_hash, row_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    id,
    params.userId || null,
    params.organizationId || null,
    params.action,
    params.resourceType,
    params.resourceId || null,
    params.outcome || 'SUCCESS',
    metadataStr,
    params.ipAddress || null,
    params.userAgent || null,
    prevHash,
    rowHash,
    now
  );
  return id;
}

/**
 * Inserts transaction event in the same DB transaction as registration update
 */
export function recordTransactionEvent(params: {
  registrationId: string;
  previousStatus: string | null;
  newStatus: string;
  eventType: string;
  safeResponseMetadata?: Record<string, unknown>;
}) {
  const id = crypto.randomUUID();
  const metaStr = params.safeResponseMetadata ? JSON.stringify(params.safeResponseMetadata) : null;
  db.prepare(`
    INSERT INTO transaction_events (id, registration_id, previous_status, new_status, event_type, safe_response_metadata, event_timestamp)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now', 'utc'))
  `).run(id, params.registrationId, params.previousStatus, params.newStatus, params.eventType, metaStr);
}

/**
 * Seed initial demo data per Section 2 & 11
 */
function seedInitialData() {
  const orgCount = db.prepare('SELECT count(*) as count FROM organizations').get() as { count: number };
  if (orgCount.count > 0) return;

  console.log('[DB] Seeding initial DEMO organizations, users, providers, and sample registrations...');

  const orgId = crypto.randomUUID();
  db.prepare(`
    INSERT INTO organizations (id, name, code, contact_email, status)
    VALUES (?, 'Apex Telecom Africa', 'APEX-KE', 'admin@apextelecom.co.ke', 'ACTIVE')
  `).run(orgId);

  const branchId = crypto.randomUUID();
  db.prepare(`
    INSERT INTO branches (id, organization_id, name, status)
    VALUES (?, ?, 'Nairobi Central Hub', 'ACTIVE')
  `).run(branchId, orgId);

  // Users
  const superAdminId = crypto.randomUUID();
  const orgAdminId = crypto.randomUUID();
  const agent1Id = crypto.randomUUID();
  const agent2Id = crypto.randomUUID();

  const defaultPasswordHash = hashPasswordSync('Admin@12345');
  const agentPasswordHash = hashPasswordSync('Agent@12345');

  // Super Admin
  db.prepare(`
    INSERT INTO users (id, full_name, email, username, password_hash, role, organization_id, branch_id, account_status, must_change_password)
    VALUES (?, 'Alice Kamau (Super Admin)', 'superadmin@agentflow.io', 'superadmin', ?, 'SUPER_ADMIN', ?, ?, 'ACTIVE', 0)
  `).run(superAdminId, defaultPasswordHash, orgId, branchId);

  // Org Admin
  db.prepare(`
    INSERT INTO users (id, full_name, email, username, password_hash, role, organization_id, branch_id, account_status, must_change_password)
    VALUES (?, 'Brian Ochieng (Org Admin)', 'admin@apextelecom.co.ke', 'orgadmin', ?, 'ORG_ADMIN', ?, ?, 'ACTIVE', 0)
  `).run(orgAdminId, defaultPasswordHash, orgId, branchId);

  // Agents
  db.prepare(`
    INSERT INTO users (id, full_name, email, username, password_hash, role, organization_id, branch_id, account_status, daily_limit, must_change_password)
    VALUES (?, 'Grace Mwangi', 'grace.mwangi@apextelecom.co.ke', 'agent.mwangi', ?, 'AGENT', ?, ?, 'ACTIVE', 150, 0)
  `).run(agent1Id, agentPasswordHash, orgId, branchId);

  db.prepare(`
    INSERT INTO users (id, full_name, email, username, password_hash, role, organization_id, branch_id, account_status, daily_limit, must_change_password)
    VALUES (?, 'Daniel Otieno', 'daniel.otieno@apextelecom.co.ke', 'agent.otieno', ?, 'AGENT', ?, ?, 'ACTIVE', 100, 0)
  `).run(agent2Id, agentPasswordHash, orgId, branchId);

  // Providers
  const p1Id = crypto.randomUUID();
  const p2Id = crypto.randomUUID();
  const p3Id = crypto.randomUUID();

  db.prepare(`
    INSERT INTO providers (id, name, integration_type, environment, connection_status, webhook_secret, config_json)
    VALUES 
      (?, 'Safaricom Direct Onboard', 'DEMO', 'DEMO', 'CONNECTED', 'whsec_safaricom_demo_secret_2026', '{"timeoutConnectSec": 5, "timeoutReadSec": 15}'),
      (?, 'Airtel KYC Gateway', 'DEMO', 'DEMO', 'CONNECTED', 'whsec_airtel_demo_secret_2026', '{"timeoutConnectSec": 5, "timeoutReadSec": 15}'),
      (?, 'Telkom Identity Network', 'REST', 'SANDBOX', 'CONNECTED', 'whsec_telkom_demo_secret_2026', '{"timeoutConnectSec": 5, "timeoutReadSec": 15}')
  `).run(p1Id, p2Id, p3Id);

  // Seed sample customers & registrations for demonstration
  const samplePhones = [
    { num: '0712345670', name: 'John Kariuki', status: 'SUCCESS', delay: 1800, agent: agent1Id, provider: p1Id },
    { num: '0722998811', name: 'Mary Wanjiku', status: 'SUCCESS', delay: 2400, agent: agent1Id, provider: p1Id },
    { num: '0733445522', name: 'Joseph Kiprono', status: 'SUCCESS', delay: 1200, agent: agent2Id, provider: p2Id },
    { num: '0715667786', name: 'Faith Chebet', status: 'REJECTED', reason: 'Customer already registered on provider network', agent: agent1Id, provider: p1Id },
    { num: '0718889907', name: 'Samuel Mutua', status: 'FAILED', reason: 'Technical provider communication failure', agent: agent2Id, provider: p2Id },
    { num: '0720123458', name: 'Esther Nyambura', status: 'UNKNOWN', reason: 'Provider ACK timeout; awaiting status check', agent: agent1Id, provider: p1Id },
  ];

  for (const s of samplePhones) {
    const norm = normalizeKenyanPhone(s.num);
    if (!norm.canonical) continue;

    const enc = JSON.stringify(encryptPhone(norm.canonical));
    const hmac = hashPhoneHMAC(norm.canonical);
    const last4 = norm.canonical.slice(-4);
    const custId = crypto.randomUUID();

    db.prepare(`
      INSERT INTO customers (id, organization_id, phone_encrypted, phone_hmac, phone_last4, customer_name)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(custId, orgId, enc, hmac, last4, s.name);

    const regId = crypto.randomUUID();
    const idem = crypto.randomUUID();
    const pRef = `PRV-${Date.now().toString().slice(-6)}-${Math.floor(1000 + Math.random() * 9000)}`;
    const aRef = `AGF-${s.status === 'SUCCESS' ? 'OK' : 'FL'}-${Math.floor(10000 + Math.random() * 90000)}`;

    const submitted = new Date(Date.now() - 3600000 * 2).toISOString();
    const completed = s.status !== 'PROCESSING' && s.status !== 'PENDING'
      ? new Date(Date.now() - 3600000 * 2 + (s.delay || 2000)).toISOString()
      : null;

    db.prepare(`
      INSERT INTO registrations (
        id, organization_id, branch_id, agent_id, customer_id, provider_id, environment,
        is_simulated, status, idempotency_key, provider_reference, agent_reference,
        safe_message, customer_name, consent_confirmed_at, submitted_at, completed_at
      )
      VALUES (?, ?, ?, ?, ?, ?, 'DEMO', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      regId, orgId, branchId, s.agent, custId, s.provider,
      s.status, idem, pRef, aRef,
      s.reason || 'Customer registration completed successfully',
      s.name, submitted, submitted, completed
    );

    recordTransactionEvent({
      registrationId: regId,
      previousStatus: 'PENDING',
      newStatus: 'PROCESSING',
      eventType: 'SUBMITTED_TO_PROVIDER',
      safeResponseMetadata: { message: 'Registration dispatched' },
    });

    if (s.status !== 'PENDING' && s.status !== 'PROCESSING') {
      recordTransactionEvent({
        registrationId: regId,
        previousStatus: 'PROCESSING',
        newStatus: s.status,
        eventType: s.status === 'SUCCESS' ? 'PROVIDER_SUCCESS' : 'PROVIDER_RESULT',
        safeResponseMetadata: { providerReference: pRef, code: s.status },
      });
    }
  }

  // System Settings default
  db.prepare(`
    INSERT OR REPLACE INTO system_settings (key, value)
    VALUES 
      ('maintenance_mode', 'false'),
      ('maintenance_message', 'Scheduled system upgrade in progress'),
      ('retention_days', '365'),
      ('default_agent_daily_limit', '100'),
      ('require_totp_admin', 'true')
  `).run();

  // Notification for agent
  db.prepare(`
    INSERT INTO notifications (id, user_id, organization_id, title, message, type)
    VALUES (?, ?, ?, 'Welcome to AGENTFLOW', 'DEMO simulation environment is active. Begin customer registrations using live Kenyan mobile numbers.', 'INFO')
  `).run(crypto.randomUUID(), agent1Id, orgId);

  // Initial audit log
  recordAuditLog({
    userId: superAdminId,
    organizationId: orgId,
    action: 'SYSTEM_INITIALIZED',
    resourceType: 'SYSTEM',
    outcome: 'SUCCESS',
    metadata: { mode: 'DEMO', seed: true },
  });

  console.log('[DB] Seeding completed.');
}
