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

  const observer = new MutationObserver((mutations) => {
    const lang = getLang();
    if (lang !== 'bn') return;

    for (const m of mutations) {
      if (m.type === 'childList') {
        m.addedNodes.forEach((node) => {
          if (node instanceof Element) {
            applyAttributeLocalization(node, lang);
          }
        });
      } else if (m.type === 'attributes' && m.target instanceof Element) {
        localizeElementAttributes(m.target, lang);
      }
    }
  });

  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['title', 'placeholder'],
  });

  return () => observer.disconnect();
}
