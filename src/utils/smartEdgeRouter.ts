import type { WorkflowEdge, WorkflowNode } from '../types/workflow';
import { getNodeBox, type CardBox } from './collision';

export interface Point {
  x: number;
  y: number;
}

export interface CubicSegment {
  p0: Point;
  c1: Point;
  c2: Point;
  p1: Point;
}

export type RoutePiece =
  | { kind: 'cubic'; curve: CubicSegment }
  | { kind: 'poly'; points: Point[] };

export interface LabelSpace {
  w: number;
  h: number;
}

export interface RoutedEdgeResult {
  path: string;
  fullPath: string;
  waypoints: Point[];
  trimmedWaypoints: Point[];
  pieces: RoutePiece[];
  fullPieces: RoutePiece[];
  curve: CubicSegment | null;
  fullCurve: CubicSegment | null;
  trimmedAtStart: boolean;
  trimmedAtEnd: boolean;
  junctionPoints: Point[];
  labelX: number;
  labelY: number;
  labelSpace: LabelSpace;
  labelOnEdgeClear: boolean;
  calloutPos: Point | null;
  calloutSpace: LabelSpace | null;
  crossings: number;
}

type HandleSide = 'left' | 'right' | 'top' | 'bottom';

const OBSTACLE_PAD = 18;
const HARD_OBSTACLE_PAD = 2;
const SOFT_PAD_PENALTY = 42;
const PRIMARY_OFFSET = 30;
const SECONDARY_OFFSET = 44;
const SHARED_HUB_TARGET_LEN = 40;
const OUTER_PAD_1 = 44;
const OUTER_PAD_2 = 64;
const BEND_COST = 28;
const NEAR_WALL_PENALTY = 24;
const SHARED_ROAD_DISCOUNT = 0.25;
const UNRELATED_SEGMENT_OVERLAP_COST = 900;
const CROSSING_COST = 260;
const SHARED_ENDPOINT_CROSS_COST = 90;
const EMERGENCY_OBSTACLE_COST = 500000;
const MAX_ASTAR_EXPANSIONS = 3500;

const ORTHO_DIRS: readonly [number, number, 0 | 1][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 1],
  [0, -1, 1],
];

class MinHeap {
  private heap: { f: number; state: number }[] = [];

  get size(): number {
    return this.heap.length;
  }

  push(f: number, state: number): void {
    const arr = this.heap;
    arr.push({ f, state });
    let i = arr.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (arr[p].f <= arr[i].f) break;
      const tmp = arr[p];
      arr[p] = arr[i];
      arr[i] = tmp;
      i = p;
    }
  }

  pop(): { f: number; state: number } | undefined {
    const arr = this.heap;
    if (arr.length === 0) return undefined;
    const top = arr[0];
    const last = arr.pop()!;
    if (arr.length > 0) {
      arr[0] = last;
      let i = 0;
      const len = arr.length;
      while (true) {
        let smallest = i;
        const l = (i << 1) + 1;
        const r = l + 1;
        if (l < len && arr[l].f < arr[smallest].f) smallest = l;
        if (r < len && arr[r].f < arr[smallest].f) smallest = r;
        if (smallest === i) break;
        const tmp = arr[i];
        arr[i] = arr[smallest];
        arr[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }
}

function resolveHandleSide(
  handleId: string | null | undefined,
  fallback: HandleSide
): HandleSide {
  if (
    handleId === 'left' ||
    handleId === 'right' ||
    handleId === 'top' ||
    handleId === 'bottom'
  ) {
    return handleId;
  }
  return fallback;
}

function getSideVector(side: HandleSide): Point {
  switch (side) {
    case 'right':
      return { x: 1, y: 0 };
    case 'left':
      return { x: -1, y: 0 };
    case 'bottom':
      return { x: 0, y: 1 };
    case 'top':
      return { x: 0, y: -1 };
  }
}

function unitVec(v: Point): Point {
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-6) return { x: 1, y: 0 };
  return { x: v.x / len, y: v.y / len };
}

function getAnchorPoint(box: CardBox, side: HandleSide): Point {
  switch (side) {
    case 'left':
      return { x: box.x, y: box.y + box.h / 2 };
    case 'right':
      return { x: box.x + box.w, y: box.y + box.h / 2 };
    case 'top':
      return { x: box.x + box.w / 2, y: box.y };
    case 'bottom':
      return { x: box.x + box.w / 2, y: box.y + box.h };
  }
}

function getSafeStubPoint(
  anchor: Point,
  side: HandleSide,
  ownerId: string,
  allBoxes: CardBox[],
  desiredDist: number = PRIMARY_OFFSET
): Point {
  let maxDist = desiredDist;

  for (const b of allBoxes) {
    if (b.id === ownerId) continue;

    let facingGap: number | null = null;
    if (side === 'right' && anchor.y > b.y - 2 && anchor.y < b.y + b.h + 2 && b.x >= anchor.x - 1) {
      facingGap = Math.max(0, b.x - anchor.x);
    } else if (
      side === 'left' &&
      anchor.y > b.y - 2 &&
      anchor.y < b.y + b.h + 2 &&
      b.x + b.w <= anchor.x + 1
    ) {
      facingGap = Math.max(0, anchor.x - (b.x + b.w));
    } else if (
      side === 'bottom' &&
      anchor.x > b.x - 2 &&
      anchor.x < b.x + b.w + 2 &&
      b.y >= anchor.y - 1
    ) {
      facingGap = Math.max(0, b.y - anchor.y);
    } else if (
      side === 'top' &&
      anchor.x > b.x - 2 &&
      anchor.x < b.x + b.w + 2 &&
      b.y + b.h <= anchor.y + 1
    ) {
      facingGap = Math.max(0, anchor.y - (b.y + b.h));
    }

    if (facingGap !== null) {
      const safeLimit =
        facingGap > 28
          ? Math.min(facingGap * 0.48, facingGap - 14)
          : Math.max(0, Math.floor(facingGap * 0.5));
      maxDist = Math.min(maxDist, safeLimit);
    }
  }

  maxDist = Math.max(0, Math.min(desiredDist, maxDist));
  const vec = getSideVector(side);
  return {
    x: Math.round(anchor.x + vec.x * maxDist),
    y: Math.round(anchor.y + vec.y * maxDist),
  };
}

function getEdgeStyleKey(edge: WorkflowEdge): string {
  const stroke = typeof edge.style?.stroke === 'string' ? edge.style.stroke.trim() : '';
  const dash =
    typeof edge.style?.strokeDasharray === 'string' ? edge.style.strokeDasharray.trim() : '';
  const animated = edge.animated ? '1' : '0';
  return `${stroke}|${dash}|${animated}`;
}

function mergeSortedCoords(raw: number[], minGap = 2): number[] {
  if (raw.length === 0) return [];
  const sorted = [...raw].sort((a, b) => a - b);
  const out: number[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i] - out[out.length - 1] >= minGap) {
      out.push(sorted[i]);
    }
  }
  return out;
}

function findNearestCoordIndex(coords: number[], value: number): number {
  let lo = 0;
  let hi = coords.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (coords[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(coords[lo - 1] - value) < Math.abs(coords[lo] - value)) {
    return lo - 1;
  }
  return lo;
}

export function simplifyOrthogonal(points: Point[]): Point[] {
  if (points.length <= 2) return points;
  const deduped: Point[] = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const prev = deduped[deduped.length - 1];
    const cur = points[i];
    if (Math.abs(prev.x - cur.x) > 0.25 || Math.abs(prev.y - cur.y) > 0.25) {
      deduped.push(cur);
    }
  }
  if (deduped.length <= 2) return deduped;

  const out: Point[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i += 1) {
    const a = out[out.length - 1];
    const b = deduped[i];
    const c = deduped[i + 1];
    const sameX =
      Math.abs(a.x - b.x) < 0.5 &&
      Math.abs(b.x - c.x) < 0.5 &&
      (b.y - a.y) * (c.y - b.y) >= -0.5;
    const sameY =
      Math.abs(a.y - b.y) < 0.5 &&
      Math.abs(b.y - c.y) < 0.5 &&
      (b.x - a.x) * (c.x - b.x) >= -0.5;
    if (!sameX && !sameY) {
      out.push(b);
    }
  }
  out.push(deduped[deduped.length - 1]);
  return out;
}

export function buildCubicSvgPath(curve: CubicSegment): string {
  return `M ${curve.p0.x.toFixed(1)} ${curve.p0.y.toFixed(1)} C ${curve.c1.x.toFixed(1)} ${curve.c1.y.toFixed(1)}, ${curve.c2.x.toFixed(1)} ${curve.c2.y.toFixed(1)}, ${curve.p1.x.toFixed(1)} ${curve.p1.y.toFixed(1)}`;
}

function mergeConsecutivePolyPieces(rawPieces: RoutePiece[]): RoutePiece[] {
  const mergedPieces: RoutePiece[] = [];
  for (const piece of rawPieces) {
    if (piece.kind === 'cubic') {
      mergedPieces.push({
        kind: 'cubic',
        curve: {
          p0: { ...piece.curve.p0 },
          c1: { ...piece.curve.c1 },
          c2: { ...piece.curve.c2 },
          p1: { ...piece.curve.p1 },
        },
      });
    } else {
      const prev = mergedPieces[mergedPieces.length - 1];
      if (prev && prev.kind === 'poly') {
        for (const pt of piece.points) {
          const tail = prev.points[prev.points.length - 1];
          if (!tail || Math.abs(tail.x - pt.x) > 0.25 || Math.abs(tail.y - pt.y) > 0.25) {
            prev.points.push({ ...pt });
          }
        }
      } else {
        mergedPieces.push({
          kind: 'poly',
          points: piece.points.map((p) => ({ ...p })),
        });
      }
    }
  }
  return mergedPieces;
}

export function buildPathFromPieces(
  rawPieces: RoutePiece[],
  edgeType: string = 'smoothstep',
  snapStart?: Point,
  snapEnd?: Point
): string {
  if (rawPieces.length === 0) return '';

  const pieces = mergeConsecutivePolyPieces(rawPieces);

  if (snapStart && pieces.length > 0) {
    const first = pieces[0];
    if (first.kind === 'cubic') {
      const dir = unitVec({
        x: first.curve.c1.x - first.curve.p0.x,
        y: first.curve.c1.y - first.curve.p0.y,
      });
      const origLen = Math.hypot(
        first.curve.c1.x - first.curve.p0.x,
        first.curve.c1.y - first.curve.p0.y
      );
      const chordDist = Math.hypot(
        first.curve.p1.x - snapStart.x,
        first.curve.p1.y - snapStart.y
      );
      const shiftedLen = Math.min(chordDist * 0.55, Math.max(14, origLen));
      first.curve.p0 = { ...snapStart };
      first.curve.c1 = {
        x: snapStart.x + dir.x * shiftedLen,
        y: snapStart.y + dir.y * shiftedLen,
      };
    } else if (first.points.length >= 2) {
      if (first.points.length >= 3) {
        if (Math.abs(first.points[0].y - first.points[1].y) < 1) {
          first.points[1].y = snapStart.y;
        } else if (Math.abs(first.points[0].x - first.points[1].x) < 1) {
          first.points[1].x = snapStart.x;
        }
      }
      first.points[0] = { ...snapStart };
    }
  }

  if (snapEnd && pieces.length > 0) {
    const last = pieces[pieces.length - 1];
    if (last.kind === 'cubic') {
      const dir = unitVec({
        x: last.curve.c2.x - last.curve.p1.x,
        y: last.curve.c2.y - last.curve.p1.y,
      });
      const origLen = Math.hypot(
        last.curve.c2.x - last.curve.p1.x,
        last.curve.c2.y - last.curve.p1.y
      );
      const chordDist = Math.hypot(
        snapEnd.x - last.curve.p0.x,
        snapEnd.y - last.curve.p0.y
      );
      const shiftedLen = Math.min(chordDist * 0.55, Math.max(14, origLen));
      last.curve.p1 = { ...snapEnd };
      last.curve.c2 = {
        x: snapEnd.x + dir.x * shiftedLen,
        y: snapEnd.y + dir.y * shiftedLen,
      };
    } else if (last.points.length >= 2) {
      const n = last.points.length - 1;
      if (last.points.length >= 3) {
        if (Math.abs(last.points[n].y - last.points[n - 1].y) < 1) {
          last.points[n - 1].y = snapEnd.y;
        } else if (Math.abs(last.points[n].x - last.points[n - 1].x) < 1) {
          last.points[n - 1].x = snapEnd.x;
        }
      }
      last.points[n] = { ...snapEnd };
    }
  }

  return pieces
    .map((piece, idx) => {
      const segPath =
        piece.kind === 'cubic'
          ? buildCubicSvgPath(piece.curve)
          : buildSvgPathFromWaypoints(piece.points, edgeType);
      if (idx === 0) return segPath;
      return segPath.replace(/^M\s+[-.\d]+\s+[-.\d]+\s*/, '');
    })
    .join(' ')
    .trim();
}

export function buildSvgPathFromWaypoints(
  points: Point[],
  edgeType: string = 'smoothstep'
): string {
  const pts = simplifyOrthogonal(points);
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 2 || edgeType === 'step' || edgeType === 'straight') {
    return pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  }

  const maxRadius = edgeType === 'default' ? 40 : 32;
  const parts: string[] = [`M ${pts[0].x} ${pts[0].y}`];

  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;

    const len1 = Math.hypot(dx1, dy1);
    const len2 = Math.hypot(dx2, dy2);

    if (len1 < 1 || len2 < 1) {
      parts.push(`L ${curr.x} ${curr.y}`);
      continue;
    }

    const r = Math.min(maxRadius, len1 * 0.48, len2 * 0.48);
    const pStartX = curr.x - (dx1 / len1) * r;
    const pStartY = curr.y - (dy1 / len1) * r;
    const pEndX = curr.x + (dx2 / len2) * r;
    const pEndY = curr.y + (dy2 / len2) * r;

    parts.push(`L ${pStartX.toFixed(1)} ${pStartY.toFixed(1)}`);
    parts.push(
      `Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${pEndX.toFixed(1)} ${pEndY.toFixed(1)}`
    );
  }

  const last = pts[pts.length - 1];
  parts.push(`L ${last.x} ${last.y}`);
  return parts.join(' ');
}

function segmentIntersectsBox(a: Point, b: Point, box: CardBox, pad: number): boolean {
  const bx0 = box.x - pad;
  const by0 = box.y - pad;
  const bx1 = box.x + box.w + pad;
  const by1 = box.y + box.h + pad;

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;

  const checks: [number, number][] = [
    [-dx, a.x - bx0],
    [dx, bx1 - a.x],
    [-dy, a.y - by0],
    [dy, by1 - a.y],
  ];

  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-6) {
      if (q <= 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 < t1 - 1e-4;
}

function segmentsProperlyCross(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  const cross = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);

  const d1 = cross(a1, a2, b1);
  const d2 = cross(a1, a2, b2);
  const d3 = cross(b1, b2, a1);
  const d4 = cross(b1, b2, a2);

  return (
    ((d1 > 0.5 && d2 < -0.5) || (d1 < -0.5 && d2 > 0.5)) &&
    ((d3 > 0.5 && d4 < -0.5) || (d3 < -0.5 && d4 > 0.5))
  );
}

function sampleCubic(curve: CubicSegment, steps = 14): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    const tt = t * t;
    const uu = u * u;
    const uuu = uu * u;
    const ttt = tt * t;
    pts.push({
      x:
        uuu * curve.p0.x +
        3 * uu * t * curve.c1.x +
        3 * u * tt * curve.c2.x +
        ttt * curve.p1.x,
      y:
        uuu * curve.p0.y +
        3 * uu * t * curve.c1.y +
        3 * u * tt * curve.c2.y +
        ttt * curve.p1.y,
    });
  }
  return pts;
}

function evalCubicAt(curve: CubicSegment, t: number): Point {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x:
      uuu * curve.p0.x +
      3 * uu * t * curve.c1.x +
      3 * u * tt * curve.c2.x +
      ttt * curve.p1.x,
    y:
      uuu * curve.p0.y +
      3 * uu * t * curve.c1.y +
      3 * u * tt * curve.c2.y +
      ttt * curve.p1.y,
  };
}

function tryBuildSmoothCurve(
  pts: Point[],
  source: string,
  target: string,
  srcSide: HandleSide,
  tgtSide: HandleSide,
  trimmedAtStart: boolean,
  trimmedAtEnd: boolean,
  boxes: CardBox[],
  blockedHubPoints: Point[],
  overrideStartDir?: Point,
  overrideEndDir?: Point
): { curve: CubicSegment; sampled: Point[] } | null {
  const allowTwoPoint =
    pts.length === 2 &&
    (trimmedAtStart || trimmedAtEnd || Boolean(overrideStartDir) || Boolean(overrideEndDir));
  if (pts.length < (allowTwoPoint ? 2 : 3)) return null;

  if (allowTwoPoint) {
    const segDx = pts[1].x - pts[0].x;
    const segDy = pts[1].y - pts[0].y;
    const segLen = Math.hypot(segDx, segDy);
    if (segLen < 20) return null;
    const sDir = overrideStartDir ?? getSideVector(srcSide);
    const colinear = Math.abs((segDx / segLen) * sDir.y - (segDy / segLen) * sDir.x) < 0.08;
    if (colinear) return null;
  }

  // Never curve away from an active shared trunk hub that another line merges onto
  if (blockedHubPoints.length > 0) {
    for (let i = 1; i < pts.length - 1; i += 1) {
      if (
        blockedHubPoints.some(
          (hp) => Math.abs(hp.x - pts[i].x) < 2 && Math.abs(hp.y - pts[i].y) < 2
        )
      ) {
        return null;
      }
    }
  }

  const p0 = pts[0];
  const p1 = pts[pts.length - 1];
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 14) return null;

  const firstDx = pts[1].x - pts[0].x;
  const firstDy = pts[1].y - pts[0].y;
  const firstLen = Math.hypot(firstDx, firstDy);
  const lastDx = pts[pts.length - 1].x - pts[pts.length - 2].x;
  const lastDy = pts[pts.length - 1].y - pts[pts.length - 2].y;
  const lastLen = Math.hypot(lastDx, lastDy);
  if (firstLen < 1 || lastLen < 1) return null;

  const dStart =
    overrideStartDir ??
    (trimmedAtStart
      ? { x: firstDx / firstLen, y: firstDy / firstLen }
      : getSideVector(srcSide));
  const tgtOutVec = getSideVector(tgtSide);
  const dEnd =
    overrideEndDir ??
    (trimmedAtEnd
      ? { x: lastDx / lastLen, y: lastDy / lastLen }
      : { x: -tgtOutVec.x, y: -tgtOutVec.y });

  const dotStart = dx * dStart.x + dy * dStart.y;
  const dotEnd = dx * dEnd.x + dy * dEnd.y;
  if (dotStart < 2 || dotEnd < 2) return null;

  const isParallelEnds = Math.abs(dStart.x * dEnd.y - dStart.y * dEnd.x) < 0.1;
  const tightFrontGap =
    isParallelEnds && !trimmedAtStart && !trimmedAtEnd && Math.abs(dx * dStart.x + dy * dStart.y) < 72;
  let c1: Point;
  let c2: Point;
  if (isParallelEnds) {
    const primarySpan = Math.abs(dx * dStart.x + dy * dStart.y);
    if (primarySpan < 4) {
      return null;
    }
    const offset =
      primarySpan < 44
        ? Math.max(4, primarySpan * 0.5)
        : Math.min(primarySpan * 0.52, Math.max(22, primarySpan * 0.46));
    c1 = { x: p0.x + dStart.x * offset, y: p0.y + dStart.y * offset };
    c2 = { x: p1.x - dEnd.x * offset, y: p1.y - dEnd.y * offset };
  } else {
    const axis1 = Math.abs(dx * dStart.x + dy * dStart.y);
    const axis2 = Math.abs(dx * dEnd.x + dy * dEnd.y);
    if (axis1 < 12 || axis2 < 12) {
      return null;
    }
    const span1 = Math.min(axis1 * 0.55, 64);
    const span2 = Math.min(axis2 * 0.55, 64);
    c1 = { x: p0.x + dStart.x * span1, y: p0.y + dStart.y * span1 };
    c2 = { x: p1.x - dEnd.x * span2, y: p1.y - dEnd.y * span2 };
  }

  const curve: CubicSegment = { p0, c1, c2, p1 };
  const sampled = sampleCubic(curve, 14);
  const lastSegIdx = sampled.length - 2;
  const effectiveSrcAnchor = getAnchorPoint(
    boxes.find((b) => b.id === source) ?? { id: source, x: p0.x, y: p0.y, w: 0, h: 0 },
    srcSide
  );
  const effectiveTgtAnchor = getAnchorPoint(
    boxes.find((b) => b.id === target) ?? { id: target, x: p1.x, y: p1.y, w: 0, h: 0 },
    tgtSide
  );

  for (let i = 0; i < sampled.length - 1; i += 1) {
    const a = sampled[i];
    const b = sampled[i + 1];
    const midPt = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
    const inSrcFunnel =
      !trimmedAtStart &&
      i <= 4 &&
      Math.hypot(midPt.x - effectiveSrcAnchor.x, midPt.y - effectiveSrcAnchor.y) < 34 &&
      (srcSide === 'left' || srcSide === 'right'
        ? Math.abs(midPt.y - effectiveSrcAnchor.y) < 20
        : Math.abs(midPt.x - effectiveSrcAnchor.x) < 20);
    const inTgtFunnel =
      !trimmedAtEnd &&
      i >= lastSegIdx - 4 &&
      Math.hypot(midPt.x - effectiveTgtAnchor.x, midPt.y - effectiveTgtAnchor.y) < 34 &&
      (tgtSide === 'left' || tgtSide === 'right'
        ? Math.abs(midPt.y - effectiveTgtAnchor.y) < 20
        : Math.abs(midPt.x - effectiveTgtAnchor.x) < 20);

    for (const box of boxes) {
      if (box.id === source) {
        if (i === 0 || inSrcFunnel) {
          if (i > 0 && segmentIntersectsBox(a, b, box, 0)) return null;
          continue;
        }
        const pad = i === 1 ? 1 : tightFrontGap ? 2 : 8;
        if (segmentIntersectsBox(a, b, box, pad)) return null;
      } else if (box.id === target) {
        if (i === lastSegIdx || inTgtFunnel) {
          if (i < lastSegIdx && segmentIntersectsBox(a, b, box, 0)) return null;
          continue;
        }
        const pad = i === lastSegIdx - 1 ? 1 : tightFrontGap ? 2 : 8;
        if (segmentIntersectsBox(a, b, box, pad)) return null;
      } else {
        if (segmentIntersectsBox(a, b, box, 8)) return null;
      }
    }
  }

  return { curve, sampled };
}

/**
 * Attempts a single unbroken smooth-rope cubic Bezier directly between source and target handles.
 * Ideal for unobstructed edges and multi-branch fan-outs/fan-ins, ensuring zero hub kinks,
 * exact handle departure/arrival tangents, and smooth non-crossing rope geometry at all distances.
 */
function tryBuildDirectSmoothRope(
  srcAnchor: Point,
  tgtAnchor: Point,
  source: string,
  target: string,
  srcSide: HandleSide,
  tgtSide: HandleSide,
  boxes: CardBox[],
  occupiedSegments: { edgeId: string; source: string; target: string; a: Point; b: Point }[]
): { curve: CubicSegment; sampled: Point[] } | null {
  const srcOut = getSideVector(srcSide);
  const tgtOut = getSideVector(tgtSide);
  const dx = tgtAnchor.x - srcAnchor.x;
  const dy = tgtAnchor.y - srcAnchor.y;
  const dist = Math.hypot(dx, dy);

  const forwardStart = dx * srcOut.x + dy * srcOut.y;
  const forwardEnd = -dx * tgtOut.x - dy * tgtOut.y;
  if (dist < 4 || forwardStart < 2 || forwardEnd < 2) {
    return null;
  }

  const dEnd = { x: -tgtOut.x, y: -tgtOut.y };
  const isParallelEnds = Math.abs(srcOut.x * dEnd.y - srcOut.y * dEnd.x) < 0.1;
  let c1: Point;
  let c2: Point;

  if (isParallelEnds) {
    const primarySpan = Math.abs(dx * srcOut.x + dy * srcOut.y);
    if (primarySpan < 4) return null;
    const offset =
      primarySpan < 44
        ? Math.max(4, primarySpan * 0.5)
        : Math.min(primarySpan * 0.52, Math.max(22, primarySpan * 0.46));
    c1 = { x: srcAnchor.x + srcOut.x * offset, y: srcAnchor.y + srcOut.y * offset };
    c2 = { x: tgtAnchor.x + tgtOut.x * offset, y: tgtAnchor.y + tgtOut.y * offset };
  } else {
    const axis1 = Math.abs(dx * srcOut.x + dy * srcOut.y);
    const axis2 = Math.abs(dx * dEnd.x + dy * dEnd.y);
    if (axis1 < 12 || axis2 < 12) return null;
    const span1 = Math.min(axis1 * 0.55, 64);
    const span2 = Math.min(axis2 * 0.55, 64);
    c1 = { x: srcAnchor.x + srcOut.x * span1, y: srcAnchor.y + srcOut.y * span1 };
    c2 = { x: tgtAnchor.x + tgtOut.x * span2, y: tgtAnchor.y + tgtOut.y * span2 };
  }

  const facingAxis = Math.min(forwardStart, forwardEnd);
  const isTightGap = facingAxis < 72;
  const curve: CubicSegment = { p0: srcAnchor, c1, c2, p1: tgtAnchor };
  const sampled = sampleCubic(curve, 18);
  const lastSegIdx = sampled.length - 2;

  for (let i = 0; i <= lastSegIdx; i += 1) {
    const a = sampled[i];
    const b = sampled[i + 1];
    const midSeg = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
    const inSrcFunnel =
      i <= 2 &&
      Math.hypot(midSeg.x - srcAnchor.x, midSeg.y - srcAnchor.y) < 28 &&
      (srcSide === 'left' || srcSide === 'right'
        ? Math.abs(midSeg.y - srcAnchor.y) < 16
        : Math.abs(midSeg.x - srcAnchor.x) < 16);
    const inTgtFunnel =
      i >= lastSegIdx - 2 &&
      Math.hypot(midSeg.x - tgtAnchor.x, midSeg.y - tgtAnchor.y) < 28 &&
      (tgtSide === 'left' || tgtSide === 'right'
        ? Math.abs(midSeg.y - tgtAnchor.y) < 16
        : Math.abs(midSeg.x - tgtAnchor.x) < 16);

    for (const box of boxes) {
      const isSrc = box.id === source;
      const isTgt = box.id === target;
      if ((isSrc && inSrcFunnel) || (isTgt && inTgtFunnel)) {
        if (i > 0 && i < lastSegIdx && segmentIntersectsBox(a, b, box, 0)) {
          return null;
        }
        continue;
      }
      const pad = isSrc || isTgt ? (isTightGap ? 1 : 3) : 8;
      if (segmentIntersectsBox(a, b, box, pad)) {
        return null;
      }
    }

    for (const seg of occupiedSegments) {
      const sharesEndpoint =
        seg.source === source ||
        seg.target === target ||
        seg.source === target ||
        seg.target === source;
      if (sharesEndpoint && (i <= 2 || i >= lastSegIdx - 2)) {
        continue;
      }
      if (segmentsProperlyCross(a, b, seg.a, seg.b)) {
        return null;
      }
    }
  }

  return { curve, sampled };
}

/**
 * Converts a multi-corner orthogonal A* waypoint sequence around obstacles into a
 * continuous G1-smooth rope spline built strictly from cubic Bezier segments so detouring
 * lines flow gracefully like a rope instead of rendering boxy right-angle corners.
 */
function buildRopeSplinePieces(
  rawPts: Point[],
  source: string,
  target: string,
  srcSide: HandleSide,
  tgtSide: HandleSide,
  trimmedAtStart: boolean,
  trimmedAtEnd: boolean,
  boxes: CardBox[],
  overrideStartDir?: Point,
  overrideEndDir?: Point
): RoutePiece[] | null {
  let pts = simplifyOrthogonal(rawPts);
  if (pts.length < 3) return null;

  // Upgrade a tight 1-corner L-step between two parallel hub tangents (e.g. steep vertical
  // S-transition between two horizontal fork/merge stems) into a balanced 4-point S-bridge
  // so both hubs depart and arrive tangentially along their trunks with 0° kink.
  if (
    pts.length === 3 &&
    overrideStartDir &&
    overrideEndDir &&
    Math.abs(overrideStartDir.x * overrideEndDir.y - overrideStartDir.y * overrideEndDir.x) < 0.1
  ) {
    const horizontalEnds = Math.abs(overrideStartDir.x) > Math.abs(overrideStartDir.y);
    const span = horizontalEnds ? Math.abs(pts[2].x - pts[0].x) : Math.abs(pts[2].y - pts[0].y);
    if (span >= 12) {
      if (horizontalEnds) {
        const midX = Math.round((pts[0].x + pts[2].x) * 0.5);
        pts = [pts[0], { x: midX, y: pts[0].y }, { x: midX, y: pts[2].y }, pts[2]];
      } else {
        const midY = Math.round((pts[0].y + pts[2].y) * 0.5);
        pts = [pts[0], { x: pts[0].x, y: midY }, { x: pts[2].x, y: midY }, pts[2]];
      }
    }
  }

  const n = pts.length - 1;
  const firstLen = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  const lastLen = Math.hypot(pts[n].x - pts[n - 1].x, pts[n].y - pts[n - 1].y);
  if (firstLen < 2 || lastLen < 2) return null;

  const startLeadCandidates: number[] = trimmedAtStart
    ? [0]
    : firstLen > 72
    ? Array.from(
        new Set([
          Math.max(18, Math.min(24, firstLen * 0.22)),
          Math.max(18, Math.min(44, firstLen * 0.42)),
          Math.max(18, firstLen - 64),
        ])
      )
    : [0];
  const endLeadCandidates: number[] = trimmedAtEnd
    ? [0]
    : lastLen > 72
    ? Array.from(
        new Set([
          Math.max(18, Math.min(24, lastLen * 0.22)),
          Math.max(18, Math.min(44, lastLen * 0.42)),
          Math.max(18, lastLen - 64),
        ])
      )
    : [0];

  const tryLeads = (
    lead0: number,
    leadLast: number,
    maxArm: number,
    obsPad: number
  ): RoutePiece[] | null => {
    const pieces: RoutePiece[] = [];
    let cursor = pts[0];

    for (let i = 1; i < n; i += 1) {
      const prevPt = pts[i - 1];
      const ctrl = pts[i];
      const nextPt = pts[i + 1];
      const inVec = { x: ctrl.x - prevPt.x, y: ctrl.y - prevPt.y };
      const outVec = { x: nextPt.x - ctrl.x, y: nextPt.y - ctrl.y };
      const inLen = Math.hypot(inVec.x, inVec.y);
      const outLen = Math.hypot(outVec.x, outVec.y);
      if (inLen < 1 || outLen < 1) continue;

      const uIn = { x: inVec.x / inLen, y: inVec.y / inLen };
      const uOut = { x: outVec.x / outLen, y: outVec.y / outLen };

      const armInLimit =
        i === 1
          ? Math.max(2, inLen - (lead0 > 1 ? lead0 : 0))
          : Math.min(maxArm, inLen * 0.48);
      const armOutLimit =
        i === n - 1
          ? Math.max(2, outLen - (leadLast > 1 ? leadLast : 0))
          : Math.min(maxArm, outLen * 0.48);

      const armIn = Math.min(armInLimit, Math.max(12, inLen));
      const armOut = Math.min(armOutLimit, Math.max(12, outLen));

      const a: Point =
        i === 1 && lead0 <= 1
          ? pts[0]
          : { x: ctrl.x - uIn.x * armIn, y: ctrl.y - uIn.y * armIn };
      const b: Point =
        i === n - 1 && leadLast <= 1
          ? pts[n]
          : { x: ctrl.x + uOut.x * armOut, y: ctrl.y + uOut.y * armOut };

      if (Math.hypot(a.x - cursor.x, a.y - cursor.y) > 1.5) {
        pieces.push({ kind: 'poly', points: [cursor, a] });
      }

      let c1: Point = { x: a.x + (2 / 3) * (ctrl.x - a.x), y: a.y + (2 / 3) * (ctrl.y - a.y) };
      let c2: Point = { x: b.x + (2 / 3) * (ctrl.x - b.x), y: b.y + (2 / 3) * (ctrl.y - b.y) };

      // Preserve exact G1 tangent when departing/entering a shared hub that turns perpendicular
      if (i === 1 && lead0 <= 1 && overrideStartDir) {
        const segU = unitVec({ x: ctrl.x - a.x, y: ctrl.y - a.y });
        if (segU.x * overrideStartDir.x + segU.y * overrideStartDir.y < 0.7) {
          const span = Math.min(36, Math.hypot(b.x - a.x, b.y - a.y) * 0.45);
          c1 = { x: a.x + overrideStartDir.x * span, y: a.y + overrideStartDir.y * span };
        }
      }
      if (i === n - 1 && leadLast <= 1 && overrideEndDir) {
        const segU = unitVec({ x: b.x - ctrl.x, y: b.y - ctrl.y });
        if (segU.x * overrideEndDir.x + segU.y * overrideEndDir.y < 0.7) {
          const span = Math.min(36, Math.hypot(b.x - a.x, b.y - a.y) * 0.45);
          c2 = { x: b.x - overrideEndDir.x * span, y: b.y - overrideEndDir.y * span };
        }
      }

      const curve: CubicSegment = { p0: a, c1, c2, p1: b };
      const sampled = sampleCubic(curve, 12);
      for (let s = 0; s < sampled.length - 1; s += 1) {
        const pA = sampled[s];
        const pB = sampled[s + 1];
        for (const box of boxes) {
          const isFirstSeg = i === 1 && s <= 2 && box.id === source;
          const isLastSeg = i === n - 1 && s >= sampled.length - 4 && box.id === target;
          if (isFirstSeg || isLastSeg) {
            if (
              (box.id === source && !trimmedAtStart && (srcSide === 'left' || srcSide === 'right' ? Math.abs(pB.y - pts[0].y) < 18 : Math.abs(pB.x - pts[0].x) < 18)) ||
              (box.id === target && !trimmedAtEnd && (tgtSide === 'left' || tgtSide === 'right' ? Math.abs(pA.y - pts[n].y) < 18 : Math.abs(pA.x - pts[n].x) < 18))
            ) {
              continue;
            }
          }
          const pad = box.id === source || box.id === target ? 2 : obsPad;
          if (segmentIntersectsBox(pA, pB, box, pad)) {
            return null;
          }
        }
      }
      pieces.push({ kind: 'cubic', curve });
      cursor = b;
    }

    if (Math.hypot(pts[n].x - cursor.x, pts[n].y - cursor.y) > 1.5) {
      pieces.push({ kind: 'poly', points: [cursor, pts[n]] });
    }

    return pieces;
  };

  for (const [maxArm, obsPad] of [
    [96, 15],
    [60, 15],
    [60, 6],
    [34, 6],
    [20, 4],
  ] as const) {
    for (let idx = 0; idx < Math.max(startLeadCandidates.length, endLeadCandidates.length); idx += 1) {
      const l0 = startLeadCandidates[Math.min(idx, startLeadCandidates.length - 1)];
      const lLast = endLeadCandidates[Math.min(idx, endLeadCandidates.length - 1)];
      const built = tryLeads(l0, lLast, maxArm, obsPad);
      if (built) return built;
    }
  }
  return null;
}

interface SegOccupant {
  edgeId: string;
  source: string;
  sourceSide: HandleSide;
  target: string;
  targetSide: HandleSide;
  styleKey: string;
}

interface VertexOccupant {
  edgeId: string;
  source: string;
  sourceSide: HandleSide;
  target: string;
  targetSide: HandleSide;
  styleKey: string;
  hasH: boolean;
  hasV: boolean;
}

function deduplicatePoints(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const pt of points) {
    if (!out.some((p) => Math.abs(p.x - pt.x) < 1 && Math.abs(p.y - pt.y) < 1)) {
      out.push(pt);
    }
  }
  return out;
}

/**
 * Re-inserts exact merge/fork hub coordinates back onto straight axis-aligned
 * segments when simplifyOrthogonal removed a collinear midpoint, ensuring every
 * downstream curve split preserves 100% continuity at shared trunk hubs.
 */
function injectHubsAlongPolyline(pts: Point[], hubs: Point[]): Point[] {
  if (pts.length < 2 || hubs.length === 0) return pts;
  const out: Point[] = [pts[0]];

  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];

    if (Math.abs(a.y - b.y) < 1) {
      const minX = Math.min(a.x, b.x);
      const maxX = Math.max(a.x, b.x);
      const hits = hubs
        .filter((h) => Math.abs(h.y - a.y) < 1.5 && h.x > minX + 1 && h.x < maxX - 1)
        .sort((p, q) => (b.x > a.x ? p.x - q.x : q.x - p.x))
        .map((h) => ({ x: h.x, y: a.y }));
      for (const hit of hits) {
        const prev = out[out.length - 1];
        if (Math.abs(prev.x - hit.x) > 0.5 || Math.abs(prev.y - hit.y) > 0.5) {
          out.push(hit);
        }
      }
    } else if (Math.abs(a.x - b.x) < 1) {
      const minY = Math.min(a.y, b.y);
      const maxY = Math.max(a.y, b.y);
      const hits = hubs
        .filter((h) => Math.abs(h.x - a.x) < 1.5 && h.y > minY + 1 && h.y < maxY - 1)
        .sort((p, q) => (b.y > a.y ? p.y - q.y : q.y - p.y))
        .map((h) => ({ x: a.x, y: h.y }));
      for (const hit of hits) {
        const prev = out[out.length - 1];
        if (Math.abs(prev.x - hit.x) > 0.5 || Math.abs(prev.y - hit.y) > 0.5) {
          out.push(hit);
        }
      }
    }

    const lastOut = out[out.length - 1];
    if (Math.abs(lastOut.x - b.x) > 0.5 || Math.abs(lastOut.y - b.y) > 0.5) {
      out.push(b);
    }
  }

  return out;
}

interface LabelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface EdgeSegmentInfo {
  edgeId: string;
  source: string;
  target: string;
  a: Point;
  b: Point;
}

function pointToSegmentDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function getSegmentIntersection(a1: Point, a2: Point, b1: Point, b2: Point): Point | null {
  if (!segmentsProperlyCross(a1, a2, b1, b2)) return null;
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / denom;
  return {
    x: Math.round((a1.x + t * dax) * 10) / 10,
    y: Math.round((a1.y + t * day) * 10) / 10,
  };
}

function rectOverlapsBox(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  box: CardBox,
  pad: number
): boolean {
  return (
    cx + halfW > box.x - pad &&
    cx - halfW < box.x + box.w + pad &&
    cy + halfH > box.y - pad &&
    cy - halfH < box.y + box.h + pad
  );
}

function rectOverlapsLabelRect(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  other: LabelRect,
  pad: number
): boolean {
  return (
    Math.abs(cx - other.x) < halfW + other.w * 0.5 + pad &&
    Math.abs(cy - other.y) < halfH + other.h * 0.5 + pad
  );
}

function rectIntersectsSegment(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  a: Point,
  b: Point,
  pad: number
): boolean {
  return segmentIntersectsBox(
    a,
    b,
    { id: '', x: cx - halfW, y: cy - halfH, w: halfW * 2, h: halfH * 2 },
    pad
  );
}

function evaluateRectHazards(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  edgeId: string,
  boxes: CardBox[],
  allSegments: EdgeSegmentInfo[],
  junctions: Point[],
  handleAnchors: Point[],
  usedLabelRects: LabelRect[]
): {
  hitsCard: boolean;
  hitsJunction: boolean;
  hitsOtherEdge: boolean;
  hitsOwnEdge: boolean;
  hitsOtherLabel: boolean;
} {
  const hitsCard = boxes.some((b) => rectOverlapsBox(cx, cy, halfW, halfH, b, 5));
  const hitsJunction =
    junctions.some(
      (jp) => Math.abs(cx - jp.x) < halfW + 14 && Math.abs(cy - jp.y) < halfH + 14
    ) ||
    handleAnchors.some(
      (ha) => Math.abs(cx - ha.x) < halfW + 9 && Math.abs(cy - ha.y) < halfH + 9
    );

  let hitsOtherEdge = false;
  let hitsOwnEdge = false;
  for (const seg of allSegments) {
    if (seg.edgeId === edgeId) {
      if (!hitsOwnEdge && rectIntersectsSegment(cx, cy, halfW, halfH, seg.a, seg.b, 5)) {
        hitsOwnEdge = true;
      }
    } else if (!hitsOtherEdge && rectIntersectsSegment(cx, cy, halfW, halfH, seg.a, seg.b, 6)) {
      hitsOtherEdge = true;
    }
  }

  const hitsOtherLabel = usedLabelRects.some((lr) =>
    rectOverlapsLabelRect(cx, cy, halfW, halfH, lr, 6)
  );

  return { hitsCard, hitsJunction, hitsOtherEdge, hitsOwnEdge, hitsOtherLabel };
}

function computeFreeRectAtPoint(pt: Point, boxes: CardBox[], margin = 5): LabelSpace {
  let halfW = 160;
  let halfH = 96;

  for (const box of boxes) {
    const left = box.x - margin;
    const right = box.x + box.w + margin;
    const top = box.y - margin;
    const bottom = box.y + box.h + margin;
    if (bottom > pt.y - 14 && top < pt.y + 14) {
      if (right <= pt.x) halfW = Math.min(halfW, pt.x - right);
      else if (left >= pt.x) halfW = Math.min(halfW, left - pt.x);
      else halfW = 0;
    }
  }

  const checkHalfW = Math.min(22, Math.max(6, halfW - 1));
  for (const box of boxes) {
    const left = box.x - margin;
    const right = box.x + box.w + margin;
    const top = box.y - margin;
    const bottom = box.y + box.h + margin;
    if (right > pt.x - checkHalfW && left < pt.x + checkHalfW) {
      if (bottom <= pt.y) halfH = Math.min(halfH, pt.y - bottom);
      else if (top >= pt.y) halfH = Math.min(halfH, top - pt.y);
      else halfH = 0;
    }
  }

  return {
    w: Math.max(0, Math.round(halfW * 2)),
    h: Math.max(0, Math.round(halfH * 2)),
  };
}

function computeEffectiveSpaceAtPoint(
  pt: Point,
  edgeId: string,
  boxes: CardBox[],
  allSegments: EdgeSegmentInfo[],
  junctions: Point[],
  handleAnchors: Point[],
  usedLabelRects: LabelRect[]
): { space: LabelSpace; onEdgeClear: boolean } {
  const cardSpace = computeFreeRectAtPoint(pt, boxes, 5);
  let halfW = cardSpace.w * 0.5;
  let halfH = cardSpace.h * 0.5;
  let onEdgeClear = halfW >= 8 && halfH >= 8;

  for (const jp of junctions) {
    const dist = Math.hypot(pt.x - jp.x, pt.y - jp.y);
    if (dist < 22) {
      onEdgeClear = false;
    }
    const dx = Math.max(0, Math.abs(pt.x - jp.x) - 18);
    const dy = Math.max(0, Math.abs(pt.y - jp.y) - 18);
    if (Math.abs(pt.y - jp.y) < 16) halfW = Math.min(halfW, dx);
    if (Math.abs(pt.x - jp.x) < 18) halfH = Math.min(halfH, dy);
  }

  for (const ha of handleAnchors) {
    const dist = Math.hypot(pt.x - ha.x, pt.y - ha.y);
    if (dist < 11) {
      onEdgeClear = false;
    }
    const dx = Math.max(0, Math.abs(pt.x - ha.x) - 6);
    const dy = Math.max(0, Math.abs(pt.y - ha.y) - 6);
    if (Math.abs(pt.y - ha.y) < 12) halfW = Math.min(halfW, dx);
    if (Math.abs(pt.x - ha.x) < 12) halfH = Math.min(halfH, dy);
  }

  for (const seg of allSegments) {
    if (seg.edgeId === edgeId) continue;
    const dist = pointToSegmentDist(pt, seg.a, seg.b);
    if (dist < 15) {
      onEdgeClear = false;
    }
    const segPad = 8;
    const isH = Math.abs(seg.a.y - seg.b.y) < 3;
    const isV = Math.abs(seg.a.x - seg.b.x) < 3;
    if (isH || isV) {
      const minSX = Math.min(seg.a.x, seg.b.x) - segPad;
      const maxSX = Math.max(seg.a.x, seg.b.x) + segPad;
      const minSY = Math.min(seg.a.y, seg.b.y) - segPad;
      const maxSY = Math.max(seg.a.y, seg.b.y) + segPad;
      if (maxSY > pt.y - 12 && minSY < pt.y + 12) {
        if (maxSX <= pt.x) halfW = Math.min(halfW, pt.x - maxSX);
        else if (minSX >= pt.x) halfW = Math.min(halfW, minSX - pt.x);
        else if (maxSY > pt.y - 10 && minSY < pt.y + 10) halfW = 0;
      }
      if (maxSX > pt.x - 16 && minSX < pt.x + 16) {
        if (maxSY <= pt.y) halfH = Math.min(halfH, pt.y - maxSY);
        else if (minSY >= pt.y) halfH = Math.min(halfH, minSY - pt.y);
        else if (maxSX > pt.x - 10 && minSX < pt.x + 10) halfH = 0;
      }
    } else if (dist < 60) {
      const clearance = Math.max(0, dist - segPad);
      halfW = Math.min(halfW, clearance);
      halfH = Math.min(halfH, clearance);
    }
  }

  for (const lr of usedLabelRects) {
    if (rectOverlapsLabelRect(pt.x, pt.y, 10, 10, lr, 4)) {
      onEdgeClear = false;
    }
    const pad = 5;
    const gapX = Math.max(0, Math.abs(pt.x - lr.x) - lr.w * 0.5 - pad);
    const gapY = Math.max(0, Math.abs(pt.y - lr.y) - lr.h * 0.5 - pad);
    if (gapY < 13) halfW = Math.min(halfW, gapX);
    if (gapX < 18) halfH = Math.min(halfH, gapY);
  }

  return {
    space: {
      w: Math.max(0, Math.round(halfW * 2)),
      h: Math.max(0, Math.round(halfH * 2)),
    },
    onEdgeClear,
  };
}

function computeExternalCalloutSpace(
  pt: Point,
  edgeId: string,
  boxes: CardBox[],
  allSegments: EdgeSegmentInfo[],
  junctions: Point[],
  handleAnchors: Point[],
  usedLabelRects: LabelRect[]
): LabelSpace {
  const cardSpace = computeFreeRectAtPoint(pt, boxes, 6);
  let halfW = cardSpace.w * 0.5;
  let halfH = cardSpace.h * 0.5;

  for (const jp of junctions) {
    const dx = Math.max(0, Math.abs(pt.x - jp.x) - 14);
    const dy = Math.max(0, Math.abs(pt.y - jp.y) - 14);
    if (Math.abs(pt.y - jp.y) < 18) halfW = Math.min(halfW, dx);
    if (Math.abs(pt.x - jp.x) < 20) halfH = Math.min(halfH, dy);
  }

  for (const ha of handleAnchors) {
    const dx = Math.max(0, Math.abs(pt.x - ha.x) - 6);
    const dy = Math.max(0, Math.abs(pt.y - ha.y) - 6);
    if (Math.abs(pt.y - ha.y) < 14) halfW = Math.min(halfW, dx);
    if (Math.abs(pt.x - ha.x) < 14) halfH = Math.min(halfH, dy);
  }

  for (const seg of allSegments) {
    const segPad = seg.edgeId === edgeId ? 5 : 7;
    const isH = Math.abs(seg.a.y - seg.b.y) < 3;
    const isV = Math.abs(seg.a.x - seg.b.x) < 3;
    if (isH || isV) {
      const minSX = Math.min(seg.a.x, seg.b.x) - segPad;
      const maxSX = Math.max(seg.a.x, seg.b.x) + segPad;
      const minSY = Math.min(seg.a.y, seg.b.y) - segPad;
      const maxSY = Math.max(seg.a.y, seg.b.y) + segPad;
      if (maxSY > pt.y - 14 && minSY < pt.y + 14) {
        if (maxSX <= pt.x) halfW = Math.min(halfW, pt.x - maxSX);
        else if (minSX >= pt.x) halfW = Math.min(halfW, minSX - pt.x);
        else if (maxSY > pt.y - 10 && minSY < pt.y + 10) halfW = 0;
      }
      if (maxSX > pt.x - 18 && minSX < pt.x + 18) {
        if (maxSY <= pt.y) halfH = Math.min(halfH, pt.y - maxSY);
        else if (minSY >= pt.y) halfH = Math.min(halfH, minSY - pt.y);
        else if (maxSX > pt.x - 10 && minSX < pt.x + 10) halfH = 0;
      }
    } else {
      const dist = pointToSegmentDist(pt, seg.a, seg.b);
      if (dist < 60) {
        const clearance = Math.max(0, dist - segPad);
        halfW = Math.min(halfW, clearance);
        halfH = Math.min(halfH, clearance);
      }
    }
  }

  for (const lr of usedLabelRects) {
    const pad = 5;
    const gapX = Math.max(0, Math.abs(pt.x - lr.x) - lr.w * 0.5 - pad);
    const gapY = Math.max(0, Math.abs(pt.y - lr.y) - lr.h * 0.5 - pad);
    if (gapY < 16) halfW = Math.min(halfW, gapX);
    if (gapX < 20) halfH = Math.min(halfH, gapY);
  }

  return {
    w: Math.max(0, Math.round(halfW * 2)),
    h: Math.max(0, Math.round(halfH * 2)),
  };
}

function findExternalCalloutPosition(
  anchor: Point,
  tangent: Point,
  edgeId: string,
  hasUserLabel: boolean,
  boxes: CardBox[],
  allSegments: EdgeSegmentInfo[],
  junctions: Point[],
  handleAnchors: Point[],
  usedLabelRects: LabelRect[]
): { pos: Point; space: LabelSpace } | null {
  const t = unitVec(tangent);
  const n = { x: -t.y, y: t.x };
  const dirs: Point[] = [
    n,
    { x: -n.x, y: -n.y },
    unitVec({ x: n.x + t.x * 0.7, y: n.y + t.y * 0.7 }),
    unitVec({ x: -n.x + t.x * 0.7, y: -n.y + t.y * 0.7 }),
    unitVec({ x: n.x - t.x * 0.7, y: n.y - t.y * 0.7 }),
    unitVec({ x: -n.x - t.x * 0.7, y: -n.y - t.y * 0.7 }),
    { x: 0, y: -1 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 1, y: 0 },
  ];

  const anchorAdjacentBoxes = new Set<string>();
  for (const b of boxes) {
    if (
      anchor.x >= b.x - 6 &&
      anchor.x <= b.x + b.w + 6 &&
      anchor.y >= b.y - 6 &&
      anchor.y <= b.y + b.h + 6
    ) {
      anchorAdjacentBoxes.add(b.id);
    }
  }

  const closeRadii = [32, 46, 64, 84];
  const wideRadii = [106, 132, 162, 196];
  const allRadii = [...closeRadii, ...wideRadii];
  const wideHalfW = hasUserLabel ? 58 : 48;

  const evalBest = (radii: number[], halfW: number, halfH: number) => {
    let bestPt: Point | null = null;
    let bestScore = Infinity;
    let bestHitsCard = true;

    for (const r of radii) {
      for (const dir of dirs) {
        const cand: Point = {
          x: Math.round(anchor.x + dir.x * r),
          y: Math.round(anchor.y + dir.y * r),
        };
        const hazards = evaluateRectHazards(
          cand.x,
          cand.y,
          halfW,
          halfH,
          edgeId,
          boxes,
          allSegments,
          junctions,
          handleAnchors,
          usedLabelRects
        );

        let penalty = r * 1.8;
        if (hazards.hitsCard) penalty += 80000;
        if (hazards.hitsJunction) penalty += 30000;
        if (hazards.hitsOtherEdge) penalty += 15000;
        if (hazards.hitsOtherLabel) penalty += 10000;
        if (hazards.hitsOwnEdge) penalty += 8000;

        // Avoid leader pointers slicing across unrelated card bodies
        const leaderBlocked = boxes.some(
          (b) => !anchorAdjacentBoxes.has(b.id) && segmentIntersectsBox(anchor, cand, b, 2)
        );
        if (leaderBlocked) penalty += 20000;

        if (penalty < bestScore) {
          bestScore = penalty;
          bestPt = cand;
          bestHitsCard = hazards.hitsCard;
        }
      }
      if (bestPt && !bestHitsCard && bestScore < 400) {
        return { pt: bestPt, score: bestScore, hitsCard: bestHitsCard };
      }
    }

    return bestPt ? { pt: bestPt, score: bestScore, hitsCard: bestHitsCard } : null;
  };

  // Search priority:
  // 1) Close horizontal pill -> 2) Close wrapped stacked square -> 3) Wider pill -> 4) Wider square -> 5) Condensed percent / ready_dot / dot
  const stages: readonly { radii: number[]; halfW: number; halfH: number; maxScore: number }[] = [
    { radii: closeRadii, halfW: wideHalfW, halfH: 14, maxScore: 400 },
    { radii: closeRadii, halfW: 24, halfH: 22, maxScore: 400 },
    { radii: wideRadii, halfW: wideHalfW, halfH: 14, maxScore: 600 },
    { radii: wideRadii, halfW: 24, halfH: 22, maxScore: 600 },
    { radii: allRadii, halfW: 19, halfH: 12, maxScore: 12000 },
    { radii: allRadii, halfW: 15, halfH: 13, maxScore: 12000 },
    { radii: allRadii, halfW: 9, halfH: 9, maxScore: 12000 },
  ];

  let chosen: Point | null = null;
  for (const st of stages) {
    const res = evalBest(st.radii, st.halfW, st.halfH);
    if (res && !res.hitsCard && res.score < st.maxScore) {
      chosen = res.pt;
      break;
    }
  }

  if (!chosen) {
    const fb = evalBest(allRadii, 22, 21) ?? evalBest(allRadii, 10, 10);
    chosen = fb?.pt ?? null;
  }

  if (!chosen) return null;

  const space = computeExternalCalloutSpace(
    chosen,
    edgeId,
    boxes,
    allSegments,
    junctions,
    handleAnchors,
    usedLabelRects
  );
  return { pos: chosen, space };
}

function pickLabelAndCalloutPosition(
  edgeId: string,
  hasUserLabel: boolean,
  pieces: RoutePiece[],
  fallbackWaypoints: Point[],
  boxes: CardBox[],
  allSegments: EdgeSegmentInfo[],
  junctions: Point[],
  handleAnchors: Point[],
  usedLabelRects: LabelRect[]
): {
  x: number;
  y: number;
  space: LabelSpace;
  onEdgeClear: boolean;
  calloutPos: Point | null;
  calloutSpace: LabelSpace | null;
} {
  let bestPos: Point =
    fallbackWaypoints.length >= 2
      ? {
          x: (fallbackWaypoints[0].x + fallbackWaypoints[fallbackWaypoints.length - 1].x) / 2,
          y: (fallbackWaypoints[0].y + fallbackWaypoints[fallbackWaypoints.length - 1].y) / 2,
        }
      : fallbackWaypoints[0] ?? { x: 0, y: 0 };
  let bestTangent: Point =
    fallbackWaypoints.length >= 2
      ? unitVec({
          x: fallbackWaypoints[fallbackWaypoints.length - 1].x - fallbackWaypoints[0].x,
          y: fallbackWaypoints[fallbackWaypoints.length - 1].y - fallbackWaypoints[0].y,
        })
      : { x: 1, y: 0 };

  const initEval = computeEffectiveSpaceAtPoint(
    bestPos,
    edgeId,
    boxes,
    allSegments,
    junctions,
    handleAnchors,
    usedLabelRects
  );
  let bestSpace = initEval.space;
  let bestOnEdgeClear = initEval.onEdgeClear;
  let bestScore = -Infinity;

  const evaluateCandidate = (
    candidate: Point,
    tangent: Point,
    segLen: number,
    centerDist: number,
    bonus = 0
  ) => {
    const { space, onEdgeClear } = computeEffectiveSpaceAtPoint(
      candidate,
      edgeId,
      boxes,
      allSegments,
      junctions,
      handleAnchors,
      usedLabelRects
    );
    const insideCard =
      space.w < 8 ||
      space.h < 8 ||
      boxes.some(
        (box) =>
          candidate.x >= box.x - 4 &&
          candidate.x <= box.x + box.w + 4 &&
          candidate.y >= box.y - 4 &&
          candidate.y <= box.y + box.h + 4
      );
    const fitsWide = space.w >= 96 && space.h >= 24 ? 120 : 0;
    const fitsSquare = space.w >= 44 && space.h >= 44 ? 60 : 0;
    const spaceBonus =
      Math.min(space.w, 120) * 1.4 + Math.min(space.h, 52) * 0.9 + fitsWide + fitsSquare;

    let score = segLen + bonus + spaceBonus - centerDist * 30;
    if (onEdgeClear) score += 2000;
    if (insideCard) score -= 12000;

    if (score > bestScore) {
      bestScore = score;
      bestPos = candidate;
      bestTangent = tangent;
      bestSpace = space;
      bestOnEdgeClear = onEdgeClear;
    }
  };

  for (const piece of pieces) {
    if (piece.kind === 'cubic') {
      const sampled = sampleCubic(piece.curve, 12);
      let arcLen = 0;
      for (let i = 0; i < sampled.length - 1; i += 1) {
        arcLen += Math.hypot(sampled[i + 1].x - sampled[i].x, sampled[i + 1].y - sampled[i].y);
      }
      if (arcLen < 12) continue;
      for (const t of [0.5, 0.38, 0.62, 0.28, 0.72, 0.18, 0.82]) {
        const pt = evalCubicAt(piece.curve, t);
        const pBefore = evalCubicAt(piece.curve, Math.max(0, t - 0.03));
        const pAfter = evalCubicAt(piece.curve, Math.min(1, t + 0.03));
        const tangent = unitVec({ x: pAfter.x - pBefore.x, y: pAfter.y - pBefore.y });
        evaluateCandidate(pt, tangent, arcLen, Math.abs(t - 0.5), pieces.length === 1 ? 20 : 0);
      }
    } else {
      const pts = piece.points;
      for (let i = 0; i < pts.length - 1; i += 1) {
        const a = pts[i];
        const b = pts[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 10) continue;
        const tangent = unitVec({ x: b.x - a.x, y: b.y - a.y });
        for (const f of [0.5, 0.35, 0.65, 0.25, 0.75, 0.15, 0.85]) {
          evaluateCandidate(
            { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f },
            tangent,
            len,
            Math.abs(f - 0.5),
            0
          );
        }
      }
    }
  }

  const roundedPos = { x: Math.round(bestPos.x), y: Math.round(bestPos.y) };
  const needsCallout = !bestOnEdgeClear || bestSpace.w < 16 || bestSpace.h < 16;
  const calloutResult = needsCallout
    ? findExternalCalloutPosition(
        roundedPos,
        bestTangent,
        edgeId,
        hasUserLabel,
        boxes,
        allSegments,
        junctions,
        handleAnchors,
        usedLabelRects
      )
    : null;
  const calloutPos = calloutResult?.pos ?? null;
  const calloutSpace = calloutResult?.space ?? null;

  if (needsCallout && calloutPos && calloutSpace) {
    const wideMinW = hasUserLabel ? 116 : 94;
    const estW =
      calloutSpace.w >= wideMinW && calloutSpace.h >= 24
        ? wideMinW
        : calloutSpace.w >= 44 && calloutSpace.h >= 42
        ? 46
        : calloutSpace.w >= 36 && calloutSpace.h >= 20
        ? 36
        : calloutSpace.w >= 26 && calloutSpace.h >= 20
        ? 30
        : 18;
    const estH =
      calloutSpace.w >= 44 && calloutSpace.h >= 42 && calloutSpace.w < wideMinW ? 44 : 26;
    usedLabelRects.push({ x: calloutPos.x, y: calloutPos.y, w: estW, h: estH });
  } else {
    const estW =
      bestSpace.w >= 96 && bestSpace.h >= 24
        ? 94
        : bestSpace.w >= 44 && bestSpace.h >= 42
        ? 44
        : bestSpace.w >= 36 && bestSpace.h >= 20
        ? 36
        : bestSpace.w >= 26 && bestSpace.h >= 20
        ? 30
        : 18;
    const estH = bestSpace.w >= 44 && bestSpace.h >= 42 && bestSpace.w < 94 ? 44 : 24;
    usedLabelRects.push({ x: roundedPos.x, y: roundedPos.y, w: estW, h: estH });
  }

  return {
    x: roundedPos.x,
    y: roundedPos.y,
    space: bestSpace,
    onEdgeClear: bestOnEdgeClear,
    calloutPos,
    calloutSpace,
  };
}

export function computeSmartEdgeRoutes(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): Map<string, RoutedEdgeResult> {
  const results = new Map<string, RoutedEdgeResult>();
  if (nodes.length === 0 || edges.length === 0) return results;

  const boxMap = new Map<string, CardBox>();
  const boxes: CardBox[] = nodes.map((n) => {
    const box = getNodeBox(n);
    boxMap.set(n.id, box);
    return box;
  });

  const rawValidEdges = edges.filter(
    (e) => e.source !== e.target && boxMap.has(e.source) && boxMap.has(e.target)
  );
  if (rawValidEdges.length === 0) return results;

  const MAX_SHARED_HUB_LEN = 26;
  const outHandleCounts = new Map<string, number>();
  const inHandleCounts = new Map<string, number>();
  const outMinGap = new Map<string, number>();
  const inMinGap = new Map<string, number>();

  for (const e of rawValidEdges) {
    const sSide = resolveHandleSide(e.sourceHandle, 'right');
    const tSide = resolveHandleSide(e.targetHandle, 'left');
    const sKey = getEdgeStyleKey(e);
    const ok = `${e.source}|${sSide}|${sKey}`;
    const ik = `${e.target}|${tSide}|${sKey}`;
    outHandleCounts.set(ok, (outHandleCounts.get(ok) ?? 0) + 1);
    inHandleCounts.set(ik, (inHandleCounts.get(ik) ?? 0) + 1);

    const srcBox = boxMap.get(e.source)!;
    const tgtBox = boxMap.get(e.target)!;
    const srcA = getAnchorPoint(srcBox, sSide);
    const tgtA = getAnchorPoint(tgtBox, tSide);

    let outGap: number | null = null;
    if (sSide === 'right' && tgtBox.x > srcA.x + 4) {
      outGap = tgtBox.x - srcA.x;
    } else if (sSide === 'left' && tgtBox.x + tgtBox.w < srcA.x - 4) {
      outGap = srcA.x - (tgtBox.x + tgtBox.w);
    } else if (sSide === 'bottom' && tgtBox.y > srcA.y + 4) {
      outGap = tgtBox.y - srcA.y;
    } else if (sSide === 'top' && tgtBox.y + tgtBox.h < srcA.y - 4) {
      outGap = srcA.y - (tgtBox.y + tgtBox.h);
    }
    if (outGap !== null) {
      const prev = outMinGap.get(ok) ?? Infinity;
      if (outGap < prev) outMinGap.set(ok, outGap);
    }

    let inGap: number | null = null;
    if (tSide === 'left' && srcBox.x + srcBox.w < tgtA.x - 4) {
      inGap = tgtA.x - (srcBox.x + srcBox.w);
    } else if (tSide === 'right' && srcBox.x > tgtA.x + 4) {
      inGap = srcBox.x - tgtA.x;
    } else if (tSide === 'top' && srcBox.y + srcBox.h < tgtA.y - 4) {
      inGap = tgtA.y - (srcBox.y + srcBox.h);
    } else if (tSide === 'bottom' && srcBox.y > tgtA.y + 4) {
      inGap = srcBox.y - tgtA.y;
    }
    if (inGap !== null) {
      const prev = inMinGap.get(ik) ?? Infinity;
      if (inGap < prev) inMinGap.set(ik, inGap);
    }
  }

  const outDesiredDist = new Map<string, number>();
  for (const [ok, gap] of outMinGap.entries()) {
    const mid = Math.max(8, Math.min(Math.round(gap * 0.28), MAX_SHARED_HUB_LEN));
    outDesiredDist.set(ok, mid);
  }
  const inDesiredDist = new Map<string, number>();
  for (const [ik, gap] of inMinGap.entries()) {
    const mid = Math.max(8, Math.min(Math.round(gap * 0.28), MAX_SHARED_HUB_LEN));
    inDesiredDist.set(ik, mid);
  }

  const validEdges = rawValidEdges.map((edge) => {
    const srcBox = boxMap.get(edge.source)!;
    const tgtBox = boxMap.get(edge.target)!;
    const srcSide = resolveHandleSide(edge.sourceHandle, 'right');
    const tgtSide = resolveHandleSide(edge.targetHandle, 'left');
    const styleKey = getEdgeStyleKey(edge);
    const srcAnchor = getAnchorPoint(srcBox, srcSide);
    const tgtAnchor = getAnchorPoint(tgtBox, tgtSide);

    const outKey = `${edge.source}|${srcSide}|${styleKey}`;
    const inKey = `${edge.target}|${tgtSide}|${styleKey}`;
    const isFanOut = (outHandleCounts.get(outKey) ?? 1) >= 2;
    const isFanIn = (inHandleCounts.get(inKey) ?? 1) >= 2;

    const startStub = getSafeStubPoint(
      srcAnchor,
      srcSide,
      edge.source,
      boxes,
      isFanOut ? (outDesiredDist.get(outKey) ?? SHARED_HUB_TARGET_LEN) : PRIMARY_OFFSET
    );
    const endStub = getSafeStubPoint(
      tgtAnchor,
      tgtSide,
      edge.target,
      boxes,
      isFanIn ? (inDesiredDist.get(inKey) ?? SHARED_HUB_TARGET_LEN) : PRIMARY_OFFSET
    );
    const manhattan =
      Math.abs(startStub.x - endStub.x) + Math.abs(startStub.y - endStub.y);

    return {
      edge,
      srcSide,
      tgtSide,
      styleKey,
      srcAnchor,
      tgtAnchor,
      startStub,
      endStub,
      manhattan,
    };
  });

  const rawXs: number[] = [];
  const rawYs: number[] = [];
  const denseMode = nodes.length <= 16;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const b of boxes) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);

    rawXs.push(b.x - PRIMARY_OFFSET, b.x + b.w + PRIMARY_OFFSET);
    rawYs.push(b.y - PRIMARY_OFFSET, b.y + b.h + PRIMARY_OFFSET);
    if (denseMode) {
      rawXs.push(b.x - SECONDARY_OFFSET, b.x + b.w + SECONDARY_OFFSET);
      rawYs.push(b.y - SECONDARY_OFFSET, b.y + b.h + SECONDARY_OFFSET);
    }
  }

  rawXs.push(minX - OUTER_PAD_1, minX - OUTER_PAD_2, maxX + OUTER_PAD_1, maxX + OUTER_PAD_2);
  rawYs.push(minY - OUTER_PAD_1, minY - OUTER_PAD_2, maxY + OUTER_PAD_1, maxY + OUTER_PAD_2);

  const xEdges = mergeSortedCoords(
    boxes.flatMap((b) => [b.x, b.x + b.w]),
    4
  );
  for (let i = 0; i < xEdges.length - 1; i += 1) {
    const gap = xEdges[i + 1] - xEdges[i];
    if (gap >= 4) {
      const mid = (xEdges[i] + xEdges[i + 1]) / 2;
      rawXs.push(mid);
      if (denseMode && gap >= 64) {
        rawXs.push(mid - 14, mid + 14);
      }
    }
  }

  const yEdges = mergeSortedCoords(
    boxes.flatMap((b) => [b.y, b.y + b.h]),
    4
  );
  for (let i = 0; i < yEdges.length - 1; i += 1) {
    const gap = yEdges[i + 1] - yEdges[i];
    if (gap >= 4) {
      const mid = (yEdges[i] + yEdges[i + 1]) / 2;
      rawYs.push(mid);
      if (denseMode && gap >= 64) {
        rawYs.push(mid - 14, mid + 14);
      }
    }
  }

  for (const item of validEdges) {
    rawXs.push(item.startStub.x, item.endStub.x);
    rawYs.push(item.startStub.y, item.endStub.y);
  }

  const xs = mergeSortedCoords(rawXs, 2);
  const ys = mergeSortedCoords(rawYs, 2);
  const nx = xs.length;
  const ny = ys.length;

  const hardBlockedH = new Uint8Array(ny * Math.max(1, nx - 1));
  const hardBlockedV = new Uint8Array(Math.max(1, ny - 1) * nx);
  const softPadH = new Uint8Array(ny * Math.max(1, nx - 1));
  const softPadV = new Uint8Array(Math.max(1, ny - 1) * nx);
  const eps = 0.5;

  for (let iy = 0; iy < ny; iy += 1) {
    const y = ys[iy];
    for (let ix = 0; ix < nx - 1; ix += 1) {
      const x0 = xs[ix];
      const x1 = xs[ix + 1];
      const idx = iy * (nx - 1) + ix;
      for (const b of boxes) {
        if (
          y > b.y - HARD_OBSTACLE_PAD + eps &&
          y < b.y + b.h + HARD_OBSTACLE_PAD - eps &&
          x1 > b.x - HARD_OBSTACLE_PAD + eps &&
          x0 < b.x + b.w + HARD_OBSTACLE_PAD - eps
        ) {
          hardBlockedH[idx] = 1;
          softPadH[idx] = 1;
          break;
        }
        if (
          y > b.y - OBSTACLE_PAD + eps &&
          y < b.y + b.h + OBSTACLE_PAD - eps &&
          x1 > b.x - OBSTACLE_PAD + eps &&
          x0 < b.x + b.w + OBSTACLE_PAD - eps
        ) {
          softPadH[idx] = 1;
        }
      }
    }
  }

  for (let iy = 0; iy < ny - 1; iy += 1) {
    const y0 = ys[iy];
    const y1 = ys[iy + 1];
    for (let ix = 0; ix < nx; ix += 1) {
      const x = xs[ix];
      const idx = iy * nx + ix;
      for (const b of boxes) {
        if (
          x > b.x - HARD_OBSTACLE_PAD + eps &&
          x < b.x + b.w + HARD_OBSTACLE_PAD - eps &&
          y1 > b.y - HARD_OBSTACLE_PAD + eps &&
          y0 < b.y + b.h + HARD_OBSTACLE_PAD - eps
        ) {
          hardBlockedV[idx] = 1;
          softPadV[idx] = 1;
          break;
        }
        if (
          x > b.x - OBSTACLE_PAD + eps &&
          x < b.x + b.w + OBSTACLE_PAD - eps &&
          y1 > b.y - OBSTACLE_PAD + eps &&
          y0 < b.y + b.h + OBSTACLE_PAD - eps
        ) {
          softPadV[idx] = 1;
        }
      }
    }
  }

  const nearWallX = new Uint8Array(nx);
  const nearWallY = new Uint8Array(ny);
  for (let ix = 0; ix < nx; ix += 1) {
    const x = xs[ix];
    for (const b of boxes) {
      if ((x >= b.x - 26 && x <= b.x) || (x >= b.x + b.w && x <= b.x + b.w + 26)) {
        nearWallX[ix] = 1;
        break;
      }
    }
  }
  for (let iy = 0; iy < ny; iy += 1) {
    const y = ys[iy];
    for (const b of boxes) {
      if ((y >= b.y - 26 && y <= b.y) || (y >= b.y + b.h && y <= b.y + b.h + 26)) {
        nearWallY[iy] = 1;
        break;
      }
    }
  }

  const sortedEdges = [...validEdges].sort((a, b) => {
    const aStraight =
      ((a.srcSide === 'right' || a.srcSide === 'left') &&
        Math.abs(a.srcAnchor.y - a.tgtAnchor.y) < 12) ||
      ((a.srcSide === 'top' || a.srcSide === 'bottom') &&
        Math.abs(a.srcAnchor.x - a.tgtAnchor.x) < 12)
        ? 0
        : 1;
    const bStraight =
      ((b.srcSide === 'right' || b.srcSide === 'left') &&
        Math.abs(b.srcAnchor.y - b.tgtAnchor.y) < 12) ||
      ((b.srcSide === 'top' || b.srcSide === 'bottom') &&
        Math.abs(b.srcAnchor.x - b.tgtAnchor.x) < 12)
        ? 0
        : 1;
    if (aStraight !== bStraight) return aStraight - bStraight;
    return a.manhattan - b.manhattan;
  });

  const hUsed = new Map<number, SegOccupant[]>();
  const vUsed = new Map<number, SegOccupant[]>();
  const vertexUsed = new Map<number, VertexOccupant[]>();

  const drawnEndH = new Map<string, Set<number>>();
  const drawnEndV = new Map<string, Set<number>>();
  const drawnStartH = new Map<string, Set<number>>();
  const drawnStartV = new Map<string, Set<number>>();
  const drawnStartAnchors = new Set<string>();
  const drawnEndAnchors = new Set<string>();

  const totalStates = nx * ny * 2;
  const gScore = new Float64Array(totalStates);
  const parentState = new Int32Array(totalStates);
  const closed = new Uint8Array(totalStates);

  const runAStar = (
    sxIdx: number,
    syIdx: number,
    txIdx: number,
    tyIdx: number,
    initDir: 0 | 1,
    endDir: 0 | 1,
    edgeId: string,
    source: string,
    srcSide: HandleSide,
    target: string,
    tgtSide: HandleSide,
    styleKey: string,
    allowObstacles: boolean
  ): { ix: number; iy: number; dir: number }[] | null => {
    gScore.fill(Infinity);
    parentState.fill(-1);
    closed.fill(0);

    const startState = ((syIdx * nx + sxIdx) << 1) | initDir;
    const srcVec = getSideVector(srcSide);
    const tgtVec = getSideVector(tgtSide);
    const goalX = xs[txIdx];
    const goalY = ys[tyIdx];
    const heap = new MinHeap();

    gScore[startState] = 0;
    heap.push(
      (Math.abs(xs[sxIdx] - goalX) + Math.abs(ys[syIdx] - goalY)) * SHARED_ROAD_DISCOUNT,
      startState
    );

    let expansions = 0;
    let bestEndState = -1;
    let bestEndCost = Infinity;

    while (heap.size > 0 && expansions < MAX_ASTAR_EXPANSIONS) {
      const top = heap.pop()!;
      const state = top.state;
      if (closed[state]) continue;
      closed[state] = 1;
      expansions += 1;

      const curDir = (state & 1) as 0 | 1;
      const cell = state >> 1;
      const iy = Math.floor(cell / nx);
      const ix = cell - iy * nx;
      const curCost = gScore[state];

      if (curCost >= bestEndCost) break;

      if (ix === txIdx && iy === tyIdx) {
        const finalCost = curCost + (curDir !== endDir ? BEND_COST : 0);
        if (finalCost < bestEndCost) {
          bestEndCost = finalCost;
          bestEndState = state;
        }
        continue;
      }

      const vKey = iy * nx + ix;
      const vOccs = vertexUsed.get(vKey);

      for (let dIdx = 0; dIdx < 4; dIdx += 1) {
        const [dx, dy, nextDir] = ORTHO_DIRS[dIdx];
        const nix = ix + dx;
        const niy = iy + dy;
        if (nix < 0 || nix >= nx || niy < 0 || niy >= ny) continue;

        let isBlocked = false;
        let isSoftPad = false;
        let segOccs: SegOccupant[] | undefined;

        if (nextDir === 0) {
          const segIx = dx > 0 ? ix : nix;
          const hKey = iy * (nx - 1) + segIx;
          isBlocked = hardBlockedH[hKey] === 1;
          isSoftPad = !isBlocked && softPadH[hKey] === 1;
          segOccs = hUsed.get(hKey);
        } else {
          const segIy = dy > 0 ? iy : niy;
          const vSegKey = segIy * nx + ix;
          isBlocked = hardBlockedV[vSegKey] === 1;
          isSoftPad = !isBlocked && softPadV[vSegKey] === 1;
          segOccs = vUsed.get(vSegKey);
        }

        if (isBlocked && !allowObstacles) continue;

        const stepLen =
          nextDir === 0 ? Math.abs(xs[nix] - xs[ix]) : Math.abs(ys[niy] - ys[iy]);
        let stepCost =
          stepLen +
          (isBlocked ? EMERGENCY_OBSTACLE_COST : isSoftPad ? SOFT_PAD_PENALTY : 0);

        if (curDir !== nextDir) {
          stepCost += BEND_COST;
        }

        if (ix === sxIdx && iy === syIdx && dx === -srcVec.x && dy === -srcVec.y) {
          stepCost += 2000;
        }
        if (nix === txIdx && niy === tyIdx && dx === tgtVec.x && dy === tgtVec.y) {
          stepCost += 2000;
        }

        if (
          nextDir === 1 &&
          nearWallX[ix] === 1 &&
          !(ix === sxIdx && initDir === 1) &&
          !(nix === txIdx && endDir === 1)
        ) {
          stepCost += NEAR_WALL_PENALTY;
        } else if (
          nextDir === 0 &&
          nearWallY[iy] === 1 &&
          !(iy === syIdx && initDir === 0) &&
          !(niy === tyIdx && endDir === 0)
        ) {
          stepCost += NEAR_WALL_PENALTY;
        }

        if (segOccs && segOccs.length > 0) {
          const hasUnrelated = segOccs.some(
            (o) =>
              o.styleKey !== styleKey ||
              (!(o.target === target && o.targetSide === tgtSide) &&
                !(o.source === source && o.sourceSide === srcSide))
          );
          if (!hasUnrelated) {
            stepCost =
              stepLen * SHARED_ROAD_DISCOUNT +
              (isBlocked
                ? EMERGENCY_OBSTACLE_COST
                : isSoftPad
                ? SOFT_PAD_PENALTY * 0.5
                : 0);
            if (curDir !== nextDir) {
              stepCost += BEND_COST * 0.5;
            }
          } else {
            stepCost += UNRELATED_SEGMENT_OVERLAP_COST * segOccs.length;
          }
        }

        if (vOccs && vOccs.length > 0 && curDir === nextDir) {
          for (const occ of vOccs) {
            if (occ.edgeId === edgeId) continue;
            const perpendicularOccupied = nextDir === 0 ? occ.hasV : occ.hasH;
            if (perpendicularOccupied) {
              const shares =
                (occ.target === target && occ.targetSide === tgtSide) ||
                (occ.source === source && occ.sourceSide === srcSide);
              if (shares && occ.styleKey === styleKey) {
                continue;
              }
              stepCost += shares ? SHARED_ENDPOINT_CROSS_COST : CROSSING_COST;
            }
          }
        }

        const nextVKey = niy * nx + nix;
        const nextVOccs = vertexUsed.get(nextVKey);
        if (nextVOccs && nextVOccs.length > 0 && (nix !== txIdx || niy !== tyIdx)) {
          for (const occ of nextVOccs) {
            const shares =
              (occ.target === target && occ.targetSide === tgtSide) ||
              (occ.source === source && occ.sourceSide === srcSide);
            if (!shares) {
              stepCost += 110;
            }
          }
        }

        const nextState = (nextVKey << 1) | nextDir;
        if (closed[nextState]) continue;

        const tentativeG = curCost + stepCost;
        if (tentativeG < gScore[nextState]) {
          gScore[nextState] = tentativeG;
          parentState[nextState] = state;
          const h =
            (Math.abs(xs[nix] - goalX) + Math.abs(ys[niy] - goalY)) * SHARED_ROAD_DISCOUNT;
          heap.push(tentativeG + h, nextState);
        }
      }
    }

    if (bestEndState === -1) return null;

    const pathCells: { ix: number; iy: number; dir: number }[] = [];
    let cur = bestEndState;
    while (cur !== -1) {
      const dir = cur & 1;
      const cell = cur >> 1;
      const iy = Math.floor(cell / nx);
      const ix = cell - iy * nx;
      pathCells.push({ ix, iy, dir });
      cur = parentState[cur];
    }
    pathCells.reverse();
    return pathCells;
  };

  interface StagedEdge {
    item: (typeof sortedEdges)[number];
    isDirectStraight: boolean;
    directRopeCurve?: CubicSegment;
    isCollapsed: boolean;
    outStyleId: string;
    inStyleId: string;
    fullWaypoints: Point[];
    trimmedWaypoints: Point[];
    trimmedAtStart: boolean;
    trimmedAtEnd: boolean;
    startTrunkDir?: Point;
    endTrunkDir?: Point;
  }

  const staged: StagedEdge[] = [];
  const mergeHubsByOutStyle = new Map<string, Point[]>();
  const mergeHubsByInStyle = new Map<string, Point[]>();
  const drawnWaypointsByOutStyle = new Map<string, Point[][]>();
  const drawnWaypointsByInStyle = new Map<string, Point[][]>();
  const directStraightSegments: { edgeId: string; source: string; target: string; a: Point; b: Point }[] =
    [];

  const pointOnPolylines = (pt: Point, polys: Point[][] | undefined): boolean => {
    if (!polys || polys.length === 0) return false;
    for (const poly of polys) {
      for (let i = 0; i < poly.length; i += 1) {
        if (Math.abs(pt.x - poly[i].x) <= 1.5 && Math.abs(pt.y - poly[i].y) <= 1.5) return true;
        if (i < poly.length - 1) {
          const a = poly[i];
          const b = poly[i + 1];
          if (
            Math.abs(a.y - b.y) <= 1.5 &&
            Math.abs(pt.y - a.y) <= 1.5 &&
            pt.x >= Math.min(a.x, b.x) - 1.5 &&
            pt.x <= Math.max(a.x, b.x) + 1.5
          ) {
            return true;
          }
          if (
            Math.abs(a.x - b.x) <= 1.5 &&
            Math.abs(pt.x - a.x) <= 1.5 &&
            pt.y >= Math.min(a.y, b.y) - 1.5 &&
            pt.y <= Math.max(a.y, b.y) + 1.5
          ) {
            return true;
          }
        }
      }
    }
    return false;
  };

  // Pass 1: Compute orthogonal A* routes + shared-trunk prefix/suffix deduplication
  for (const item of sortedEdges) {
    const {
      edge,
      srcSide,
      tgtSide,
      styleKey,
      srcAnchor,
      tgtAnchor,
      startStub,
      endStub,
    } = item;

    const outStyleId = `${edge.source}|${srcSide}|${styleKey}`;
    const inStyleId = `${edge.target}|${tgtSide}|${styleKey}`;
    const isFanOut = (outHandleCounts.get(outStyleId) ?? 1) >= 2;
    const isFanIn = (inHandleCounts.get(inStyleId) ?? 1) >= 2;

    if (edge.type !== 'step' && edge.type !== 'straight') {
      const directRope = tryBuildDirectSmoothRope(
        srcAnchor,
        tgtAnchor,
        edge.source,
        edge.target,
        srcSide,
        tgtSide,
        boxes,
        directStraightSegments
      );
      if (directRope) {
        const directPts = [srcAnchor, tgtAnchor];
        for (let s = 0; s < directRope.sampled.length - 1; s += 1) {
          directStraightSegments.push({
            edgeId: edge.id,
            source: edge.source,
            target: edge.target,
            a: directRope.sampled[s],
            b: directRope.sampled[s + 1],
          });
        }
        staged.push({
          item,
          isDirectStraight: false,
          directRopeCurve: directRope.curve,
          isCollapsed: false,
          outStyleId,
          inStyleId,
          fullWaypoints: directPts,
          trimmedWaypoints: directPts,
          trimmedAtStart: false,
          trimmedAtEnd: false,
        });
        continue;
      }
    }

    if (edge.type === 'straight' && !isFanOut && !isFanIn) {
      const hitsCard = boxes.some(
        (b) =>
          b.id !== edge.source &&
          b.id !== edge.target &&
          segmentIntersectsBox(srcAnchor, tgtAnchor, b, OBSTACLE_PAD)
      );
      const crossesDirect = directStraightSegments.some(
        (seg) =>
          seg.source !== edge.source &&
          seg.target !== edge.target &&
          segmentsProperlyCross(srcAnchor, tgtAnchor, seg.a, seg.b)
      );
      if (!hitsCard && !crossesDirect) {
        const directPts = [srcAnchor, tgtAnchor];
        directStraightSegments.push({
          edgeId: edge.id,
          source: edge.source,
          target: edge.target,
          a: srcAnchor,
          b: tgtAnchor,
        });
        staged.push({
          item,
          isDirectStraight: true,
          isCollapsed: false,
          outStyleId,
          inStyleId,
          fullWaypoints: directPts,
          trimmedWaypoints: directPts,
          trimmedAtStart: false,
          trimmedAtEnd: false,
        });
        continue;
      }
    }

    const sxIdx = findNearestCoordIndex(xs, startStub.x);
    const syIdx = findNearestCoordIndex(ys, startStub.y);
    const txIdx = findNearestCoordIndex(xs, endStub.x);
    const tyIdx = findNearestCoordIndex(ys, endStub.y);
    const initDir: 0 | 1 = srcSide === 'left' || srcSide === 'right' ? 0 : 1;
    const endDir: 0 | 1 = tgtSide === 'left' || tgtSide === 'right' ? 0 : 1;

    let gridPath = runAStar(
      sxIdx,
      syIdx,
      txIdx,
      tyIdx,
      initDir,
      endDir,
      edge.id,
      edge.source,
      srcSide,
      edge.target,
      tgtSide,
      styleKey,
      false
    );

    if (!gridPath) {
      gridPath = runAStar(
        sxIdx,
        syIdx,
        txIdx,
        tyIdx,
        initDir,
        endDir,
        edge.id,
        edge.source,
        srcSide,
        edge.target,
        tgtSide,
        styleKey,
        true
      );
    }

    let fullWaypoints: Point[] = [];
    let trimmedWaypoints: Point[] = [];
    let trimmedAtStart = false;
    let trimmedAtEnd = false;
    let isCollapsed = false;
    let startTrunkDir: Point | undefined;
    let endTrunkDir: Point | undefined;

    if (gridPath && gridPath.length > 0) {
      for (let i = 0; i < gridPath.length; i += 1) {
        const curr = gridPath[i];
        const prev = i > 0 ? gridPath[i - 1] : null;
        const next = i < gridPath.length - 1 ? gridPath[i + 1] : null;

        const vKey = curr.iy * nx + curr.ix;
        const list = vertexUsed.get(vKey) ?? [];
        const hasH =
          (prev !== null && prev.iy === curr.iy) ||
          (next !== null && next.iy === curr.iy) ||
          (i === 0 && initDir === 0) ||
          (i === gridPath.length - 1 && endDir === 0);
        const hasV =
          (prev !== null && prev.ix === curr.ix) ||
          (next !== null && next.ix === curr.ix) ||
          (i === 0 && initDir === 1) ||
          (i === gridPath.length - 1 && endDir === 1);
        list.push({
          edgeId: edge.id,
          source: edge.source,
          sourceSide: srcSide,
          target: edge.target,
          targetSide: tgtSide,
          styleKey,
          hasH,
          hasV,
        });
        vertexUsed.set(vKey, list);

        if (prev) {
          if (prev.iy === curr.iy && prev.ix !== curr.ix) {
            const hKey = curr.iy * (nx - 1) + Math.min(prev.ix, curr.ix);
            const hList = hUsed.get(hKey) ?? [];
            hList.push({
              edgeId: edge.id,
              source: edge.source,
              sourceSide: srcSide,
              target: edge.target,
              targetSide: tgtSide,
              styleKey,
            });
            hUsed.set(hKey, hList);
          } else if (prev.ix === curr.ix && prev.iy !== curr.iy) {
            const vSegKey = Math.min(prev.iy, curr.iy) * nx + curr.ix;
            const vList = vUsed.get(vSegKey) ?? [];
            vList.push({
              edgeId: edge.id,
              source: edge.source,
              sourceSide: srcSide,
              target: edge.target,
              targetSide: tgtSide,
              styleKey,
            });
            vUsed.set(vSegKey, vList);
          }
        }
      }

      fullWaypoints = simplifyOrthogonal([
        srcAnchor,
        { x: xs[sxIdx], y: ys[syIdx] },
        ...gridPath.map((c) => ({ x: xs[c.ix], y: ys[c.iy] })),
        { x: xs[txIdx], y: ys[tyIdx] },
        tgtAnchor,
      ]);

      let trimStartIdx = 0;
      let trimEndIdx = gridPath.length - 1;
      const isCurvedStyle = edge.type !== 'step' && edge.type !== 'straight';
      const srcAxisIsX = srcSide === 'left' || srcSide === 'right';
      const tgtAxisIsX = tgtSide === 'left' || tgtSide === 'right';

      if (drawnEndAnchors.has(inStyleId)) {
        trimmedAtEnd = true;
        const endH = drawnEndH.get(inStyleId);
        const endV = drawnEndV.get(inStyleId);
        while (trimEndIdx > 0) {
          const a = gridPath[trimEndIdx - 1];
          const b = gridPath[trimEndIdx];
          if (isCurvedStyle) {
            const stemCoord = tgtAxisIsX ? ys[tgtAnchor ? tyIdx : b.iy] : xs[txIdx];
            const aAligned = tgtAxisIsX ? a.iy === b.iy && Math.abs(ys[a.iy] - tgtAnchor.y) <= 2 : a.ix === b.ix && Math.abs(xs[a.ix] - tgtAnchor.x) <= 2;
            const stemLenAfterTrim = Math.hypot(xs[a.ix] - tgtAnchor.x, ys[a.iy] - tgtAnchor.y);
            void stemCoord;
            if (!aAligned || stemLenAfterTrim > MAX_SHARED_HUB_LEN + 8) {
              break;
            }
          }
          if (a.iy === b.iy && a.ix !== b.ix) {
            const hKey = a.iy * (nx - 1) + Math.min(a.ix, b.ix);
            if (endH?.has(hKey)) {
              trimEndIdx -= 1;
              continue;
            }
          } else if (a.ix === b.ix && a.iy !== b.iy) {
            const vKey = Math.min(a.iy, b.iy) * nx + a.ix;
            if (endV?.has(vKey)) {
              trimEndIdx -= 1;
              continue;
            }
          }
          break;
        }
      }

      if (drawnStartAnchors.has(outStyleId)) {
        trimmedAtStart = true;
        const startH = drawnStartH.get(outStyleId);
        const startV = drawnStartV.get(outStyleId);
        while (trimStartIdx < trimEndIdx) {
          const a = gridPath[trimStartIdx];
          const b = gridPath[trimStartIdx + 1];
          if (isCurvedStyle) {
            const bAligned = srcAxisIsX ? a.iy === b.iy && Math.abs(ys[b.iy] - srcAnchor.y) <= 2 : a.ix === b.ix && Math.abs(xs[b.ix] - srcAnchor.x) <= 2;
            const stemLenAfterTrim = Math.hypot(xs[b.ix] - srcAnchor.x, ys[b.iy] - srcAnchor.y);
            if (!bAligned || stemLenAfterTrim > MAX_SHARED_HUB_LEN + 8) {
              break;
            }
          }
          if (a.iy === b.iy && a.ix !== b.ix) {
            const hKey = a.iy * (nx - 1) + Math.min(a.ix, b.ix);
            if (startH?.has(hKey)) {
              trimStartIdx += 1;
              continue;
            }
          } else if (a.ix === b.ix && a.iy !== b.iy) {
            const vKey = Math.min(a.iy, b.iy) * nx + a.ix;
            if (startV?.has(vKey)) {
              trimStartIdx += 1;
              continue;
            }
          }
          break;
        }
      }

      if (trimmedAtStart && trimmedAtEnd && trimStartIdx >= trimEndIdx) {
        const mergePt = { x: xs[gridPath[trimStartIdx].ix], y: ys[gridPath[trimStartIdx].iy] };
        const validMerge =
          pointOnPolylines(mergePt, drawnWaypointsByOutStyle.get(outStyleId)) &&
          pointOnPolylines(mergePt, drawnWaypointsByInStyle.get(inStyleId));
        if (validMerge) {
          isCollapsed = true;
          trimmedWaypoints = [];
        } else {
          trimmedAtStart = false;
          trimmedAtEnd = false;
          trimmedWaypoints = fullWaypoints;
        }
      }

      if (!isCollapsed && trimmedWaypoints.length === 0) {
        if (trimmedAtEnd) {
          const candEnd = { x: xs[gridPath[trimEndIdx].ix], y: ys[gridPath[trimEndIdx].iy] };
          if (!pointOnPolylines(candEnd, drawnWaypointsByInStyle.get(inStyleId))) {
            trimmedAtEnd = false;
            trimEndIdx = gridPath.length - 1;
          }
        }
        if (trimmedAtStart) {
          const candStart = { x: xs[gridPath[trimStartIdx].ix], y: ys[gridPath[trimStartIdx].iy] };
          if (!pointOnPolylines(candStart, drawnWaypointsByOutStyle.get(outStyleId))) {
            trimmedAtStart = false;
            trimStartIdx = 0;
          }
        }

        if (trimmedAtStart) {
          const jPt = { x: xs[gridPath[trimStartIdx].ix], y: ys[gridPath[trimStartIdx].iy] };
          const list = mergeHubsByOutStyle.get(outStyleId) ?? [];
          list.push(jPt);
          mergeHubsByOutStyle.set(outStyleId, list);
          if (trimStartIdx > 0) {
            const prev = gridPath[trimStartIdx - 1];
            const curr = gridPath[trimStartIdx];
            startTrunkDir = unitVec({
              x: xs[curr.ix] - xs[prev.ix],
              y: ys[curr.iy] - ys[prev.iy],
            });
          } else {
            startTrunkDir = getSideVector(srcSide);
          }
        }
        if (trimmedAtEnd) {
          const jPt = { x: xs[gridPath[trimEndIdx].ix], y: ys[gridPath[trimEndIdx].iy] };
          const list = mergeHubsByInStyle.get(inStyleId) ?? [];
          list.push(jPt);
          mergeHubsByInStyle.set(inStyleId, list);
          if (trimEndIdx < gridPath.length - 1) {
            const curr = gridPath[trimEndIdx];
            const next = gridPath[trimEndIdx + 1];
            endTrunkDir = unitVec({
              x: xs[next.ix] - xs[curr.ix],
              y: ys[next.iy] - ys[curr.iy],
            });
          } else {
            const tgtOut = getSideVector(tgtSide);
            endTrunkDir = { x: -tgtOut.x, y: -tgtOut.y };
          }
        }

        const endHSet = drawnEndH.get(inStyleId) ?? new Set<number>();
        const endVSet = drawnEndV.get(inStyleId) ?? new Set<number>();
        const startHSet = drawnStartH.get(outStyleId) ?? new Set<number>();
        const startVSet = drawnStartV.get(outStyleId) ?? new Set<number>();

        for (let i = trimStartIdx; i < trimEndIdx; i += 1) {
          const a = gridPath[i];
          const b = gridPath[i + 1];
          if (a.iy === b.iy && a.ix !== b.ix) {
            const hKey = a.iy * (nx - 1) + Math.min(a.ix, b.ix);
            endHSet.add(hKey);
            startHSet.add(hKey);
          } else if (a.ix === b.ix && a.iy !== b.iy) {
            const vKey = Math.min(a.iy, b.iy) * nx + a.ix;
            endVSet.add(vKey);
            startVSet.add(vKey);
          }
        }
        drawnEndH.set(inStyleId, endHSet);
        drawnEndV.set(inStyleId, endVSet);
        drawnStartH.set(outStyleId, startHSet);
        drawnStartV.set(outStyleId, startVSet);
        drawnStartAnchors.add(outStyleId);
        drawnEndAnchors.add(inStyleId);

        const slicePts = gridPath
          .slice(trimStartIdx, trimEndIdx + 1)
          .map((c) => ({ x: xs[c.ix], y: ys[c.iy] }));

        const rawTrimmed: Point[] = [];
        if (!trimmedAtStart) rawTrimmed.push(srcAnchor);
        rawTrimmed.push(...slicePts);
        if (!trimmedAtEnd) rawTrimmed.push(tgtAnchor);

        trimmedWaypoints = simplifyOrthogonal(rawTrimmed);

        const outPolyList = drawnWaypointsByOutStyle.get(outStyleId) ?? [];
        outPolyList.push(trimmedWaypoints);
        drawnWaypointsByOutStyle.set(outStyleId, outPolyList);

        const inPolyList = drawnWaypointsByInStyle.get(inStyleId) ?? [];
        inPolyList.push(trimmedWaypoints);
        drawnWaypointsByInStyle.set(inStyleId, inPolyList);
      }
    } else {
      const safeY = minY - OUTER_PAD_1;
      fullWaypoints = simplifyOrthogonal([
        srcAnchor,
        startStub,
        { x: startStub.x, y: safeY },
        { x: endStub.x, y: safeY },
        endStub,
        tgtAnchor,
      ]);
      trimmedWaypoints = fullWaypoints;
    }

    for (let s = 0; s < fullWaypoints.length - 1; s += 1) {
      directStraightSegments.push({
        edgeId: edge.id,
        source: edge.source,
        target: edge.target,
        a: fullWaypoints[s],
        b: fullWaypoints[s + 1],
      });
    }

    staged.push({
      item,
      isDirectStraight: false,
      isCollapsed,
      outStyleId,
      inStyleId,
      fullWaypoints,
      trimmedWaypoints,
      trimmedAtStart,
      trimmedAtEnd,
      startTrunkDir,
      endTrunkDir,
    });
  }

  // Pass 2: Smooth corner-free curve generation & global junction/crossing collection
  const routedSegments: EdgeSegmentInfo[] = [];
  const crossingPoints: Point[] = [];
  const trimJunctionPoints: Point[] = [];
  const handleAnchors: Point[] = [];

  interface PendingRouteRecord {
    edgeId: string;
    hasUserLabel: boolean;
    path: string;
    fullPath: string;
    waypoints: Point[];
    trimmedWaypoints: Point[];
    pieces: RoutePiece[];
    fullPieces: RoutePiece[];
    curve: CubicSegment | null;
    fullCurve: CubicSegment | null;
    trimmedAtStart: boolean;
    trimmedAtEnd: boolean;
    junctionPoints: Point[];
    crossings: number;
    labelPieces: RoutePiece[];
    labelFallback: Point[];
  }

  const pendingRoutes: PendingRouteRecord[] = [];
  interface RoundedHubRemap {
    a: Point;
    b: Point;
    pt: Point;
    dir: Point;
  }
  const roundedHubRemapOut = new Map<string, RoundedHubRemap[]>();
  const roundedHubRemapIn = new Map<string, RoundedHubRemap[]>();

  for (const entry of staged) {
    const {
      item,
      isDirectStraight,
      directRopeCurve,
      isCollapsed,
      outStyleId,
      inStyleId,
      fullWaypoints,
      trimmedWaypoints: baseTrimmed,
      trimmedAtStart,
      trimmedAtEnd,
      startTrunkDir,
      endTrunkDir,
    } = entry;
    const { edge, srcSide, tgtSide, srcAnchor, tgtAnchor } = item;
    handleAnchors.push(srcAnchor, tgtAnchor);

    if (directRopeCurve) {
      const effectiveType = edge.type ?? 'smoothstep';
      const ropePieces: RoutePiece[] = [{ kind: 'cubic', curve: directRopeCurve }];
      const ropePath = buildPathFromPieces(ropePieces, effectiveType);
      const sampled = sampleCubic(directRopeCurve, 14);
      let ropeCrossings = 0;
      for (let i = 0; i < sampled.length - 1; i += 1) {
        const a = sampled[i];
        const b = sampled[i + 1];
        for (const prevSeg of routedSegments) {
          if (prevSeg.source !== edge.source && prevSeg.target !== edge.target) {
            const hit = getSegmentIntersection(a, b, prevSeg.a, prevSeg.b);
            if (hit) {
              ropeCrossings += 1;
              crossingPoints.push(hit);
            }
          }
        }
        routedSegments.push({
          edgeId: edge.id,
          source: edge.source,
          target: edge.target,
          a,
          b,
        });
      }
      pendingRoutes.push({
        edgeId: edge.id,
        hasUserLabel: typeof edge.label === 'string' && edge.label.trim().length > 0,
        path: ropePath,
        fullPath: ropePath,
        waypoints: fullWaypoints,
        trimmedWaypoints: baseTrimmed,
        pieces: ropePieces,
        fullPieces: ropePieces,
        curve: directRopeCurve,
        fullCurve: directRopeCurve,
        trimmedAtStart: false,
        trimmedAtEnd: false,
        junctionPoints: [],
        crossings: ropeCrossings,
        labelPieces: ropePieces,
        labelFallback: baseTrimmed,
      });
      continue;
    }

    if (isDirectStraight) {
      const directPath = buildSvgPathFromWaypoints(baseTrimmed, 'straight');
      const directPieces: RoutePiece[] = [{ kind: 'poly', points: baseTrimmed }];
      let directCrossings = 0;
      const a = baseTrimmed[0];
      const b = baseTrimmed[1];
      for (const prevSeg of routedSegments) {
        if (prevSeg.source !== edge.source && prevSeg.target !== edge.target) {
          const hit = getSegmentIntersection(a, b, prevSeg.a, prevSeg.b);
          if (hit) {
            directCrossings += 1;
            crossingPoints.push(hit);
          }
        }
      }
      routedSegments.push({
        edgeId: edge.id,
        source: edge.source,
        target: edge.target,
        a,
        b,
      });
      pendingRoutes.push({
        edgeId: edge.id,
        hasUserLabel: typeof edge.label === 'string' && edge.label.trim().length > 0,
        path: directPath,
        fullPath: directPath,
        waypoints: fullWaypoints,
        trimmedWaypoints: baseTrimmed,
        pieces: directPieces,
        fullPieces: directPieces,
        curve: null,
        fullCurve: null,
        trimmedAtStart: false,
        trimmedAtEnd: false,
        junctionPoints: [],
        crossings: directCrossings,
        labelPieces: directPieces,
        labelFallback: baseTrimmed,
      });
      continue;
    }

    const effectiveType = edge.type === 'straight' ? 'smoothstep' : edge.type ?? 'smoothstep';
    const allowSmoothCurve = edge.type !== 'step';

    let fullCurve: CubicSegment | null = null;
    if (allowSmoothCurve && fullWaypoints.length >= 3) {
      const triedFull = tryBuildSmoothCurve(
        fullWaypoints,
        edge.source,
        edge.target,
        srcSide,
        tgtSide,
        false,
        false,
        boxes,
        []
      );
      if (triedFull) {
        fullCurve = triedFull.curve;
      }
    }

    const finalFullPieces: RoutePiece[] = fullCurve
      ? [{ kind: 'cubic', curve: fullCurve }]
      : [{ kind: 'poly', points: fullWaypoints }];
    const fullPath = buildPathFromPieces(finalFullPieces, effectiveType);

    if (isCollapsed || baseTrimmed.length < 2) {
      pendingRoutes.push({
        edgeId: edge.id,
        hasUserLabel: typeof edge.label === 'string' && edge.label.trim().length > 0,
        path: '',
        fullPath,
        waypoints: fullWaypoints,
        trimmedWaypoints: [],
        pieces: [],
        fullPieces: finalFullPieces,
        curve: null,
        fullCurve,
        trimmedAtStart,
        trimmedAtEnd,
        junctionPoints: [],
        crossings: 0,
        labelPieces: finalFullPieces,
        labelFallback: fullWaypoints,
      });
      continue;
    }

    const relevantHubs = deduplicatePoints([
      ...(mergeHubsByOutStyle.get(outStyleId) ?? []),
      ...(mergeHubsByInStyle.get(inStyleId) ?? []),
    ]);

    let trimmedWaypoints = injectHubsAlongPolyline(baseTrimmed, relevantHubs);
    let effStartTrunkDir = startTrunkDir;
    let effEndTrunkDir = endTrunkDir;
    let startRemapHub: Point | null = null;
    let endRemapHub: Point | null = null;

    if (trimmedAtStart && trimmedWaypoints.length >= 2) {
      const startPt = trimmedWaypoints[0];
      const remapOut = (roundedHubRemapOut.get(outStyleId) ?? []).find(
        (m) => pointToSegmentDist(startPt, m.a, m.b) < 2
      );
      if (remapOut && Math.hypot(remapOut.pt.x - startPt.x, remapOut.pt.y - startPt.y) > 0.5) {
        startRemapHub = startPt;
        trimmedWaypoints = [remapOut.pt, ...trimmedWaypoints];
        effStartTrunkDir = remapOut.dir;
      }
    }

    if (trimmedAtEnd && trimmedWaypoints.length >= 2) {
      const lastPt = trimmedWaypoints[trimmedWaypoints.length - 1];
      const remapIn = (roundedHubRemapIn.get(inStyleId) ?? []).find(
        (m) => pointToSegmentDist(lastPt, m.a, m.b) < 2
      );
      if (remapIn && Math.hypot(remapIn.pt.x - lastPt.x, remapIn.pt.y - lastPt.y) > 0.5) {
        endRemapHub = lastPt;
        trimmedWaypoints = [...trimmedWaypoints, remapIn.pt];
        effEndTrunkDir = remapIn.dir;
      }
    }

    if (trimmedAtStart && trimmedWaypoints.length > 0) {
      trimJunctionPoints.push(trimmedWaypoints[0]);
    }
    if (trimmedAtEnd && trimmedWaypoints.length > 0) {
      trimJunctionPoints.push(trimmedWaypoints[trimmedWaypoints.length - 1]);
    }

    if (allowSmoothCurve && edge.type === 'straight' && trimmedWaypoints.length >= 3) {
      const hasHubOnInterior = trimmedWaypoints
        .slice(1, -1)
        .some((pt) =>
          relevantHubs.some((hp) => Math.abs(hp.x - pt.x) < 2 && Math.abs(hp.y - pt.y) < 2)
        );
      if (!hasHubOnInterior) {
        const p0 = trimmedWaypoints[0];
        const p1 = trimmedWaypoints[trimmedWaypoints.length - 1];
        const hitsCard = boxes.some(
          (b) =>
            b.id !== edge.source &&
            b.id !== edge.target &&
            segmentIntersectsBox(p0, p1, b, OBSTACLE_PAD - 1)
        );
        const crosses = routedSegments.some(
          (seg) =>
            seg.source !== edge.source &&
            seg.target !== edge.target &&
            segmentsProperlyCross(p0, p1, seg.a, seg.b)
        );
        if (!hitsCard && !crosses) {
          trimmedWaypoints = [p0, p1];
        }
      }
    }

    const rawFinalPieces: RoutePiece[] = [];

    if (!allowSmoothCurve || trimmedWaypoints.length < 2) {
      rawFinalPieces.push({ kind: 'poly', points: trimmedWaypoints });
    } else {
      const pinnedIndices: number[] = [];
      for (let i = 1; i < trimmedWaypoints.length - 1; i += 1) {
        const pt = trimmedWaypoints[i];
        if (
          (startRemapHub && Math.hypot(startRemapHub.x - pt.x, startRemapHub.y - pt.y) < 2) ||
          (endRemapHub && Math.hypot(endRemapHub.x - pt.x, endRemapHub.y - pt.y) < 2)
        ) {
          continue;
        }
        if (
          relevantHubs.some((hp) => Math.abs(hp.x - pt.x) < 2 && Math.abs(hp.y - pt.y) < 2)
        ) {
          pinnedIndices.push(i);
        }
      }

      const boundaries = [0, ...pinnedIndices, trimmedWaypoints.length - 1];
      const lastIdx = trimmedWaypoints.length - 1;

      for (let k = 0; k < boundaries.length - 1; k += 1) {
        const b0 = boundaries[k];
        const b1 = boundaries[k + 1];
        const subPts = trimmedWaypoints.slice(b0, b1 + 1);

        let builtCurve: CubicSegment | null = null;
        let prefStartDir: Point | undefined;
        let prefEndDir: Point | undefined;

        if (b0 === 0) {
          prefStartDir = trimmedAtStart ? effStartTrunkDir : getSideVector(srcSide);
        } else {
          prefStartDir = unitVec({
            x: trimmedWaypoints[b0].x - trimmedWaypoints[b0 - 1].x,
            y: trimmedWaypoints[b0].y - trimmedWaypoints[b0 - 1].y,
          });
        }

        if (b1 === lastIdx) {
          if (trimmedAtEnd) {
            prefEndDir = effEndTrunkDir;
          } else {
            const tgtOut = getSideVector(tgtSide);
            prefEndDir = { x: -tgtOut.x, y: -tgtOut.y };
          }
        } else {
          prefEndDir = unitVec({
            x: trimmedWaypoints[b1 + 1].x - trimmedWaypoints[b1].x,
            y: trimmedWaypoints[b1 + 1].y - trimmedWaypoints[b1].y,
          });
        }

        const allowSubCurve =
          subPts.length >= 3 ||
          (subPts.length === 2 && (b0 > 0 || trimmedAtStart || b1 < lastIdx || trimmedAtEnd));

        if (allowSubCurve) {
          const triedAligned = tryBuildSmoothCurve(
            subPts,
            edge.source,
            edge.target,
            srcSide,
            tgtSide,
            b0 > 0 || trimmedAtStart,
            b1 < lastIdx || trimmedAtEnd,
            boxes,
            [],
            prefStartDir,
            prefEndDir
          );

          if (triedAligned) {
            builtCurve = triedAligned.curve;
          } else if (
            subPts.length >= 3 &&
            !(b0 > 0 || trimmedAtStart || b1 < lastIdx || trimmedAtEnd)
          ) {
            const fbStartDir = getSideVector(srcSide);
            const tgtOut = getSideVector(tgtSide);
            const fbEndDir = { x: -tgtOut.x, y: -tgtOut.y };
            const triedFallback = tryBuildSmoothCurve(
              subPts,
              edge.source,
              edge.target,
              srcSide,
              tgtSide,
              false,
              false,
              boxes,
              [],
              fbStartDir,
              fbEndDir
            );
            if (triedFallback) {
              builtCurve = triedFallback.curve;
            }
          }
        }

        if (builtCurve) {
          rawFinalPieces.push({ kind: 'cubic', curve: builtCurve });
        } else {
          const ropeSpline =
            effectiveType !== 'step' && effectiveType !== 'straight'
              ? buildRopeSplinePieces(
                  subPts,
                  edge.source,
                  edge.target,
                  srcSide,
                  tgtSide,
                  b0 > 0 || trimmedAtStart,
                  b1 < lastIdx || trimmedAtEnd,
                  boxes,
                  prefStartDir,
                  prefEndDir
                )
              : null;
          if (ropeSpline) {
            rawFinalPieces.push(...ropeSpline);
          } else {
            rawFinalPieces.push({ kind: 'poly', points: subPts });
          }
        }
      }
    }

    const finalPieces = mergeConsecutivePolyPieces(rawFinalPieces);

    // Record exact rounded corner fillet entry/exit points so subsequent branches snap directly to the visible curve
    if (effectiveType !== 'step' && effectiveType !== 'straight') {
      for (let pIdx = 0; pIdx < finalPieces.length; pIdx += 1) {
        const piece = finalPieces[pIdx];
        if (piece.kind !== 'poly') continue;
        const pts = simplifyOrthogonal(piece.points);
        if (pts.length < 3) continue;
        const isFirstPiece = pIdx === 0;
        const isLastPiece = pIdx === finalPieces.length - 1;
        const maxRadius = effectiveType === 'default' ? 40 : 32;

        for (let i = 1; i < pts.length - 1; i += 1) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const next = pts[i + 1];
          const len1 = Math.hypot(curr.x - prev.x, curr.y - prev.y);
          const len2 = Math.hypot(next.x - curr.x, next.y - curr.y);
          if (len1 < 1 || len2 < 1) continue;
          const effLen1 = isFirstPiece && i === 1 && !trimmedAtStart ? Math.max(2, len1 - 6) : len1;
          const effLen2 =
            isLastPiece && i === pts.length - 2 && !trimmedAtEnd ? Math.max(2, len2 - 6) : len2;
          const r = Math.min(maxRadius, effLen1 * 0.48, effLen2 * 0.48);
          const inDir = { x: (curr.x - prev.x) / len1, y: (curr.y - prev.y) / len1 };
          const outDir = { x: (next.x - curr.x) / len2, y: (next.y - curr.y) / len2 };
          const pStart = { x: curr.x - inDir.x * r, y: curr.y - inDir.y * r };
          const pEnd = { x: curr.x + outDir.x * r, y: curr.y + outDir.y * r };

          const outRemaps = roundedHubRemapOut.get(outStyleId) ?? [];
          outRemaps.push({ a: pStart, b: curr, pt: pStart, dir: inDir });
          roundedHubRemapOut.set(outStyleId, outRemaps);

          const inRemaps = roundedHubRemapIn.get(inStyleId) ?? [];
          inRemaps.push({ a: curr, b: pEnd, pt: pEnd, dir: outDir });
          roundedHubRemapIn.set(inStyleId, inRemaps);
        }
      }
    }

    const crossSamples: Point[] = [];
    for (const piece of finalPieces) {
      if (piece.kind === 'cubic') {
        const sampled = sampleCubic(piece.curve, 14);
        crossSamples.push(...(crossSamples.length === 0 ? sampled : sampled.slice(1)));
      } else {
        crossSamples.push(...(crossSamples.length === 0 ? piece.points : piece.points.slice(1)));
      }
    }

    let crossings = 0;
    for (let i = 0; i < crossSamples.length - 1; i += 1) {
      const a = crossSamples[i];
      const b = crossSamples[i + 1];
      for (const prevSeg of routedSegments) {
        if (prevSeg.source !== edge.source && prevSeg.target !== edge.target) {
          const hit = getSegmentIntersection(a, b, prevSeg.a, prevSeg.b);
          if (hit) {
            crossings += 1;
            crossingPoints.push(hit);
          }
        }
      }
      routedSegments.push({
        edgeId: edge.id,
        source: edge.source,
        target: edge.target,
        a,
        b,
      });
    }

    const branchCurve =
      finalPieces.length === 1 && finalPieces[0].kind === 'cubic' ? finalPieces[0].curve : null;
    const path = buildPathFromPieces(finalPieces, effectiveType);

    pendingRoutes.push({
      edgeId: edge.id,
      hasUserLabel: typeof edge.label === 'string' && edge.label.trim().length > 0,
      path,
      fullPath,
      waypoints: fullWaypoints,
      trimmedWaypoints,
      pieces: finalPieces,
      fullPieces: finalFullPieces,
      curve: branchCurve,
      fullCurve,
      trimmedAtStart,
      trimmedAtEnd,
      junctionPoints: relevantHubs,
      crossings,
      labelPieces: finalPieces,
      labelFallback: trimmedWaypoints,
    });
  }

  // Pass 3: Global junction-aware & obstruction-free edge label and callout placement
  const allJunctions = deduplicatePoints([
    ...Array.from(mergeHubsByOutStyle.values()).flat(),
    ...Array.from(mergeHubsByInStyle.values()).flat(),
    ...trimJunctionPoints,
    ...crossingPoints,
  ]);
  const dedupedHandles = deduplicatePoints(handleAnchors);
  const usedLabelRects: LabelRect[] = [];

  for (const rec of pendingRoutes) {
    const labelPos = pickLabelAndCalloutPosition(
      rec.edgeId,
      rec.hasUserLabel,
      rec.labelPieces,
      rec.labelFallback,
      boxes,
      routedSegments,
      allJunctions,
      dedupedHandles,
      usedLabelRects
    );

    results.set(rec.edgeId, {
      path: rec.path,
      fullPath: rec.fullPath,
      waypoints: rec.waypoints,
      trimmedWaypoints: rec.trimmedWaypoints,
      pieces: rec.pieces,
      fullPieces: rec.fullPieces,
      curve: rec.curve,
      fullCurve: rec.fullCurve,
      trimmedAtStart: rec.trimmedAtStart,
      trimmedAtEnd: rec.trimmedAtEnd,
      junctionPoints: rec.junctionPoints,
      labelX: labelPos.x,
      labelY: labelPos.y,
      labelSpace: labelPos.space,
      labelOnEdgeClear: labelPos.onEdgeClear,
      calloutPos: labelPos.calloutPos,
      calloutSpace: labelPos.calloutSpace,
      crossings: rec.crossings,
    });
  }

  return results;
}

/**
 * Fast live edge router used while dragging cards: keeps unobstructed facing ropes
 * in O(1) cubic Bézier curves (~0.01ms/edge) and automatically falls back to full
 * obstacle-avoiding spline routing whenever a dragged line would cross any card body.
 */
export function routeDraggedEdges(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  draggingNodeIds: Set<string>
): Map<string, RoutedEdgeResult> {
  const results = new Map<string, RoutedEdgeResult>();
  if (nodes.length === 0 || edges.length === 0 || draggingNodeIds.size === 0) {
    return results;
  }

  const boxMap = new Map<string, CardBox>();
  const boxes: CardBox[] = nodes.map((n) => {
    const box = getNodeBox(n);
    boxMap.set(n.id, box);
    return box;
  });

  const affectedEdges = edges.filter(
    (e) =>
      e.source !== e.target &&
      boxMap.has(e.source) &&
      boxMap.has(e.target) &&
      (draggingNodeIds.has(e.source) || draggingNodeIds.has(e.target))
  );
  if (affectedEdges.length === 0) return results;

  const fallbackGridEdges: WorkflowEdge[] = [];
  const smoothSampledByEdgeId = new Map<string, { edge: WorkflowEdge; pts: Point[] }>();

  for (const edge of affectedEdges) {
    const edgeType = edge.type || 'smoothstep';
    if (edgeType === 'step' || edgeType === 'straight') {
      fallbackGridEdges.push(edge);
      continue;
    }

    const srcBox = boxMap.get(edge.source)!;
    const tgtBox = boxMap.get(edge.target)!;
    const srcSide = resolveHandleSide(edge.sourceHandle, 'right');
    const tgtSide = resolveHandleSide(edge.targetHandle, 'left');
    const srcAnchor = getAnchorPoint(srcBox, srcSide);
    const tgtAnchor = getAnchorPoint(tgtBox, tgtSide);
    const srcOut = getSideVector(srcSide);
    const tgtOut = getSideVector(tgtSide);

    const dx = tgtAnchor.x - srcAnchor.x;
    const dy = tgtAnchor.y - srcAnchor.y;
    const dist = Math.hypot(dx, dy);

    const forwardStart = dx * srcOut.x + dy * srcOut.y;
    const forwardEnd = -dx * tgtOut.x - dy * tgtOut.y;
    if (dist < 4 || forwardStart < 2 || forwardEnd < 2) {
      fallbackGridEdges.push(edge);
      continue;
    }

    const dEnd = { x: -tgtOut.x, y: -tgtOut.y };
    const isParallelEnds = Math.abs(srcOut.x * dEnd.y - srcOut.y * dEnd.x) < 0.1;
    let c1: Point;
    let c2: Point;
    if (isParallelEnds) {
      const primarySpan = Math.abs(dx * srcOut.x + dy * srcOut.y);
      if (primarySpan < 4) {
        fallbackGridEdges.push(edge);
        continue;
      }
      const offset =
        primarySpan < 44
          ? Math.max(4, primarySpan * 0.5)
          : Math.min(primarySpan * 0.52, Math.max(22, primarySpan * 0.46));
      c1 = { x: srcAnchor.x + srcOut.x * offset, y: srcAnchor.y + srcOut.y * offset };
      c2 = { x: tgtAnchor.x + tgtOut.x * offset, y: tgtAnchor.y + tgtOut.y * offset };
    } else {
      const axis1 = Math.abs(dx * srcOut.x + dy * srcOut.y);
      const axis2 = Math.abs(dx * dEnd.x + dy * dEnd.y);
      if (axis1 < 12 || axis2 < 12) {
        fallbackGridEdges.push(edge);
        continue;
      }
      const span1 = Math.min(axis1 * 0.55, 64);
      const span2 = Math.min(axis2 * 0.55, 64);
      c1 = { x: srcAnchor.x + srcOut.x * span1, y: srcAnchor.y + srcOut.y * span1 };
      c2 = { x: tgtAnchor.x + tgtOut.x * span2, y: tgtAnchor.y + tgtOut.y * span2 };
    }

    const facingAxis = Math.min(forwardStart, forwardEnd);
    const isTightGap = facingAxis < 72;
    const curve: CubicSegment = {
      p0: srcAnchor,
      c1,
      c2,
      p1: tgtAnchor,
    };

    const sampled = sampleCubic(curve, 18);
    let blocked = false;
    const lastSegIdx = sampled.length - 2;
    for (let i = 0; i <= lastSegIdx; i += 1) {
      const a = sampled[i];
      const b = sampled[i + 1];
      const midSeg = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
      const inSrcFunnel =
        i <= 2 &&
        Math.hypot(midSeg.x - srcAnchor.x, midSeg.y - srcAnchor.y) < 28 &&
        (srcSide === 'left' || srcSide === 'right'
          ? Math.abs(midSeg.y - srcAnchor.y) < 16
          : Math.abs(midSeg.x - srcAnchor.x) < 16);
      const inTgtFunnel =
        i >= lastSegIdx - 2 &&
        Math.hypot(midSeg.x - tgtAnchor.x, midSeg.y - tgtAnchor.y) < 28 &&
        (tgtSide === 'left' || tgtSide === 'right'
          ? Math.abs(midSeg.y - tgtAnchor.y) < 16
          : Math.abs(midSeg.x - tgtAnchor.x) < 16);

      for (const box of boxes) {
        const isSrc = box.id === edge.source;
        const isTgt = box.id === edge.target;
        if ((isSrc && inSrcFunnel) || (isTgt && inTgtFunnel)) {
          continue;
        }
        const pad = isSrc || isTgt ? (isTightGap ? 1 : 3) : 8;
        if (segmentIntersectsBox(a, b, box, pad)) {
          blocked = true;
          break;
        }
      }
      if (blocked) break;
    }

    if (blocked) {
      fallbackGridEdges.push(edge);
      continue;
    }

    smoothSampledByEdgeId.set(edge.id, { edge, pts: sampled });

    const pieces: RoutePiece[] = [{ kind: 'cubic', curve }];
    const path = buildPathFromPieces(pieces, edgeType);
    const labelPt = evalCubicAt(curve, 0.5);
    const labelSpace = computeFreeRectAtPoint(labelPt, boxes, 6);

    results.set(edge.id, {
      path,
      fullPath: path,
      waypoints: [srcAnchor, tgtAnchor],
      trimmedWaypoints: [srcAnchor, tgtAnchor],
      pieces,
      fullPieces: pieces,
      curve,
      fullCurve: curve,
      trimmedAtStart: false,
      trimmedAtEnd: false,
      junctionPoints: [],
      labelX: Math.round(labelPt.x),
      labelY: Math.round(labelPt.y),
      labelSpace,
      labelOnEdgeClear: labelSpace.w >= 28 && labelSpace.h >= 16,
      calloutPos: null,
      calloutSpace: null,
      crossings: 0,
    });
  }

  // Check if any two smooth dragged edges cross each other; if so, resolve all edges together
  let hasSmoothCrossing = false;
  if (fallbackGridEdges.length === 0 && smoothSampledByEdgeId.size >= 2) {
    const smoothList = Array.from(smoothSampledByEdgeId.values());
    outer: for (let i = 0; i < smoothList.length; i += 1) {
      for (let j = i + 1; j < smoothList.length; j += 1) {
        const aItem = smoothList[i];
        const bItem = smoothList[j];
        const sharesEndpoint =
          aItem.edge.source === bItem.edge.source ||
          aItem.edge.target === bItem.edge.target ||
          aItem.edge.source === bItem.edge.target ||
          aItem.edge.target === bItem.edge.source;
        if (sharesEndpoint) continue;
        for (let sa = 0; sa < aItem.pts.length - 1; sa += 1) {
          for (let sb = 0; sb < bItem.pts.length - 1; sb += 1) {
            if (
              segmentsProperlyCross(
                aItem.pts[sa],
                aItem.pts[sa + 1],
                bItem.pts[sb],
                bItem.pts[sb + 1]
              )
            ) {
              hasSmoothCrossing = true;
              break outer;
            }
          }
        }
      }
    }
  }

  if (fallbackGridEdges.length > 0 || hasSmoothCrossing) {
    // Route ALL edges together so detouring lines stay aware of every other line and never overlap
    const unifiedRoutes = computeSmartEdgeRoutes(nodes, edges);
    for (const [edgeId, routed] of unifiedRoutes.entries()) {
      results.set(edgeId, routed);
    }
  }

  return results;
}
