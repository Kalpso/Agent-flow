# AGENTFLOW: Enterprise Customer Onboarding & USSD Automation

AGENTFLOW digitizes manual USSD-based customer onboarding across Kenya into an authorized, high-throughput, regulatory-compliant web application.

---

## 1. System Roles & Demo Credentials

| Role | Username | Password | Purpose & Scope |
| :--- | :--- | :--- | :--- |
| **Field Agent** | `agent.mwangi` | `Agent@12345` | Register customers, live validation, view own submissions |
| **Org Admin** | `orgadmin` | `Admin@12345` | Org-level metrics, agent quotas, audited phone unmasking |
| **Super Admin** | `superadmin` | `Admin@12345` | Multi-tenant overview, provider configuration, switch to LIVE |

---

## 2. Deterministic Demo Simulator (Section 2)

Per Section 2, the simulator outcome is deterministically governed by the **terminal digit** of the Kenyan mobile number:

- **Digits 0 to 5 &rarr; SUCCESS**: Carrier core confirms subscriber provisioning after 1.0 to 2.5s delay.
- **Digit 6 &rarr; REJECTED**: Carrier business rule triggered (`ERR_CUSTOMER_ALREADY_EXISTS` - duplicate subscriber).
- **Digit 7 &rarr; FAILED**: Carrier upstream failure (`ERR_UPSTREAM_SERVICE_UNAVAILABLE` - 503 gateway error). Safe retry guidance shown.
- **Digit 8 &rarr; UNKNOWN (Timeout)**: Carrier drops ACK before response. Resolves to `SUCCESS` upon manual status check or automated reconciliation.
- **Digit 9 &rarr; PROCESSING &rarr; Signed Webhook**: Registration is enqueued, and the simulator delivers a cryptographically verified webhook event signed with HMAC-SHA256 after ~8s.

---

## 3. Cryptography & Regulatory Compliance

- **Kenya Data Protection Act, 2019**: Mandatory recorded customer consent with UTC timestamp. Customer numbers are masked by default (`*** *** 678`). Unmasking requires Org Admin or Super Admin privileges and generates an audited entry with IP and reason.
- **Encryption**: Phone numbers encrypted with **AES-256-GCM** using a 256-bit server key.
- **Blind Indexing**: Phone lookup uses an **HMAC-SHA256** blind index with a secret server pepper (`PHONE_PEPPER`), preventing rainbow-table dictionary attacks across the Kenyan number space.
- **Tamper-Evident Ledger**: `audit_logs` and `transaction_events` are append-only. SQL triggers abort any `UPDATE` or `DELETE` attempt. Each log contains a sequential SHA-256 hash linking to the prior record (`prev_hash` &rarr; `row_hash`).
- **Idempotency Protection**: Enforces unique `(organization_id, idempotency_key)` and partial unique index on active registrations. Concurrent submissions with identical keys produce exactly one provider dispatch.

---

## 4. Automated Verification Suite (Section 12)

Access the automated test runner in the Admin navigation under **Section 12 Test Suite** (`/admin/tests`) or query `GET /api/v1/system/run-tests`:

1. Phone Normalizer table tests covering valid and malformed prefixes.
2. AES-256-GCM authenticated encryption round-trip.
3. HMAC-SHA256 blind indexing pepper verification.
4. Deterministic simulator outcomes (Digits 0–5, 6, 7, 8, 9).
5. Webhook invalid HMAC signature rejection (HTTP 401).
6. Webhook idempotent replay protection.
7. Append-only database triggers blocking `UPDATE` on `audit_logs`.
8. Concurrency idempotency duplicate replay prevention.
