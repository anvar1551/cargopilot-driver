"use client";

import * as React from "react";
import {
  PanResponder,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from "react-native";
import Svg, { Path } from "react-native-svg";

type Props = {
  paths: string[];
  onChange: (paths: string[]) => void;
  strokeColor?: string;
  height?: number;
  style?: StyleProp<ViewStyle>;
};

type Point = { x: number; y: number };

function parsePoints(path: string) {
  return path
    .split(";")
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => {
      const [xs, ys] = token.split(",");
      const x = Number(xs);
      const y = Number(ys);
      return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
    })
    .filter((point): point is Point => Boolean(point));
}

function distance(a: Point, b: Point) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function smoothPath(points: Point[]) {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + 0.01).toFixed(2)} ${(p.y + 0.01).toFixed(2)}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const current = points[i];
    const next = points[i + 1];
    const mx = (current.x + next.x) / 2;
    const my = (current.y + next.y) / 2;
    d += ` Q ${current.x.toFixed(1)} ${current.y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const end = points[points.length - 1];
  d += ` L ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
  return d;
}

function pointsToEncoded(points: Point[]) {
  return points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(";");
}

export default function SignaturePad({
  paths,
  onChange,
  strokeColor = "#2E6BFF",
  height = 160,
  style,
}: Props) {
  const [currentPoints, setCurrentPoints] = React.useState<Point[]>([]);
  const pointsRef = React.useRef<Point[]>([]);
  const MIN_MOVE_DISTANCE = 1.25;

  const panResponder = React.useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const x = Math.max(0, evt.nativeEvent.locationX);
          const y = Math.max(0, evt.nativeEvent.locationY);
          const next = [{ x, y }];
          pointsRef.current = next;
          setCurrentPoints(next);
        },
        onPanResponderMove: (evt) => {
          const active = pointsRef.current;
          if (!active.length) return;
          const x = Math.max(0, evt.nativeEvent.locationX);
          const y = Math.max(0, evt.nativeEvent.locationY);
          const nextPoint = { x, y };
          const prevPoint = active[active.length - 1];
          if (distance(nextPoint, prevPoint) < MIN_MOVE_DISTANCE) return;
          const updated = [...active, nextPoint];
          pointsRef.current = updated;
          setCurrentPoints(updated);
        },
        onPanResponderRelease: () => {
          const finalized = pointsRef.current;
          pointsRef.current = [];
          setCurrentPoints([]);
          if (!finalized.length) return;
          onChange([...paths, pointsToEncoded(finalized)]);
        },
        onPanResponderTerminate: () => {
          pointsRef.current = [];
          setCurrentPoints([]);
        },
      }),
    [onChange, paths],
  );

  return (
    <View style={[styles.container, { height }, style]} {...panResponder.panHandlers}>
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
        {paths.map((path, strokeIdx) => {
          const points = parsePoints(path);
          const d = smoothPath(points);
          if (!d) return null;
          return (
            <Path
              key={`stroke-${strokeIdx}`}
              d={d}
              fill="none"
              stroke={strokeColor}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}
        {currentPoints.length ? (
          <Path
            d={smoothPath(currentPoints)}
            fill="none"
            stroke={strokeColor}
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(136, 166, 210, 0.45)",
    backgroundColor: "rgba(255,255,255,0.58)",
    overflow: "hidden",
  },
});
