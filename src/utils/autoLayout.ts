import type { LayoutDirection, WorkflowEdge, WorkflowNode } from '../types/workflow';

const CARD_WIDTH = 264;
const COL_GAP = 96;
const ROW_GAP = 48;
const START_X = 60;
const START_Y = 60;

export function estimateCardHeight(node: WorkflowNode, expanded = false): number {
  const { data } = node;
  let height = 98;
  const type = data.cardType ?? 'task';

  if (data.description?.trim()) {
    if (expanded) {
      const lines = Math.max(2, Math.ceil(data.description.trim().length / 32));
      height += Math.min(480, lines * 18 + 10);
    } else {
      height += type === 'note' ? 66 : 38;
    }
  }

  if (type === 'task') {
    if (data.estimate?.trim()) height += 22;
    if (data.subtasks && data.subtasks.length > 0) {
      const count = expanded ? data.subtasks.length : Math.min(3, data.subtasks.length);
      height += 44 + count * 26;
    }
  } else if (type === 'research') {
    if (data.researchQuestion?.trim()) height += 44;
    if (data.keyFindings && data.keyFindings.length > 0) {
      const count = expanded ? data.keyFindings.length : Math.min(3, data.keyFindings.length);
      height += 18 + count * (expanded ? 28 : 18);
    }
    if (data.subtasks && data.subtasks.length > 0) {
      const count = expanded ? data.subtasks.length : Math.min(3, data.subtasks.length);
      height += 44 + count * 26;
    }
    if (data.links && data.links.length > 0) {
      height += expanded ? 20 + data.links.length * 24 : 24;
    }
  } else if (type === 'organize') {
    if (data.hubCategory?.trim()) height += 22;
    if (data.organizedItems && data.organizedItems.length > 0) {
      const count = expanded ? data.organizedItems.length : Math.min(3, data.organizedItems.length);
      height += 18 + count * (expanded ? 38 : 26);
    }
    if (data.subtasks && data.subtasks.length > 0) {
      const count = expanded ? data.subtasks.length : Math.min(3, data.subtasks.length);
      height += 44 + count * 26;
    }
    if (data.links && data.links.length > 0) {
      height += expanded ? 20 + data.links.length * 24 : 24;
    }
  } else if (type === 'milestone') {
    if (data.milestoneMetric?.trim()) height += 38;
    if (data.subtasks && data.subtasks.length > 0) {
      const count = expanded ? data.subtasks.length : Math.min(3, data.subtasks.length);
      height += 44 + count * 26;
    }
    if (data.links && data.links.length > 0) {
      height += expanded ? 20 + data.links.length * 24 : 22;
    }
  } else if (type === 'decision') {
    if (data.decisionOptions && data.decisionOptions.length > 0) {
      const optRows = expanded ? Math.ceil(data.decisionOptions.length / 2) : 1;
      height += 22 + optRows * 26;
    }
    if (data.subtasks && data.subtasks.length > 0) {
      const count = expanded ? data.subtasks.length : Math.min(3, data.subtasks.length);
      height += 44 + count * 26;
    }
  } else if (type === 'note') {
    if (data.subtasks && data.subtasks.length > 0) {
      const count = expanded ? data.subtasks.length : Math.min(3, data.subtasks.length);
      height += 44 + count * 26;
    }
    if (data.links && data.links.length > 0) {
      height += expanded ? 20 + data.links.length * 24 : 26;
    }
  }

  if (data.tags && data.tags.length > 0) {
    height += expanded ? Math.ceil(data.tags.length / 3) * 24 + 8 : 28;
  }
  if (type !== 'note' && (data.assignee || data.dueDate)) {
    height += 40;
  } else if (type === 'note' && data.assignee) {
    height += 34;
  }

  return height;
}

function getNodeHeight(node: WorkflowNode, expanded = false): number {
  const measured = node.measured?.height;
  return typeof measured === 'number' && Number.isFinite(measured) && measured > 0
    ? measured
    : estimateCardHeight(node, expanded);
}

/**
 * Clean topological layered layout (LR or TB) with cycle handling,
 * barycenter crossing minimization, dynamic card height spacing,
 * and direction-matched edge handles.
 */
export function computeAutoLayout(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  direction: LayoutDirection = 'LR',
  expanded = false
): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } {
  if (nodes.length === 0) return { nodes, edges };

  const originalIndex = new Map<string, number>();
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  const parents = new Map<string, string[]>();
  const seenPairs = new Set<string>();

  nodes.forEach((node, idx) => {
    originalIndex.set(node.id, idx);
    inDegree.set(node.id, 0);
    adjacency.set(node.id, []);
    parents.set(node.id, []);
  });

  edges.forEach((edge) => {
    if (edge.source === edge.target) return;
    if (!adjacency.has(edge.source) || !inDegree.has(edge.target)) return;
    const key = `${edge.source}=>${edge.target}`;
    if (seenPairs.has(key)) return;
    seenPairs.add(key);

    adjacency.get(edge.source)!.push(edge.target);
    parents.get(edge.target)!.push(edge.source);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  });

  const layer = new Map<string, number>();
  const queue: string[] = [];

  nodes.forEach((node) => {
    if ((inDegree.get(node.id) ?? 0) === 0) {
      queue.push(node.id);
      layer.set(node.id, 0);
    }
  });

  const visited = new Set<string>();
  let head = 0;

  // Continue across disconnected and cyclic components so cycles don't collapse onto layer 0
  while (visited.size < nodes.length) {
    if (head >= queue.length) {
      let bestNode: WorkflowNode | null = null;
      let bestDeg = Infinity;
      for (const candidate of nodes) {
        if (visited.has(candidate.id)) continue;
        const deg = inDegree.get(candidate.id) ?? 0;
        if (deg < bestDeg) {
          bestDeg = deg;
          bestNode = candidate;
        }
      }
      if (!bestNode) break;
      if (!layer.has(bestNode.id)) {
        const visitedParentLayers = (parents.get(bestNode.id) ?? [])
          .filter((p) => visited.has(p))
          .map((p) => (layer.get(p) ?? 0) + 1);
        layer.set(
          bestNode.id,
          visitedParentLayers.length > 0 ? Math.max(...visitedParentLayers) : 0
        );
      }
      queue.push(bestNode.id);
    }

    const current = queue[head++];
    if (visited.has(current)) continue;
    visited.add(current);
    const currentLayer = layer.get(current) ?? 0;

    for (const neighbor of adjacency.get(current) ?? []) {
      if (visited.has(neighbor)) continue;
      const nextLayer = Math.max(layer.get(neighbor) ?? 0, currentLayer + 1);
      layer.set(neighbor, nextLayer);
      const deg = (inDegree.get(neighbor) ?? 1) - 1;
      inDegree.set(neighbor, deg);
      if (deg <= 0) {
        queue.push(neighbor);
      }
    }
  }

  // Group nodes by layer
  const layers = new Map<number, WorkflowNode[]>();
  nodes.forEach((node) => {
    const l = layer.get(node.id) ?? 0;
    if (!layers.has(l)) layers.set(l, []);
    layers.get(l)!.push(node);
  });

  const sortedLayers = Array.from(layers.keys()).sort((a, b) => a - b);

  // Order within each layer using parent barycenter to reduce edge crossings
  const orderInLayer = new Map<string, number>();
  sortedLayers.forEach((layerIdx) => {
    const group = layers.get(layerIdx)!;
    group.sort((a, b) => {
      const aParents = (parents.get(a.id) ?? []).filter((p) => orderInLayer.has(p));
      const bParents = (parents.get(b.id) ?? []).filter((p) => orderInLayer.has(p));

      const aScore =
        aParents.length > 0
          ? aParents.reduce((sum, p) => sum + (orderInLayer.get(p) ?? 0), 0) / aParents.length
          : (originalIndex.get(a.id) ?? 0) * 0.001;
      const bScore =
        bParents.length > 0
          ? bParents.reduce((sum, p) => sum + (orderInLayer.get(p) ?? 0), 0) / bParents.length
          : (originalIndex.get(b.id) ?? 0) * 0.001;

      if (Math.abs(aScore - bScore) > 1e-6) return aScore - bScore;
      return (originalIndex.get(a.id) ?? 0) - (originalIndex.get(b.id) ?? 0);
    });

    group.forEach((node, idx) => {
      orderInLayer.set(node.id, idx);
    });
  });

  const positioned = new Map<string, { x: number; y: number }>();

  if (direction === 'LR') {
    const layerHeights = sortedLayers.map((layerIdx) => {
      const group = layers.get(layerIdx)!;
      const sumH = group.reduce((acc, n) => acc + getNodeHeight(n, expanded), 0);
      return sumH + Math.max(0, group.length - 1) * ROW_GAP;
    });
    const maxColHeight = Math.max(...layerHeights, 0);

    sortedLayers.forEach((layerIdx, idx) => {
      const group = layers.get(layerIdx)!;
      const colHeight = layerHeights[idx];
      let currentY = START_Y + (maxColHeight - colHeight) / 2;
      const x = START_X + idx * (CARD_WIDTH + COL_GAP);

      group.forEach((node) => {
        positioned.set(node.id, { x: Math.round(x), y: Math.round(currentY) });
        currentY += getNodeHeight(node, expanded) + ROW_GAP;
      });
    });
  } else {
    const layerWidths = sortedLayers.map((layerIdx) => {
      const group = layers.get(layerIdx)!;
      return group.length * CARD_WIDTH + Math.max(0, group.length - 1) * COL_GAP;
    });
    const maxRowWidth = Math.max(...layerWidths, 0);

    let currentY = START_Y;
    sortedLayers.forEach((layerIdx, idx) => {
      const group = layers.get(layerIdx)!;
      const rowWidth = layerWidths[idx];
      let currentX = START_X + (maxRowWidth - rowWidth) / 2;
      const rowMaxH = Math.max(...group.map((n) => getNodeHeight(n, expanded)), 120);

      group.forEach((node) => {
        positioned.set(node.id, { x: Math.round(currentX), y: Math.round(currentY) });
        currentX += CARD_WIDTH + COL_GAP;
      });

      currentY += rowMaxH + ROW_GAP;
    });
  }

  const nextNodes = nodes.map((node) => ({
    ...node,
    position: positioned.get(node.id) ?? node.position,
  }));

  const sourceHandle = direction === 'LR' ? 'right' : 'bottom';
  const targetHandle = direction === 'LR' ? 'left' : 'top';

  const nextEdges = edges.map((edge) => ({
    ...edge,
    sourceHandle,
    targetHandle,
  }));

  return { nodes: nextNodes, edges: nextEdges };
}
