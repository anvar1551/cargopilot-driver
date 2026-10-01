// The legacy proof queue has no user/tenant/company-membership binding and
// uses an unsupported signature contract. Retain local records, never replay.
export async function syncDeliveryProofQueueOnce(_limit = 10): Promise<void> { return; }
