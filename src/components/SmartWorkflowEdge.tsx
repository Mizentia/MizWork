import { createContext, memo, useContext } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react';
import type { WorkflowEdge } from '../types/workflow';
import {
  buildPathFromPieces,
  type RoutedEdgeResult,
} from '../utils/smartEdgeRouter';

export const SmartEdgeRoutesContext = createContext<Map<string, RoutedEdgeResult>>(new Map());

function SmartWorkflowEdgeComponent({
  id,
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
  type,
}: EdgeProps<WorkflowEdge>) {
  const routeMap = useContext(SmartEdgeRoutesContext);
  const route = routeMap.get(id);

  let edgePath = '';
  let labelX = (sourceX + targetX) / 2;
  let labelY = (sourceY + targetY) / 2;
  let showMarkerEnd = Boolean(markerEnd);
  let showJunctions = false;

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
      showJunctions = false;
    } else {
      const effectiveType =
        type === 'straight' && route.trimmedWaypoints.length === 2
          ? 'straight'
          : type === 'straight'
          ? 'smoothstep'
          : type ?? 'smoothstep';
      edgePath = buildPathFromPieces(
        route.pieces,
        effectiveType,
        route.trimmedAtStart ? undefined : startPt,
        route.trimmedAtEnd ? undefined : endPt
      );
      showMarkerEnd = Boolean(markerEnd) && !route.trimmedAtEnd;
      showJunctions = route.junctionPoints.length > 0;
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

  const customStroke = typeof style?.stroke === 'string' && style.stroke ? style.stroke : undefined;

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={showMarkerEnd ? markerEnd : undefined}
        style={style}
        interactionWidth={24}
      />
      {showJunctions &&
        route?.junctionPoints.map((jp, idx) => (
          <circle
            key={`${id}-j-${idx}`}
            cx={jp.x}
            cy={jp.y}
            r={3.2}
            className="react-flow__edge-junction pointer-events-none"
            style={customStroke ? { fill: customStroke } : undefined}
          />
        ))}
      {label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'all',
            }}
            className={`nodrag nopan rounded-md border px-2 py-0.5 text-[11px] font-semibold shadow-xs transition-colors ${
              selected
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/90 dark:text-indigo-200'
                : 'border-slate-200/90 bg-white/95 text-slate-700 dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200'
            }`}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const SmartWorkflowEdge = memo(SmartWorkflowEdgeComponent);
