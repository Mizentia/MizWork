import { createContext, memo, useContext } from 'react';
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

  const srcKnob = shiftAnchor(sourceX, sourceY, sourcePosition, EDGE_RECONNECT_RADIUS);
  const tgtKnob = shiftAnchor(targetX, targetY, targetPosition, EDGE_RECONNECT_RADIUS);
  const isStartTrimmed = Boolean(route?.trimmedAtStart && !selected);
  const isEndTrimmed = Boolean(route?.trimmedAtEnd && !selected);

  return (
    <>
      {edgePath && (
        <BaseEdge
          id={id}
          path={edgePath}
          markerEnd={showMarkerEnd ? markerEnd : undefined}
          style={style}
          interactionWidth={24}
        />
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
      {label && (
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
            className={`nodrag nopan rounded-md border px-2 py-0.5 text-[11px] font-semibold shadow-sm transition-colors ${
              edgePath ? '' : 'cursor-pointer '
            }${
              selected
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/90 dark:text-indigo-200'
                : 'border-slate-300/90 bg-white/95 text-slate-800 dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-100'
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
