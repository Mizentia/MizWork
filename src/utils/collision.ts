import type { WorkflowNode } from '../types/workflow';
import { estimateCardHeight } from './autoLayout';

export const DEFAULT_CARD_WIDTH = 264;
export const CARD_GAP = 24;

export interface CardBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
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

export function findNonOverlappingPosition(
  desiredPos: { x: number; y: number },
  width: number,
  height: number,
  obstacles: WorkflowNode[],
  gap: number = CARD_GAP,
  snapGrid?: number
): { x: number; y: number } {
  const desired = {
    x: snapNearest(desiredPos.x, snapGrid),
    y: snapNearest(desiredPos.y, snapGrid),
  };

  if (obstacles.length === 0) return desired;

  const obstacleBoxes = obstacles.map((n) => getNodeBox(n));

  const isFree = (pos: { x: number; y: number }): boolean => {
    const candidateBox: CardBox = { id: '__candidate__', x: pos.x, y: pos.y, w: width, h: height };
    return obstacleBoxes.every((obs) => !boxesOverlap(candidateBox, obs, gap));
  };

  if (isFree(desired)) return desired;

  const candidates: { x: number; y: number }[] = [];

  // 1. Direct push-outs around each overlapping or nearby obstacle
  for (const obs of obstacleBoxes) {
    const rightX = snapUp(obs.x + obs.w + gap, snapGrid);
    const leftX = snapDown(obs.x - width - gap, snapGrid);
    const belowY = snapUp(obs.y + obs.h + gap, snapGrid);
    const aboveY = snapDown(obs.y - height - gap, snapGrid);

    candidates.push(
      { x: rightX, y: desired.y },
      { x: leftX, y: desired.y },
      { x: desired.x, y: belowY },
      { x: desired.x, y: aboveY },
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
      candidates.push({
        x: snapNearest(desiredPos.x + Math.cos(theta) * radius, snapGrid),
        y: snapNearest(desiredPos.y + Math.sin(theta) * radius, snapGrid),
      });
    }
  }

  const valid = candidates.filter(isFree);
  if (valid.length === 0) {
    // Ultimate fallback below the lowest obstacle
    const maxBottom = Math.max(...obstacleBoxes.map((b) => b.y + b.h));
    return { x: desired.x, y: snapUp(maxBottom + gap, snapGrid) };
  }

  valid.sort((a, b) => {
    const da = (a.x - desiredPos.x) ** 2 + (a.y - desiredPos.y) ** 2;
    const db = (b.x - desiredPos.x) ** 2 + (b.y - desiredPos.y) ** 2;
    return da - db;
  });

  return valid[0];
}

export function resolveMovedNodesOverlap(
  nodes: WorkflowNode[],
  movedIds: Set<string>,
  gap: number = CARD_GAP,
  snapGrid?: number
): { nodes: WorkflowNode[]; adjustedCount: number } {
  if (movedIds.size === 0 || nodes.length < 2) {
    return { nodes, adjustedCount: 0 };
  }

  const stationary = nodes.filter((n) => !movedIds.has(n.id));
  const moved = nodes.filter((n) => movedIds.has(n.id));
  const placed: WorkflowNode[] = [...stationary];
  const resolvedMap = new Map<string, WorkflowNode>();
  let adjustedCount = 0;

  for (const node of moved) {
    const w = getNodeWidth(node);
    const h = getNodeHeight(node);
    const currentBox = getNodeBox(node);
    const hasCollision = placed.some((obs) => boxesOverlap(currentBox, getNodeBox(obs), gap));

    if (!hasCollision) {
      placed.push(node);
      resolvedMap.set(node.id, node);
    } else {
      const safePos = findNonOverlappingPosition(
        node.position,
        w,
        h,
        placed,
        gap,
        snapGrid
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
