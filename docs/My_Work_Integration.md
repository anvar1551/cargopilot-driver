# Current reliability correction - 2026-10-11

| Capability | Current contract | Limitation |
| --- | --- | --- |
| Initial pickup | v2 original operationId/body; matching order/operation/Tracking receipt; explicit unchanged retry | Backend migration/deployment precedes driver; historical retry requires original current assignment and eligibility |
| Legacy status intents | v1 prepared/attempted records preserved/quarantined | No inferred confirmation or automatic upgrade; reconciliation unavailable |
| Local history | 20 active records (19 terminal plus unresolved while preparing); verified context/operation archives before pruning | No automatic deletion; actual device space/retention/export unverified |
| Custody/proof/session/cash | Existing immutable contracts preserved | Native cash and legacy proof containment unchanged |

27 focused client cases pass, including 150 sequential actions and 105 through the actual adapter with mocked SecureStore; immutable retry, storage/archive failure, restart, context and late responses. Final no-emit/focused lint pass. Mock evidence does not prove physical device/SecureStore, native rendering or S3.

Backend: 9 distinct new actual HTTP/PostgreSQL cases plus 1 setup regression; 67 affected mocked cases; schema/client/no-emit. Exact runs and owned cleanup: backend docs/security/Driver_Pickup_Reliability.md. Unchanged custody/proof/socket/concurrency evidence reused, not rerun. Next: explicitly owned native/device acceptance. No web frontend, financial authority, dependencies or providers changed. Older plan below is historical.

# Driver My work — bounded integration plan

Starting driver HEAD: b7040eadf47850fa6f8392a45c6b7370c03125da (main).
Backend: edb019d1187b3724c9d88cac8be79ba5268afbfa. Web dashboard: ab4372f96f7710ae4414f939fe3badcbd6db10fd.

## Coverage recorded before implementation

| Capability | Existing client | Supported contract / planned change |
| --- | --- | --- |
| Selected login, refresh, logout | Bound session and epoch suppression | Preserve; partition work by exact selected identity |
| Initial pickup and nominations | Generic order lists omit restricted work | Canonical My work uses bounded `custody-work?kind=driver`; scans use exact business order/parcel references |
| Current preflight | Generic detail requires broader permissions | Use authorized custody preflight; add only authoritative action hints and narrow destination names where absent |
| Pickup start / picked up | Existing driver-status mutation | Only these forward transitions; no exception/return/status override. Receipt-less ambiguous writes remain blocked from replay |
| Pickup/delivery proof | Durable immutable native PNG/stroke queue | Replace obsolete broad permission/generic detail preflight with existing narrow proof capability; retain original submission and files |
| Pickup warehouse offer | Missing | Named owned destination selector gated by exact pickup-offer authority; durable immutable full-parcel intent |
| Linehaul and last-mile acceptance | Legacy status shortcuts | Existing custody actions with exact nominated membership and expected state |
| Delivery | Legacy generic delivered transition | Existing custody deliver with confirmed local delivery proof identity |
| Service Cash | Existing context-bound intents; old collection adapter lacks current obligation contract | Preserve stored intents, keep separate and explicitly unavailable in native UI pending its own integration; no new cash grants |
| History, exception/return, generic details | Legacy broader reads/actions | Do not imply restricted APIs support them; remove competing execution controls and state limitations |
| Notifications/profile/settings | Existing screens | Preserve; no additional authority |

## Milestones and safety

1. Minimal backend read additions using existing custody authorization: driver action/proof-stage hints, operational contact/address projection, bounded named pickup destinations. No schema or permission changes. Existing staff action response remains unchanged.
2. Canonical native My work list/detail/scan, immutable persisted custody requests, explicit original retries and narrow proof integration. No automatic mutation replay. Retain confirmed records; never delete uncertain intents. Read failures deny actions.
3. Focused client/state tests and actual restricted HTTP/PostgreSQL connected journey; reuse unchanged locking/concurrency/rollback and socket evidence. Native/device and SecureStore/filesystem verification are separate and may remain pending.
4. Review explicit scope, credentials/artifacts, commit and normal publication. Driver main currently has five existing session/cash/proof prerequisite commits ahead of origin; publication scope must include and review these dependencies rather than conceal them.

No policy, migration, external provider/storage, financial or web-dashboard changes. Deployment must not be triggered. Manual demo, dist and all blocked cleanup remain untouched. Additive read rollback is source rollback; no stored data changes.

## Implementation evidence and remaining limits

Implemented coverage: canonical scoped My work discovery/preflight; initial pickup; named whole-parcel pickup offer; exact linehaul and local last-mile acceptance; confirmed durable pickup/delivery proof and delivery. The base roles, zero scopes and separate cash boundary remain intact. Old generic execution boards and inferred cash totals are removed. Contacts/maps and barcode lookup are retained through scoped operational data. History, exception/return, cash actions and ambiguous receipt-less pickup replay remain unavailable.

Full contract/evidence report: backend docs/security/Driver_My_Work_Integration.md. Executed: 22 new native work/adapter cases + 47 affected session/proof cases, 24 backend mocked cases and 7 actual HTTP/PostgreSQL cases. Native storage/device/rendering and real S3 remain unverified; visual verification pending. Existing concurrency/rollback/socket evidence reused. Backend reads must roll out first. Final no-emit and focused lint recorded at review. No screenshots, deployment or real providers/provisioning.

Final checkpoint checks: backend/driver no-emit and focused driver ESLint passed (zero errors/warnings). Historical proof/cash reports are explicitly marked as superseded where their preflight/adapter contract differs.
