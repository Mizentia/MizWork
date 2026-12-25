import type { Project, TaskPriority, WorkflowEdge, WorkflowNode } from '../types/workflow';
import { getCardTemplate, getStatusLabelForCard } from '../config/cardTemplates';
import { getNodeHeight, getNodeWidth } from './collision';
import { getInitials, isOverdue } from './projectValidation';
import { computeSmartEdgeRoutes } from './smartEdgeRouter';

const PADDING = 64;
const SVG_FONT_FAMILY = "'Noto Sans Bengali', Inter, Arial, sans-serif";

let measureCanvasCtx: CanvasRenderingContext2D | null | undefined;

function measureSvgTextWidth(text: string, fontSize: number, fontWeight: number = 600): number {
  if (!text) return 0;
  if (typeof document !== 'undefined') {
    try {
      if (measureCanvasCtx === undefined) {
        const canvas = document.createElement('canvas');
        measureCanvasCtx = canvas.getContext('2d');
      }
      if (measureCanvasCtx) {
        measureCanvasCtx.font = `${fontWeight} ${fontSize}px ${SVG_FONT_FAMILY}`;
        const measured = measureCanvasCtx.measureText(text).width;
        if (Number.isFinite(measured) && measured > 0) {
          return Math.ceil(measured);
        }
      }
    } catch {
      // Fallback below
    }
  }
  const hasBengali = /[\u0980-\u09FF]/.test(text);
  return Math.ceil(text.length * fontSize * (hasBengali ? 0.72 : 0.62));
}

const PRIORITY_COLORS: Record<TaskPriority, string> = {
  low: '#94a3b8',
  medium: '#0ea5e9',
  high: '#f59e0b',
  urgent: '#ef4444',
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (lines.length >= maxLines) {
        const last = lines[maxLines - 1];
        lines[maxLines - 1] = last.length > maxChars - 3 ? `${last.slice(0, maxChars - 3)}...` : `${last}...`;
        return lines;
      }
      current = word.length > maxChars ? `${word.slice(0, maxChars - 3)}...` : word;
    }
  }
  if (current) {
    if (lines.length >= maxLines) {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] = last.length > maxChars - 3 ? `${last.slice(0, maxChars - 3)}...` : `${last}...`;
    } else {
      lines.push(current);
    }
  }
  return lines;
}

function getHandleCoords(
  node: WorkflowNode,
  handleId: string | null | undefined,
  defaultSide: 'left' | 'right' | 'top' | 'bottom'
): { x: number; y: number; side: 'left' | 'right' | 'top' | 'bottom' } {
  const w = getNodeWidth(node);
  const h = getNodeHeight(node);
  const side =
    handleId === 'left' || handleId === 'right' || handleId === 'top' || handleId === 'bottom'
      ? handleId
      : defaultSide;

  switch (side) {
    case 'left':
      return { x: node.position.x, y: node.position.y + h / 2, side };
    case 'right':
      return { x: node.position.x + w, y: node.position.y + h / 2, side };
    case 'top':
      return { x: node.position.x + w / 2, y: node.position.y, side };
    case 'bottom':
      return { x: node.position.x + w / 2, y: node.position.y + h, side };
  }
}

function buildEdgePath(
  edge: WorkflowEdge,
  src: { x: number; y: number; side: 'left' | 'right' | 'top' | 'bottom' },
  tgt: { x: number; y: number; side: 'left' | 'right' | 'top' | 'bottom' }
): { d: string; labelX: number; labelY: number } {
  const midX = (src.x + tgt.x) / 2;
  const midY = (src.y + tgt.y) / 2;

  if (edge.type === 'straight') {
    return { d: `M ${src.x} ${src.y} L ${tgt.x} ${tgt.y}`, labelX: midX, labelY: midY };
  }

  if (edge.type === 'default') {
    const dx = Math.max(40, Math.abs(tgt.x - src.x) * 0.5);
    const dy = Math.max(40, Math.abs(tgt.y - src.y) * 0.5);
    const c1x =
      src.side === 'right' ? src.x + dx : src.side === 'left' ? src.x - dx : src.x;
    const c1y =
      src.side === 'bottom' ? src.y + dy : src.side === 'top' ? src.y - dy : src.y;
    const c2x =
      tgt.side === 'left' ? tgt.x - dx : tgt.side === 'right' ? tgt.x + dx : tgt.x;
    const c2y =
      tgt.side === 'top' ? tgt.y - dy : tgt.side === 'bottom' ? tgt.y + dy : tgt.y;
    return {
      d: `M ${src.x} ${src.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tgt.x} ${tgt.y}`,
      labelX: midX,
      labelY: midY,
    };
  }

  // Smoothstep / step path
  const isHorizontal = src.side === 'left' || src.side === 'right';
  if (isHorizontal) {
    return {
      d: `M ${src.x} ${src.y} L ${midX} ${src.y} L ${midX} ${tgt.y} L ${tgt.x} ${tgt.y}`,
      labelX: midX,
      labelY: midY,
    };
  }
  return {
    d: `M ${src.x} ${src.y} L ${src.x} ${midY} L ${tgt.x} ${midY} L ${tgt.x} ${tgt.y}`,
    labelX: midX,
    labelY: midY,
  };
}

export function generateProjectSvg(project: Project, darkMode: boolean): string {
  const bg = darkMode ? '#020617' : '#f8fafc';
  const cardBg = darkMode ? '#0f172a' : '#ffffff';
  const cardBorder = darkMode ? '#1e293b' : '#e2e8f0';
  const titleColor = darkMode ? '#f8fafc' : '#0f172a';
  const mutedColor = darkMode ? '#94a3b8' : '#64748b';
  const chipBg = darkMode ? '#1e293b' : '#f1f5f9';
  const defaultEdgeColor = darkMode ? '#94a3b8' : '#64748b';

  if (project.nodes.length === 0) {
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240" viewBox="0 0 640 240">`,
      `<rect width="640" height="240" fill="${bg}" />`,
      `<text x="320" y="115" text-anchor="middle" font-family="${SVG_FONT_FAMILY}" font-size="18" font-weight="700" fill="${titleColor}">${escapeXml(project.name)}</text>`,
      `<text x="320" y="142" text-anchor="middle" font-family="${SVG_FONT_FAMILY}" font-size="13" fill="${mutedColor}">Empty workflow diagram</text>`,
      `</svg>`,
    ].join('\n');
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const routeMap = computeSmartEdgeRoutes(project.nodes, project.edges);

  const nodeMap = new Map<string, WorkflowNode>();
  project.nodes.forEach((node) => {
    nodeMap.set(node.id, node);
    const w = getNodeWidth(node);
    const h = getNodeHeight(node);
    minX = Math.min(minX, node.position.x);
    minY = Math.min(minY, node.position.y);
    maxX = Math.max(maxX, node.position.x + w);
    maxY = Math.max(maxY, node.position.y + h);
  });

  const edgeById = new Map(project.edges.map((e) => [e.id, e]));
  routeMap.forEach((route, edgeId) => {
    route.waypoints.forEach((pt) => {
      minX = Math.min(minX, pt.x);
      minY = Math.min(minY, pt.y);
      maxX = Math.max(maxX, pt.x);
      maxY = Math.max(maxY, pt.y);
    });
    route.pieces.forEach((piece) => {
      if (piece.kind === 'cubic') {
        for (const pt of [piece.curve.p0, piece.curve.c1, piece.curve.c2, piece.curve.p1]) {
          minX = Math.min(minX, pt.x);
          minY = Math.min(minY, pt.y);
          maxX = Math.max(maxX, pt.x);
          maxY = Math.max(maxY, pt.y);
        }
      }
    });
    const edge = edgeById.get(edgeId);
    const labelText = typeof edge?.label === 'string' ? edge.label.trim() : '';
    if (labelText) {
      const halfPill = Math.max(48, measureSvgTextWidth(labelText, 11, 600) + 20) / 2;
      minX = Math.min(minX, route.labelX - halfPill);
      minY = Math.min(minY, route.labelY - 16);
      maxX = Math.max(maxX, route.labelX + halfPill);
      maxY = Math.max(maxY, route.labelY + 16);
    }
  });

  const vbX = Math.floor(minX - PADDING);
  const vbY = Math.floor(minY - PADDING);
  const width = Math.max(400, Math.ceil(maxX - minX + PADDING * 2));
  const height = Math.max(260, Math.ceil(maxY - minY + PADDING * 2));

  // Collect edge colors to create matching arrow markers
  const markerMap = new Map<string, string>();
  const getMarkerId = (color: string) => {
    if (!markerMap.has(color)) {
      markerMap.set(color, `arrow-${markerMap.size}`);
    }
    return markerMap.get(color)!;
  };

  const edgeSvgs: string[] = [];
  project.edges.forEach((edge) => {
    const srcNode = nodeMap.get(edge.source);
    const tgtNode = nodeMap.get(edge.target);
    if (!srcNode || !tgtNode) return;

    const smart = routeMap.get(edge.id);
    let d: string;
    let labelX: number;
    let labelY: number;
    let showMarkerEnd = true;
    if (smart) {
      d = smart.path;
      labelX = smart.labelX;
      labelY = smart.labelY;
      showMarkerEnd = !smart.trimmedAtEnd;
    } else {
      const src = getHandleCoords(srcNode, edge.sourceHandle, 'right');
      const tgt = getHandleCoords(tgtNode, edge.targetHandle, 'left');
      ({ d, labelX, labelY } = buildEdgePath(edge, src, tgt));
    }
    const stroke =
      typeof edge.style?.stroke === 'string' && edge.style.stroke ? edge.style.stroke : defaultEdgeColor;
    const strokeWidth = typeof edge.style?.strokeWidth === 'number' ? edge.style.strokeWidth : 2;
    const dash =
      typeof edge.style?.strokeDasharray === 'string' && edge.style.strokeDasharray
        ? ` stroke-dasharray="${escapeXml(edge.style.strokeDasharray)}"`
        : edge.animated
        ? ' stroke-dasharray="6 4"'
        : '';
    const markerId = getMarkerId(stroke);
    const markerAttr = showMarkerEnd ? ` marker-end="url(#${markerId})"` : '';

    if (d) {
      edgeSvgs.push(
        `<path d="${d}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}"${dash}${markerAttr} stroke-linecap="round" stroke-linejoin="round" />`
      );
    }

    if (typeof edge.label === 'string' && edge.label.trim()) {
      const text = edge.label.trim();
      const pillW = Math.max(48, measureSvgTextWidth(text, 11, 600) + 20);
      edgeSvgs.push(
        `<rect x="${labelX - pillW / 2}" y="${labelY - 11}" width="${pillW}" height="22" rx="6" fill="${cardBg}" stroke="${cardBorder}" stroke-width="1" />`,
        `<text x="${labelX}" y="${labelY + 4}" text-anchor="middle" font-family="${SVG_FONT_FAMILY}" font-size="11" font-weight="600" fill="${titleColor}">${escapeXml(text)}</text>`
      );
    }
  });

  const defsParts: string[] = [];
  markerMap.forEach((id, color) => {
    defsParts.push(
      `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">`,
      `  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="${escapeXml(color)}" />`,
      `</marker>`
    );
  });

  const nodeSvgs: string[] = [];
  project.nodes.forEach((node, idx) => {
    const x = node.position.x;
    const y = node.position.y;
    const w = getNodeWidth(node);
    const h = getNodeHeight(node);
    const tpl = getCardTemplate(node.data.cardType);
    const accent = node.data.color || tpl.defaultColor;
    const clipId = `card-clip-${idx}`;
    const isNote = node.data.cardType === 'note';
    const isResearch = node.data.cardType === 'research';
    const isDecision = node.data.cardType === 'decision';
    const isMilestone = node.data.cardType === 'milestone';

    const noteSurfaceFill = isNote
      ? darkMode
        ? '#0c1a2e'
        : '#f0f9ff'
      : cardBg;
    const strokeAttr = isDecision
      ? `stroke="${darkMode ? '#d97706' : '#f59e0b'}" stroke-width="1.75" stroke-dasharray="6 4"`
      : `stroke="${cardBorder}" stroke-width="1.5"`;

    defsParts.push(`<clipPath id="${clipId}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" /></clipPath>`);

    const headerLabel =
      isMilestone && node.data.phaseLabel
        ? node.data.phaseLabel.toUpperCase()
        : tpl.shortLabel.toUpperCase();

    const parts: string[] = [
      `<g>`,
      `  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="${noteSurfaceFill}" ${strokeAttr} />`,
      isResearch || isNote
        ? `  <rect x="${x}" y="${y}" width="5" height="${h}" fill="${escapeXml(accent)}" clip-path="url(#${clipId})" />`
        : `  <rect x="${x}" y="${y}" width="${w}" height="${isMilestone ? 8 : 6}" fill="${escapeXml(accent)}" clip-path="url(#${clipId})" />`,
      `  <text x="${x + 14}" y="${y + 28}" font-family="${SVG_FONT_FAMILY}" font-size="10" font-weight="700" fill="${mutedColor}">${escapeXml(headerLabel)}</text>`,
    ];

    // Status badge
    const statusText = getStatusLabelForCard(node.data.cardType, node.data.status);
    const badgeW = Math.min(
      w - 96,
      Math.max(44, measureSvgTextWidth(statusText, 10, 600) + (tpl.usesPriority ? 26 : 18))
    );
    const badgeX = x + w - 14 - badgeW;
    const prioDot = PRIORITY_COLORS[node.data.priority] ?? '#0ea5e9';
    parts.push(`  <rect x="${badgeX}" y="${y + 15}" width="${badgeW}" height="18" rx="9" fill="${chipBg}" />`);
    if (tpl.usesPriority) {
      parts.push(
        `  <circle cx="${badgeX + 10}" cy="${y + 24}" r="3" fill="${prioDot}" />`,
        `  <text x="${badgeX + 17}" y="${y + 27.5}" font-family="${SVG_FONT_FAMILY}" font-size="10" font-weight="600" fill="${titleColor}">${escapeXml(statusText)}</text>`
      );
    } else {
      parts.push(
        `  <text x="${badgeX + 8}" y="${y + 27.5}" font-family="${SVG_FONT_FAMILY}" font-size="10" font-weight="600" fill="${titleColor}">${escapeXml(statusText)}</text>`
      );
    }

    let cursorY = y + 50;
    const titleLines = wrapText(node.data.title || 'Untitled Card', 30, 2);
    titleLines.forEach((line) => {
      parts.push(
        `  <text x="${x + 14}" y="${cursorY}" font-family="${SVG_FONT_FAMILY}" font-size="13.5" font-weight="700" fill="${titleColor}">${escapeXml(line)}</text>`
      );
      cursorY += 18;
    });

    const descLines = wrapText(node.data.description || '', 38, isNote ? 3 : 2);
    if (descLines.length > 0) {
      cursorY += 2;
      descLines.forEach((line) => {
        parts.push(
          `  <text x="${x + 14}" y="${cursorY}" font-family="${SVG_FONT_FAMILY}" font-size="11" fill="${mutedColor}">${escapeXml(line)}</text>`
        );
        cursorY += 15;
      });
    }

    // Category-specific summary line
    let metaLine = '';
    if (isMilestone && node.data.milestoneMetric) {
      metaLine = `Goal: ${node.data.milestoneMetric}`;
    } else if (isDecision && node.data.decisionOutcome) {
      metaLine = `Outcome: ${node.data.decisionOutcome}`;
    } else if (isDecision && (node.data.decisionOptions?.length ?? 0) > 0) {
      metaLine = `Options: ${node.data.decisionOptions!.slice(0, 3).join(' · ')}`;
    } else if (isResearch && (node.data.keyFindings?.length ?? 0) > 0) {
      metaLine = `${node.data.keyFindings!.length} key finding(s)`;
    } else if (node.data.cardType === 'organize' && (node.data.organizedItems?.length ?? 0) > 0) {
      metaLine = `${node.data.organizedItems!.length} organized item(s)`;
    } else if (node.data.cardType === 'task' && node.data.estimate) {
      metaLine = `Est: ${node.data.estimate}`;
    } else if (tpl.usesLinks && (node.data.links?.length ?? 0) > 0) {
      const cnt = node.data.links!.length;
      metaLine = `${cnt} reference link${cnt > 1 ? 's' : ''}`;
    }
    if (metaLine) {
      const wrappedMeta = wrapText(metaLine, 38, 1);
      if (wrappedMeta[0]) {
        cursorY += 4;
        parts.push(
          `  <text x="${x + 14}" y="${cursorY}" font-family="${SVG_FONT_FAMILY}" font-size="10.5" font-weight="600" fill="${escapeXml(accent)}">${escapeXml(wrappedMeta[0])}</text>`
        );
        cursorY += 14;
      }
    }

    const totalSubs = tpl.usesSubtasks ? node.data.subtasks?.length ?? 0 : 0;
    if (totalSubs > 0) {
      const doneSubs = node.data.subtasks.filter((s) => s.done).length;
      const pct = doneSubs / totalSubs;
      const barW = w - 28;
      cursorY += 8;
      parts.push(
        `  <text x="${x + 14}" y="${cursorY}" font-family="${SVG_FONT_FAMILY}" font-size="10.5" font-weight="600" fill="${mutedColor}">${escapeXml(tpl.subtasksLabel)}</text>`,
        `  <text x="${x + w - 14}" y="${cursorY}" text-anchor="end" font-family="${SVG_FONT_FAMILY}" font-size="10.5" font-weight="600" fill="${mutedColor}">${doneSubs}/${totalSubs}</text>`,
        `  <rect x="${x + 14}" y="${cursorY + 6}" width="${barW}" height="6" rx="3" fill="${chipBg}" />`
      );
      if (doneSubs > 0) {
        parts.push(
          `  <rect x="${x + 14}" y="${cursorY + 6}" width="${Math.max(4, Math.round(barW * pct))}" height="6" rx="3" fill="${pct === 1 ? '#10b981' : escapeXml(accent)}" />`
        );
      }
      cursorY += 22;
    }

    if (node.data.tags && node.data.tags.length > 0) {
      cursorY += 10;
      let tagX = x + 14;
      const shownTags = node.data.tags.slice(0, 3);
      shownTags.forEach((tag) => {
        const rawLabel = `#${tag}`;
        const label = rawLabel.length > 13 ? `${rawLabel.slice(0, 10)}...` : rawLabel;
        const tw = Math.min(108, Math.max(28, measureSvgTextWidth(label, 10, 500) + 14));
        if (tagX + tw <= x + w - 14) {
          parts.push(
            `  <rect x="${tagX}" y="${cursorY}" width="${tw}" height="18" rx="5" fill="${chipBg}" />`,
            `  <text x="${tagX + 6}" y="${cursorY + 12.5}" font-family="${SVG_FONT_FAMILY}" font-size="10" font-weight="500" fill="${mutedColor}">${escapeXml(label)}</text>`
          );
          tagX += tw + 5;
        }
      });
      if (node.data.tags.length > 3 && tagX + 26 <= x + w - 14) {
        const extra = `+${node.data.tags.length - 3}`;
        parts.push(
          `  <rect x="${tagX}" y="${cursorY}" width="26" height="18" rx="5" fill="${chipBg}" />`,
          `  <text x="${tagX + 6}" y="${cursorY + 12.5}" font-family="${SVG_FONT_FAMILY}" font-size="10" font-weight="600" fill="${mutedColor}">${extra}</text>`
        );
      }
    }

    const showDueDate = tpl.usesDueDate && Boolean(node.data.dueDate);
    if (node.data.assignee || showDueDate) {
      const footerY = y + h - 18;
      parts.push(
        `  <line x1="${x + 14}" y1="${footerY - 16}" x2="${x + w - 14}" y2="${footerY - 16}" stroke="${cardBorder}" stroke-width="1" />`
      );
      if (node.data.assignee) {
        const initials = getInitials(node.data.assignee);
        const maxAssigneeChars = showDueDate ? 18 : 26;
        const rawAssignee = node.data.assignee.trim();
        const displayAssignee =
          rawAssignee.length > maxAssigneeChars
            ? `${rawAssignee.slice(0, maxAssigneeChars - 3)}...`
            : rawAssignee;
        parts.push(
          `  <circle cx="${x + 23}" cy="${footerY - 3}" r="9" fill="${escapeXml(accent)}" />`,
          `  <text x="${x + 23}" y="${footerY + 0.5}" text-anchor="middle" font-family="${SVG_FONT_FAMILY}" font-size="8.5" font-weight="700" fill="#ffffff">${escapeXml(initials)}</text>`,
          `  <text x="${x + 37}" y="${footerY + 0.5}" font-family="${SVG_FONT_FAMILY}" font-size="10.5" font-weight="600" fill="${mutedColor}">${escapeXml(displayAssignee)}</text>`
        );
      }
      if (showDueDate) {
        const overdue = isOverdue(node.data.dueDate, node.data.status);
        parts.push(
          `  <text x="${x + w - 14}" y="${footerY + 0.5}" text-anchor="end" font-family="${SVG_FONT_FAMILY}" font-size="10.5" font-weight="600" fill="${overdue ? '#f43f5e' : mutedColor}">${escapeXml(node.data.dueDate)}</text>`
        );
      }
    }

    parts.push(`</g>`);
    nodeSvgs.push(parts.join('\n'));
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${vbX} ${vbY} ${width} ${height}">`,
    `<defs>\n${defsParts.join('\n')}\n</defs>`,
    `<rect x="${vbX}" y="${vbY}" width="${width}" height="${height}" fill="${bg}" />`,
    ...edgeSvgs,
    ...nodeSvgs,
    `</svg>`,
  ].join('\n');
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function slugifyFilename(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'workflow';
}

export function downloadProjectSvg(project: Project, darkMode: boolean): void {
  const svg = generateProjectSvg(project, darkMode);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, `${slugifyFilename(project.name)}-diagram.svg`);
}

export function downloadProjectPng(project: Project, darkMode: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const svg = generateProjectSvg(project, darkMode);
    const widthMatch = svg.match(/width="(\d+)"/);
    const heightMatch = svg.match(/height="(\d+)"/);
    const baseW = widthMatch ? Number(widthMatch[1]) : 1200;
    const baseH = heightMatch ? Number(heightMatch[1]) : 800;

    // 2x Retina scale, capped cleanly to avoid exceeding browser canvas limits
    const scale = Math.min(2, 4096 / Math.max(baseW, baseH, 1));
    const canvasW = Math.max(1, Math.round(baseW * scale));
    const canvasH = Math.max(1, Math.round(baseH * scale));

    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvasW;
        canvas.height = canvasH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Canvas 2D context unavailable'));
          return;
        }
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, baseW, baseH);
        URL.revokeObjectURL(url);
        canvas.toBlob((pngBlob) => {
          if (!pngBlob) {
            reject(new Error('Could not encode PNG'));
            return;
          }
          triggerDownload(pngBlob, `${slugifyFilename(project.name)}-diagram.png`);
          resolve();
        }, 'image/png');
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to rasterize SVG diagram'));
    };

    img.src = url;
  });
}
