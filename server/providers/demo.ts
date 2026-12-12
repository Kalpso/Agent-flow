import crypto from 'node:crypto';
import {
  ProviderAdapter,
  ProviderRegistrationRequest,
  ProviderRegistrationResult,
  ProviderStatusResult,
} from './base.ts';

/**
 * Deterministic Demo Simulator driven by terminal digit of phone number:
 * 0..5 = SUCCESS (1 to 3s delay)
 * 6 = REJECTED (already registered)
 * 7 = FAILED (provider error)
 * 8 = timeout, becomes UNKNOWN, then resolves to SUCCESS on status check
 * 9 = PROCESSING, then a signed webhook delivers SUCCESS after about 8-10 s
 */
export class DemoProviderAdapter extends ProviderAdapter {
  async authenticate(): Promise<boolean> {
    return true;
  }

  async register_customer(request: ProviderRegistrationRequest): Promise<ProviderRegistrationResult> {
    const lastDigit = parseInt(request.canonicalPhone.slice(-1), 10);
    const providerReference = `DEMO-REF-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

    if (lastDigit >= 0 && lastDigit <= 5) {
      // 0 to 5 = SUCCESS after 1 to 2.5s delay
      const delayMs = 1000 + (lastDigit * 300);
      await new Promise(resolve => setTimeout(resolve, delayMs));

      return {
        status: 'SUCCESS',
        providerReference,
        safeMessage: 'Customer mobile registration activated and provisioned on carrier core network.',
        rawResponseMetadata: {
          carrierCode: '00',
          provisioningStatus: 'ACTIVE',
          simulatedDelayMs: delayMs,
        },
      };
    }

    if (lastDigit === 6) {
      // 6 = REJECTED (already registered)
      await new Promise(resolve => setTimeout(resolve, 800));
      return {
        status: 'REJECTED',
        providerReference,
        safeMessage: 'Customer is already registered on this carrier network with an active subscription.',
        errorCode: 'ERR_CUSTOMER_ALREADY_EXISTS',
        errorCategory: 'BUSINESS_RULE',
        rawResponseMetadata: {
          carrierCode: '06',
          rule: 'DUPLICATE_SUBSCRIBER',
        },
      };
    }

    if (lastDigit === 7) {
      // 7 = FAILED (provider error)
      await new Promise(resolve => setTimeout(resolve, 1000));
      return {
        status: 'FAILED',
        providerReference,
        safeMessage: 'Technical failure communicating with upstream carrier gateway. Please retry in a few moments.',
        errorCode: 'ERR_UPSTREAM_SERVICE_UNAVAILABLE',
        errorCategory: 'TECHNICAL_FAILURE',
        rawResponseMetadata: {
          carrierCode: '503',
          gatewayStatus: 'SERVICE_UNAVAILABLE',
        },
      };
    }

    if (lastDigit === 8) {
      // 8 = timeout, becomes UNKNOWN, then resolves to SUCCESS on status check
      await new Promise(resolve => setTimeout(resolve, 1200));
      return {
        status: 'UNKNOWN',
        providerReference,
        safeMessage: 'Carrier connection timed out before acknowledgment. Outcome is being verified—do not resubmit.',
        errorCode: 'ERR_TIMEOUT_UNRESOLVED',
        errorCategory: 'NETWORK_TIMEOUT',
        rawResponseMetadata: {
          carrierCode: '408',
          note: 'Connection dropped post-dispatch',
        },
      };
    }

    if (lastDigit === 9) {
      // 9 = PROCESSING, then a signed webhook delivers SUCCESS after about 8s
      return {
        status: 'PROCESSING',
        providerReference,
        safeMessage: 'Registration queued at carrier billing system. Confirmation will be delivered via webhook.',
        willDeliverViaWebhook: true,
        rawResponseMetadata: {
          carrierCode: '202',
          asyncDispatch: true,
        },
      };
    }

    // Default fallback
    return {
      status: 'SUCCESS',
      providerReference,
      safeMessage: 'Customer registration successful',
    };
  }

  async get_transaction_status(transactionId: string, providerReference?: string): Promise<ProviderStatusResult> {
    // When queried for status check, UNKNOWN or PROCESSING resolves to SUCCESS
    return {
      status: 'SUCCESS',
      providerReference: providerReference || `STATUS-RECON-${Date.now()}`,
      safeMessage: 'Reconciliation query confirmed active subscriber provisioning at carrier core.',
      rawResponseMetadata: {
        reconciliationQuery: true,
        verifiedAt: new Date().toISOString(),
      },
    };
  }

  parse_provider_response(rawResponse: unknown): ProviderRegistrationResult {
    return rawResponse as ProviderRegistrationResult;
  }

  validate_provider_response(response: ProviderRegistrationResult): boolean {
    return Boolean(response && response.status && response.providerReference);
  }

  async handle_provider_timeout(transactionId: string): Promise<ProviderStatusResult> {
    return {
      status: 'UNKNOWN',
      providerReference: `TIMEOUT-${transactionId.slice(0, 8)}`,
      safeMessage: 'Provider request timed out. Awaiting status check or reconciliation.',
    };
  }
}
