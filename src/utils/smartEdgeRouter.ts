import type { WorkflowEdge, WorkflowNode } from '../types/workflow';
import { getNodeBox, type CardBox } from './collision';

export interface Point {
  x: number;
  y: number;
}

export interface RoutedEdgeResult {
  path: string;
  waypoints: Point[];
  labelX: number;
  labelY: number;
  crossings: number;
}

type HandleSide = 'left' | 'right' | 'top' | 'bottom';

const OBSTACLE_PAD = 6;
const PRIMARY_OFFSET = 12;
const SECONDARY_OFFSET = 22;
const OUTER_PAD_1 = 40;
const OUTER_PAD_2 = 58;
const BEND_COST = 45;
const SHARED_TRUNK_COST = 4;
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
  sourceId: string,
  allBoxes: CardBox[]
): Point {
  let maxDist = PRIMARY_OFFSET;
  const eps = 1;

  for (const b of allBoxes) {
    if (b.id === sourceId) continue;
    const bx0 = b.x - OBSTACLE_PAD;
    const by0 = b.y - OBSTACLE_PAD;
    const bx1 = b.x + b.w + OBSTACLE_PAD;
    const by1 = b.y + b.h + OBSTACLE_PAD;

    if (side === 'right' && anchor.y > by0 + eps && anchor.y < by1 - eps && bx0 >= anchor.x - eps) {
      maxDist = Math.min(maxDist, Math.max(4, bx0 - anchor.x));
    } else if (side === 'left' && anchor.y > by0 + eps && anchor.y < by1 - eps && bx1 <= anchor.x + eps) {
      maxDist = Math.min(maxDist, Math.max(4, anchor.x - bx1));
    } else if (side === 'bottom' && anchor.x > bx0 + eps && anchor.x < bx1 - eps && by0 >= anchor.y - eps) {
      maxDist = Math.min(maxDist, Math.max(4, by0 - anchor.y));
    } else if (side === 'top' && anchor.x > bx0 + eps && anchor.x < bx1 - eps && by1 <= anchor.y + eps) {
      maxDist = Math.min(maxDist, Math.max(4, anchor.y - by1));
    }
  }

  switch (side) {
    case 'right':
      return { x: Math.round(anchor.x + maxDist), y: Math.round(anchor.y) };
    case 'left':
      return { x: Math.round(anchor.x - maxDist), y: Math.round(anchor.y) };
    case 'bottom':
      return { x: Math.round(anchor.x), y: Math.round(anchor.y + maxDist) };
    case 'top':
      return { x: Math.round(anchor.x), y: Math.round(anchor.y - maxDist) };
  }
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

function simplifyOrthogonal(points: Point[]): Point[] {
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

  const maxRadius = edgeType === 'default' ? 28 : 12;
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

    const r = Math.min(maxRadius, len1 * 0.45, len2 * 0.45);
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

  // Cohen-Sutherland / Liang-Barsky slab intersection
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

interface SegOccupant {
  edgeId: string;
  source: string;
  target: string;
}

interface VertexOccupant {
  edgeId: string;
  source: string;
  target: string;
  hasH: boolean;
  hasV: boolean;
}

function pickLabelPosition(
  waypoints: Point[],
  boxes: CardBox[],
  usedLabels: Point[]
): Point {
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

    // Prefer interior segments over short anchor stubs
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

  // Collect valid edges
  const validEdges = edges
    .filter((e) => e.source !== e.target && boxMap.has(e.source) && boxMap.has(e.target))
    .map((edge) => {
      const srcBox = boxMap.get(edge.source)!;
      const tgtBox = boxMap.get(edge.target)!;
      const srcSide = resolveHandleSide(edge.sourceHandle, 'right');
      const tgtSide = resolveHandleSide(edge.targetHandle, 'left');
      const srcAnchor = getAnchorPoint(srcBox, srcSide);
      const tgtAnchor = getAnchorPoint(tgtBox, tgtSide);
      const startStub = getSafeStubPoint(srcAnchor, srcSide, edge.source, boxes);
      const endStub = getSafeStubPoint(tgtAnchor, tgtSide, edge.target, boxes);
      const manhattan =
        Math.abs(startStub.x - endStub.x) + Math.abs(startStub.y - endStub.y);
      return {
        edge,
        srcSide,
        tgtSide,
        srcAnchor,
        tgtAnchor,
        startStub,
        endStub,
        manhattan,
      };
    });

  if (validEdges.length === 0) return results;

  // Build non-uniform orthogonal visibility grid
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

  // Add open corridor midpoints between separated card boundaries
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

  // Precompute obstacle blockage across all horizontal & vertical grid segments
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

  // Sort edges shortest-first so tight local links settle cleanly and longer links route around
  const sortedEdges = [...validEdges].sort(
    (a, b) => a.manhattan - b.manhattan || a.edge.id.localeCompare(b.edge.id)
  );

  const hUsed = new Map<number, SegOccupant[]>();
  const vUsed = new Map<number, SegOccupant[]>();
  const vertexUsed = new Map<number, VertexOccupant[]>();
  const routedSegments: { edgeId: string; source: string; target: string; a: Point; b: Point }[] =
    [];
  const usedLabels: Point[] = [];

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
    target: string,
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
      Math.abs(xs[sxIdx] - goalX) + Math.abs(ys[syIdx] - goalY),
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

      // 4 orthogonal neighbors: [dx, dy, nextDir]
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

        // Segment sharing vs overlap avoidance
        if (segOccs && segOccs.length > 0) {
          const sharesEndpoint = segOccs.some(
            (o) => o.source === source || o.target === target
          );
          if (sharesEndpoint) {
            stepCost += SHARED_TRUNK_COST;
          } else {
            stepCost += UNRELATED_SEGMENT_OVERLAP_COST * segOccs.length;
          }
        }

        // Crossing avoidance at current vertex when passing straight across an existing perpendicular line
        if (vOccs && vOccs.length > 0 && curDir === nextDir) {
          for (const occ of vOccs) {
            if (occ.edgeId === edgeId) continue;
            const perpendicularOccupied = nextDir === 0 ? occ.hasV : occ.hasH;
            if (perpendicularOccupied) {
              const shares = occ.source === source || occ.target === target;
              stepCost += shares ? SHARED_ENDPOINT_CROSS_COST : CROSSING_COST;
            }
          }
        }

        // Strongly prefer separate parallel lanes over touching an unrelated edge's corner/vertex
        const nextVKey = niy * nx + nix;
        const nextVOccs = vertexUsed.get(nextVKey);
        if (nextVOccs && nextVOccs.length > 0 && (nix !== txIdx || niy !== tyIdx)) {
          for (const occ of nextVOccs) {
            if (occ.source !== source && occ.target !== target) {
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
          const h = Math.abs(xs[nix] - goalX) + Math.abs(ys[niy] - goalY);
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

  for (const item of sortedEdges) {
    const { edge, srcSide, tgtSide, srcAnchor, tgtAnchor, startStub, endStub } = item;

    const sxIdx = findNearestCoordIndex(xs, startStub.x);
    const syIdx = findNearestCoordIndex(ys, startStub.y);
    const txIdx = findNearestCoordIndex(xs, endStub.x);
    const tyIdx = findNearestCoordIndex(ys, endStub.y);

    const initDir: 0 | 1 = srcSide === 'left' || srcSide === 'right' ? 0 : 1;
    const endDir: 0 | 1 = tgtSide === 'left' || tgtSide === 'right' ? 0 : 1;

    // Special check for straight edges: use direct segment ONLY if completely obstacle-free and crossing-free
    if (edge.type === 'straight') {
      const hitsCard = boxes.some(
        (b) =>
          b.id !== edge.source &&
          b.id !== edge.target &&
          segmentIntersectsBox(srcAnchor, tgtAnchor, b, OBSTACLE_PAD)
      );
      const crossesExisting = routedSegments.some(
        (seg) =>
          seg.source !== edge.source &&
          seg.target !== edge.target &&
          segmentsProperlyCross(srcAnchor, tgtAnchor, seg.a, seg.b)
      );
      if (!hitsCard && !crossesExisting) {
        const directWaypoints = [srcAnchor, tgtAnchor];
        routedSegments.push({
          edgeId: edge.id,
          source: edge.source,
          target: edge.target,
          a: srcAnchor,
          b: tgtAnchor,
        });
        const labelPos = pickLabelPosition(directWaypoints, boxes, usedLabels);
        results.set(edge.id, {
          path: buildSvgPathFromWaypoints(directWaypoints, 'straight'),
          waypoints: directWaypoints,
          labelX: labelPos.x,
          labelY: labelPos.y,
          crossings: 0,
        });
        continue;
      }
    }

    let gridPath = runAStar(
      sxIdx,
      syIdx,
      txIdx,
      tyIdx,
      initDir,
      endDir,
      edge.id,
      edge.source,
      edge.target,
      false
    );

    // Fallback ONLY if cards were manually overlapped with overlap-guard off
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
        edge.target,
        true
      );
    }

    let waypoints: Point[];
    if (gridPath && gridPath.length > 0) {
      // Mark occupied grid segments & vertices so subsequent edges route cleanly without crossing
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
          target: edge.target,
          hasH,
          hasV,
        });
        vertexUsed.set(vKey, list);

        if (prev) {
          if (prev.iy === curr.iy && prev.ix !== curr.ix) {
            const hKey = curr.iy * (nx - 1) + Math.min(prev.ix, curr.ix);
            const hList = hUsed.get(hKey) ?? [];
            hList.push({ edgeId: edge.id, source: edge.source, target: edge.target });
            hUsed.set(hKey, hList);
          } else if (prev.ix === curr.ix && prev.iy !== curr.iy) {
            const vSegKey = Math.min(prev.iy, curr.iy) * nx + curr.ix;
            const vList = vUsed.get(vSegKey) ?? [];
            vList.push({ edgeId: edge.id, source: edge.source, target: edge.target });
            vUsed.set(vSegKey, vList);
          }
        }
      }

      const rawPts: Point[] = [
        srcAnchor,
        { x: xs[sxIdx], y: ys[syIdx] },
        ...gridPath.map((c) => ({ x: xs[c.ix], y: ys[c.iy] })),
        { x: xs[txIdx], y: ys[tyIdx] },
        tgtAnchor,
      ];
      waypoints = simplifyOrthogonal(rawPts);
    } else {
      // Safe outer perimeter fallback
      const safeY = minY - OUTER_PAD_1;
      waypoints = simplifyOrthogonal([
        srcAnchor,
        startStub,
        { x: startStub.x, y: safeY },
        { x: endStub.x, y: safeY },
        endStub,
        tgtAnchor,
      ]);
    }

    let crossings = 0;
    for (let i = 0; i < waypoints.length - 1; i += 1) {
      const a = waypoints[i];
      const b = waypoints[i + 1];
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

    const labelPos = pickLabelPosition(waypoints, boxes, usedLabels);
    const effectiveType = edge.type === 'straight' ? 'smoothstep' : edge.type ?? 'smoothstep';

    results.set(edge.id, {
      path: buildSvgPathFromWaypoints(waypoints, effectiveType),
      waypoints,
      labelX: labelPos.x,
      labelY: labelPos.y,
      crossings,
    });
  }

  return results;
}
