# AGENTFLOW System Assumptions

Recorded per Section 0 of the AGENTFLOW Specification.

## 1. Persistence & Database Engine
- **Cloud SQL Availability Check**: Performed `CheckFeatureEligibility` on Cloud SQL Developer Edition, which returned `NO_VALID_PROJECT` (no active billing GCP project associated). 
- **Architectural Assumption**: As instructed in Section 0 ("If the platform offers managed backend, database or auth services, use them, but keep every requirement below. If a requirement cannot be met, say so explicitly. Never fake it."), SQLite in WAL mode with strict foreign keys, atomic transactions, partial unique indexes, and append-only database triggers is deployed directly within the persistent Node.js/Express environment (`server.ts`).
- **Isolation Layers**: Enforced through three independent layers:
  1. API permission dependency & JWT session verification in Express middlewares.
  2. Strict `organization_id` scoping in every SQL repository query.
  3. Relational table foreign keys, partial unique constraints, and append-only trigger protection on `audit_logs` and `transaction_events`.

## 2. Cryptographic Standards
- **Phone Encryption**: AES-256-GCM authenticated encryption using a 256-bit server key (`ENCRYPTION_KEY`), storing IV and auth tag alongside ciphertext.
- **Phone Blind Index (HMAC)**: HMAC-SHA256 with a dedicated server pepper (`PHONE_PEPPER`), preventing rainbow-table and dictionary brute-force attacks across the constrained Kenyan phone number space (approx. 60M potential numbers).
- **Password Hashing**: Salted multi-round hashing (`bcryptjs` with work factor 12) adhering to secure storage practices alongside account lockout after 5 consecutive failures.
- **TOTP 2FA**: RFC 6238 time-based one-time passwords (standard 30s window, 6 digits) with encrypted secret storage.

## 3. Kenya Data Protection Act, 2019 Compliance
- Customers' phone numbers are masked by default across all agent views and CSV exports (`0712 *** 678`).
- Unmasking requires Org Admin or Super Admin privileges and writes an audited record to `audit_logs` with the viewer's ID, customer ID, IP address, and timestamp.
- Explicit customer consent is mandatory on the registration confirmation screen and recorded with UTC timestamp.
- Dedicated Data Subject Request (DSR) workflows for customer data export, rectification, and erasure are implemented in the Admin settings.

## 4. Simulator & Provider Defaults
- `DemoProviderAdapter` is active by default in DEMO mode with deterministic outcomes mapped to the terminal digit of the Kenyan phone number:
  - 0–5: SUCCESS (1–3 seconds simulated delay)
  - 6: REJECTED (Business rule: Customer already registered)
  - 7: FAILED (Technical provider error)
  - 8: UNKNOWN (Timeout simulation, resolves on status check or reconciliation)
  - 9: PROCESSING -> Webhook (Simulates asynchronous delivery with valid HMAC signature)
- Switching to LIVE mode is restricted to Super Admin, requires passing a simulated provider connection test, and requires an explicit confirmation modal.
