> Historical cash adapter baseline. My work does not expose the legacy collection adapter as a working DOM-06 action: it lacks the current obligation/offer/accept contract. Saved context-bound cash intents are preserved. Native Service Cash integration is a separate unavailable workflow; see [My_Work_Integration.md](My_Work_Integration.md).

# Driver cash containment

Backend authority: c648e430ef54cfc2f96bbe82fc56681b3085ab92; cash migration must be applied separately. Driver baseline a8667f8be8e271865a6677a4c3e359659be2fcd7. No driver AGENTS.md was present. The backend security architecture supplies the reviewed cash contract.

## Current client behavior

`lib/cash-intent.ts` binds one saved cash intent to user, tenant, tenant membership, company and selected company membership. `lib/cash.ts` uses the installed native SecureStore, writes before POST, serializes concurrent in-process attempts and performs no automatic startup replay. UUID generation uses Web Crypto or the existing Expo core `globalThis.expo.uuidv4` capability. Installed Expo source establishes its Android `UUID.randomUUID` / iOS `UUID` implementations, not actual device availability. No package import/dependency was added. Devices without either capability and the web driver are explicitly disabled with a user-facing explanation; native validation remains required.

The original ID/body persists through uncertain responses and mocked restarts. Repeating unchanged collection offers a manual confirmation; new inputs/context cannot replay it. A definite first-attempt stale/authorization/ownership failure blocks it until explicit dismissal, which sends nothing. A rejection after an uncertain attempt and any partial response retain the original unresolved intent. Return to the original authorized context to resolve outstanding work; no generic reset or identity migration is provided. SecureStore write failure prevents the request. Notes and IDs are stored, never tokens or credentials.

`lib/orders.ts` uses only the canonical collect endpoint and removes monetary input and the legacy route fallback. `lib/api.ts` rechecks context and verifies local token-claim/context consistency before request dispatch and excludes cash from automatic auth-refresh replay. Already dispatched requests cannot be recalled after switching identity; backend authorization remains mandatory. Legacy/unbound logins and multi-membership selection remain unsupported.

The order screen displays the server amount as read-only, submits only kind/note, and refreshes order/list/profile data after confirmed success. Decimal receipt strings are preserved without financial calculation and are not substituted for a full order. Existing Float-based display summaries remain informational compatibility behavior. Driver handoff/settlement is absent; warehouse acceptance cannot act for a driver. A future driver handoff UI must capture the authoritative custody event and use the same saved-intent policy. A separate authorized checker is required for settlement in the dashboard.

Proof queue, PNG/proof upload compatibility, payment checkout and membership-selection behavior were not expanded or changed.

## Changed files

`lib/cash-intent.ts`, `lib/cash.ts`, `lib/api.ts`, `lib/orders.ts`, `app/(tabs)/orders/[id].tsx`, `tests/cash-contract.test.cjs`, this document.

## Evidence and limits

`node --test tests/cash-contract.test.cjs`: 19 distinct passing client/mocked cases: initial 17-case run, then 3 affected adapter/native UUID cases passed, then 2 affected interceptor/token cases passed; unchanged cases reused. Storage/restart evidence uses mocks and a fresh adapter instance. Adapter/interceptor request construction, context changes, stable IDs, no automatic refresh replay and exact decimal response preservation were exercised. No SecureStore/device lifecycle, real native UUID, provider or live backend transport was tested.

`node node_modules/typescript/bin/tsc --noEmit`: passed. Backend validation is reused separately. No builds, dependencies, services, pushes or deployments. Receipt lookup/reconciliation after device storage loss, actual device crash recovery, native support and general handoff support remain open. This is containment, not full tenant isolation or exactly-once delivery.

The token-claim check is local pairing only, not signature verification. It handles non-atomic token/user persistence during login switching and rejects refresh-purpose or mismatched tokens. The server retains signature/current-membership authority. Missing native base64 decoding also fails closed.

Affected-file ESLint: zero errors, 16 warnings in existing screen/orders code; no full lint audit.

Checkpoint correction: a 4xx on a retry of a previously unresolved intent never makes the original operation clearable. Its earlier outcome remains uncertain and must be reconciled. Concurrent adapter submissions were exercised with mocked browser locks/native storage and produced one request.

Final checkpoint validation after the ambiguity correction: 21 cash-contract tests passed; no-emit type checking passed. Prior unaffected lint evidence reused.

Final partial-bulk correction: partial responses retain the unresolved original IDs/body, including after a timeout. No clear/reset is offered for these outcomes. Only an explicit unchanged retry or future receipt reconciliation can resolve them; UI refresh cannot replace them. Two affected partial-result tests passed; unchanged evidence reused.
