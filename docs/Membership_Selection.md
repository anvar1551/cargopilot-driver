# Client membership selection and session containment

Baseline driver: 6410b609becc8f517e9e99345a45887ba5c062e8. Backend contract/checkpoint: e6338dcbbc6726ae7210044e00d06b43fba5c3cc. Client changes remain uncommitted for review.

## Plan, authority and compatibility

1. Use the existing POST /api/auth/login contract. Credential verification happens on the backend before HTTP 409 code MEMBERSHIP_SELECTION_REQUIRED with memberships containing companyMembershipId, companyName and tenantName. Render only those projected choices; resubmit email/password plus companyMembershipId. Do not choose the first membership. One eligible membership still logs in directly.
2. Validate success token/refreshToken/user and preserve id, tenantId, tenantMembershipId, companyId, companyMembershipId and compatibility membershipId. JWT decoding is a local consistency check only; signatures/current eligibility remain server authority.
3. Persist one complete bound session envelope; fence async work with a session generation. Refresh accepts only the exact existing identity tuple, using the rotated token, refreshToken and user. A mismatch ends that session. Old responses cannot restore it or clear a newer login.
4. Gate protected workspaces and transport/background work on a complete bound session. Clear query state and remount business views on logout/new login. Partition business caches and fence late HTTP/realtime responses. Preserve pending cash intent storage, original context, operation IDs, payload and custody event; suppress retries under another selected membership.

No backend endpoints, schema or dependencies changed. Context switching requires logout and fresh credential verification. No permissive legacy-session conversion: even previously bound sessions stored under the old separate keys require fresh login. Credentials stay transient in login-screen state through selection, clear on completion/failure and disappear on unmount; no password persistence/logging. Login failures expose sanitized messages rather than Axios configs. Concurrent screen submissions are blocked by a synchronous ref. Password changes clear previous eligible choices.

Rollback must retain these boundaries or disable the affected client; do not reinstate global caches, mixed token/user storage or unbound queue replay.

## Implemented boundaries

The complete session uses cargopilot_bound_session_v1 in SecureStore. Writes are serialized; logout invalidates in-memory generation immediately, then removes the owned session/legacy auth keys. Pending writes cannot resurrect logout. Protected Expo route groups prevent tab hooks mounting before authentication. Query cancellation/clearing and keyed routes separate sessions. Socket.IO authentication and callbacks capture the generation, disconnect on changes and never obtain a new login token for an old socket. Notifications use an encoded full-context storage key, reset memory on context changes and discard late hydration/network results. Presence reads server state; unbound legacy pending overrides are not replayed. Failed toggles report failure and are not queued. Location callbacks and retries carry the original session generation. Local proof data uses separate full-context keys; old unowned proof records are retained but never adopted. Automatic proof queue processing and the unsupported legacy SVG/photo upload entry point are explicitly contained. Local capture can be saved in the selected context with a visible upload-disabled explanation; this does not claim a migrated proof upload contract.

Cash pending records are intentionally retained rather than erased on logout. Their identity includes both tenant and selected company membership. A user must freshly log into the original authorized context and explicitly reconcile/retry an ambiguous action; refresh/UI state cannot replace its payload or retry IDs. Existing driver handoff/settlement/web-cash restrictions and payment limitations remain.

A response fence does not cancel an already accepted backend mutation or establish immediate server-side revocation. Logout here clears client state; server refresh-family/revocation races and already-connected server delivery timing remain separate blockers. Refresh updates stored permissions, but this slice does not certify instantaneous refresh of every permission-dependent mounted widget.

## Focused evidence

node --test tests/membership-session.test.cjs: 19 passed in the full initial focused run. Three affected local-proof/HTTP/realtime checks passed afterward; two added async-token/pending-write race checks passed; one added identity-field/context matrix passed. There is passing evidence for 23 distinct session cases; a final full 23-case run was not repeated.

Both clients: node --test --test-name-pattern="actual HTTP interceptor|selected identity" tests/cash-contract.test.cjs: two affected cases passed. Other unchanged cash evidence is reused. node node_modules/typescript/bin/tsc --noEmit passed during development; final checks are recorded below. Focused ESLint initially passed with no errors (5 warnings); relevant introduced unused/dependency warnings were corrected without broad cleanup.

Tests execute the actual login helper, auth persistence, Axios interceptors and selected cache/realtime modules using mocked storage/network/native APIs. Restart tests reload the module against persisted mocked storage. No browser session, real SecureStore/device restart, live HTTP/SSE/Socket.IO transport or deployed infrastructure verification was performed. UI rendering/accessibility and translated membership labels still need browser/device acceptance. No database, Redis, AWS or provider connections were made for this client slice. The previous backend PostgreSQL/mocked/type-check evidence was reused for its unchanged checkpoint.

## Exact changed-file scope at documentation creation

```text
M app/(auth)/login.tsx
 M app/(tabs)/profile.tsx
 M app/_layout.tsx
 M components/delivery/DeliveryConfirmationCard.tsx
 M lib/api.ts
 M lib/auth.ts
 M lib/cash-intent.ts
 M lib/deliveryConfirmations.ts
 M lib/deliveryProofSync.ts
 M lib/driverLiveLocation.ts
 M lib/driverPresence.ts
 M lib/driverRealtime.ts
 M lib/notifications.ts
 M lib/orders.ts
 M tests/cash-contract.test.cjs
?? lib/session-contract.ts
?? tests/membership-session.test.cjs
?? docs/Membership_Selection.md (this report)
```

## Remaining gates

Provisioned active tenant/company bridges are required; tenant-null/legacy access is not restored. Membership eligibility and object authorization remain server-owned. Proof PNG/codec compatibility and durable queue migration, driver unsupported cash operations, payment limitations, backend refresh-family recovery/revocation timing, complete tenant cutover/repository scoping, Redis lifecycle/backpressure, provider recovery, RLS and previous release blockers remain open. These client unit checks do not establish production readiness.

## Final offline checks

Final no-emit type checking passed after all functional corrections. Focused ESLint passed with zero errors. The final affected orders/telemetry rerun retained two existing warnings (array style and a recursive hook dependency). Other changed files had no lint errors in the preceding focused run. Tracked/untracked slice whitespace and credential-pattern review passed; nothing in either client was staged or committed. Existing backend evidence was reused without rerunning its tests.
