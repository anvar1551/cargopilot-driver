import * as React from "react";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Modal, Pressable, Text, View } from "react-native";
import MyWorkWorkspace from "@/components/work/MyWorkWorkspace";
import { useAppTheme } from "@/components/theme/ThemeProvider";
export default function Scan() {
  const { palette } = useAppTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [open, setOpen] = React.useState(false), [reference, setReference] = React.useState(""), [error, setError] = React.useState("");
  const scanned = React.useRef(false);
  return <View style={{ flex: 1, backgroundColor: palette.background }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Scan an order or parcel business reference" onPress={async () => {
      const result = permission?.granted ? permission : await requestPermission();
      if (!result.granted) { setError("Camera permission denied. Enter the order number or parcel code below."); return; }
      scanned.current = false; setOpen(true);
    }} style={{ padding: 18, minHeight: 48 }}><Text style={{ color: palette.primary, fontWeight: "700" }}>Scan order / parcel code</Text></Pressable>
    {error ? <Text accessibilityLiveRegion="polite" style={{ color: palette.text, padding: 16 }}>{error}</Text> : null}
    <MyWorkWorkspace scan initialSearch={reference} />
    <Modal visible={open} onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, backgroundColor: palette.background, paddingTop: 40 }}>
        <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={{ padding: 20, minHeight: 48 }}><Text style={{ color: palette.text }}>Close scanner</Text></Pressable>
        {open && <CameraView style={{ flex: 1 }} barcodeScannerSettings={{ barcodeTypes: ["qr", "code128", "code39", "ean13"] }} onBarcodeScanned={({ data }) => {
          if (scanned.current) return; scanned.current = true; setOpen(false);
          const value = data.trim();
          if (!value || value.length > 120 || /^https?:/i.test(value) || /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value)) { setError("Scan the business order number or parcel code, not an internal identifier or link."); return; }
          setError(""); setReference(value);
        }} />}
      </View>
    </Modal>
  </View>;
}
