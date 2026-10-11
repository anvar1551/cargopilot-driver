import * as React from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { authContext, authEpoch, subscribeAuth } from "@/lib/auth";
import { driverPreflight, listMyWork, newWorkId, pickupDestinations, readWorkIntents, workIntents } from "@/lib/my-work";
import { workRejection, type WorkIntent } from "@/lib/work-intent";
import { readProofs } from "@/lib/proof-storage";
import DeliveryConfirmationCard from "@/components/delivery/DeliveryConfirmationCard";
import { useAppTheme } from "@/components/theme/ThemeProvider";

const labels: Record<string, string> = {
  pickup_in_progress: "Start pickup", picked_up: "Confirm pickup", "pickup-offer": "Offer parcels to warehouse",
  "transport-accept": "Accept nominated linehaul", "last-mile-accept": "Accept last-mile custody", deliver: "Confirm delivery",
};
const words = (s: string) => s.replace(/[-_]/g, " ");
function Button({ label, onPress, disabled = false }: { label: string; onPress(): void; disabled?: boolean }) {
  const { palette } = useAppTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, { borderColor: palette.primary, backgroundColor: palette.backgroundSoft, opacity: disabled ? .45 : pressed ? .7 : 1 }]}>
    <Text style={{ color: palette.text, flexShrink: 1, fontWeight: "700" }}>{label}</Text>
  </Pressable>;
}
export default function MyWorkWorkspace({ orderId, scan = false, initialSearch = "" }: { orderId?: string; scan?: boolean; initialSearch?: string }) {
  const epoch = React.useSyncExternalStore(subscribeAuth, authEpoch, authEpoch);
  return <Workspace key={`${epoch}:${orderId ?? "list"}:${scan}:${initialSearch}`} orderId={orderId} scan={scan} initialSearch={initialSearch} />;
}
function Workspace({ orderId, scan, initialSearch }: { orderId?: string; scan: boolean; initialSearch: string }) {
  const { palette } = useAppTheme(), router = useRouter();
  const epoch = React.useRef(authEpoch()), mounted = React.useRef(true), busyRef = React.useRef(false);
  const current = React.useCallback(() => mounted.current && epoch.current === authEpoch(), []);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const context = authContext();
  const [search, setSearch] = React.useState(initialSearch), [submitted, setSubmitted] = React.useState(initialSearch);
  const [records, setRecords] = React.useState<WorkIntent[]>([]), [storageReady, setStorageReady] = React.useState(false);
  const [busy, setBusy] = React.useState(false), [message, setMessage] = React.useState("");
  const [destination, setDestination] = React.useState("");
  const [parcelsChecked, setParcelsChecked] = React.useState(false);
  const [confirmedDelivery, setConfirmedDelivery] = React.useState<string | null>(null);
  const list = useInfiniteQuery({ queryKey: ["my-work", context, submitted], enabled: !orderId && !!context,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => listMyWork(submitted, pageParam), getNextPageParam: page => page.nextCursor ?? undefined, retry: false });
  const preflight = useQuery({ queryKey: ["my-work-preflight", context, orderId], enabled: !!orderId && !!context,
    queryFn: () => driverPreflight(orderId!), retry: false });
  const source = preflight.isError ? undefined : preflight.data;
  const destinations = useInfiniteQuery({ queryKey: ["pickup-destinations", context, orderId, source?.updatedAt], enabled: !!source?.driverActions.includes("pickup-offer"),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => pickupDestinations(orderId!, pageParam), getNextPageParam: page => page.nextCursor ?? undefined, retry: false });
  const reloadLocal = React.useCallback(async () => {
    try {
      const saved = await readWorkIntents();
      if (current()) { setRecords(saved); setStorageReady(true); }
      if (orderId) {
        const proofs = await readProofs();
        if (current()) setConfirmedDelivery(proofs.find(p => p.orderId === orderId && p.stage === "delivery" && p.state === "confirmed")?.submissionId ?? null);
      }
    } catch { if (current()) { setStorageReady(false); setMessage("Durable local storage is unavailable. Actions are disabled; saved work has not been discarded."); } }
  }, [current, orderId]);
  React.useEffect(() => { void reloadLocal(); }, [reloadLocal]);
  React.useEffect(() => { setDestination(""); setParcelsChecked(false); }, [source?.updatedAt]);
  const refresh = async () => { await reloadLocal(); if (orderId) await preflight.refetch(); else await list.refetch(); };
  const openContact = (value: string, phone = false) => {
    if (!current()) return;
    const url = phone ? `tel:${value.replace(/[^+0-9]/g, "")}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(value)}`;
    void Linking.openURL(url).catch(() => { if (current()) setMessage("This device could not open the selected phone or map application."); });
  };
  const run = async (fn: () => Promise<unknown>) => {
    if (busyRef.current || !current()) return;
    busyRef.current = true; setBusy(true); setMessage("");
    try { await fn(); if (current()) { setMessage("Backend confirmed this action. Reloaded state is authoritative; earlier receipts describe history."); await refresh(); } }
    catch (error) { if (current()) { setMessage(`${workRejection(error)} The original request is retained. No replacement or automatic replay was sent.`); await reloadLocal(); } }
    finally { busyRef.current = false; if (current()) setBusy(false); }
  };
  const create = async (action: string) => {
    if (!source || !storageReady || !current() || !context) return;
    const operationId = newWorkId(), status = ["pickup_in_progress", "picked_up"].includes(action);
    const body: Record<string, unknown> = status ? { operationId, orderId, status: action } : {
      operationId, action, expectedUpdatedAt: source.updatedAt, expectedEventId: source.custody?.id ?? null, parcelIds: [...source.parcelIds].sort(),
    };
    if (action === "pickup-offer") {
      if (!destination || !source.pickupTrackingId || !destinations.data?.pages.some(p => p.items.some(w => w.id === destination))) throw Error("Choose a current authorized destination");
      body.destinationWarehouseId = destination; body.pickupTrackingId = source.pickupTrackingId;
    }
    if (action === "deliver") {
      const proof = (await readProofs()).find(p => p.orderId === orderId && p.stage === "delivery" && p.state === "confirmed" && p.submissionId === confirmedDelivery);
      if (!proof?.submissionId || !current()) throw Error("Confirmed immutable delivery proof required");
      body.proofSubmissionId = proof.submissionId;
    }
    const intent = await workIntents.prepare({ orderId: source.orderId, orderNumber: source.orderNumber, operationId, mode: status ? "status" : "custody", action, body }, context, epoch.current);
    await workIntents.send(intent.operationId, false, context, epoch.current);
  };
  const unresolved = records.find(r => r.state === "prepared" || r.state === "attempted");
  const panel = [styles.panel, { borderColor: palette.border, backgroundColor: palette.card }];
  const text = { color: palette.text }, muted = { color: palette.textMuted };
  const warehouses = new Map(source?.warehouses.map(w => [w.id, w.name]));
  const rows = list.isError ? [] : list.data?.pages.flatMap(p => p.items) ?? [];
  return <ScrollView contentContainerStyle={[styles.page, { backgroundColor: palette.background }]} keyboardShouldPersistTaps="handled">
    <View style={styles.header}>
      <Text accessibilityRole="header" style={[styles.title, text]}>{orderId ? source?.orderNumber ?? "Work preflight" : scan ? "Find my work" : "My work"}</Text>
      <Button label="Refresh current state" onPress={() => { void refresh(); }} disabled={busy} />
      {orderId && <Button label="Back to My work" onPress={() => router.replace("/orders")} />}
    </View>
    <Text style={muted}>Only your current selected membership’s assignments and exact custody nominations appear. Discovery never grants permission to act.</Text>
    {message ? <Text accessibilityLiveRegion="polite" style={[styles.notice, text]}>{message}</Text> : null}
    {unresolved && <View style={panel}>
      <Text style={[styles.heading, text]}>Saved {unresolved.state === "prepared" ? "unsent" : "unconfirmed"} action</Text>
      <Text style={text}>{unresolved.orderNumber} · {labels[unresolved.action] ?? words(unresolved.action)}</Text>
      <Text style={muted}>The original target, complete parcels, expected state and operation identity remain unchanged across reload. Current selectors cannot retarget this request.</Text>
      {unresolved.mode === "status" && unresolved.version !== 2 ? <Text style={text}>This legacy pickup request has no durable server receipt contract. It remains quarantined; do not resend or infer confirmation from current status.</Text> :
        <Button label={unresolved.state === "prepared" ? "Send saved original action" : "Explicitly retry unchanged saved action"} disabled={busy || !storageReady} onPress={() => { void run(() => workIntents.send(unresolved.operationId, true)); }} />}
    </View>}
    {!orderId ? <>
      <View style={panel}>
        <Text style={[styles.heading, text]}>Exact order number or parcel code</Text>
        <TextInput accessibilityLabel="Order number or parcel code" value={search} onChangeText={setSearch} maxLength={120} autoCapitalize="none"
          placeholder="Enter a business reference" placeholderTextColor={palette.textMuted} style={[styles.input, text, { borderColor: palette.border }]} onSubmitEditing={() => setSubmitted(search.trim())} />
        <Button label="Find authorized work" onPress={() => setSubmitted(search.trim())} />
      </View>
      {list.isPending && <ActivityIndicator accessibilityLabel="Loading authorized work" />}
      {list.isError && <Text style={text}>Work cannot be loaded. Your selected membership may be revoked or ineligible. Sign in again if necessary; other company work is not substituted.</Text>}
      {!list.isPending && !list.isError && !rows.length && <Text style={text}>No current authorized work matches. Completed history and exception/return actions are not available in this workspace.</Text>}
      {rows.map(row => <View key={row.orderId} style={panel}>
        <Text style={[styles.heading, text]}>{row.orderNumber}</Text><Text style={muted}>{words(row.status)} · {words(row.phase)}</Text>
        <Button label={`Open ${row.orderNumber}`} onPress={() => router.push({ pathname: "/orders/[id]", params: { id: row.orderId } })} />
      </View>)}
      {list.hasNextPage && <Button label="Load more work" disabled={list.isFetchingNextPage} onPress={() => { void list.fetchNextPage(); }} />}
    </> : <>
      {preflight.isPending && <ActivityIndicator accessibilityLabel="Loading current preflight" />}
      {preflight.isError && <Text style={text}>This work is unavailable in your current context, reassigned, or no longer authorized. Protected details and actions are not shown.</Text>}
      {source && <>
        <View style={panel}>
          <Text style={[styles.heading, text]}>Current custody</Text><Text style={text}>{words(source.status)} · {words(source.custody?.phase ?? "pickup assigned")}</Text>
          <Text style={text}>Parcel custody: {source.custody?.phase === "delivered" ? "Delivered" : ["warehouse", "transport-offered", "last-mile-offered"].includes(source.custody?.phase ?? "") ? warehouses.get(source.custody!.warehouseId!) ?? "Warehouse name unavailable" : "Your driver custody / pickup assignment"}</Text>
          {source.custody?.destinationWarehouseId && <Text style={text}>Destination: {warehouses.get(source.custody.destinationWarehouseId) ?? "Warehouse name unavailable"}</Text>}
          <Text style={muted}>An offer is a nomination. Custody changes only after the required acceptance. Parcel actions never transfer cash.</Text>
        </View>
        <View style={panel}>
          <Text style={[styles.heading, text]}>Pickup and delivery</Text>
          <Text style={text}>{source.operational.senderName ?? "Sender"} · {source.operational.senderPhone ?? "Phone unavailable"}</Text><Text style={text}>{source.operational.pickupAddress}</Text>
          {source.operational.senderPhone && <Button label="Call sender" onPress={() => openContact(source.operational.senderPhone!, true)} />}
          <Button label="Open pickup address in maps" onPress={() => openContact(source.operational.pickupAddress)} />
          <Text style={text}>{source.operational.receiverName ?? "Recipient"} · {source.operational.receiverPhone ?? "Phone unavailable"}</Text><Text style={text}>{source.operational.dropoffAddress}</Text>
          {source.operational.receiverPhone && <Button label="Call recipient" onPress={() => openContact(source.operational.receiverPhone!, true)} />}
          <Button label="Open delivery address in maps" onPress={() => openContact(source.operational.dropoffAddress)} />
          <Text style={[styles.heading, text]}>Complete parcel set</Text>
          {source.parcels.map(p => <Text key={p.id} style={text}>{p.parcelCode} · piece {p.pieceNo} of {p.pieceTotal}</Text>)}
          <Text style={muted}>Every listed parcel is included in the immutable custody request. Partial acceptance is not supported.</Text>
          <Pressable accessibilityRole="checkbox" accessibilityLabel="I physically checked the complete parcel set" accessibilityState={{ checked: parcelsChecked, disabled: busy || !!unresolved }} disabled={busy || !!unresolved} onPress={() => setParcelsChecked(v => !v)} style={[styles.button, { borderColor: palette.border }]}>
            <Text style={text}>{parcelsChecked ? "Checked · " : "Not checked · "}I physically checked the complete parcel set</Text>
          </Pressable>
        </View>
        {source.driverActions.includes("pickup-offer") && <View style={panel}>
          <Text style={[styles.heading, text]}>Choose destination warehouse</Text>
          {destinations.isPending && <ActivityIndicator accessibilityLabel="Loading destinations" />}
          {destinations.isError && <Text style={text}>Authorized destinations unavailable. Offering is disabled.</Text>}
          {!destinations.isError && destinations.data?.pages.flatMap(p => p.items).map(w => <Pressable key={w.id} accessibilityRole="radio" accessibilityState={{ checked: destination === w.id, disabled: !!unresolved || busy }} disabled={!!unresolved || busy} onPress={() => setDestination(w.id)} style={[styles.button, { borderColor: destination === w.id ? palette.primary : palette.border }]}>
            <Text style={text}>{destination === w.id ? "Selected · " : ""}{w.name}{w.location ? ` · ${w.location}` : ""}</Text>
          </Pressable>)}
          {destinations.hasNextPage && <Button label="More destinations" disabled={destinations.isFetchingNextPage} onPress={() => { void destinations.fetchNextPage(); }} />}
        </View>}
        {source.proofStages.map(stage => <DeliveryConfirmationCard key={stage} orderId={source.orderId} stage={stage} onConfirmed={() => { void reloadLocal(); }} />)}
        <View style={panel}>
          <Text style={[styles.heading, text]}>Available actions</Text>
          {!source.driverActions.length && <Text style={text}>No action is available to you now. Accepted linehaul waits for destination staff receipt; offers wait for the exact recipient.</Text>}
          {source.driverActions.map(action => <Button key={action} label={labels[action] ?? words(action)}
            disabled={busy || !!unresolved || !storageReady || preflight.isFetching || (action !== "pickup_in_progress" && !parcelsChecked) || (action === "pickup-offer" && (!destination || destinations.isError || !source.pickupTrackingId)) || (action === "deliver" && !confirmedDelivery)}
            onPress={() => { void run(() => create(action)); }} />)}
          {source.driverActions.includes("deliver") && !confirmedDelivery && <Text style={text}>Submit and confirm delivery proof first. Pending or uncertain evidence does not authorize delivery.</Text>}
          <Text style={muted}>Cash deadlines and workflow state are enforced by the server. These buttons do not grant cash or generic order-update authority.</Text>
        </View>
      </>}
    </>}
    {records.filter(r => r.state === "confirmed" || r.state === "rejected").slice(-3).reverse().map(r => <View key={r.operationId} style={panel}>
      <Text style={[styles.heading, text]}>{r.state === "confirmed" ? "Confirmed historical action" : "Rejected action — retained, not replayed"}</Text><Text style={text}>{r.orderNumber} · {labels[r.action] ?? words(r.action)}</Text>
      {r.state === "confirmed" && (r.mode === "custody" || r.version === 2) && <Button label="Verify original receipt with an unchanged retry" disabled={busy || !!unresolved || !storageReady} onPress={() => { void run(() => workIntents.send(r.operationId, true)); }} />}
    </View>)}
    <View style={panel}><Text style={[styles.heading, text]}>Service Cash is separate</Text>
      <Text style={muted}>Cash requires independently accepted supplemental authority and its own obligation/transfer contract. Native cash action integration is not part of My work. Existing saved cash and legacy unbound proof records are retained and never replayed here.</Text>
    </View>
  </ScrollView>;
}
const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 110, gap: 16, width: "100%", maxWidth: 840, alignSelf: "center" },
  header: { gap: 12, flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  title: { fontSize: 28, fontWeight: "800", flexShrink: 1 }, heading: { fontSize: 18, fontWeight: "700", flexShrink: 1 },
  panel: { borderWidth: 1, borderRadius: 16, padding: 18, gap: 12, minWidth: 0 },
  button: { borderWidth: 1, borderRadius: 10, padding: 14, minHeight: 48, minWidth: 0, justifyContent: "center" },
  input: { borderWidth: 1, borderRadius: 10, padding: 14, minHeight: 48, minWidth: 0, fontSize: 16 },
  notice: { padding: 14, borderLeftWidth: 3, fontSize: 16, lineHeight: 23 },
});
