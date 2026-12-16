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
  crossings: number;
}

type HandleSide = 'left' | 'right' | 'top' | 'bottom';

const OBSTACLE_PAD = 6;
const PRIMARY_OFFSET = 12;
const SECONDARY_OFFSET = 22;
const SHARED_HUB_TARGET_LEN = 44;
const OUTER_PAD_1 = 40;
const OUTER_PAD_2 = 58;
const BEND_COST = 45;
const SHARED_ROAD_DISCOUNT = 0.25;
const UNRELATED_SEGMENT_OVERLAP_COST = 6500;
const CROSSING_COST = 45000;
const SHARED_ENDPOINT_CROSS_COST = 24000;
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
  const eps = 1;

  for (const b of allBoxes) {
    if (b.id === ownerId) continue;
    const bx0 = b.x - OBSTACLE_PAD;
    const by0 = b.y - OBSTACLE_PAD;
    const bx1 = b.x + b.w + OBSTACLE_PAD;
    const by1 = b.y + b.h + OBSTACLE_PAD;

    if (side === 'right' && anchor.y > by0 + eps && anchor.y < by1 - eps && bx0 >= anchor.x - eps) {
      maxDist = Math.min(maxDist, Math.max(4, (bx0 - anchor.x) * 0.6));
    } else if (side === 'left' && anchor.y > by0 + eps && anchor.y < by1 - eps && bx1 <= anchor.x + eps) {
      maxDist = Math.min(maxDist, Math.max(4, (anchor.x - bx1) * 0.6));
    } else if (side === 'bottom' && anchor.x > bx0 + eps && anchor.x < bx1 - eps && by0 >= anchor.y - eps) {
      maxDist = Math.min(maxDist, Math.max(4, (by0 - anchor.y) * 0.6));
    } else if (side === 'top' && anchor.x > bx0 + eps && anchor.x < bx1 - eps && by1 <= anchor.y + eps) {
      maxDist = Math.min(maxDist, Math.max(4, (anchor.y - by1) * 0.6));
    }
  }

  maxDist = Math.max(Math.min(PRIMARY_OFFSET, desiredDist), maxDist);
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
    const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
    const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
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

export function buildPathFromPieces(
  rawPieces: RoutePiece[],
  edgeType: string = 'smoothstep',
  snapStart?: Point,
  snapEnd?: Point
): string {
  if (rawPieces.length === 0) return '';

  const pieces: RoutePiece[] = rawPieces.map((piece) =>
    piece.kind === 'cubic'
      ? {
          kind: 'cubic',
          curve: {
            p0: { ...piece.curve.p0 },
            c1: { ...piece.curve.c1 },
            c2: { ...piece.curve.c2 },
            p1: { ...piece.curve.p1 },
          },
        }
      : {
          kind: 'poly',
          points: piece.points.map((p) => ({ ...p })),
        }
  );

  if (snapStart && pieces.length > 0) {
    const first = pieces[0];
    if (first.kind === 'cubic') {
      first.curve.p0 = { ...snapStart };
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
      last.curve.p1 = { ...snapEnd };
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

function evalCubicMidpoint(curve: CubicSegment): Point {
  return {
    x: Math.round(
      0.125 * curve.p0.x + 0.375 * curve.c1.x + 0.375 * curve.c2.x + 0.125 * curve.p1.x
    ),
    y: Math.round(
      0.125 * curve.p0.y + 0.375 * curve.c1.y + 0.375 * curve.c2.y + 0.125 * curve.p1.y
    ),
  };
}

function tryBuildSmoothCurve(
  pts: Point[],
  edgeId: string,
  source: string,
  target: string,
  srcSide: HandleSide,
  tgtSide: HandleSide,
  trimmedAtStart: boolean,
  trimmedAtEnd: boolean,
  boxes: CardBox[],
  routedSegments: { edgeId: string; source: string; target: string; a: Point; b: Point }[],
  blockedHubPoints: Point[]
): { curve: CubicSegment; sampled: Point[] } | null {
  if (pts.length < 3) return null;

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
  if (dist < 28) return null;

  const firstDx = pts[1].x - pts[0].x;
  const firstDy = pts[1].y - pts[0].y;
  const firstLen = Math.hypot(firstDx, firstDy);
  const lastDx = pts[pts.length - 1].x - pts[pts.length - 2].x;
  const lastDy = pts[pts.length - 1].y - pts[pts.length - 2].y;
  const lastLen = Math.hypot(lastDx, lastDy);
  if (firstLen < 1 || lastLen < 1) return null;

  const dStart = trimmedAtStart
    ? { x: firstDx / firstLen, y: firstDy / firstLen }
    : getSideVector(srcSide);
  const tgtOutVec = getSideVector(tgtSide);
  const dEnd = trimmedAtEnd
    ? { x: lastDx / lastLen, y: lastDy / lastLen }
    : { x: -tgtOutVec.x, y: -tgtOutVec.y };

  const dotStart = dx * dStart.x + dy * dStart.y;
  const dotEnd = dx * dEnd.x + dy * dEnd.y;
  if (dotStart < 12 || dotEnd < 12) return null;

  const isParallelEnds = Math.abs(dStart.x * dEnd.y - dStart.y * dEnd.x) < 0.1;
  let c1: Point;
  let c2: Point;
  if (isParallelEnds) {
    const primarySpan = Math.abs(dx * dStart.x + dy * dStart.y);
    const offset = Math.max(24, primarySpan * 0.48);
    c1 = { x: p0.x + dStart.x * offset, y: p0.y + dStart.y * offset };
    c2 = { x: p1.x - dEnd.x * offset, y: p1.y - dEnd.y * offset };
  } else {
    const span1 = Math.max(24, Math.abs(dx * dStart.x + dy * dStart.y) * 0.58);
    const span2 = Math.max(24, Math.abs(dx * dEnd.x + dy * dEnd.y) * 0.58);
    c1 = { x: p0.x + dStart.x * span1, y: p0.y + dStart.y * span1 };
    c2 = { x: p1.x - dEnd.x * span2, y: p1.y - dEnd.y * span2 };
  }

  const curve: CubicSegment = { p0, c1, c2, p1 };
  const sampled = sampleCubic(curve, 14);

  for (let i = 0; i < sampled.length - 1; i += 1) {
    const a = sampled[i];
    const b = sampled[i + 1];
    for (const box of boxes) {
      const pad = box.id === source || box.id === target ? 0 : OBSTACLE_PAD - 1;
      if (segmentIntersectsBox(a, b, box, pad)) {
        return null;
      }
    }
    for (const prev of routedSegments) {
      if (
        prev.edgeId !== edgeId &&
        prev.source !== source &&
        prev.target !== target &&
        segmentsProperlyCross(a, b, prev.a, prev.b)
      ) {
        return null;
      }
    }
  }

  return { curve, sampled };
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
  hasH: boolean;
  hasV: boolean;
}

function pickLabelPosition(
  waypoints: Point[],
  curve: CubicSegment | null,
  boxes: CardBox[],
  usedLabels: Point[]
): Point {
  if (curve) {
    const mid = evalCubicMidpoint(curve);
    usedLabels.push(mid);
    return mid;
  }

  if (waypoints.length < 2) {
    return waypoints[0] ?? { x: 0, y: 0 };
  }

  let bestPos: Point = {
    x: (waypoints[0].x + waypoints[waypoints.length - 1].x) / 2,
    y: (waypoints[0].y + waypoints[waypoints.length - 1].y) / 2,
  };
  let bestScore = -Infinity;

  for (let i = 0; i < waypoints.length - 1; i += 1) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 12) continue;

    const isEndStub = (i === 0 || i === waypoints.length - 2) && waypoints.length > 3;
    const fractions = [0.5, 0.35, 0.65];

    for (const f of fractions) {
      const candidate = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      const insideCard = boxes.some(
        (box) =>
          candidate.x >= box.x - 18 &&
          candidate.x <= box.x + box.w + 18 &&
          candidate.y >= box.y - 12 &&
          candidate.y <= box.y + box.h + 12
      );
      const nearOtherLabel = usedLabels.some(
        (lbl) => Math.abs(lbl.x - candidate.x) < 70 && Math.abs(lbl.y - candidate.y) < 26
      );

      let score = len - (isEndStub ? 40 : 0) - Math.abs(f - 0.5) * 30;
      if (insideCard) score -= 10000;
      if (nearOtherLabel) score -= 500;

      if (score > bestScore) {
        bestScore = score;
        bestPos = candidate;
      }
    }
  }

  usedLabels.push(bestPos);
  return { x: Math.round(bestPos.x), y: Math.round(bestPos.y) };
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

  const outHandleCounts = new Map<string, number>();
  const inHandleCounts = new Map<string, number>();
  for (const e of rawValidEdges) {
    const sSide = resolveHandleSide(e.sourceHandle, 'right');
    const tSide = resolveHandleSide(e.targetHandle, 'left');
    const sKey = getEdgeStyleKey(e);
    const ok = `${e.source}|${sSide}|${sKey}`;
    const ik = `${e.target}|${tSide}|${sKey}`;
    outHandleCounts.set(ok, (outHandleCounts.get(ok) ?? 0) + 1);
    inHandleCounts.set(ik, (inHandleCounts.get(ik) ?? 0) + 1);
  }

  const validEdges = rawValidEdges.map((edge) => {
    const srcBox = boxMap.get(edge.source)!;
    const tgtBox = boxMap.get(edge.target)!;
    const srcSide = resolveHandleSide(edge.sourceHandle, 'right');
    const tgtSide = resolveHandleSide(edge.targetHandle, 'left');
    const styleKey = getEdgeStyleKey(edge);
    const srcAnchor = getAnchorPoint(srcBox, srcSide);
    const tgtAnchor = getAnchorPoint(tgtBox, tgtSide);

    const isFanOut = (outHandleCounts.get(`${edge.source}|${srcSide}|${styleKey}`) ?? 1) >= 2;
    const isFanIn = (inHandleCounts.get(`${edge.target}|${tgtSide}|${styleKey}`) ?? 1) >= 2;

    const startStub = getSafeStubPoint(
      srcAnchor,
      srcSide,
      edge.source,
      boxes,
      isFanOut ? SHARED_HUB_TARGET_LEN : PRIMARY_OFFSET
    );
    const endStub = getSafeStubPoint(
      tgtAnchor,
      tgtSide,
      edge.target,
      boxes,
      isFanIn ? SHARED_HUB_TARGET_LEN : PRIMARY_OFFSET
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
    if (gap >= 20) {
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
    if (gap >= 20) {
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

  const xs = mergeSortedCoords(rawXs, 3);
  const ys = mergeSortedCoords(rawYs, 3);
  const nx = xs.length;
  const ny = ys.length;

  const blockedH = new Uint8Array(ny * Math.max(1, nx - 1));
  const blockedV = new Uint8Array(Math.max(1, ny - 1) * nx);
  const eps = 0.5;

  for (let iy = 0; iy < ny; iy += 1) {
    const y = ys[iy];
    for (let ix = 0; ix < nx - 1; ix += 1) {
      const x0 = xs[ix];
      const x1 = xs[ix + 1];
      for (const b of boxes) {
        if (
          y > b.y - OBSTACLE_PAD + eps &&
          y < b.y + b.h + OBSTACLE_PAD - eps &&
          x1 > b.x - OBSTACLE_PAD + eps &&
          x0 < b.x + b.w + OBSTACLE_PAD - eps
        ) {
          blockedH[iy * (nx - 1) + ix] = 1;
          break;
        }
      }
    }
  }

  for (let iy = 0; iy < ny - 1; iy += 1) {
    const y0 = ys[iy];
    const y1 = ys[iy + 1];
    for (let ix = 0; ix < nx; ix += 1) {
      const x = xs[ix];
      for (const b of boxes) {
        if (
          x > b.x - OBSTACLE_PAD + eps &&
          x < b.x + b.w + OBSTACLE_PAD - eps &&
          y1 > b.y - OBSTACLE_PAD + eps &&
          y0 < b.y + b.h + OBSTACLE_PAD - eps
        ) {
          blockedV[iy * nx + ix] = 1;
          break;
        }
      }
    }
  }

  const sortedEdges = [...validEdges].sort(
    (a, b) => a.manhattan - b.manhattan || a.edge.id.localeCompare(b.edge.id)
  );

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
    allowObstacles: boolean
  ): { ix: number; iy: number; dir: number }[] | null => {
    gScore.fill(Infinity);
    parentState.fill(-1);
    closed.fill(0);

    const startState = ((syIdx * nx + sxIdx) << 1) | initDir;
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
        let segOccs: SegOccupant[] | undefined;

        if (nextDir === 0) {
          const segIx = dx > 0 ? ix : nix;
          const hKey = iy * (nx - 1) + segIx;
          isBlocked = blockedH[hKey] === 1;
          segOccs = hUsed.get(hKey);
        } else {
          const segIy = dy > 0 ? iy : niy;
          const vSegKey = segIy * nx + ix;
          isBlocked = blockedV[vSegKey] === 1;
          segOccs = vUsed.get(vSegKey);
        }

        if (isBlocked && !allowObstacles) continue;

        const stepLen =
          nextDir === 0 ? Math.abs(xs[nix] - xs[ix]) : Math.abs(ys[niy] - ys[iy]);
        let stepCost = stepLen + (isBlocked ? EMERGENCY_OBSTACLE_COST : 0);

        if (curDir !== nextDir && (ix !== sxIdx || iy !== syIdx)) {
          stepCost += BEND_COST;
        }

        if (segOccs && segOccs.length > 0) {
          const hasUnrelated = segOccs.some(
            (o) =>
              !(o.target === target && o.targetSide === tgtSide) &&
              !(o.source === source && o.sourceSide === srcSide)
          );
          if (!hasUnrelated) {
            stepCost = stepLen * SHARED_ROAD_DISCOUNT + (isBlocked ? EMERGENCY_OBSTACLE_COST : 0);
            if (curDir !== nextDir && (ix !== sxIdx || iy !== syIdx)) {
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
              stepCost += 2400;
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
    fullWaypoints: Point[];
    trimmedWaypoints: Point[];
    trimmedAtStart: boolean;
    trimmedAtEnd: boolean;
    junctionPoints: Point[];
  }

  const staged: StagedEdge[] = [];
  const mergeHubsByOutStyle = new Map<string, Point[]>();
  const mergeHubsByInStyle = new Map<string, Point[]>();
  const directStraightSegments: { edgeId: string; source: string; target: string; a: Point; b: Point }[] =
    [];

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
          fullWaypoints: directPts,
          trimmedWaypoints: directPts,
          trimmedAtStart: false,
          trimmedAtEnd: false,
          junctionPoints: [],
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
        true
      );
    }

    let fullWaypoints: Point[];
    let trimmedWaypoints: Point[];
    let trimmedAtStart = false;
    let trimmedAtEnd = false;
    const junctionPoints: Point[] = [];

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

      if (drawnEndAnchors.has(inStyleId)) {
        trimmedAtEnd = true;
        const endH = drawnEndH.get(inStyleId);
        const endV = drawnEndV.get(inStyleId);
        while (trimEndIdx > 0) {
          const a = gridPath[trimEndIdx - 1];
          const b = gridPath[trimEndIdx];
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

      if (trimmedAtStart) {
        const jPt = { x: xs[gridPath[trimStartIdx].ix], y: ys[gridPath[trimStartIdx].iy] };
        junctionPoints.push(jPt);
        const list = mergeHubsByOutStyle.get(outStyleId) ?? [];
        list.push(jPt);
        mergeHubsByOutStyle.set(outStyleId, list);
      }
      if (trimmedAtEnd) {
        const jPt = { x: xs[gridPath[trimEndIdx].ix], y: ys[gridPath[trimEndIdx].iy] };
        junctionPoints.push(jPt);
        const list = mergeHubsByInStyle.get(inStyleId) ?? [];
        list.push(jPt);
        mergeHubsByInStyle.set(inStyleId, list);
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

    staged.push({
      item,
      isDirectStraight: false,
      fullWaypoints,
      trimmedWaypoints,
      trimmedAtStart,
      trimmedAtEnd,
      junctionPoints,
    });
  }

  // Pass 2: Smooth corner-free curve generation respecting all active trunk merge junctions
  const routedSegments: { edgeId: string; source: string; target: string; a: Point; b: Point }[] =
    [];
  const usedLabels: Point[] = [];

  for (const entry of staged) {
    const {
      item,
      isDirectStraight,
      fullWaypoints,
      trimmedWaypoints: baseTrimmed,
      trimmedAtStart,
      trimmedAtEnd,
      junctionPoints,
    } = entry;
    const { edge, srcSide, tgtSide, styleKey } = item;

    if (isDirectStraight) {
      const directPath = buildSvgPathFromWaypoints(baseTrimmed, 'straight');
      const directPieces: RoutePiece[] = [{ kind: 'poly', points: baseTrimmed }];
      const labelPos = pickLabelPosition(baseTrimmed, null, boxes, usedLabels);
      routedSegments.push({
        edgeId: edge.id,
        source: edge.source,
        target: edge.target,
        a: baseTrimmed[0],
        b: baseTrimmed[1],
      });
      results.set(edge.id, {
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
        labelX: labelPos.x,
        labelY: labelPos.y,
        crossings: 0,
      });
      continue;
    }

    let trimmedWaypoints = baseTrimmed;
    const effectiveType = edge.type === 'straight' ? 'smoothstep' : edge.type ?? 'smoothstep';
    const allowSmoothCurve = edge.type !== 'step';

    const outStyleId = `${edge.source}|${srcSide}|${styleKey}`;
    const inStyleId = `${edge.target}|${tgtSide}|${styleKey}`;
    const activeHubs = [
      ...(mergeHubsByOutStyle.get(outStyleId) ?? []),
      ...(mergeHubsByInStyle.get(inStyleId) ?? []),
    ];

    let branchCurve: CubicSegment | null = null;
    let fullCurve: CubicSegment | null = null;
    let branchPieces: RoutePiece[] | null = null;
    let branchExtraSegments: Point[] | null = null;
    let activeSegmentsForCrossCheck: Point[] = trimmedWaypoints;

    if (allowSmoothCurve) {
      if (edge.type === 'straight' && trimmedWaypoints.length >= 3) {
        const hasHubOnInterior = trimmedWaypoints
          .slice(1, -1)
          .some((pt) => activeHubs.some((hp) => Math.abs(hp.x - pt.x) < 2 && Math.abs(hp.y - pt.y) < 2));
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
            activeSegmentsForCrossCheck = trimmedWaypoints;
          }
        }
      }

      if (trimmedWaypoints.length >= 3) {
        const triedBranch = tryBuildSmoothCurve(
          trimmedWaypoints,
          edge.id,
          edge.source,
          edge.target,
          srcSide,
          tgtSide,
          trimmedAtStart,
          trimmedAtEnd,
          boxes,
          routedSegments,
          activeHubs
        );
        if (triedBranch) {
          branchCurve = triedBranch.curve;
          activeSegmentsForCrossCheck = triedBranch.sampled;
        } else if (activeHubs.length > 0 && !trimmedAtStart && !trimmedAtEnd) {
          // If this is a trunk-carrying edge (another edge merged onto one of its hubs),
          // smoothly curve the free branch leading up to/out of the hub while keeping the trunk straight!
          const hubIdx = trimmedWaypoints.findIndex(
            (pt, idx) =>
              idx > 0 &&
              idx < trimmedWaypoints.length - 1 &&
              activeHubs.some((hp) => Math.abs(hp.x - pt.x) < 2 && Math.abs(hp.y - pt.y) < 2)
          );
          if (hubIdx !== -1) {
            const beforeHub = trimmedWaypoints.slice(0, hubIdx + 1);
            const afterHub = trimmedWaypoints.slice(hubIdx);
            const beforeCurve =
              beforeHub.length >= 3
                ? tryBuildSmoothCurve(
                    beforeHub,
                    edge.id,
                    edge.source,
                    edge.target,
                    srcSide,
                    tgtSide,
                    false,
                    true,
                    boxes,
                    routedSegments,
                    []
                  )
                : null;
            const afterCurve =
              afterHub.length >= 3
                ? tryBuildSmoothCurve(
                    afterHub,
                    edge.id,
                    edge.source,
                    edge.target,
                    srcSide,
                    tgtSide,
                    true,
                    false,
                    boxes,
                    routedSegments,
                    []
                  )
                : null;

            if (beforeCurve || afterCurve) {
              branchPieces = [
                beforeCurve
                  ? { kind: 'cubic', curve: beforeCurve.curve }
                  : { kind: 'poly', points: beforeHub },
                afterCurve
                  ? { kind: 'cubic', curve: afterCurve.curve }
                  : { kind: 'poly', points: afterHub },
              ];
              branchExtraSegments = [
                ...(beforeCurve ? beforeCurve.sampled : beforeHub),
                ...(afterCurve ? afterCurve.sampled.slice(1) : afterHub.slice(1)),
              ];
              activeSegmentsForCrossCheck = branchExtraSegments;
            }
          }
        }
      }

      if (!trimmedAtStart && !trimmedAtEnd && branchCurve) {
        fullCurve = branchCurve;
      } else if (fullWaypoints.length >= 3) {
        const triedFull = tryBuildSmoothCurve(
          fullWaypoints,
          edge.id,
          edge.source,
          edge.target,
          srcSide,
          tgtSide,
          false,
          false,
          boxes,
          routedSegments,
          []
        );
        if (triedFull) {
          fullCurve = triedFull.curve;
        }
      }
    }

    let crossings = 0;
    for (let i = 0; i < activeSegmentsForCrossCheck.length - 1; i += 1) {
      const a = activeSegmentsForCrossCheck[i];
      const b = activeSegmentsForCrossCheck[i + 1];
      for (const prevSeg of routedSegments) {
        if (
          prevSeg.source !== edge.source &&
          prevSeg.target !== edge.target &&
          segmentsProperlyCross(a, b, prevSeg.a, prevSeg.b)
        ) {
          crossings += 1;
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

    const finalPieces: RoutePiece[] =
      branchPieces ??
      (branchCurve
        ? [{ kind: 'cubic', curve: branchCurve }]
        : [{ kind: 'poly', points: trimmedWaypoints }]);

    const finalFullPieces: RoutePiece[] = fullCurve
      ? [{ kind: 'cubic', curve: fullCurve }]
      : [{ kind: 'poly', points: fullWaypoints }];

    const path = buildPathFromPieces(finalPieces, effectiveType);
    const fullPath = buildPathFromPieces(finalFullPieces, effectiveType);

    const labelPos = pickLabelPosition(trimmedWaypoints, branchCurve, boxes, usedLabels);

    results.set(edge.id, {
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
      junctionPoints,
      labelX: labelPos.x,
      labelY: labelPos.y,
      crossings,
    });
  }

  return results;
}
