import { translateUiString } from './bnDictionary';
import type { AppLanguage } from './translations';

const ATTR_NAMES = ['title', 'placeholder'] as const;
type LocalizableAttr = (typeof ATTR_NAMES)[number];

const DATA_KEY: Record<LocalizableAttr, string> = {
  title: 'i18nOrigTitle',
  placeholder: 'i18nOrigPlaceholder',
};

function localizeElementAttributes(el: Element, lang: AppLanguage) {
  if (!(el instanceof HTMLElement)) return;

  for (const attr of ATTR_NAMES) {
    const dataKey = DATA_KEY[attr];
    const currentVal = el.getAttribute(attr);
    const savedOrig = el.dataset[dataKey];

    if (lang === 'bn') {
      if (!currentVal) continue;
      const source = savedOrig ?? currentVal;
      const translated = translateUiString(source, 'bn');
      if (translated !== currentVal) {
        if (!savedOrig) {
          el.dataset[dataKey] = source;
        }
        el.setAttribute(attr, translated);
      }
    } else if (savedOrig !== undefined) {
      el.setAttribute(attr, savedOrig);
      delete el.dataset[dataKey];
    }
  }
}

/**
 * React-safe attribute localizer: translates `title` (hover tooltips) and `placeholder`
 * across all rendered elements without touching React-owned text nodes.
 */
export function applyAttributeLocalization(root: Element, lang: AppLanguage) {
  localizeElementAttributes(root, lang);
  const all = root.querySelectorAll('[title], [placeholder], [data-i18n-orig-title], [data-i18n-orig-placeholder]');
  for (let i = 0; i < all.length; i += 1) {
    localizeElementAttributes(all[i], lang);
  }
}

export function startAttributeLocalizationObserver(
  root: Element,
  getLang: () => AppLanguage
): () => void {
  applyAttributeLocalization(root, getLang());

  const pendingSubtrees = new Set<Element>();
  const pendingAttrs = new Set<Element>();
  let rafId: number | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    rafId = null;
    const lang = getLang();
    if (lang !== 'bn') {
      pendingSubtrees.clear();
      pendingAttrs.clear();
      return;
    }
    // Defer attribute scanning while user is actively dragging/panning the canvas
    if (document.querySelector('[data-canvas-interacting="true"]')) {
      if (retryTimer === null) {
        retryTimer = setTimeout(() => {
          retryTimer = null;
          scheduleFlush();
        }, 180);
      }
      return;
    }

    const subtrees = Array.from(pendingSubtrees);
    const attrs = Array.from(pendingAttrs);
    pendingSubtrees.clear();
    pendingAttrs.clear();

    for (const el of subtrees) {
      if (el.isConnected) {
        applyAttributeLocalization(el, lang);
      }
    }
    for (const el of attrs) {
      if (el.isConnected) {
        localizeElementAttributes(el, lang);
      }
    }
  };

  const scheduleFlush = () => {
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(flush);
  };

  const observer = new MutationObserver((mutations) => {
    if (getLang() !== 'bn') return;

    for (const m of mutations) {
      if (m.type === 'childList') {
        m.addedNodes.forEach((node) => {
          if (node instanceof Element) {
            pendingSubtrees.add(node);
          }
        });
      } else if (m.type === 'attributes' && m.target instanceof Element) {
        pendingAttrs.add(m.target);
      }
    }

    if (pendingSubtrees.size > 0 || pendingAttrs.size > 0) {
      scheduleFlush();
    }
  });

  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['title', 'placeholder'],
  });

  return () => {
    observer.disconnect();
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    pendingSubtrees.clear();
    pendingAttrs.clear();
  };
}
