import { createContext, memo, useContext, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { WorkflowEdge } from '../types/workflow';
import {
  buildPathFromPieces,
  type RoutedEdgeResult,
} from '../utils/smartEdgeRouter';
import { WorkflowProgressContext } from '../utils/workflowProgressContext';

export const EDGE_RECONNECT_RADIUS = 12;

export const SmartEdgeRoutesContext = createContext<Map<string, RoutedEdgeResult>>(new Map());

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
  const route = routeMap.get(id);
  const rawUid = useId().replace(/:/g, '');
  const maskId = `mw-edge-mask-${rawUid}`;
  const arrowMarkerId = `mw-edge-arrow-${rawUid}`;
  const progressPathRef = useRef<SVGPathElement>(null);
  const [frontierPt, setFrontierPt] = useState<{ x: number; y: number } | null>(null);

  let edgePath = '';
  let labelX = (sourceX + targetX) / 2;
  let labelY = (sourceY + targetY) / 2;
  let showMarkerEnd = Boolean(markerEnd);

  if (route && route.waypoints.length >= 2) {
    const startPt = { x: sourceX, y: sourceY };
    const endPt = { x: targetX, y: targetY };

    if (selected) {
      const effectiveType =
        type === 'straight' && route.waypoints.length === 2
          ? 'straight'
          : type === 'straight'
          ? 'smoothstep'
          : type ?? 'smoothstep';
      edgePath = buildPathFromPieces(route.fullPieces, effectiveType, startPt, endPt);
      showMarkerEnd = Boolean(markerEnd);
    } else {
      const effectiveType =
        type === 'straight' && route.trimmedWaypoints.length === 2
          ? 'straight'
          : type === 'straight'
          ? 'smoothstep'
          : type ?? 'smoothstep';
      edgePath =
        route.pieces.length === 0
          ? ''
          : buildPathFromPieces(
              route.pieces,
              effectiveType,
              route.trimmedAtStart ? undefined : startPt,
              route.trimmedAtEnd ? undefined : endPt
            );
      showMarkerEnd = Boolean(markerEnd) && !route.trimmedAtEnd;
    }

    labelX = route.labelX;
    labelY = route.labelY;
  } else {
    [edgePath, labelX, labelY] = getSmoothStepPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
    });
  }

  const srcCompletion = progressCtx.completionByNodeId.get(source);
  const progress = srcCompletion?.percent ?? 0;
  const isComplete = Boolean(srcCompletion?.isComplete);
  const isPartial = progress > 0 && progress < 100;
  const isAnimatedFlow = animated !== false;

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
  const isStartTrimmed = Boolean(route?.trimmedAtStart && !selected);
  const isEndTrimmed = Boolean(route?.trimmedAtEnd && !selected);

  const hasUserLabel = Boolean(label);
  const showAutoBadge = !hasUserLabel && Boolean(edgePath) && progress > 0;
  const resolvedMarkerEnd =
    showMarkerEnd && isComplete && !selected && !customStroke
      ? `url(#${arrowMarkerId})`
      : showMarkerEnd
      ? markerEnd
      : undefined;

  return (
    <>
      {edgePath && (
        <g style={{ opacity: style?.opacity, transition: style?.transition }}>
          {(progress > 0 || (isComplete && !selected && !customStroke)) && (
            <defs>
              {progress > 0 && (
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
                    strokeDasharray={`${progress} 102`}
                    style={{ transition: 'stroke-dasharray 450ms cubic-bezier(0.22, 1, 0.36, 1)' }}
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
            className="mizwork-edge-track"
            interactionWidth={24}
          />

          {progress > 0 && (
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
                strokeDasharray={`${progress} 102`}
                style={{ transition: 'stroke-dasharray 450ms cubic-bezier(0.22, 1, 0.36, 1)' }}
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
                strokeDasharray={`${progress} 102`}
                style={{ transition: 'stroke-dasharray 450ms cubic-bezier(0.22, 1, 0.36, 1)' }}
              />

              {/* Animated energy stream inside the completed segment */}
              {isAnimatedFlow && (
                <g mask={`url(#${maskId})`}>
                  <path
                    d={edgePath}
                    fill="none"
                    stroke="#ffffff"
                    strokeOpacity={isComplete ? 0.78 : 0.72}
                    strokeWidth={isComplete ? 2.2 : 1.9}
                    strokeLinecap="round"
                    className="mizwork-edge-stream"
                  />
                </g>
              )}

              {/* Partial readiness frontier beacon */}
              {isPartial && frontierPt && (
                <g>
                  <circle
                    cx={frontierPt.x}
                    cy={frontierPt.y}
                    r={6.5}
                    fill={activeColor}
                    className={isAnimatedFlow ? 'mizwork-frontier-halo' : undefined}
                    fillOpacity={0.28}
                  />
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

              {/* 100% Complete: smooth traveling pulse + target arrival ring */}
              {isComplete && isAnimatedFlow && (
                <>
                  <circle
                    r={3.3}
                    fill="#ffffff"
                    stroke={activeColor}
                    strokeWidth={1.6}
                  >
                    <animateMotion dur="1.75s" repeatCount="indefinite" path={edgePath} />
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
            onClick={
              edgePath
                ? undefined
                : () => useWorkflowStore.getState().setSelectedEdgeId(id)
            }
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: edgePath ? 'none' : 'all',
              opacity: style?.opacity,
              transition: style?.transition,
            }}
            className={`nodrag nopan inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold shadow-sm transition-colors ${
              edgePath ? '' : 'cursor-pointer '
            }${
              selected
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/90 dark:text-indigo-200'
                : isComplete
                ? 'border-emerald-300/90 bg-emerald-50/95 text-emerald-800 dark:border-emerald-700/80 dark:bg-emerald-950/90 dark:text-emerald-200'
                : 'border-slate-300/90 bg-white/95 text-slate-800 dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-100'
            }`}
          >
            {hasUserLabel && <span>{label}</span>}
            {progress > 0 && (
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] font-bold leading-none ${
                  isComplete
                    ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300'
                    : 'bg-indigo-500/10 text-indigo-600 dark:bg-indigo-400/20 dark:text-indigo-300'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isComplete
                      ? 'bg-emerald-500'
                      : isAnimatedFlow
                      ? 'animate-pulse bg-indigo-500'
                      : 'bg-indigo-500'
                  }`}
                />
                {isComplete ? (hasUserLabel ? '100%' : 'Ready 100%') : `${progress}%`}
              </span>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const SmartWorkflowEdge = memo(SmartWorkflowEdgeComponent);
