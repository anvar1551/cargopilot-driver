export type WorkIntent = {
  version: 1 | 2; context: string; orderId: string; orderNumber: string; operationId: string;
  mode: "custody" | "status"; action: string; body: Record<string, unknown>;
  state: "prepared" | "attempted" | "rejected" | "confirmed";
};
export type WorkStore = {
  context(): string | null; epoch(): string; read(): Promise<WorkIntent[]>;
  archive(record: WorkIntent): Promise<void>;
  write(rows: WorkIntent[]): Promise<void>; send(intent: WorkIntent, epoch: string): Promise<any>;
};
export function workRejection(error: unknown) {
  const response = (error as { response?: { status?: number; data?: { error?: string } } })?.response;
  if (["CASH_SERVICE_COLLECTION_REQUIRED", "CASH_SERVICE_OBLIGATION_REQUIRED"].includes(response?.data?.error ?? "")) return "The server requires an exact service-charge basis or collection before this transition. Use the separately authorized Service Cash workflow.";
  if (response?.status === 401 || response?.status === 403) return "Your selected membership cannot perform this action now. Check current eligibility, assignment and permissions; sign in again if required.";
  if (response?.status === 409) return ["Custody operation identity conflict", "Pickup operation identity conflict"].includes(response.data?.error ?? "") ? "The server rejected conflicting reuse of the saved operation identity." : "Custody, expected state or required proof no longer permits this request. Refresh and inspect; a conflict does not prove whether an earlier attempt committed.";
  return "The action was not confirmed. A timeout or interrupted response does not prove failure.";
}
export function createWorkIntents(d: WorkStore) {
  let serial: Promise<unknown> = Promise.resolve();
  const locked = <T>(fn: () => Promise<T>) => { const next = serial.then(fn, fn); serial = next.catch(() => {}); return next; };
  const guard = (context: string, epoch: string) => { if (!context || d.context() !== context || d.epoch() !== epoch) throw Error("Selected session changed; saved work was not retargeted"); };
  const persist = async (rows: WorkIntent[], context: string, epoch: string) => {
    guard(context, epoch);
    // Archive exact terminal records before removing them from the active presentation.
    const terminal = rows.filter(r => r.state === "confirmed" || r.state === "rejected");
    const archived = terminal.slice(0, Math.max(0, terminal.length - 20 + (rows.some(r => r.state === "prepared" || r.state === "attempted") ? 1 : 0)));
    for (const record of archived) { guard(context, epoch); await d.archive(JSON.parse(JSON.stringify(record))); guard(context, epoch); }
    const ids = new Set(archived.map(r => r.operationId));
    rows = rows.filter(r => !ids.has(r.operationId));
    await d.write(rows); guard(context, epoch);
    if (JSON.stringify(await d.read()) !== JSON.stringify(rows)) throw Error("Work persistence was not confirmed; sending is disabled");
    guard(context, epoch);
  };
  return {
    prepare: (input: Omit<WorkIntent, "version" | "context" | "state">, expectedContext = d.context(), expectedEpoch = d.epoch()) => locked(async () => {
      const epoch = expectedEpoch, context = expectedContext; if (!context) throw Error("Selected login required");
      guard(context, epoch);
      const rows = await d.read(); guard(context, epoch);
      if (rows.some(r => r.state === "prepared" || r.state === "attempted")) throw Error("An unresolved saved action exists. Review its original request before starting another action");
      if (!/^[0-9a-f-]{36}$/i.test(input.operationId) || !input.orderId || !input.orderNumber || rows.some(r => r.operationId === input.operationId)) throw Error("Invalid work identity");
      if (input.mode === "custody" && (input.body.operationId !== input.operationId || input.body.action !== input.action || !Array.isArray(input.body.parcelIds) || !input.body.parcelIds.length || !input.body.expectedUpdatedAt || !("expectedEventId" in input.body))) throw Error("Complete authoritative custody preflight required");
      if (input.mode === "status" && (! ["pickup_in_progress", "picked_up"].includes(input.action) || input.body.orderId !== input.orderId || input.body.status !== input.action || input.body.operationId !== input.operationId)) throw Error("Only supported pickup transitions are available");
      const record: WorkIntent = JSON.parse(JSON.stringify({ ...input, version: 2, context, state: "prepared" }));
      await persist([...rows, record], context, epoch); return record;
    }),
    send: (operationId: string, explicitRetry = false, expectedContext = d.context(), expectedEpoch = d.epoch()) => locked(async () => {
      const epoch = expectedEpoch, context = expectedContext; if (!context) throw Error("Selected login required");
      guard(context, epoch);
      const rows = await d.read(); guard(context, epoch);
      const record = rows.find(r => r.operationId === operationId);
      if (!record || record.context !== context || ![1, 2].includes(record.version)) throw Error("Saved work context unavailable");
      if (record.mode === "status" && (record.version !== 2 || record.body.operationId !== record.operationId)) throw Error("Legacy receipt-less pickup remains quarantined; no confirmation is inferred from current status");
      if (record.state === "confirmed") {
        if (explicitRetry) {
          const result = await d.send(JSON.parse(JSON.stringify(record)), epoch); guard(context, epoch);
          if (result?.operationId !== operationId || result?.orderId !== record.orderId || !result?.eventId || (record.mode === "status" && result?.status !== record.action)) throw Error("Original receipt not confirmed");
        }
        return record;
      }
      if (record.state === "rejected") throw Error("This request was rejected. It is retained as history, not replayed");
      if (record.state === "attempted" && (!explicitRetry)) throw Error("Outcome uncertain. An explicit unchanged retry is required");
      const previouslyAttempted = record.state === "attempted";
      record.state = "attempted"; await persist(rows, context, epoch);
      let result;
      try { result = await d.send(JSON.parse(JSON.stringify(record)), epoch); }
      catch (error) {
        guard(context, epoch);
        const status = Number((error as { response?: { status?: number } }).response?.status);
        // A first explicit client rejection differs from an earlier ambiguous attempt.
        // Never use a rejected retry to erase uncertainty about the original send.
        if (!previouslyAttempted && status >= 400 && status < 500 && ![408, 429].includes(status)) {
          record.state = "rejected"; await persist(rows, context, epoch);
        }
        throw error;
      }
      guard(context, epoch);
      if (result?.operationId !== operationId || result?.orderId !== record.orderId || !result?.eventId || (record.mode === "status" && result?.status !== record.action)) throw Error("Unconfirmed work response; original intent retained");
      record.state = "confirmed"; await persist(rows, context, epoch); return record;
    }),
  };
}
