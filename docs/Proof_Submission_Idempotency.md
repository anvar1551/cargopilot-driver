> Historical implementation/evidence baseline. Current My work uses the restricted driver-work/proof-capability preflight, not shipment.update or generic order detail. Durable submission/file safeguards remain. See [My_Work_Integration.md](My_Work_Integration.md) for current contracts and remaining native/device limits.

# Durable proof retry follow-up

Baseline driver checkpoint: 61391e5ae8692cf1a6c4e5b6f9283b7041820853. Backend baseline: e6338dcbbc6726ae7210044e00d06b43fba5c3cc. This follow-up remains uncommitted; Driver_Proof_Compatibility.md describes the prior checkpoint's no-replay policy.

New intents persist their original submissionId and local photo MD5 integrity value. They retain original context, photo reference, signature strokes, signer and capture time across explicit retries/restarts. Backend SHA-256 fingerprints and current authorization are authoritative; MD5 is only a local file-change check. The driver verifies GET /api/orders/:id/proof-submission-capability contract proof-submission-v1 after current parent/assignment checks before sending. Without that verified backend contract it sends nothing. Backend migration/server must precede this client.

Attempted retries use the same ID/content, never a new intent or photo. A successful backend response must echo that ID, parent/stage, both attachment keys and server receipt time. Confirmation must persist locally. Uncertain/malformed/late responses retain attempted state. Removed permission, changed identity, changed file or wrong order suppresses replay. Preflight-rejected work may be explicitly rechecked using the same intent. HTTP automatic retry and background proof synchronization remain disabled.

Pre-contract v3 attempted records lack the new identity/integrity fields and remain quarantined without reassignment. V2 and unowned records/files remain untouched. Native PNG conversion and bounded server stroke rasterization are unchanged. Client capture and server receipt timestamps stay separately labelled. No payment, cash payload or presence changes; no dependencies added.

Confirmed identical retries are resolved by the backend durable receipt after fresh authorization. Accepted/stored incomplete server work returns 409 reconciliation-required, with no blind storage replay. Users must retain the original intent and involve support; automated partial-storage repair/cancellation is not implemented. Distinct submission IDs are not semantically deduplicated across devices. Deployment rollback must keep receipt enforcement or disable submission.

Changed files: lib/proof-intent.ts, lib/proof-storage.ts, components/delivery/DeliveryConfirmationCard.tsx, tests/proof-intent.test.cjs and this report.

Validation: node --test tests/proof-intent.test.cjs passed 24 cases; the affected actual native adapter case passed again after adding absent-capability coverage. No-emit type checking and focused ESLint passed. These are actual client module tests with mocked native/storage/network APIs, including restart, stable intent, revoked retry, changed file, concurrency, context switch, late response and ambiguous confirmation. No device PNG export, real SecureStore restart or live HTTP verification was performed. Earlier unchanged membership/cash/image-source evidence is reused.

Backend companion report documents 71 migrations and focused disposable PostgreSQL evidence with mocked S3. Real S3 recovery, native/device validation, platform SecureStore limits, orphan capture files, refresh/revocation races and all earlier release gates remain open. No push, deployment or existing-service access.
