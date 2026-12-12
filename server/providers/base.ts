export interface ProviderRegistrationRequest {
  registrationId: string;
  canonicalPhone: string;
  providerId: string;
  environment: 'DEMO' | 'SANDBOX' | 'LIVE';
  idempotencyKey: string;
  agentReference: string;
  customerName?: string;
  referenceField?: string;
  consentConfirmedAt: string;
}

export interface ProviderRegistrationResult {
  status: 'SUCCESS' | 'REJECTED' | 'FAILED' | 'UNKNOWN' | 'PROCESSING';
  providerReference: string;
  safeMessage: string;
  errorCode?: string;
  errorCategory?: string;
  rawResponseMetadata?: Record<string, unknown>;
  willDeliverViaWebhook?: boolean;
}

export interface ProviderStatusResult {
  status: 'SUCCESS' | 'REJECTED' | 'FAILED' | 'PROCESSING' | 'UNKNOWN';
  providerReference: string;
  safeMessage: string;
  rawResponseMetadata?: Record<string, unknown>;
}

export abstract class ProviderAdapter {
  protected providerId: string;
  protected config: Record<string, unknown>;
  protected secretRef?: string;

  constructor(providerId: string, config: Record<string, unknown> = {}, secretRef?: string) {
    this.providerId = providerId;
    this.config = config;
    this.secretRef = secretRef;
  }

  abstract authenticate(): Promise<boolean>;
  abstract register_customer(request: ProviderRegistrationRequest): Promise<ProviderRegistrationResult>;
  abstract get_transaction_status(transactionId: string, providerReference?: string): Promise<ProviderStatusResult>;
  abstract parse_provider_response(rawResponse: unknown): ProviderRegistrationResult;
  abstract validate_provider_response(response: ProviderRegistrationResult): boolean;
  abstract handle_provider_timeout(transactionId: string): Promise<ProviderStatusResult>;
}
