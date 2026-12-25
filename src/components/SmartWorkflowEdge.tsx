import { createContext, memo, useContext, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  type EdgeProps,
} from '@xyflow/react';
import { Check } from 'lucide-react';
import { useT } from '../i18n/translations';
import { useAnimationStore } from '../store/useAnimationStore';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { WorkflowEdge } from '../types/workflow';
import { getEffectivePermissions } from '../utils/shareLink';
import {
  buildPathFromPieces,
  type RoutedEdgeResult,
} from '../utils/smartEdgeRouter';
import { WorkflowProgressContext } from '../utils/workflowProgressContext';

export const EDGE_RECONNECT_RADIUS = 12;

export const SmartEdgeRoutesContext = createContext<Map<string, RoutedEdgeResult>>(new Map());

export type EdgeBadgeShape = 'wide' | 'square' | 'percent' | 'ready_dot' | 'dot';
export type EdgeBadgeTier = EdgeBadgeShape | 'callout';

export function resolveBadgeContentShape(
  availW: number,
  availH: number,
  hasUserLabel: boolean,
  hasProgress: boolean,
  labelLength = 0
): EdgeBadgeShape {
  const baseWideW = hasUserLabel && hasProgress ? 116 : hasProgress ? 94 : 72;
  const wideMinW =
    hasUserLabel && labelLength > 0
      ? Math.min(184, Math.max(baseWideW, Math.round(labelLength * 6.5 + (hasProgress ? 62 : 24))))
      : baseWideW;
  if (availW >= wideMinW && availH >= 24) {
    return 'wide';
  }
  if (availW >= 44 && availH >= 42) {
    return 'square';
  }
  if (hasProgress && availW >= 36 && availH >= 20) {
    return 'percent';
  }
  if (availW >= 26 && availH >= 20) {
    return 'ready_dot';
  }
  return 'dot';
}

export function resolveEdgeBadgeLayout(
  availW: number,
  availH: number,
  hasUserLabel: boolean,
  hasProgress: boolean,
  onEdgeClear = true,
  hasCalloutPos = false,
  labelLength = 0
): EdgeBadgeTier {
  if (!onEdgeClear && hasCalloutPos) {
    return 'callout';
  }
  const shape = resolveBadgeContentShape(availW, availH, hasUserLabel, hasProgress, labelLength);
  if (availW >= 16 && availH >= 16) {
    return shape;
  }
  if (hasCalloutPos) {
    return 'callout';
  }
  return 'dot';
}

function shiftAnchor(
  x: number,
  y: number,
  position: Position,
  offset: number
): { x: number; y: number } {
  if (position === Position.Left) return { x: x - offset, y };
  if (position === Position.Right) return { x: x + offset, y };
  if (position === Position.Top) return { x, y: y - offset };
  if (position === Position.Bottom) return { x, y: y + offset };
  return { x, y };
}

export function shouldHideEdgeArrowhead(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
  sourcePosition: Position,
  targetPosition: Position
): boolean {
  const endpointDist = Math.hypot(targetX - sourceX, targetY - sourceY);
  const isHorizontalFacing =
    (sourcePosition === Position.Left || sourcePosition === Position.Right) &&
    (targetPosition === Position.Left || targetPosition === Position.Right);
  const isVerticalFacing =
    (sourcePosition === Position.Top || sourcePosition === Position.Bottom) &&
    (targetPosition === Position.Top || targetPosition === Position.Bottom);
  return (
    endpointDist < 36 ||
    (isHorizontalFacing && Math.abs(targetX - sourceX) < 34) ||
    (isVerticalFacing && Math.abs(targetY - sourceY) < 34)
  );
}

function SmartWorkflowEdgeComponent({
  id,
  source,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  label,
  style,
  markerEnd,
  selected,
  animated,
  type,
}: EdgeProps<WorkflowEdge>) {
  const routeMap = useContext(SmartEdgeRoutesContext);
  const progressCtx = useContext(WorkflowProgressContext);
  const animationsActive = useAnimationStore((s) => s.animationsActive);
  const sharedSession = useWorkflowStore((s) => s.sharedSession);
  const viewOnlyMode = useWorkflowStore((s) => s.viewOnlyMode);
  const { t, n } = useT();
  const route = routeMap.get(id);
  const rawUid = useId().replace(/:/g, '');
  const maskId = `mw-edge-mask-${rawUid}`;
  const arrowMarkerId = `mw-edge-arrow-${rawUid}`;
  const progressPathRef = useRef<SVGPathElement>(null);
  const [frontierPt, setFrontierPt] = useState<{ x: number; y: number } | null>(null);
  const perms = getEffectivePermissions(sharedSession, viewOnlyMode);
  const canInspectEdge = perms.allowInspectDetails || perms.allowEditCards;
  const hideTightArrow = shouldHideEdgeArrowhead(
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition
  );

  let edgePath = '';
  let labelX = (sourceX + targetX) / 2;
  let labelY = (sourceY + targetY) / 2;
  let showMarkerEnd = Boolean(markerEnd) && !hideTightArrow;

  if (route && route.waypoints.length >= 2) {
    const startPt = { x: sourceX, y: sourceY };
    const endPt = { x: targetX, y: targetY };

    const activePieces = route.pieces.length > 0 ? route.pieces : route.fullPieces;
    const useTrimStart = route.pieces.length > 0 && route.trimmedAtStart;
    const useTrimEnd = route.pieces.length > 0 && route.trimmedAtEnd;
    const activeWaypoints = route.pieces.length > 0 ? route.trimmedWaypoints : route.waypoints;

    const effectiveType =
      type === 'straight' && activeWaypoints.length === 2
        ? 'straight'
        : type === 'straight'
        ? 'smoothstep'
        : type ?? 'smoothstep';
    edgePath =
      activePieces.length === 0
        ? ''
        : buildPathFromPieces(
            activePieces,
            effectiveType,
            useTrimStart ? undefined : startPt,
            useTrimEnd ? undefined : endPt
          );
    showMarkerEnd = Boolean(markerEnd) && !useTrimEnd && !hideTightArrow;

    labelX = route.labelX;
    labelY = route.labelY;
  } else if (type === 'step') {
    [edgePath, labelX, labelY] = getSmoothStepPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      borderRadius: 0,
      offset: 28,
    });
  } else if (type === 'straight') {
    [edgePath, labelX, labelY] = getStraightPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
    });
  } else {
    [edgePath, labelX, labelY] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      curvature: 0.38,
    });
  }

  const srcCompletion = progressCtx.completionByNodeId.get(source);
  const progress = srcCompletion?.percent ?? 0;
  const isComplete = Boolean(srcCompletion?.isComplete);
  const isPartial = progress > 0 && progress < 100;
  const isAnimatedFlow = animated !== false;
  const shouldAnimateEdge = isAnimatedFlow && animationsActive;
  const progressDashStyle = {
    strokeDasharray: `${progress} 102`,
    ...(animationsActive
      ? { transition: 'stroke-dasharray 320ms cubic-bezier(0.22, 1, 0.36, 1)' }
      : {}),
  };

  useLayoutEffect(() => {
    if (!edgePath || !isPartial) {
      setFrontierPt((prev) => (prev === null ? prev : null));
      return;
    }
    const el = progressPathRef.current;
    if (!el) {
      setFrontierPt((prev) => (prev === null ? prev : null));
      return;
    }
    try {
      const total = el.getTotalLength();
      if (Number.isFinite(total) && total > 0) {
        const pt = el.getPointAtLength((total * progress) / 100);
        const nextX = Math.round(pt.x * 10) / 10;
        const nextY = Math.round(pt.y * 10) / 10;
        setFrontierPt((prev) =>
          prev && prev.x === nextX && prev.y === nextY ? prev : { x: nextX, y: nextY }
        );
        return;
      }
    } catch {
      // Ignore unmounted or invalid SVG path measurements
    }
    setFrontierPt((prev) => (prev === null ? prev : null));
  }, [edgePath, progress, isPartial]);

  const customStroke =
    typeof style?.stroke === 'string' && style.stroke.trim() ? style.stroke.trim() : null;
  const sourceAccent = progressCtx.colorByNodeId.get(source) ?? '#6366f1';
  const activeColor = selected
    ? '#4f46e5'
    : isComplete
    ? customStroke ?? '#10b981'
    : customStroke ?? sourceAccent;

  const trackStyle =
    progress > 0 && !selected
      ? {
          ...style,
          strokeOpacity:
            typeof style?.opacity === 'number' ? style.opacity * 0.34 : 0.34,
        }
      : style;

  const srcKnob = shiftAnchor(sourceX, sourceY, sourcePosition, EDGE_RECONNECT_RADIUS);
  const tgtKnob = shiftAnchor(targetX, targetY, targetPosition, EDGE_RECONNECT_RADIUS);
  const arrivalAnchor = shiftAnchor(targetX, targetY, targetPosition, 4);
  const isStartTrimmed = Boolean(route && route.pieces.length > 0 && route.trimmedAtStart);
  const isEndTrimmed = Boolean(route && route.pieces.length > 0 && route.trimmedAtEnd);

  const labelText = typeof label === 'string' ? label.trim() : '';
  const hasUserLabel = Boolean(labelText);
  const hasProgress = progress > 0;
  const showAutoBadge = !hasUserLabel && Boolean(edgePath) && hasProgress;
  const resolvedMarkerEnd =
    showMarkerEnd && isComplete && !selected && !customStroke
      ? `url(#${arrowMarkerId})`
      : showMarkerEnd
      ? markerEnd
      : undefined;

  const rawDx = Math.abs(targetX - sourceX);
  const rawDy = Math.abs(targetY - sourceY);
  const availSpace = route?.labelSpace ?? (
    sourcePosition === Position.Left || sourcePosition === Position.Right
      ? { w: Math.max(0, Math.round(rawDx - 12)), h: Math.max(56, Math.round(rawDy + 44)) }
      : { w: Math.max(120, Math.round(rawDx + 80)), h: Math.max(0, Math.round(rawDy - 12)) }
  );

  const onEdgeClear = route ? route.labelOnEdgeClear : true;
  const calloutPos = route?.calloutPos ?? null;
  const calloutSpace = route?.calloutSpace ?? null;
  const badgeTier = resolveEdgeBadgeLayout(
    availSpace.w,
    availSpace.h,
    hasUserLabel,
    hasProgress,
    onEdgeClear,
    Boolean(calloutPos),
    labelText.length
  );
  const isCallout = badgeTier === 'callout' && Boolean(calloutPos);
  const effectiveSpace = isCallout ? (calloutSpace ?? { w: 120, h: 52 }) : availSpace;
  const renderShape: EdgeBadgeShape = isCallout
    ? resolveBadgeContentShape(
        effectiveSpace.w,
        effectiveSpace.h,
        hasUserLabel,
        hasProgress,
        labelText.length
      )
    : badgeTier === 'callout'
    ? 'dot'
    : badgeTier;
  const renderX = isCallout && calloutPos ? calloutPos.x : labelX;
  const renderY = isCallout && calloutPos ? calloutPos.y : labelY;

  let calloutLeader: {
    linePath: string;
    arrowPoints: string;
  } | null = null;
  if (isCallout && calloutPos && (hasUserLabel || showAutoBadge) && edgePath) {
    const dx = labelX - calloutPos.x;
    const dy = labelY - calloutPos.y;
    const dist = Math.hypot(dx, dy);
    if (dist >= 8) {
      const ux = dx / dist;
      const uy = dy / dist;
      const px = -uy;
      const py = ux;
      const tipX = labelX - ux * 3.5;
      const tipY = labelY - uy * 3.5;
      const baseX = tipX - ux * 6.5;
      const baseY = tipY - uy * 6.5;
      const leftX = baseX + px * 3.2;
      const leftY = baseY + py * 3.2;
      const rightX = baseX - px * 3.2;
      const rightY = baseY - py * 3.2;
      const lineEndX = baseX + ux * 1.5;
      const lineEndY = baseY + uy * 1.5;
      calloutLeader = {
        linePath: `M ${calloutPos.x.toFixed(1)} ${calloutPos.y.toFixed(1)} L ${lineEndX.toFixed(1)} ${lineEndY.toFixed(1)}`,
        arrowPoints: `${tipX.toFixed(1)},${tipY.toFixed(1)} ${leftX.toFixed(1)},${leftY.toFixed(1)} ${rightX.toFixed(1)},${rightY.toFixed(1)}`,
      };
    }
  }

  const fullTooltip = [
    hasUserLabel ? labelText : null,
    hasProgress ? (isComplete ? 'Ready 100%' : `${progress}% Complete`) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      {edgePath && (
        <g style={{ opacity: style?.opacity, transition: animationsActive ? style?.transition : undefined }}>
          {((hasProgress && shouldAnimateEdge) || (isComplete && !selected && !customStroke)) && (
            <defs>
              {hasProgress && shouldAnimateEdge && (
                <mask
                  id={maskId}
                  maskUnits="userSpaceOnUse"
                  x="-100000"
                  y="-100000"
                  width="200000"
                  height="200000"
                >
                  <path
                    d={edgePath}
                    pathLength={100}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth={14}
                    strokeLinecap="round"
                    className="mizwork-edge-static"
                    style={progressDashStyle}
                  />
                </mask>
              )}
              {isComplete && !selected && !customStroke && (
                <marker
                  id={arrowMarkerId}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={activeColor} />
                </marker>
              )}
            </defs>
          )}

          <BaseEdge
            id={id}
            path={edgePath}
            markerEnd={resolvedMarkerEnd}
            style={trackStyle}
            className={
              hasProgress
                ? 'mizwork-edge-track mizwork-edge-track--solid'
                : 'mizwork-edge-track mizwork-edge-track--idle-dash'
            }
            interactionWidth={24}
          />

          {/* 0% Pending flow: gentle mini guiding bubble on active rail only while idle */}
          {!hasProgress && shouldAnimateEdge && !selected && (
            <g pointerEvents="none">
              <circle
                r={2.2}
                fill={activeColor}
                fillOpacity={0.72}
              >
                <animateMotion dur="2.6s" repeatCount="indefinite" path={edgePath} />
              </circle>
            </g>
          )}

          {hasProgress && (
            <g pointerEvents="none">
              {/* Soft glow halo along completed section */}
              <path
                d={edgePath}
                pathLength={100}
                fill="none"
                stroke={activeColor}
                strokeWidth={selected ? 7.5 : 6}
                strokeOpacity={isComplete ? 0.22 : 0.18}
                strokeLinecap="round"
                className="mizwork-edge-static"
                style={progressDashStyle}
              />

              {/* Crisp progress fill */}
              <path
                ref={progressPathRef}
                d={edgePath}
                pathLength={100}
                fill="none"
                stroke={activeColor}
                strokeWidth={selected ? 3.2 : 2.6}
                strokeLinecap="round"
                className="mizwork-edge-static"
                style={progressDashStyle}
              />

              {/* Animated sleek droplets inside the completed segment (idle-only) */}
              {shouldAnimateEdge && (
                <g mask={`url(#${maskId})`}>
                  <path
                    d={edgePath}
                    fill="none"
                    stroke="#ffffff"
                    strokeOpacity={isComplete ? 0.85 : 0.78}
                    strokeWidth={isComplete ? 2.1 : 1.8}
                    strokeLinecap="round"
                    className="mizwork-edge-stream"
                  />
                </g>
              )}

              {/* Partial readiness frontier beacon */}
              {isPartial && frontierPt && (
                <g>
                  {shouldAnimateEdge && (
                    <circle
                      cx={frontierPt.x}
                      cy={frontierPt.y}
                      r={6.5}
                      fill={activeColor}
                      className="mizwork-frontier-halo"
                      fillOpacity={0.28}
                    />
                  )}
                  <circle
                    cx={frontierPt.x}
                    cy={frontierPt.y}
                    r={3.4}
                    fill={activeColor}
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                </g>
              )}

              {/* 100% Complete: smooth staggered glowing bubbles & target arrival ring while idle */}
              {isComplete && shouldAnimateEdge && (
                <>
                  <circle
                    r={3.3}
                    fill="#ffffff"
                    stroke={activeColor}
                    strokeWidth={1.6}
                  >
                    <animateMotion dur="2.0s" repeatCount="indefinite" path={edgePath} />
                  </circle>
                  <circle
                    r={2.1}
                    fill="#ffffff"
                    stroke={activeColor}
                    strokeWidth={1.3}
                    opacity={0.85}
                  >
                    <animateMotion dur="2.0s" begin="1.0s" repeatCount="indefinite" path={edgePath} />
                  </circle>
                  {!isEndTrimmed && (
                    <circle
                      cx={arrivalAnchor.x}
                      cy={arrivalAnchor.y}
                      r={5.5}
                      fill="none"
                      stroke={activeColor}
                      strokeWidth={1.8}
                      className="mizwork-arrival-ring"
                    />
                  )}
                </>
              )}
            </g>
          )}

          {/* External callout leader pointer pointing cleanly to constrained edge/junction */}
          {calloutLeader && (
            <g pointerEvents="none">
              <path
                d={calloutLeader.linePath}
                fill="none"
                stroke={activeColor}
                strokeWidth={1.35}
                strokeOpacity={0.78}
                className="mizwork-edge-callout-leader"
                style={{ strokeDasharray: '3 2.5' }}
              />
              <polygon
                points={calloutLeader.arrowPoints}
                fill={activeColor}
                fillOpacity={0.92}
              />
              <circle
                cx={labelX}
                cy={labelY}
                r={2.8}
                fill={activeColor}
                stroke="#ffffff"
                strokeWidth={1.2}
              />
            </g>
          )}
        </g>
      )}
      <circle
        cx={srcKnob.x}
        cy={srcKnob.y}
        r={5}
        pointerEvents="none"
        className={`flowgrid-edge-endpoint ${isStartTrimmed ? 'flowgrid-edge-endpoint--trimmed' : ''}`}
      />
      <circle
        cx={tgtKnob.x}
        cy={tgtKnob.y}
        r={5}
        pointerEvents="none"
        className={`flowgrid-edge-endpoint ${isEndTrimmed ? 'flowgrid-edge-endpoint--trimmed' : ''}`}
      />
      {(hasUserLabel || showAutoBadge) && (
        <EdgeLabelRenderer>
          <div
            title={fullTooltip}
            onMouseEnter={
              canInspectEdge
                ? () => {
                    if (typeof window !== 'undefined' && window.matchMedia?.('(hover: none)').matches) {
                      return;
                    }
                    useWorkflowStore.getState().hoverSelectEdge(id);
                  }
                : undefined
            }
            onMouseLeave={
              canInspectEdge
                ? () => {
                    if (typeof window !== 'undefined' && window.matchMedia?.('(hover: none)').matches) {
                      return;
                    }
                    useWorkflowStore.getState().scheduleHoverDeselect();
                  }
                : undefined
            }
            onClick={
              canInspectEdge
                ? (e) => {
                    e.stopPropagation();
                    useWorkflowStore.getState().setSelectedEdgeId(id, true);
                  }
                : undefined
            }
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${renderX}px, ${renderY}px)`,
              pointerEvents: canInspectEdge ? 'all' : 'none',
              zIndex: selected ? 20 : isCallout ? 12 : 6,
              maxWidth:
                renderShape === 'dot'
                  ? 16
                  : renderShape === 'ready_dot'
                  ? Math.max(26, Math.min(42, effectiveSpace.w))
                  : renderShape === 'percent'
                  ? Math.max(34, Math.min(48, effectiveSpace.w))
                  : renderShape === 'square'
                  ? Math.max(42, Math.min(72, effectiveSpace.w))
                  : Math.min(184, Math.max(72, effectiveSpace.w)),
              opacity: style?.opacity,
            }}
            className={`nodrag nopan inline-flex items-center justify-center border font-semibold ${
              isCallout ? 'shadow-md ring-1 ring-slate-900/5 dark:ring-white/10 ' : 'shadow-sm '
            }${canInspectEdge ? 'cursor-pointer ' : ''}${
              renderShape === 'dot'
                ? 'h-3.5 w-3.5 rounded-full p-0'
                : renderShape === 'ready_dot'
                ? 'flex-col gap-0.5 rounded-md px-1 py-0.5 text-[7.5px] leading-none'
                : renderShape === 'percent'
                ? 'rounded-md px-1.5 py-0.5 text-[9px] leading-none'
                : renderShape === 'square'
                ? 'min-w-[42px] flex-col gap-0.5 rounded-lg px-1.5 py-1 text-center text-[9.5px] leading-tight'
                : 'gap-1.5 rounded-md px-2 py-0.5 text-[11px]'
            } ${
              selected
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/90 dark:text-indigo-200'
                : isComplete
                ? 'border-emerald-300/90 bg-emerald-50/95 text-emerald-800 dark:border-emerald-700/80 dark:bg-emerald-950/90 dark:text-emerald-200'
                : 'border-slate-300/90 bg-white/95 text-slate-800 dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-100'
            }`}
          >
            {renderShape === 'dot' ? (
              isComplete ? (
                <Check className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-300" />
              ) : (
                <span
                  className={`h-2 w-2 rounded-full ${
                    hasProgress ? 'bg-indigo-500' : 'bg-slate-400'
                  }`}
                />
              )
            ) : renderShape === 'ready_dot' ? (
              hasProgress ? (
                <>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isComplete ? 'bg-emerald-500' : 'bg-indigo-500'
                    }`}
                  />
                  <span className="max-w-full truncate font-bold">
                    {hasUserLabel ? labelText : isComplete ? t('ready') : t('step')}
                  </span>
                </>
              ) : (
                <span className="max-w-full truncate">{labelText}</span>
              )
            ) : renderShape === 'percent' ? (
              <span
                className={`font-extrabold tabular-nums ${
                  isComplete
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-indigo-600 dark:text-indigo-300'
                }`}
              >
                {n(progress)}%
              </span>
            ) : renderShape === 'square' ? (
              <>
                {hasProgress && (
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      isComplete
                        ? 'bg-emerald-500'
                        : shouldAnimateEdge
                        ? 'animate-pulse bg-indigo-500'
                        : 'bg-indigo-500'
                    }`}
                  />
                )}
                {hasUserLabel && (
                  <span className="line-clamp-2 max-w-full break-words text-[9.5px] font-bold leading-tight">
                    {labelText}
                  </span>
                )}
                {hasProgress && !hasUserLabel && (
                  <span className="text-[9.5px] font-bold leading-none">
                    {isComplete ? t('ready') : t('step')}
                  </span>
                )}
                {hasProgress && (
                  <span
                    className={`rounded px-1 py-0.5 text-[9px] font-extrabold leading-none tabular-nums ${
                      isComplete
                        ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300'
                        : 'bg-indigo-500/10 text-indigo-600 dark:bg-indigo-400/20 dark:text-indigo-300'
                    }`}
                  >
                    {n(progress)}%
                  </span>
                )}
              </>
            ) : (
              <>
                {hasUserLabel && <span className="truncate">{labelText}</span>}
                {hasProgress && (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] font-bold leading-none ${
                      isComplete
                        ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300'
                        : 'bg-indigo-500/10 text-indigo-600 dark:bg-indigo-400/20 dark:text-indigo-300'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        isComplete
                          ? 'bg-emerald-500'
                          : shouldAnimateEdge
                          ? 'animate-pulse bg-indigo-500'
                          : 'bg-indigo-500'
                      }`}
                    />
                    {isComplete
                      ? hasUserLabel
                        ? `${n(100)}%`
                        : `${t('ready')} ${n(100)}%`
                      : `${n(progress)}%`}
                  </span>
                )}
              </>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const SmartWorkflowEdge = memo(SmartWorkflowEdgeComponent);
