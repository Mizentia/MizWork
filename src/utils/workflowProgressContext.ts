import { createContext } from 'react';
import type { WorkflowProgressSnapshot } from './projectValidation';

export const WorkflowProgressContext = createContext<WorkflowProgressSnapshot>({
  completionByNodeId: new Map(),
  upstreamByNodeId: new Map(),
  colorByNodeId: new Map(),
});
