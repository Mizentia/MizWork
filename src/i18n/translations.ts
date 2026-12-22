import { useWorkflowStore } from '../store/useWorkflowStore';
import type { CardType, TaskPriority, TaskStatus } from '../types/workflow';

export type AppLanguage = 'en' | 'bn';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

/**
 * Converts ASCII digits 0-9 into Bengali numerals ০-৯ when language is 'bn'.
 */
export function toLocalizedDigits(value: string | number, language: AppLanguage): string {
  const str = String(value);
  if (language !== 'bn') return str;
  return str.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

export const STATUS_LABELS_I18N: Record<AppLanguage, Record<TaskStatus, string>> = {
  en: {
    todo: 'To Do',
    in_progress: 'In Progress',
    review: 'In Review',
    done: 'Done',
  },
  bn: {
    todo: 'করতে হবে',
    in_progress: 'চলমান',
    review: 'রিভিউতে',
    done: 'সম্পন্ন',
  },
};

export const PRIORITY_LABELS_I18N: Record<AppLanguage, Record<TaskPriority, string>> = {
  en: {
    urgent: 'Urgent',
    high: 'High',
    medium: 'Medium',
    low: 'Low',
  },
  bn: {
    urgent: 'জরুরি',
    high: 'উচ্চ',
    medium: 'মাঝারি',
    low: 'কম',
  },
};

export const CARD_TYPE_LABELS_I18N: Record<AppLanguage, Record<CardType, string>> = {
  en: {
    task: 'Task',
    research: 'Research',
    organize: 'Organize',
    milestone: 'Milestone',
    decision: 'Decision',
    note: 'Note',
  },
  bn: {
    task: 'টাস্ক',
    research: 'রিসার্চ',
    organize: 'অর্গানাইজ',
    milestone: 'মাইলস্টোন',
    decision: 'সিদ্ধান্ত',
    note: 'নোট',
  },
};

export const TRANSLATIONS = {
  en: {
    // Sidebar
    workspaces: 'Workspaces',
    projects: 'Projects',
    newBtn: 'New',
    addBtn: 'Add',
    noProjectsYet: 'No projects yet. Create one!',
    storageAndSync: 'Storage & Cloud Sync',
    installApp: 'Install MizWork App',
    languageLabel: 'Language',
    languageSwitchHint: 'Switch to বাংলা',
    cardsCount: 'cards',
    protectedBadge: 'Protected',

    // TopBar
    diagram: 'Diagram',
    board: 'Board',
    searchPlaceholder: 'Search cards, tags, assignees...',
    allStatus: 'All Status',
    allPriority: 'All Priority',
    allTypes: 'All Types',
    clearFilters: 'Clear',
    share: 'Share',
    newCard: 'New Card',
    autoLayout: 'Auto Layout',
    transfer: 'Import / Export',
    saveCopyBtn: 'Save Copy to My MizWork',
    saveProtectedBtn: 'Keep Protected Reference',
    backToMyMizWork: 'My MizWork',
    refresh: 'Refresh',

    // Canvas & Edge
    ready: 'Ready',
    step: 'Step',
    showing: 'Showing',
    of: 'of',
    emptyCanvasTitle: 'Your workflow canvas is ready',
    emptyCanvasHint: 'Right-click anywhere on the canvas or add your first card below to start diagramming.',
    emptySharedHint: 'No workflow cards were included in this shared snapshot.',
    addCard: 'Add Card',

    // Storage & Multi-Device
    storageTitle: 'Decentralized Storage & Sync (BYOD)',
    storageSubtitle:
      'Connect your own database or cloud drive — MizWork stays a zero-server portal with full live link revocation',
    activeStorage: 'Active Storage:',
    chooseBackend: 'Choose Storage Backend',
    linkAnotherDevice: 'Link Device',
    hideDeviceLogin: 'Hide Device Login',
    switchToLocal: 'Switch to Local',
    clearCredentials: 'Clear Credentials',
    testConnection: 'Test Connection',
    pullFromStorage: 'Pull from Storage',
    pushAll: 'Push All',
    saveAndActivate: 'Save & Activate',
    done: 'Done',
    multiDeviceTitle: 'Multi-Device Login & Sync',
    multiDeviceSubtitle:
      'Sign in on any phone or computer via QR scan, login link, sync code, or .mizkey file',
    sendFromHere: 'Send from Here',
    loginOnThisDevice: 'Login on This Device',
    generateLoginKit: 'Generate Device Login Kit',
    unlockConnectPull: 'Unlock, Connect & Pull',

    // Share Modal
    shareModalSubtitle: 'Create decentralized revocable live links or offline static snapshot URLs',
    liveRevocableLink: 'Live Revocable Link',
    staticSnapshot: 'Static Snapshot',
    createLink: 'Create Link',
    manageLinks: 'Manage Links',
    useStaticSnapshotInstead: 'Use Static Snapshot Instead',
    connectStorageByod: 'Connect Your Storage (BYOD)',
    publishLiveLink: 'Publish & Create Live Link',
    copyLink: 'Copy Link',
    copied: 'Copied!',
    preview: 'Preview',
  },
  bn: {
    // Sidebar
    workspaces: 'ওয়ার্কস্পেস',
    projects: 'প্রজেক্টসমূহ',
    newBtn: 'নতুন',
    addBtn: 'যোগ করুন',
    noProjectsYet: 'এখনো কোনো প্রজেক্ট নেই। নতুন তৈরি করুন!',
    storageAndSync: 'স্টোরেজ ও ক্লাউড সিঙ্ক',
    installApp: 'MizWork অ্যাপ ইনস্টল',
    languageLabel: 'ভাষা',
    languageSwitchHint: 'Switch to English',
    cardsCount: 'টি কার্ড',
    protectedBadge: 'সুরক্ষিত',

    // TopBar
    diagram: 'ডায়াগ্রাম',
    board: 'বোর্ড',
    searchPlaceholder: 'কার্ড, ট্যাগ বা দায়িত্বপ্রাপ্ত খুঁজুন...',
    allStatus: 'সব স্ট্যাটাস',
    allPriority: 'সব অগ্রাধিকার',
    allTypes: 'সব ধরন',
    clearFilters: 'মুছুন',
    share: 'শেয়ার',
    newCard: 'নতুন কার্ড',
    autoLayout: 'অটো লেআউট',
    transfer: 'ইমপোর্ট / এক্সপোর্ট',
    saveCopyBtn: 'আমার MizWork-এ কপি সেভ করুন',
    saveProtectedBtn: 'সুরক্ষিত রেফারেন্স হিসেবে রাখুন',
    backToMyMizWork: 'আমার MizWork',
    refresh: 'রিফ্রেশ',

    // Canvas & Edge
    ready: 'প্রস্তুত',
    step: 'ধাপ',
    showing: 'দেখানো হচ্ছে',
    of: 'এর মধ্যে',
    emptyCanvasTitle: 'আপনার ওয়ার্কফ্লো ক্যানভাস প্রস্তুত',
    emptyCanvasHint: 'শুরু করতে ক্যানভাসে রাইট-ক্লিক করুন অথবা নিচে থেকে প্রথম কার্ডটি যোগ করুন।',
    emptySharedHint: 'এই শেয়ার করা স্ন্যাপশটে কোনো কার্ড যুক্ত নেই।',
    addCard: 'কার্ড যোগ করুন',

    // Storage & Multi-Device
    storageTitle: 'ডিসেন্ট্রালাইজড স্টোরেজ ও সিঙ্ক (BYOD)',
    storageSubtitle:
      'আপনার নিজস্ব ডাটাবেস বা ক্লাউড ড্রাইভ যুক্ত করুন — জিরো-সার্ভার পোর্টাল ও লাইভ লিংক কন্ট্রোলসহ',
    activeStorage: 'সক্রিয় স্টোরেজ:',
    chooseBackend: 'স্টোরেজ প্ল্যাটফর্ম নির্বাচন করুন',
    linkAnotherDevice: 'ডিভাইস যুক্ত করুন',
    hideDeviceLogin: 'ডিভাইস লগইন লুকান',
    switchToLocal: 'লোকালে ফিরুন',
    clearCredentials: 'সব কী মুছুন',
    testConnection: 'কানেকশন যাচাই',
    pullFromStorage: 'স্টোরেজ থেকে আনুন',
    pushAll: 'সব পুশ করুন',
    saveAndActivate: 'সেভ ও অ্যাক্টিভেট',
    done: 'সম্পন্ন',
    multiDeviceTitle: 'মাল্টি-ডিভাইস লগইন ও সিঙ্ক',
    multiDeviceSubtitle:
      'QR স্ক্যান, লগইন লিংক, সিঙ্ক কোড অথবা .mizkey ফাইলের মাধ্যমে যেকোনো ডিভাইসে লগইন করুন',
    sendFromHere: 'এই ডিভাইস থেকে পাঠান',
    loginOnThisDevice: 'এই ডিভাইসে লগইন করুন',
    generateLoginKit: 'ডিভাইস লগইন কিট তৈরি করুন',
    unlockConnectPull: 'আনলক, কানেক্ট ও পুল করুন',

    // Share Modal
    shareModalSubtitle: 'রিভোকেবল লাইভ লিংক অথবা অফলাইন স্ট্যাটিক স্ন্যাপশট লিংক তৈরি করুন',
    liveRevocableLink: 'লাইভ রিভোকেবল লিংক',
    staticSnapshot: 'স্ট্যাটিক স্ন্যাপশট',
    createLink: 'লিংক তৈরি',
    manageLinks: 'লিংক ম্যানেজ',
    useStaticSnapshotInstead: 'স্ট্যাটিক স্ন্যাপশট ব্যবহার করুন',
    connectStorageByod: 'আপনার স্টোরেজ কানেক্ট করুন (BYOD)',
    publishLiveLink: 'পাবলিশ ও লাইভ লিংক তৈরি করুন',
    copyLink: 'লিংক কপি',
    copied: 'কপি হয়েছে!',
    preview: 'প্রিভিউ',
  },
} as const;

export type TranslationKey = keyof (typeof TRANSLATIONS)['en'];

const EXACT_TOAST_BN: Record<string, string> = {
  'Share link copied to clipboard': 'শেয়ার লিংক ক্লিপবোর্ডে কপি হয়েছে',
  'Returned to your MizWork workspace': 'আপনার MizWork ওয়ার্কস্পেসে ফিরে এসেছেন',
  'Synced live project & permissions': 'লাইভ প্রজেক্ট ও পারমিশন সিঙ্ক হয়েছে',
  'Cleared all saved storage credentials': 'সংরক্ষিত সব স্টোরেজ কী মুছে ফেলা হয়েছে',
  'Disconnected cloud storage; using Local Browser': 'ক্লাউড স্টোরেজ বিচ্ছিন্ন হয়েছে; এখন লোকাল ব্রাউজার চালু',
  'Switched to Local Browser storage': 'লোকাল ব্রাউজার স্টোরেজে সুইচ করা হয়েছে',
  'Google Drive authorized': 'Google Drive অনুমোদিত হয়েছে',
  'Link access revoked remotely!': 'লিংকের অ্যাক্সেস রিমোটভাবে বন্ধ করা হয়েছে!',
  'Link access restored cleanly.': 'লিংকের অ্যাক্সেস পুনরায় চালু করা হয়েছে।',
  'Live share link permanently deleted': 'লাইভ শেয়ার লিংক স্থায়ীভাবে মুছে ফেলা হয়েছে',
  'Updated live permissions without changing the link URL': 'লিংক না বদলেই লাইভ পারমিশন আপডেট হয়েছে',
  'Auto-layout applied': 'অটো-লেআউট সম্পন্ন হয়েছে',
  'Arranged left-to-right': 'বাম থেকে ডানে সাজানো হয়েছে',
  'Arranged top-to-bottom': 'উপর থেকে নিচে সাজানো হয়েছে',
  'Auto-placed card to prevent overlap': 'ওভারল্যাপ এড়াতে কার্ডটি স্বয়ংক্রিয়ভাবে বসানো হয়েছে',
  'Tight space — nudged nearby cards to make room': 'জায়গা কম — আশেপাশের কার্ড সরিয়ে জায়গা তৈরি করা হয়েছে',
  'Kept card positioned between connected neighbors': 'সংযুক্ত কার্ডগুলোর মাঝখানে অবস্থান ঠিক রাখা হয়েছে',
  'Kept card between connected neighbors': 'সংযুক্ত কার্ডগুলোর মাঝখানে কার্ডটি রাখা হয়েছে',
  'Snap to grid enabled': 'গ্রিডে স্ন্যাপ চালু হয়েছে',
  'Free positioning enabled': 'ফ্রি পজিশনিং চালু হয়েছে',
  'Overlap protection enabled': 'ওভারল্যাপ সুরক্ষা চালু হয়েছে',
  'Overlap protection paused': 'ওভারল্যাপ সুরক্ষা বন্ধ রাখা হয়েছে',
  'Connected workflow cards': 'ওয়ার্কফ্লো কার্ডগুলো সংযুক্ত হয়েছে',
  'Connection updated': 'সংযোগ আপডেট হয়েছে',
  'Connection direction reversed': 'সংযোগের দিক উল্টে দেওয়া হয়েছে',
  'Connection deleted': 'সংযোগ মুছে ফেলা হয়েছে',
  'Card copied': 'কার্ড কপি হয়েছে',
  'Card cut to clipboard': 'কার্ড কাট করা হয়েছে',
  'Card pasted': 'কার্ড পেস্ট হয়েছে',
  'Pasted card onto canvas': 'ক্যানভাসে কার্ড পেস্ট করা হয়েছে',
  'Card duplicated': 'কার্ড ডুপ্লিকেট হয়েছে',
  'Card deleted': 'কার্ড মুছে ফেলা হয়েছে',
  'Exported workflow JSON': 'ওয়ার্কফ্লো JSON এক্সপোর্ট হয়েছে',
  'Exported diagram as SVG': 'ডায়াগ্রাম SVG হিসেবে এক্সপোর্ট হয়েছে',
  'Exported diagram as PNG': 'ডায়াগ্রাম PNG হিসেবে এক্সপোর্ট হয়েছে',
  'Select a project to export.': 'এক্সপোর্ট করতে একটি প্রজেক্ট নির্বাচন করুন।',
  'Could not generate PNG export.': 'PNG এক্সপোর্ট তৈরি করা যায়নি।',
  'Import failed.': 'ইমপোর্ট ব্যর্থ হয়েছে।',
  'Failed to read selected file.': 'নির্বাচিত ফাইল পড়া যায়নি।',
  'Downloaded Login QR PNG': 'লগইন QR PNG ডাউনলোড হয়েছে',
  'Denied login request': 'লগইন অনুরোধ বাতিল করা হয়েছে',
  'QR code scanned — enter the security PIN to unlock & connect': 'QR কোড স্ক্যান হয়েছে — আনলক ও কানেক্ট করতে সিকিউরিটি PIN দিন',
  'Complete provider settings first.': 'আগে প্রোভাইডার সেটিংস সম্পূর্ণ করুন।',
  'No overlapping cards found': 'কোনো ওভারল্যাপিং কার্ড পাওয়া যায়নি',
  'Undo': 'আনডু',
  'Redo': 'রিডু',
};

const CARD_TYPE_SHORT_BN: Record<string, string> = {
  task: 'টাস্ক',
  research: 'রিসার্চ',
  organize: 'অর্গানাইজ',
  milestone: 'মাইলস্টোন',
  decision: 'সিদ্ধান্ত',
  note: 'নোট',
};

/**
 * Translates common toast/notification messages and localizes numbers into Bengali digits when lang === 'bn'.
 */
export function translateDynamicMessage(msg: string, language: AppLanguage): string {
  if (language !== 'bn') return msg;
  const exact = EXACT_TOAST_BN[msg];
  if (exact) return exact;

  let out = msg;
  out = out
    .replace(/^Pulled (\d+) project\(s\) \((\d+) added, (\d+) updated\)\.?$/i, (_, total, a, u) =>
      `${total}টি প্রজেক্ট আনা হয়েছে (${a}টি নতুন, ${u}টি আপডেট)।`
    )
    .replace(/^Pushed (\d+) workspace\(s\) & (\d+) project\(s\) to (.+)$/i, (_, w, p, prov) =>
      `${prov}-এ ${w}টি ওয়ার্কস্পেস ও ${p}টি প্রজেক্ট পুশ করা হয়েছে`
    )
    .replace(/^Pushed (\d+) project\(s\) to (.+)$/i, (_, p, prov) =>
      `${prov}-এ ${p}টি প্রজেক্ট পুশ করা হয়েছে`
    )
    .replace(/^Device linked! Pulled (\d+) project\(s\) \((\d+) added, (\d+) updated\)\.?$/i, (_, t, a, u) =>
      `ডিভাইস যুক্ত হয়েছে! ${t}টি প্রজেক্ট আনা হয়েছে (${a}টি নতুন, ${u}টি আপডেট)।`
    )
    .replace(/^Connected & activated (.+) storage$/i, (_, prov) =>
      `${prov} স্টোরেজ কানেক্ট ও অ্যাক্টিভেট হয়েছে`
    )
    .replace(/^Created (Task|Research|Organize|Milestone|Decision|Note) card$/i, (_, kind) =>
      `নতুন ${CARD_TYPE_SHORT_BN[kind.toLowerCase()] ?? kind} কার্ড তৈরি হয়েছে`
    )
    .replace(/^Added connected (Task|Research|Organize|Milestone|Decision|Note)$/i, (_, kind) =>
      `সংযুক্ত ${CARD_TYPE_SHORT_BN[kind.toLowerCase()] ?? kind} কার্ড যোগ হয়েছে`
    )
    .replace(/^Marked (\d+) cards? Done$/i, (_, count) => `${count}টি কার্ড সম্পন্ন চিহ্নিত হয়েছে`)
    .replace(/^Deleted (\d+) cards?$/i, (_, count) => `${count}টি কার্ড মুছে ফেলা হয়েছে`)
    .replace(/^Deleted "(.+)"$/i, (_, name) => `"${name}" মুছে ফেলা হয়েছে`)
    .replace(/^Imported "(.+)"$/i, (_, name) => `"${name}" ইমপোর্ট করা হয়েছে`)
    .replace(/^Separated (\d+) overlapping cards?$/i, (_, count) =>
      `${count}টি ওভারল্যাপিং কার্ড আলাদা করা হয়েছে`
    )
    .replace(/^Approved login for (.+)$/i, (_, dev) => `${dev}-এর লগইন অনুমোদিত হয়েছে`)
    .replace(/^Approved (.+)!$/i, (_, dev) => `${dev} অনুমোদিত হয়েছে!`)
    .replace(/^Removed account (.+)$/i, (_, acc) => `${acc} অ্যাকাউন্ট মুছে ফেলা হয়েছে`)
    .replace(/^Remotely signed out (.+)$/i, (_, dev) => `${dev} রিমোটভাবে সাইন আউট করা হয়েছে`)
    .replace(/^Downloaded (.+)$/i, (_, file) => `${file} ডাউনলোড হয়েছে`)
    .replace(/^Could not copy (.+) automatically$/i, (_, label) =>
      `${label} স্বয়ংক্রিয়ভাবে কপি করা যায়নি`
    )
    .replace(/^Copied (.+)$/i, (_, label) => `${label} কপি হয়েছে`)
    .replace(/^Deleted workspace "(.+)"$/i, (_, name) => `"${name}" ওয়ার্কস্পেস মুছে ফেলা হয়েছে`)
    .replace(/^Deleted project "(.+)"$/i, (_, name) => `"${name}" প্রজেক্ট মুছে ফেলা হয়েছে`)
    .replace(/^Saved "(.+)" to your MizWork projects$/i, (_, name) =>
      `"${name}" আপনার MizWork প্রজেক্টে সেভ হয়েছে`
    )
    .replace(/^Switched language to (.+)$/i, (_, l) => `ভাষা পরিবর্তন করে ${l} করা হয়েছে`);

  return toLocalizedDigits(out, 'bn');
}

export function useT() {
  const language = useWorkflowStore((s) => s.language);
  const t = (key: TranslationKey): string => TRANSLATIONS[language][key] ?? TRANSLATIONS.en[key];
  const n = (value: string | number): string => toLocalizedDigits(value, language);
  return { language, t, n };
}
