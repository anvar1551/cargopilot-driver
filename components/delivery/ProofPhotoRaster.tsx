import * as React from "react";
import Svg, { Image as SvgImage } from "react-native-svg";
import { View } from "react-native";
import { pngBounds } from "@/lib/proof-intent";

// Installed react-native-svg native exporter uses PNG on both Android and iOS.
// Never serialize/upload SVG. Timeout fences callbacks; it is not native-work cancellation.
export default function ProofPhotoRaster({ uri, width, height, done }: {
  uri: string; width: number; height: number; done: (value: string | null) => void;
}) {
  const ref = React.useRef<Svg>(null);
  const completed = React.useRef(false);
  const exported = React.useRef(false);
  const callback = React.useRef(done); callback.current = done;
  const finish = React.useCallback((value: string | null) => { if (!completed.current) { completed.current = true; callback.current(value); } }, []);
  React.useEffect(() => {
    const timer = setTimeout(() => finish(null), 10_000);
    return () => { completed.current = true; clearTimeout(timer); };
  }, [finish]);
  const scale = Math.min(1, 1024 / Math.max(width, height));
  const w = Math.max(1, Math.floor(width * scale)), h = Math.max(1, Math.floor(height * scale));
  return <View pointerEvents="none" style={{ position: "absolute", width: w, height: h, opacity: 0 }}>
    <Svg ref={ref} width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <SvgImage href={{ uri }} width={w} height={h} onLoad={() => {
        if (completed.current || exported.current) return;
        exported.current = true;
        try { ref.current?.toDataURL(value => {
          if (completed.current) return;
          try { const bounds = pngBounds(value); if (bounds.width !== w || bounds.height !== h) throw Error(); finish(value); }
          catch { finish(null); }
        }, { width: w, height: h }); } catch { finish(null); }
      }} />
    </Svg>
  </View>;
}
