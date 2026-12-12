import {
  ProviderAdapter,
  ProviderRegistrationRequest,
  ProviderRegistrationResult,
  ProviderStatusResult,
} from './base.ts';

/**
 * Generic REST Adapter skeleton
 * Configurable with endpoints, headers, and field mapping in provider config.
 * Per Section 1 & Section 5: Disabled until real authorized written provider specification exists.
 */
export class GenericRestAdapter extends ProviderAdapter {
  async authenticate(): Promise<boolean> {
    if (this.config.disabled || !this.secretRef) {
      return false;
    }
    return true;
  }

  async register_customer(request: ProviderRegistrationRequest): Promise<ProviderRegistrationResult> {
    if (this.config.disabled || !this.secretRef) {
      throw new Error(
        'GenericRestAdapter is inactive: Real provider integration requires official written authorization and production API credentials.'
      );
    }

    // In a live integration, this calls the authorized carrier HTTPS gateway
    return {
      status: 'PROCESSING',
      providerReference: `REST-${Date.now()}`,
      safeMessage: 'Request forwarded to carrier gateway.',
    };
  }

  async get_transaction_status(transactionId: string, providerReference?: string): Promise<ProviderStatusResult> {
    return {
      status: 'UNKNOWN',
      providerReference: providerReference || `REST-${transactionId}`,
      safeMessage: 'Status check pending.',
    };
  }

  parse_provider_response(rawResponse: unknown): ProviderRegistrationResult {
    return rawResponse as ProviderRegistrationResult;
  }

  validate_provider_response(response: ProviderRegistrationResult): boolean {
    return Boolean(response?.status);
  }

  async handle_provider_timeout(transactionId: string): Promise<ProviderStatusResult> {
    return {
      status: 'UNKNOWN',
      providerReference: `TIMEOUT-${transactionId}`,
      safeMessage: 'Provider read timeout encountered.',
    };
  }
}
