import {
  CheckSquare,
  Compass,
  Flag,
  FolderKanban,
  GitBranch,
  StickyNote,
  type LucideIcon,
} from 'lucide-react';
import type {
  CardType,
  NoteTone,
  TaskPriority,
  TaskStatus,
  WorkflowCardData,
} from '../types/workflow';

export const COLOR_SWATCHES = [
  '#6366f1',
  '#8b5cf6',
  '#0d9488',
  '#10b981',
  '#f59e0b',
  '#0ea5e9',
  '#ec4899',
  '#ef4444',
  '#64748b',
] as const;

export interface CardTemplateConfig {
  type: CardType;
  label: string;
  shortLabel: string;
  categoryBadge: string;
  tagline: string;
  defaultTitle: string;
  defaultColor: string;
  shortcut: string;
  Icon: LucideIcon;
  statusLabels: Record<TaskStatus, string>;
  titleLabel: string;
  titlePlaceholder: string;
  descriptionLabel: string;
  descriptionPlaceholder: string;
  assigneeLabel: string;
  assigneePlaceholder: string;
  dueDateLabel: string;
  usesSubtasks: boolean;
  subtasksLabel: string;
  subtasksPlaceholder: string;
  usesPriority: boolean;
  usesDueDate: boolean;
  usesLinks: boolean;
}

export const CARD_TEMPLATES: Record<CardType, CardTemplateConfig> = {
  task: {
    type: 'task',
    label: 'Task',
    shortLabel: 'Task',
    categoryBadge: 'Actionable',
    tagline: 'Checklist execution with steps, priority, and time estimate',
    defaultTitle: 'New Workflow Task',
    defaultColor: '#6366f1',
    shortcut: 'N',
    Icon: CheckSquare,
    statusLabels: {
      todo: 'To Do',
      in_progress: 'In Progress',
      review: 'In Review',
      done: 'Done',
    },
    titleLabel: 'Task Title',
    titlePlaceholder: 'e.g., Build authentication flow...',
    descriptionLabel: 'Description / Acceptance Criteria',
    descriptionPlaceholder: 'Define clear deliverable details and execution steps...',
    assigneeLabel: 'Assignee',
    assigneePlaceholder: 'e.g., Arafat, Frontend Team...',
    dueDateLabel: 'Due Date',
    usesSubtasks: true,
    subtasksLabel: 'Action Checklist',
    subtasksPlaceholder: 'Add an actionable step...',
    usesPriority: true,
    usesDueDate: true,
    usesLinks: false,
  },
  research: {
    type: 'research',
    label: 'Research',
    shortLabel: 'Research',
    categoryBadge: 'Discovery',
    tagline: 'Understand problems, collect findings, and track confidence',
    defaultTitle: 'Discovery & Research',
    defaultColor: '#8b5cf6',
    shortcut: 'R',
    Icon: Compass,
    statusLabels: {
      todo: 'Queued',
      in_progress: 'Exploring',
      review: 'Synthesizing',
      done: 'Concluded',
    },
    titleLabel: 'Research Topic',
    titlePlaceholder: 'e.g., User onboarding drop-off study...',
    descriptionLabel: 'Summary & Analysis Notes',
    descriptionPlaceholder: 'Capture scope, methodology, and context...',
    assigneeLabel: 'Researcher',
    assigneePlaceholder: 'e.g., Nadia, UX Research...',
    dueDateLabel: 'Target Date',
    usesSubtasks: true,
    subtasksLabel: 'Research Targets',
    subtasksPlaceholder: 'Add a research goal or validation step...',
    usesPriority: false,
    usesDueDate: true,
    usesLinks: true,
  },
  organize: {
    type: 'organize',
    label: 'Organize',
    shortLabel: 'Organize',
    categoryBadge: 'Management',
    tagline: 'Structure scattered tools, assets, roles, and project resources',
    defaultTitle: 'Resource & Asset Hub',
    defaultColor: '#0d9488',
    shortcut: 'H',
    Icon: FolderKanban,
    statusLabels: {
      todo: 'Collecting',
      in_progress: 'Organizing',
      review: 'Structured',
      done: 'Ready',
    },
    titleLabel: 'Hub / Collection Title',
    titlePlaceholder: 'e.g., Launch Assets & Vendor Directory...',
    descriptionLabel: 'Hub Purpose / Overview',
    descriptionPlaceholder: 'Explain how these grouped assets or items fit the project...',
    assigneeLabel: 'Coordinator',
    assigneePlaceholder: 'e.g., Ops Lead, Project Manager...',
    dueDateLabel: 'Review Date',
    usesSubtasks: true,
    subtasksLabel: 'Organization Targets',
    subtasksPlaceholder: 'Add a resource collection or readiness target...',
    usesPriority: false,
    usesDueDate: true,
    usesLinks: true,
  },
  milestone: {
    type: 'milestone',
    label: 'Milestone',
    shortLabel: 'Milestone',
    categoryBadge: 'Goal',
    tagline: 'Phase checkpoint with success KPI and key deliverables',
    defaultTitle: 'Key Milestone',
    defaultColor: '#10b981',
    shortcut: 'M',
    Icon: Flag,
    statusLabels: {
      todo: 'Planned',
      in_progress: 'On Track',
      review: 'At Risk',
      done: 'Achieved',
    },
    titleLabel: 'Milestone Name',
    titlePlaceholder: 'e.g., Beta Release v1.0 Sign-off...',
    descriptionLabel: 'Goal Summary',
    descriptionPlaceholder: 'What defines completion of this roadmap phase...',
    assigneeLabel: 'Milestone Owner',
    assigneePlaceholder: 'e.g., Tech Lead, Founder...',
    dueDateLabel: 'Target Date',
    usesSubtasks: true,
    subtasksLabel: 'Milestone Deliverables',
    subtasksPlaceholder: 'Add a milestone deliverable...',
    usesPriority: true,
    usesDueDate: true,
    usesLinks: true,
  },
  decision: {
    type: 'decision',
    label: 'Decision Gate',
    shortLabel: 'Decision',
    categoryBadge: 'Approval',
    tagline: 'Compare options, evaluate impact, and record final sign-off',
    defaultTitle: 'Approval / Decision Gate',
    defaultColor: '#f59e0b',
    shortcut: 'G',
    Icon: GitBranch,
    statusLabels: {
      todo: 'Pending',
      in_progress: 'Evaluating',
      review: 'Sign-off',
      done: 'Decided',
    },
    titleLabel: 'Decision Question / Gate',
    titlePlaceholder: 'e.g., Ship to Production or Extend QA?',
    descriptionLabel: 'Context & Trade-offs',
    descriptionPlaceholder: 'Summarize options, risks, and decision criteria...',
    assigneeLabel: 'Approver',
    assigneePlaceholder: 'e.g., Sadia, Product Council...',
    dueDateLabel: 'Review Deadline',
    usesSubtasks: true,
    subtasksLabel: 'Decision Criteria',
    subtasksPlaceholder: 'Add a gate check or decision criterion...',
    usesPriority: true,
    usesDueDate: true,
    usesLinks: false,
  },
  note: {
    type: 'note',
    label: 'Note',
    shortLabel: 'Note',
    categoryBadge: 'Docs',
    tagline: 'Lightweight reference callout, spec, warning, or guideline',
    defaultTitle: 'Reference Note',
    defaultColor: '#0ea5e9',
    shortcut: 'O',
    Icon: StickyNote,
    statusLabels: {
      todo: 'Draft',
      in_progress: 'Writing',
      review: 'Reviewed',
      done: 'Reference',
    },
    titleLabel: 'Note / Doc Title',
    titlePlaceholder: 'e.g., Deployment Runbook & Standards...',
    descriptionLabel: 'Note Content',
    descriptionPlaceholder: 'Write guidelines, specifications, links, or reminders...',
    assigneeLabel: 'Author (Optional)',
    assigneePlaceholder: 'e.g., Engineering Team...',
    dueDateLabel: 'Date',
    usesSubtasks: true,
    subtasksLabel: 'Reference Checkpoints',
    subtasksPlaceholder: 'Add a key takeaway or review checkpoint...',
    usesPriority: false,
    usesDueDate: false,
    usesLinks: true,
  },
};

export const CARD_TEMPLATE_ORDER: CardType[] = [
  'task',
  'research',
  'organize',
  'milestone',
  'decision',
  'note',
];

export const CARD_TEMPLATE_LIST: CardTemplateConfig[] = CARD_TEMPLATE_ORDER.map(
  (type) => CARD_TEMPLATES[type]
);

export const NOTE_TONE_META: Record<
  NoteTone,
  { label: string; surface: string; border: string; badge: string; accent: string }
> = {
  info: {
    label: 'Info',
    surface: 'bg-sky-50/75 dark:bg-sky-950/30',
    border: 'border-sky-200/90 dark:border-sky-800/70',
    badge: 'bg-sky-100 text-sky-700 dark:bg-sky-900/60 dark:text-sky-300',
    accent: '#0ea5e9',
  },
  tip: {
    label: 'Tip',
    surface: 'bg-emerald-50/75 dark:bg-emerald-950/30',
    border: 'border-emerald-200/90 dark:border-emerald-800/70',
    badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300',
    accent: '#10b981',
  },
  warning: {
    label: 'Warning',
    surface: 'bg-amber-50/80 dark:bg-amber-950/30',
    border: 'border-amber-200/90 dark:border-amber-800/70',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300',
    accent: '#f59e0b',
  },
  spec: {
    label: 'Spec',
    surface: 'bg-violet-50/75 dark:bg-violet-950/30',
    border: 'border-violet-200/90 dark:border-violet-800/70',
    badge: 'bg-violet-100 text-violet-700 dark:bg-violet-900/60 dark:text-violet-300',
    accent: '#8b5cf6',
  },
};

export const HUB_CATEGORY_PRESETS = [
  'Assets',
  'Tools & Stack',
  'Team & Roles',
  'Resources',
  'Operations',
  'Vendors',
] as const;

export const DECISION_OPTION_PRESETS: readonly (readonly string[])[] = [
  ['Approve', 'Revise', 'Reject'],
  ['Go', 'No-Go'],
  ['Build', 'Buy', 'Defer'],
];

export function getCardTemplate(type?: CardType): CardTemplateConfig {
  if (type && type in CARD_TEMPLATES) {
    return CARD_TEMPLATES[type];
  }
  return CARD_TEMPLATES.task;
}

export function getStatusLabelForCard(type: CardType | undefined, status: TaskStatus): string {
  const tpl = getCardTemplate(type);
  return tpl.statusLabels[status] ?? tpl.statusLabels.todo;
}

export function getTypeSpecificDefaults(cardType: CardType): Partial<WorkflowCardData> {
  switch (cardType) {
    case 'research':
      return { confidence: 'medium', keyFindings: [] };
    case 'organize':
      return { hubCategory: 'Resources', organizedItems: [] };
    case 'decision':
      return { decisionOptions: ['Approve', 'Revise'], decisionImpact: 'medium' };
    case 'note':
      return { noteTone: 'info', pinned: false };
    default:
      return {};
  }
}

export function getDefaultCardData(
  cardType: CardType,
  overrides?: Partial<WorkflowCardData>
): WorkflowCardData {
  const tpl = getCardTemplate(cardType);
  const typeDefaults = getTypeSpecificDefaults(cardType);

  return {
    title: tpl.defaultTitle,
    description: '',
    status: 'todo',
    priority: 'medium' as TaskPriority,
    assignee: '',
    dueDate: '',
    color: tpl.defaultColor,
    ...typeDefaults,
    ...overrides,
    cardType,
    tags: [...(overrides?.tags ?? [])],
    subtasks: (overrides?.subtasks ?? []).map((st) => ({ ...st })),
    ...(overrides?.keyFindings !== undefined
      ? { keyFindings: [...overrides.keyFindings] }
      : typeDefaults.keyFindings
      ? { keyFindings: [...typeDefaults.keyFindings] }
      : {}),
    ...(overrides?.decisionOptions !== undefined
      ? { decisionOptions: [...overrides.decisionOptions] }
      : typeDefaults.decisionOptions
      ? { decisionOptions: [...typeDefaults.decisionOptions] }
      : {}),
    ...(overrides?.organizedItems !== undefined
      ? { organizedItems: overrides.organizedItems.map((it) => ({ ...it })) }
      : typeDefaults.organizedItems
      ? { organizedItems: typeDefaults.organizedItems.map((it) => ({ ...it })) }
      : {}),
    ...(overrides?.links !== undefined
      ? { links: overrides.links.map((lk) => ({ ...lk })) }
      : {}),
  };
}

export function cloneCardData(
  data: WorkflowCardData,
  regenId?: (prefix: string) => string
): WorkflowCardData {
  return {
    ...data,
    tags: [...(data.tags ?? [])],
    subtasks: (data.subtasks ?? []).map((st) => ({
      ...st,
      ...(regenId ? { id: regenId('sub') } : {}),
    })),
    ...(data.keyFindings ? { keyFindings: [...data.keyFindings] } : {}),
    ...(data.decisionOptions ? { decisionOptions: [...data.decisionOptions] } : {}),
    ...(data.organizedItems
      ? {
          organizedItems: data.organizedItems.map((it) => ({
            ...it,
            ...(regenId ? { id: regenId('org') } : {}),
          })),
        }
      : {}),
    ...(data.links
      ? {
          links: data.links.map((lk) => ({
            ...lk,
            ...(regenId ? { id: regenId('lnk') } : {}),
          })),
        }
      : {}),
  };
}

export function normalizeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return null;
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
