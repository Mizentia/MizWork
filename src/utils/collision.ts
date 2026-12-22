import type { WorkflowEdge, WorkflowNode } from '../types/workflow';
import { estimateCardHeight } from './autoLayout';
import { normalizeHandleSide } from './projectValidation';

export const DEFAULT_CARD_WIDTH = 264;
export const CARD_GAP = 24;

export interface CardBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NodeMovementBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export function getNodeWidth(node: WorkflowNode): number {
  const measured = node.measured?.width;
  return typeof measured === 'number' && Number.isFinite(measured) && measured > 0
    ? measured
    : DEFAULT_CARD_WIDTH;
}

export function getNodeHeight(node: WorkflowNode): number {
  const measured = node.measured?.height;
  return typeof measured === 'number' && Number.isFinite(measured) && measured > 0
    ? measured
    : estimateCardHeight(node);
}

export function getNodeBox(
  node: WorkflowNode,
  overridePos?: { x: number; y: number }
): CardBox {
  return {
    id: node.id,
    x: overridePos ? overridePos.x : node.position.x,
    y: overridePos ? overridePos.y : node.position.y,
    w: getNodeWidth(node),
    h: getNodeHeight(node),
  };
}

export function boxesOverlap(a: CardBox, b: CardBox, gap: number = CARD_GAP): boolean {
  return (
    a.x < b.x + b.w + gap &&
    a.x + a.w + gap > b.x &&
    a.y < b.y + b.h + gap &&
    a.y + a.h + gap > b.y
  );
}

export function findOverlappingNodeIds(
  nodes: WorkflowNode[],
  gap: number = CARD_GAP
): Set<string> {
  const boxes = nodes.map((n) => getNodeBox(n));
  const overlapping = new Set<string>();
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (boxesOverlap(boxes[i], boxes[j], gap)) {
        overlapping.add(boxes[i].id);
        overlapping.add(boxes[j].id);
      }
    }
  }
  return overlapping;
}

function snapNearest(value: number, grid?: number): number {
  if (!grid || grid <= 0) return Math.round(value);
  return Math.round(value / grid) * grid;
}

function snapUp(value: number, grid?: number): number {
  if (!grid || grid <= 0) return Math.ceil(value);
  return Math.ceil(value / grid) * grid;
}

function snapDown(value: number, grid?: number): number {
  if (!grid || grid <= 0) return Math.floor(value);
  return Math.floor(value / grid) * grid;
}

function resolveAxisBounds(
  minPeers: { end: number; center: number }[],
  maxPeers: { start: number; center: number }[],
  nodeSize: number,
  gap: number
): { min: number; max: number } {
  const hasMin = minPeers.length > 0;
  const hasMax = maxPeers.length > 0;
  if (!hasMin && !hasMax) {
    return { min: -Infinity, max: Infinity };
  }

  const minRaw = hasMin ? Math.max(...minPeers.map((p) => p.end)) : -Infinity;
  const maxRaw = hasMax ? Math.min(...maxPeers.map((p) => p.start - nodeSize)) : Infinity;

  if (hasMin && !hasMax) {
    return { min: minRaw + gap, max: Infinity };
  }
  if (!hasMin && hasMax) {
    return { min: -Infinity, max: maxRaw - gap };
  }

  if (minRaw + gap <= maxRaw - gap) {
    return { min: minRaw + gap, max: maxRaw - gap };
  }
  if (minRaw <= maxRaw) {
    const equalMargin = Math.floor((maxRaw - minRaw) / 2);
    return { min: minRaw + equalMargin, max: maxRaw - equalMargin };
  }

  const minCenter = Math.max(...minPeers.map((p) => p.center));
  const maxCenter = Math.min(...maxPeers.map((p) => p.center));
  if (minCenter <= maxCenter) {
    const minByCenter = Math.round(minCenter - nodeSize / 2);
    const maxByCenter = Math.round(maxCenter - nodeSize / 2);
    return {
      min: Math.min(minByCenter, maxByCenter),
      max: Math.max(minByCenter, maxByCenter),
    };
  }

  return { min: -Infinity, max: Infinity };
}

function clampAxisCoord(value: number, min: number, max: number, snapGrid?: number): number {
  let clamped = value;
  if (Number.isFinite(min) && clamped < min) clamped = min;
  if (Number.isFinite(max) && clamped > max) clamped = max;

  if (snapGrid && snapGrid > 0 && clamped !== value) {
    const nearest = Math.round(clamped / snapGrid) * snapGrid;
    if ((!Number.isFinite(min) || nearest >= min) && (!Number.isFinite(max) || nearest <= max)) {
      return nearest;
    }
    const up = Math.ceil(clamped / snapGrid) * snapGrid;
    if ((!Number.isFinite(min) || up >= min) && (!Number.isFinite(max) || up <= max)) {
      return up;
    }
    const down = Math.floor(clamped / snapGrid) * snapGrid;
    if ((!Number.isFinite(min) || down >= min) && (!Number.isFinite(max) || down <= max)) {
      return down;
    }
  }

  return Math.round(clamped);
}

/**
 * Computes axis bounds for a node based on its connected neighbors' handle sides
 * so middle nodes stay strictly between connected outer nodes.
 */
export function computeNodeMovementBounds(
  node: WorkflowNode,
  allNodes: WorkflowNode[],
  edges: WorkflowEdge[],
  ignoreNodeIds?: Set<string>,
  gap: number = CARD_GAP
): NodeMovementBounds {
  const nodeMap = new Map<string, WorkflowNode>();
  allNodes.forEach((n) => nodeMap.set(n.id, n));

  const w = getNodeWidth(node);
  const h = getNodeHeight(node);

  const leftPeers: { end: number; center: number }[] = [];
  const rightPeers: { start: number; center: number }[] = [];
  const topPeers: { end: number; center: number }[] = [];
  const bottomPeers: { start: number; center: number }[] = [];

  for (const edge of edges) {
    if (edge.source === edge.target) continue;

    let peerId: string | null = null;
    let mySide: 'left' | 'right' | 'top' | 'bottom' | null = null;

    if (edge.source === node.id) {
      peerId = edge.target;
      mySide = normalizeHandleSide(edge.sourceHandle, 'right');
    } else if (edge.target === node.id) {
      peerId = edge.source;
      mySide = normalizeHandleSide(edge.targetHandle, 'left');
    }

    if (!peerId || !mySide || ignoreNodeIds?.has(peerId)) continue;
    const peerNode = nodeMap.get(peerId);
    if (!peerNode) continue;

    const peerBox = getNodeBox(peerNode);
    if (mySide === 'left') {
      leftPeers.push({ end: peerBox.x + peerBox.w, center: peerBox.x + peerBox.w / 2 });
    } else if (mySide === 'right') {
      rightPeers.push({ start: peerBox.x, center: peerBox.x + peerBox.w / 2 });
    } else if (mySide === 'top') {
      topPeers.push({ end: peerBox.y + peerBox.h, center: peerBox.y + peerBox.h / 2 });
    } else if (mySide === 'bottom') {
      bottomPeers.push({ start: peerBox.y, center: peerBox.y + peerBox.h / 2 });
    }
  }

  const xBounds = resolveAxisBounds(leftPeers, rightPeers, w, gap);
  const yBounds = resolveAxisBounds(topPeers, bottomPeers, h, gap);

  return {
    minX: xBounds.min,
    maxX: xBounds.max,
    minY: yBounds.min,
    maxY: yBounds.max,
  };
}

export function isPositionInsideBounds(
  pos: { x: number; y: number },
  bounds?: NodeMovementBounds
): boolean {
  if (!bounds) return true;
  if (Number.isFinite(bounds.minX) && pos.x < bounds.minX - 0.5) return false;
  if (Number.isFinite(bounds.maxX) && pos.x > bounds.maxX + 0.5) return false;
  if (Number.isFinite(bounds.minY) && pos.y < bounds.minY - 0.5) return false;
  if (Number.isFinite(bounds.maxY) && pos.y > bounds.maxY + 0.5) return false;
  return true;
}

export function clampPositionToBounds(
  pos: { x: number; y: number },
  bounds: NodeMovementBounds,
  snapGrid?: number
): { position: { x: number; y: number }; clamped: boolean } {
  const nextX = clampAxisCoord(pos.x, bounds.minX, bounds.maxX, snapGrid);
  const nextY = clampAxisCoord(pos.y, bounds.minY, bounds.maxY, snapGrid);
  const clamped = Math.abs(nextX - pos.x) > 0.5 || Math.abs(nextY - pos.y) > 0.5;
  return {
    position: clamped ? { x: nextX, y: nextY } : pos,
    clamped,
  };
}

export function findNonOverlappingPosition(
  desiredPos: { x: number; y: number },
  width: number,
  height: number,
  obstacles: WorkflowNode[],
  gap: number = CARD_GAP,
  snapGrid?: number,
  bounds?: NodeMovementBounds
): { x: number; y: number } {
  const clampedRaw = bounds
    ? clampPositionToBounds(desiredPos, bounds, snapGrid).position
    : desiredPos;
  const desired = {
    x: snapNearest(clampedRaw.x, snapGrid),
    y: snapNearest(clampedRaw.y, snapGrid),
  };
  const boundedDesired = bounds
    ? clampPositionToBounds(desired, bounds, snapGrid).position
    : desired;

  if (obstacles.length === 0) return boundedDesired;

  const obstacleBoxes = obstacles.map((n) => getNodeBox(n));

  const isFree = (pos: { x: number; y: number }): boolean => {
    if (!isPositionInsideBounds(pos, bounds)) return false;
    const candidateBox: CardBox = { id: '__candidate__', x: pos.x, y: pos.y, w: width, h: height };
    return obstacleBoxes.every((obs) => !boxesOverlap(candidateBox, obs, gap));
  };

  if (isFree(boundedDesired)) return boundedDesired;

  const candidates: { x: number; y: number }[] = [];

  // 1. Direct push-outs around each overlapping or nearby obstacle
  for (const obs of obstacleBoxes) {
    const rightX = snapUp(obs.x + obs.w + gap, snapGrid);
    const leftX = snapDown(obs.x - width - gap, snapGrid);
    const belowY = snapUp(obs.y + obs.h + gap, snapGrid);
    const aboveY = snapDown(obs.y - height - gap, snapGrid);

    candidates.push(
      { x: rightX, y: boundedDesired.y },
      { x: leftX, y: boundedDesired.y },
      { x: boundedDesired.x, y: belowY },
      { x: boundedDesired.x, y: aboveY },
      { x: rightX, y: snapNearest(obs.y, snapGrid) },
      { x: leftX, y: snapNearest(obs.y, snapGrid) },
      { x: snapNearest(obs.x, snapGrid), y: belowY },
      { x: snapNearest(obs.x, snapGrid), y: aboveY },
      { x: rightX, y: belowY },
      { x: rightX, y: aboveY },
      { x: leftX, y: belowY },
      { x: leftX, y: aboveY }
    );
  }

  // 2. Radial spiral samples so dense clusters always find the nearest open slot
  const step = snapGrid && snapGrid > 0 ? snapGrid * 2 : 32;
  for (let ring = 1; ring <= 20; ring += 1) {
    const radius = ring * step;
    const angles = 16;
    for (let a = 0; a < angles; a += 1) {
      const theta = (a / angles) * Math.PI * 2;
      const rawPt = {
        x: snapNearest(boundedDesired.x + Math.cos(theta) * radius, snapGrid),
        y: snapNearest(boundedDesired.y + Math.sin(theta) * radius, snapGrid),
      };
      candidates.push(
        bounds ? clampPositionToBounds(rawPt, bounds, snapGrid).position : rawPt
      );
    }
  }

  const valid = candidates.filter(isFree);
  if (valid.length === 0) {
    // Ultimate fallback below the lowest obstacle, still respecting bounds
    const maxBottom = Math.max(...obstacleBoxes.map((b) => b.y + b.h));
    const fallback = { x: boundedDesired.x, y: snapUp(maxBottom + gap, snapGrid) };
    return bounds ? clampPositionToBounds(fallback, bounds, snapGrid).position : fallback;
  }

  valid.sort((a, b) => {
    const da = (a.x - boundedDesired.x) ** 2 + (a.y - boundedDesired.y) ** 2;
    const db = (b.x - boundedDesired.x) ** 2 + (b.y - boundedDesired.y) ** 2;
    return da - db;
  });

  return valid[0];
}

export function resolveMovedNodesOverlap(
  nodes: WorkflowNode[],
  movedIds: Set<string>,
  gap: number = CARD_GAP,
  snapGrid?: number,
  edges?: WorkflowEdge[]
): { nodes: WorkflowNode[]; adjustedCount: number } {
  if (movedIds.size === 0 || nodes.length < 2) {
    return { nodes, adjustedCount: 0 };
  }

  const stationary = nodes.filter((n) => !movedIds.has(n.id));
  const moved = nodes.filter((n) => movedIds.has(n.id));
  const placed: WorkflowNode[] = [...stationary];
  const resolvedMap = new Map<string, WorkflowNode>();
  let adjustedCount = 0;

  for (let idx = 0; idx < moved.length; idx += 1) {
    const node = moved[idx];
    const remainingMoved = new Set(moved.slice(idx + 1).map((m) => m.id));
    const bounds = edges
      ? computeNodeMovementBounds(node, placed, edges, remainingMoved, gap)
      : undefined;

    const w = getNodeWidth(node);
    const h = getNodeHeight(node);
    const currentBox = getNodeBox(node);
    const hasCollision = placed.some((obs) => boxesOverlap(currentBox, getNodeBox(obs), gap));
    const outOfBounds = bounds ? !isPositionInsideBounds(node.position, bounds) : false;

    if (!hasCollision && !outOfBounds) {
      placed.push(node);
      resolvedMap.set(node.id, node);
    } else {
      const safePos = findNonOverlappingPosition(
        node.position,
        w,
        h,
        placed,
        gap,
        snapGrid,
        bounds
      );
      const nextNode = { ...node, position: safePos };
      placed.push(nextNode);
      resolvedMap.set(node.id, nextNode);
      adjustedCount += 1;
    }
  }

  if (adjustedCount === 0) return { nodes, adjustedCount: 0 };

  return {
    nodes: nodes.map((n) => resolvedMap.get(n.id) ?? n),
    adjustedCount,
  };
}

export function resolveAllOverlaps(
  nodes: WorkflowNode[],
  gap: number = CARD_GAP,
  snapGrid?: number
): { nodes: WorkflowNode[]; adjustedCount: number } {
  if (nodes.length < 2) return { nodes, adjustedCount: 0 };

  const placed: WorkflowNode[] = [];
  let adjustedCount = 0;

  for (const node of nodes) {
    const box = getNodeBox(node);
    const hasCollision = placed.some((obs) => boxesOverlap(box, getNodeBox(obs), gap));
    if (!hasCollision) {
      placed.push(node);
    } else {
      const safePos = findNonOverlappingPosition(
        node.position,
        box.w,
        box.h,
        placed,
        gap,
        snapGrid
      );
      placed.push({ ...node, position: safePos });
      adjustedCount += 1;
    }
  }

  return { nodes: placed, adjustedCount };
}

export interface ResizeOverlapResult {
  nodes: WorkflowNode[];
  outcome: 'none' | 'self_shifted' | 'pushed_neighbors';
  movedNodeIds: string[];
}

/**
 * Resolves overlap caused by a card growing taller during editing.
 * 1. If the card can shift itself into free space (preferring upward when blocked below,
 *    or downward when blocked above) without moving any other card, ONLY the resized card moves.
 * 2. If boxed in on both sides, smoothly cascade-pushes blocking neighbor cards outward
 *    so no cards ever overlap.
 */
export function resolveNodeResizeOverlap(
  nodes: WorkflowNode[],
  resizedId: string,
  gap: number = CARD_GAP,
  snapGrid?: number
): ResizeOverlapResult {
  const targetIdx = nodes.findIndex((n) => n.id === resizedId);
  if (targetIdx === -1 || nodes.length < 2) {
    return { nodes, outcome: 'none', movedNodeIds: [] };
  }

  const target = nodes[targetIdx];
  const targetBox = getNodeBox(target);
  const obstacles = nodes.filter((n) => n.id !== resizedId);
  const obstacleBoxes = obstacles.map((n) => getNodeBox(n));

  const colliding = obstacleBoxes.filter((obs) => boxesOverlap(targetBox, obs, gap));
  if (colliding.length === 0) {
    return { nodes, outcome: 'none', movedNodeIds: [] };
  }

  const isPosFree = (x: number, y: number): boolean => {
    const candidate: CardBox = { id: resizedId, x, y, w: targetBox.w, h: targetBox.h };
    return obstacleBoxes.every((obs) => !boxesOverlap(candidate, obs, gap));
  };

  // 1. Prefer shifting ONLY the resized card upward so its bottom clears the blocking card(s) below
  const minBlockingY = Math.min(...colliding.map((o) => o.y));
  const shiftUpY = snapDown(minBlockingY - targetBox.h - gap, snapGrid);
  if (shiftUpY < targetBox.y && isPosFree(targetBox.x, shiftUpY)) {
    const nextNodes = nodes.map((n) =>
      n.id === resizedId ? { ...n, position: { x: targetBox.x, y: shiftUpY } } : n
    );
    return { nodes: nextNodes, outcome: 'self_shifted', movedNodeIds: [resizedId] };
  }

  // 2. Check if shifting ONLY the resized card downward clears a top overlap without hitting anything below
  const maxBlockingBottom = Math.max(...colliding.map((o) => o.y + o.h));
  const shiftDownY = snapUp(maxBlockingBottom + gap, snapGrid);
  if (shiftDownY > targetBox.y && isPosFree(targetBox.x, shiftDownY)) {
    const nextNodes = nodes.map((n) =>
      n.id === resizedId ? { ...n, position: { x: targetBox.x, y: shiftDownY } } : n
    );
    return { nodes: nextNodes, outcome: 'self_shifted', movedNodeIds: [resizedId] };
  }

  // 3. Boxed in on both sides: cascade-push blocking neighbors outward to make room
  const working = nodes.map((n) => ({ ...n, position: { ...n.position } }));
  const movedSet = new Set<string>();
  const anchorSet = new Set<string>([resizedId]);

  for (let pass = 0; pass < 14; pass += 1) {
    let anyMovedInPass = false;
    const nextAnchors = new Set<string>();

    for (const anchorId of anchorSet) {
      const anchor = working.find((n) => n.id === anchorId);
      if (!anchor) continue;
      const aBox = getNodeBox(anchor);
      const aCenterY = aBox.y + aBox.h / 2;

      for (let i = 0; i < working.length; i += 1) {
        const other = working[i];
        if (other.id === anchorId || other.id === resizedId) continue;
        const oBox = getNodeBox(other);
        if (!boxesOverlap(aBox, oBox, gap)) continue;

        const oCenterY = oBox.y + oBox.h / 2;
        const nextY =
          oCenterY >= aCenterY
            ? snapUp(aBox.y + aBox.h + gap, snapGrid)
            : snapDown(aBox.y - oBox.h - gap, snapGrid);

        if (Math.abs(nextY - other.position.y) > 0.5) {
          working[i] = { ...other, position: { ...other.position, y: nextY } };
          movedSet.add(other.id);
          nextAnchors.add(other.id);
          anyMovedInPass = true;
        }
      }
    }

    if (!anyMovedInPass || nextAnchors.size === 0) break;
    nextAnchors.forEach((id) => anchorSet.add(id));
  }

  if (movedSet.size === 0) {
    return { nodes, outcome: 'none', movedNodeIds: [] };
  }

  return {
    nodes: working,
    outcome: 'pushed_neighbors',
    movedNodeIds: Array.from(movedSet),
  };
}
