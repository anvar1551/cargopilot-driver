import { hintValue, type Hint } from './client';

let nextSubscription = 0;
type Handlers = { ready: () => void; lost: (error?: unknown) => void; hint: (hint: Hint) => void; resync: () => void };

type Frame = { subscriptionId?: string; value?: unknown };
type TripSocket = {
  connected: boolean;
  on(event: string, handler: (frame: Frame) => void): void;
  off(event: string, handler: (frame: Frame) => void): void;
  emit(event: string, payload: string): void;
  timeout(ms: number): { emitWithAck(event: string, payload: object): Promise<unknown> };
};

export function connectTripSocket(socket: TripSocket, tripId: string, cursor: string, handlers: Handlers, signal: AbortSignal) {
  const subscriptionId = 'trip-' + ++nextSubscription;
  const invalidate = (frame: { subscriptionId?: string; value?: unknown }) => {
    if (signal.aborted || frame?.subscriptionId !== subscriptionId) return;
    try { handlers.hint(hintValue(frame.value)); } catch (error) { handlers.lost(error); }
  };
  const resync = (frame: { subscriptionId?: string }) => {
    if (!signal.aborted && frame?.subscriptionId === subscriptionId) handlers.resync();
  };
  const lost = () => { if (!signal.aborted) handlers.lost(); };
  const close = () => {
    socket.off('freshness.invalidate', invalidate);
    socket.off('resync', resync);
    socket.off('disconnect', lost);
    if (socket.connected) socket.emit('freshness:unsubscribe', subscriptionId);
  };
  if (signal.aborted || !socket.connected) { lost(); return; }
  socket.on('freshness.invalidate', invalidate);
  socket.on('resync', resync);
  socket.on('disconnect', lost);
  signal.addEventListener('abort', close, { once: true });
  void socket.timeout(5000).emitWithAck('freshness:subscribe', { tripId, cursor, subscriptionId })
    .then(ack => {
      if (signal.aborted) return;
      if ((ack as { ok?: boolean } | null)?.ok) handlers.ready();
      else handlers.lost();
    }, lost);
}
