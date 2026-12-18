import { create } from 'zustand';

const DEFAULT_IDLE_RESUME_MS = 1000;
const ACTIVITY_THROTTLE_MS = 200;
const INACTIVE_LOCKS = new Set(['page-hidden', 'window-blur']);

let idleResumeDelayMs = DEFAULT_IDLE_RESUME_MS;
const activeLocks = new Set<string>();
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let lastActivityBump = 0;

export interface AnimationGateState {
  animationsActive: boolean;
  pageInactive: boolean;
}

export const useAnimationStore = create<AnimationGateState>()(() => ({
  animationsActive: false,
  pageInactive: false,
}));

function hasPageInactiveLock(): boolean {
  for (const id of INACTIVE_LOCKS) {
    if (activeLocks.has(id)) return true;
  }
  return false;
}

function syncDomAndStore(nextActive: boolean, nextInactive: boolean): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    const ds = document.documentElement.dataset;
    ds.animationsActive = nextActive ? 'true' : 'false';
    ds.pageInactive = nextInactive ? 'true' : 'false';
  }
  const cur = useAnimationStore.getState();
  if (cur.animationsActive !== nextActive || cur.pageInactive !== nextInactive) {
    useAnimationStore.setState({
      animationsActive: nextActive,
      pageInactive: nextInactive,
    });
  }
}

function clearIdleTimer(): void {
  if (idleTimer !== null) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function scheduleIdleResume(): void {
  clearIdleTimer();
  if (activeLocks.size > 0) return;

  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (activeLocks.size === 0) {
      syncDomAndStore(true, false);
    }
  }, idleResumeDelayMs);
}

/**
 * Immediately pauses idle animations while a lock (drag, pan, editing, modal, off-tab) is held.
 */
export function acquireAnimationLock(lockId: string): void {
  activeLocks.add(lockId);
  clearIdleTimer();
  syncDomAndStore(false, hasPageInactiveLock());
}

/**
 * Releases an interaction lock; animations resume only after all locks are cleared and user stays idle.
 */
export function releaseAnimationLock(lockId: string): void {
  activeLocks.delete(lockId);
  const inactive = hasPageInactiveLock();
  if (activeLocks.size > 0) {
    clearIdleTimer();
    syncDomAndStore(false, inactive);
    return;
  }
  syncDomAndStore(useAnimationStore.getState().animationsActive && !inactive, inactive);
  scheduleIdleResume();
}

export function setAnimationLock(lockId: string, locked: boolean): void {
  if (locked) {
    acquireAnimationLock(lockId);
  } else {
    releaseAnimationLock(lockId);
  }
}

/**
 * Immediately stops animations on user activity and schedules idle resume once user settles.
 * Throttled when already paused so high-frequency touch/pointer moves do zero heavy work.
 */
export function notifyUserActivity(): void {
  if (activeLocks.size > 0) return;

  const now = Date.now();
  const isCurrentlyActive = useAnimationStore.getState().animationsActive;

  if (isCurrentlyActive) {
    lastActivityBump = now;
    syncDomAndStore(false, false);
    scheduleIdleResume();
    return;
  }

  if (now - lastActivityBump < ACTIVITY_THROTTLE_MS) {
    return;
  }
  lastActivityBump = now;
  scheduleIdleResume();
}

function isEditableElement(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * Attaches global browser visibility, focus, reduced-motion, input-focus, and activity listeners.
 */
export function initGlobalAnimationListeners(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const syncVisibility = () => {
    setAnimationLock('page-hidden', document.visibilityState !== 'visible');
  };

  const syncFocus = () => {
    const focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    setAnimationLock('window-blur', !focused || document.visibilityState !== 'visible');
  };

  const onBlurOrHide = () => {
    releaseAnimationLock('pointer-down');
    acquireAnimationLock('window-blur');
  };

  const onFocusOrShow = () => {
    if (document.visibilityState === 'visible') {
      releaseAnimationLock('window-blur');
    }
  };

  const mql =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  const syncReducedMotion = () => {
    setAnimationLock('reduced-motion', Boolean(mql?.matches));
  };

  const syncEditableFocus = () => {
    setAnimationLock('input-focus', isEditableElement(document.activeElement));
  };

  const onFocusOut = () => {
    // Micro-delay lets document.activeElement settle onto the next focused control if moving inputs
    setTimeout(syncEditableFocus, 0);
  };

  const pointerDownEvents = ['pointerdown', 'touchstart'] as const;
  const pointerUpEvents = [
    'pointerup',
    'pointercancel',
    'mouseup',
    'touchend',
    'touchcancel',
    'dragend',
    'drop',
  ] as const;

  const onPointerDownLock = () => {
    acquireAnimationLock('pointer-down');
  };

  const onPointerUpUnlock = () => {
    releaseAnimationLock('pointer-down');
  };

  const activityEvents = [
    'pointerdown',
    'pointermove',
    'mousedown',
    'mousemove',
    'touchstart',
    'touchmove',
    'wheel',
    'keydown',
    'scroll',
  ] as const;

  const onActivity = () => {
    notifyUserActivity();
  };

  document.addEventListener('visibilitychange', syncVisibility);
  window.addEventListener('blur', onBlurOrHide);
  window.addEventListener('pagehide', onBlurOrHide);
  window.addEventListener('focus', onFocusOrShow);
  window.addEventListener('pageshow', onFocusOrShow);
  document.addEventListener('focusin', syncEditableFocus);
  document.addEventListener('focusout', onFocusOut);
  mql?.addEventListener?.('change', syncReducedMotion);

  for (const evt of pointerDownEvents) {
    window.addEventListener(evt, onPointerDownLock, { capture: true, passive: true });
  }
  for (const evt of pointerUpEvents) {
    window.addEventListener(evt, onPointerUpUnlock, { capture: true, passive: true });
  }
  for (const evt of activityEvents) {
    window.addEventListener(evt, onActivity, { capture: true, passive: true });
  }

  // Evaluate initial lock state cleanly without forcing an animation frame right at mount
  syncDomAndStore(false, document.visibilityState !== 'visible');
  syncVisibility();
  syncFocus();
  syncReducedMotion();
  syncEditableFocus();
  if (activeLocks.size === 0) {
    scheduleIdleResume();
  }

  return () => {
    document.removeEventListener('visibilitychange', syncVisibility);
    window.removeEventListener('blur', onBlurOrHide);
    window.removeEventListener('pagehide', onBlurOrHide);
    window.removeEventListener('focus', onFocusOrShow);
    window.removeEventListener('pageshow', onFocusOrShow);
    document.removeEventListener('focusin', syncEditableFocus);
    document.removeEventListener('focusout', onFocusOut);
    mql?.removeEventListener?.('change', syncReducedMotion);
    for (const evt of pointerDownEvents) {
      window.removeEventListener(evt, onPointerDownLock, { capture: true });
    }
    for (const evt of pointerUpEvents) {
      window.removeEventListener(evt, onPointerUpUnlock, { capture: true });
    }
    for (const evt of activityEvents) {
      window.removeEventListener(evt, onActivity, { capture: true });
    }
    releaseAnimationLock('pointer-down');
    clearIdleTimer();
  };
}

export function getActiveAnimationLocks(): string[] {
  return Array.from(activeLocks);
}

export function resetAnimationGateForTests(delayMs = DEFAULT_IDLE_RESUME_MS): void {
  clearIdleTimer();
  activeLocks.clear();
  idleResumeDelayMs = delayMs;
  lastActivityBump = 0;
  syncDomAndStore(false, false);
}
