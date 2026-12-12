export type UserRole = 'AGENT' | 'ORG_ADMIN' | 'SUPER_ADMIN';

export interface User {
  id: string;
  fullName: string;
  email: string;
  username: string;
  role: UserRole;
  organizationId: string;
  branchId?: string | null;
  accountStatus: 'ACTIVE' | 'SUSPENDED' | 'PENDING_SETUP';
  dailyLimit: number;
  totpEnabled: boolean;
  lastLoginAt?: string | null;
  last_login_at?: string | null;
}

export interface Organization {
  name: string;
  code: string;
}

export type RegistrationStatus = 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'REJECTED' | 'FAILED' | 'UNKNOWN';

export interface RegistrationItem {
  id: string;
  status: RegistrationStatus;
  agent_reference: string;
  provider_reference?: string;
  provider_name: string;
  agent_name?: string;
  customer_name?: string;
  phone_masked: string;
  environment: 'DEMO' | 'SANDBOX' | 'LIVE';
  is_simulated: boolean;
  safe_message?: string;
  error_code?: string;
  error_category?: string;
  submitted_at: string;
  completed_at?: string;
  created_at: string;
}

export interface TransactionEvent {
  id: string;
  registration_id: string;
  previous_status: string | null;
  new_status: string;
  event_type: string;
  safe_response_metadata?: string | null;
  event_timestamp: string;
}

export interface ProviderItem {
  id: string;
  name: string;
  integration_type: 'DEMO' | 'REST' | 'GATEWAY' | 'WEBHOOK';
  environment: 'DEMO' | 'SANDBOX' | 'LIVE';
  connection_status: 'CONNECTED' | 'DEGRADED' | 'DISCONNECTED';
  last_health_check_at: string;
  created_at?: string;
}

export interface AuditLogItem {
  id: string;
  user_id?: string;
  user_name?: string;
  user_email?: string;
  action: string;
  resource_type: string;
  resource_id?: string;
  outcome: 'SUCCESS' | 'FAILED' | 'BLOCKED';
  metadata?: string;
  ip_address?: string;
  prev_hash?: string;
  row_hash?: string;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  is_read: number;
  link?: string;
  created_at: string;
}
