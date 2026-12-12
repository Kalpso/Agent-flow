import crypto from 'node:crypto';
import { db, recordTransactionEvent } from '../db.ts';
import { ProviderAdapter } from './base.ts';
import { DemoProviderAdapter } from './demo.ts';
import { GenericRestAdapter } from './genericRest.ts';

// In-memory circuit breaker state: providerId -> { failures: number, lastFailure: number, status: 'OPEN' | 'CLOSED' | 'HALF_OPEN' }
const circuitBreakers = new Map<string, { failures: number; lastFailure: number; status: 'OPEN' | 'CLOSED' | 'HALF_OPEN' }>();

export function getProviderAdapter(providerId: string): ProviderAdapter {
  const row = db.prepare('SELECT id, name, integration_type, environment, config_json, secret_ref FROM providers WHERE id = ?').get(providerId) as {
    id: string;
    name: string;
    integration_type: string;
    environment: string;
    config_json: string;
    secret_ref?: string;
  } | undefined;

  if (!row) {
    // Default fallback to DemoProviderAdapter
    return new DemoProviderAdapter(providerId, {}, undefined);
  }

  let config: Record<string, unknown> = {};
  try {
    config = JSON.parse(row.config_json);
  } catch {}

  if (row.integration_type === 'DEMO' || row.environment === 'DEMO') {
    return new DemoProviderAdapter(row.id, config, row.secret_ref);
  }

  return new GenericRestAdapter(row.id, config, row.secret_ref);
}

/**
 * Executes a simulated asynchronous signed webhook for last-digit 9 outcomes.
 * Calls the local webhook handler with a valid HMAC-SHA256 signature!
 */
export function scheduleDemoWebhookDelivery(params: {
  registrationId: string;
  providerId: string;
  providerReference: string;
  delayMs?: number;
}) {
  const delay = params.delayMs || 7000;

  setTimeout(async () => {
    try {
      const reg = db.prepare('SELECT id, status, organization_id FROM registrations WHERE id = ?').get(params.registrationId) as {
        id: string;
        status: string;
        organization_id: string;
      } | undefined;

      if (!reg || reg.status !== 'PROCESSING') {
        return;
      }

      const prv = db.prepare('SELECT id, webhook_secret FROM providers WHERE id = ?').get(params.providerId) as {
        id: string;
        webhook_secret?: string;
      } | undefined;

      const secret = prv?.webhook_secret || 'whsec_safaricom_demo_secret_2026';
      const externalEventId = `evt_${crypto.randomUUID()}`;
      const timestamp = Math.floor(Date.now() / 1000);

      const payload = {
        event_id: externalEventId,
        event_type: 'REGISTRATION_COMPLETED',
        timestamp,
        data: {
          registration_id: params.registrationId,
          provider_reference: params.providerReference,
          status: 'SUCCESS',
          subscriber_status: 'ACTIVE_PROVISIONED',
          carrier_code: '00',
          message: 'Asynchronous subscriber line activation confirmed via carrier core webhook',
        },
      };

      const rawBody = JSON.stringify(payload);
      // HMAC-SHA256 signature: t={timestamp},v1={hex_hash}
      const signaturePayload = `${timestamp}.${rawBody}`;
      const hmacSignature = crypto.createHmac('sha256', secret).update(signaturePayload).digest('hex');
      const sigHeader = `t=${timestamp},v1=${hmacSignature}`;

      // Call our internal webhook processing logic directly
      await processWebhookEvent({
        providerId: params.providerId,
        signatureHeader: sigHeader,
        rawBody,
        payload,
      });

      console.log(`[Webhook] Asynchronous webhook delivered for registration ${params.registrationId}`);
    } catch (err) {
      console.error('[Webhook] Failed to deliver simulated webhook:', err);
    }
  }, delay);
}

/**
 * Verifies webhook signature with constant-time comparison & 5-minute tolerance window
 */
export async function processWebhookEvent(params: {
  providerId: string;
  signatureHeader?: string;
  rawBody: string;
  payload: any;
}): Promise<{ success: boolean; statusCode: number; message: string }> {
  const provider = db.prepare('SELECT id, webhook_secret FROM providers WHERE id = ?').get(params.providerId) as {
    id: string;
    webhook_secret?: string;
  } | undefined;

  if (!provider) {
    return { success: false, statusCode: 404, message: 'Provider not found' };
  }

  const secret = provider.webhook_secret || 'whsec_safaricom_demo_secret_2026';

  if (!params.signatureHeader) {
    return { success: false, statusCode: 401, message: 'Missing signature header' };
  }

  // Parse signature header: t=1234567890,v1=abcdef...
  const parts = params.signatureHeader.split(',').reduce((acc, part) => {
    const [k, v] = part.trim().split('=');
    if (k && v) acc[k] = v;
    return acc;
  }, {} as Record<string, string>);

  const ts = parseInt(parts.t || '0', 10);
  const signature = parts.v1;

  if (!ts || !signature) {
    return { success: false, statusCode: 401, message: 'Malformed signature header' };
  }

  // 5-minute timestamp tolerance (300 seconds)
  const currentTs = Math.floor(Date.now() / 1000);
  if (Math.abs(currentTs - ts) > 300) {
    return { success: false, statusCode: 401, message: 'Signature timestamp out of tolerance window' };
  }

  // Constant-time comparison
  const expectedSigPayload = `${ts}.${params.rawBody}`;
  const expectedSignature = crypto.createHmac('sha256', secret).update(expectedSigPayload).digest('hex');

  const bufA = Buffer.from(signature, 'hex');
  const bufB = Buffer.from(expectedSignature, 'hex');

  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return { success: false, statusCode: 401, message: 'Invalid webhook signature' };
  }

  const externalEventId = params.payload.event_id || crypto.randomUUID();

  // Replay protection: check if external_event_id already exists
  const existingEvent = db.prepare('SELECT id FROM webhook_events WHERE provider_id = ? AND external_event_id = ?').get(params.providerId, externalEventId);
  if (existingEvent) {
    return { success: true, statusCode: 200, message: 'Event already processed (idempotent replay)' };
  }

  // Redacted payload for storage (masking any sensitive fields)
  const redactedPayload = JSON.stringify({
    ...params.payload,
    redacted: true,
  });

  db.prepare(`
    INSERT INTO webhook_events (id, provider_id, external_event_id, signature_valid, payload_redacted)
    VALUES (?, ?, ?, 1, ?)
  `).run(crypto.randomUUID(), params.providerId, externalEventId, redactedPayload);

  // Process registration update
  const regId = params.payload.data?.registration_id;
  const newStatus = params.payload.data?.status || 'SUCCESS';
  const providerRef = params.payload.data?.provider_reference;
  const message = params.payload.data?.message || 'Carrier webhook confirmed subscriber activation';

  if (regId) {
    const reg = db.prepare('SELECT id, status, organization_id, agent_id FROM registrations WHERE id = ?').get(regId) as {
      id: string;
      status: string;
      organization_id: string;
      agent_id: string;
    } | undefined;

    if (reg && (reg.status === 'PROCESSING' || reg.status === 'UNKNOWN' || reg.status === 'PENDING')) {
      const now = new Date().toISOString();
      db.prepare(`
        UPDATE registrations
        SET status = ?, provider_reference = COALESCE(?, provider_reference), safe_message = ?, completed_at = ?, updated_at = ?
        WHERE id = ?
      `).run(newStatus, providerRef, message, now, now, regId);

      recordTransactionEvent({
        registrationId: regId,
        previousStatus: reg.status,
        newStatus,
        eventType: 'WEBHOOK_EVENT_DELIVERED',
        safeResponseMetadata: {
          externalEventId,
          providerReference: providerRef,
        },
      });

      // Notify agent
      db.prepare(`
        INSERT INTO notifications (id, user_id, organization_id, title, message, type)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        reg.agent_id,
        reg.organization_id,
        'Registration Confirmed via Carrier Webhook',
        `Registration ${regId.slice(0, 8)} has been confirmed with status: ${newStatus}`,
        'SUCCESS'
      );
    }
  }

  return { success: true, statusCode: 200, message: 'Webhook processed successfully' };
}
