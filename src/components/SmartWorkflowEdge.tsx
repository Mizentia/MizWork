import { createContext, memo, useContext } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react';
import type { WorkflowEdge } from '../types/workflow';
import {
  buildSvgPathFromWaypoints,
  type Point,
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

  if (route && route.waypoints.length >= 2) {
    const pts: Point[] = route.waypoints.map((p) => ({ ...p }));

    if (pts.length === 2) {
      pts[0] = { x: sourceX, y: sourceY };
      pts[1] = { x: targetX, y: targetY };
    } else {
      const firstHoriz = Math.abs(pts[0].y - pts[1].y) < 1;
      const firstVert = Math.abs(pts[0].x - pts[1].x) < 1;
      pts[0] = { x: sourceX, y: sourceY };
      if (firstHoriz) {
        pts[1] = { x: pts[1].x, y: sourceY };
      } else if (firstVert) {
        pts[1] = { x: sourceX, y: pts[1].y };
      }

      const lastIdx = pts.length - 1;
      const lastHoriz = Math.abs(pts[lastIdx].y - pts[lastIdx - 1].y) < 1;
      const lastVert = Math.abs(pts[lastIdx].x - pts[lastIdx - 1].x) < 1;
      pts[lastIdx] = { x: targetX, y: targetY };
      if (lastHoriz) {
        pts[lastIdx - 1] = { x: pts[lastIdx - 1].x, y: targetY };
      } else if (lastVert) {
        pts[lastIdx - 1] = { x: targetX, y: pts[lastIdx - 1].y };
      }
    }

    const effectiveType =
      type === 'straight' && pts.length === 2
        ? 'straight'
        : type === 'straight'
        ? 'smoothstep'
        : type ?? 'smoothstep';

    edgePath = buildSvgPathFromWaypoints(pts, effectiveType);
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

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={style}
        interactionWidth={24}
      />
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
