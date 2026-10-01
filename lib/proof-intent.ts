// Client persistence/replay containment. Server order authorization and decoding remain authority.
export const PROOF_MAX_BYTES = 6 * 1024 * 1024;
export type ProofIntent = {
  version: 3; submissionId?: string; photoMd5?: string; context: string; id: string; orderId: string; stage: "pickup" | "delivery";
  photoUri: string; signaturePaths: string[]; signedBy: string; clientCapturedAt: string;
  state: "pending" | "attempted" | "rejected" | "confirmed"; serverReceivedAt?: string;
};
export function pngBounds(base64: string) {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64) || base64.length > Math.ceil(PROOF_MAX_BYTES / 3) * 4) throw Error("PNG exceeds limits");
  const raw = atob(base64);
  if (raw.length < 45 || raw.length > PROOF_MAX_BYTES || Array.from(raw.slice(0, 8), c => c.charCodeAt(0)).join() !== "137,80,78,71,13,10,26,10") throw Error("PNG required");
  const u32 = (i: number) => ((raw.charCodeAt(i) * 16777216) + (raw.charCodeAt(i+1) << 16) + (raw.charCodeAt(i+2) << 8) + raw.charCodeAt(i+3));
  const width = u32(16), height = u32(20);
  if (u32(8) !== 13 || raw.slice(12,16) !== "IHDR" || !width || !height || width > 4096 || height > 4096 || width * height > 4_000_000 || raw.charCodeAt(24) !== 8 || raw.charCodeAt(28) !== 0) throw Error("PNG dimensions/encoding exceed limits");
  return { width, height, bytes: raw.length };
}
export function validateStrokes(paths: string[]) {
  if (!Array.isArray(paths) || !paths.length || paths.length > 64 || JSON.stringify(paths).length > 32768) throw Error("Signature exceeds limits");
  let count = 0;
  for (const path of paths) {
    const points = path.split(";").filter(p => p.trim());
    if (!points.length) throw Error("Signature required");
    for (const point of points) {
      if (!/^\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?\s*$/.test(point)) throw Error("Invalid stroke");
      const [x,y] = point.split(",").map(Number);
      if (++count > 2048 || x > 1024 || y > 512) throw Error("Signature exceeds bounds");
    }
  }
}
export type ProofDependencies = {
  context(): string | null; epoch(): string; read(): Promise<ProofIntent[]>;
  write(records: ProofIntent[]): Promise<void>; verifyFile(uri: string, expectedMd5?: string): Promise<void>;
  authorize(record: ProofIntent, epoch: string): Promise<void>;
  upload(record: ProofIntent, epoch: string): Promise<any>;
};
export function createProofQueue(d: ProofDependencies) {
  let serial: Promise<unknown> = Promise.resolve();
  const locked = <T>(fn: () => Promise<T>) => { const next = serial.then(fn, fn); serial = next.catch(() => {}); return next; };
  const guard = (context: string, epoch: string) => { if (!context || d.context() !== context || d.epoch() !== epoch) throw Error("Proof context changed"); };
  async function persist(records: ProofIntent[], context: string, epoch: string) {
    guard(context, epoch); await d.write(records); guard(context, epoch);
    if (JSON.stringify(await d.read()) !== JSON.stringify(records)) throw Error("Proof persistence not confirmed");
    guard(context, epoch);
  }
  return {
    enqueue: (record: ProofIntent) => locked(async () => {
      const epoch = d.epoch(); guard(record.context, epoch);
      if (record.version !== 3 || record.submissionId !== record.id || !/^[a-f0-9]{32}$/.test(record.photoMd5 ?? "") || record.state !== "pending" || !/^[a-zA-Z0-9-]{1,100}$/.test(record.id) || !record.orderId || !["pickup","delivery"].includes(record.stage) || !record.signedBy.trim() || record.signedBy.length > 120 || /[\x00-\x1f\x7f]/.test(record.signedBy) || !Number.isFinite(Date.parse(record.clientCapturedAt))) throw Error("Invalid proof intent");
      validateStrokes(record.signaturePaths); await d.verifyFile(record.photoUri, record.photoMd5); guard(record.context, epoch);
      const records = await d.read(); guard(record.context, epoch);
      if (records.some(r => r.id === record.id || (r.orderId === record.orderId && r.stage === record.stage))) throw Error("Existing proof intent requires reconciliation; do not replace it");
      if (records.length >= 50) throw Error("Local proof capacity reached");
      await persist([...records, record], record.context, epoch); return record;
    }),
    send: (id: string) => locked(async () => {
      const epoch = d.epoch(), context = d.context(); if (!context) throw Error("Bound login required");
      const records = await d.read(); guard(context, epoch);
      const record = records.find(r => r.id === id);
      if (!record || record.version !== 3 || record.context !== context) throw Error("Proof ownership unavailable");
      if (record.state === "confirmed") return record;
      if (record.submissionId !== record.id || !record.photoMd5) return record; // Pre-idempotency attempted work stays quarantined.
      try { validateStrokes(record.signaturePaths); await d.verifyFile(record.photoUri, record.photoMd5); await d.authorize(record, epoch); guard(context, epoch); }
      catch { guard(context, epoch); if (record.state === "pending") record.state = "rejected"; await persist(records, context, epoch); return record; }
      record.state = "attempted"; await persist(records, context, epoch);
      try {
        const result = await d.upload(record, epoch); guard(context, epoch);
        if (result?.success !== true || result?.proof?.submissionId !== record.submissionId || result?.proof?.orderId !== record.orderId || result?.proof?.stage !== record.stage || !result?.proof?.photo?.key || !result?.proof?.signature?.key || !Number.isFinite(Date.parse(result?.proof?.savedAt))) throw Error("Unconfirmed proof response");
        record.state = "confirmed"; record.serverReceivedAt = result.proof.savedAt;
        await persist(records, context, epoch); return record;
      } catch { guard(context, epoch); return { ...record, state: "attempted" as const }; }
    }),
  };
}
