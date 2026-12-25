import { create } from 'zustand';
import type { ActiveShareSession } from '../types/workflow';
import {
  buildBookmarkFromSession,
  computeSharedBookmarkId,
  loadEncryptedSharedBookmarks,
  saveEncryptedSharedBookmarks,
  type SharedProjectBookmark,
} from '../utils/sharedBookmarks';

interface SharedBookmarksState {
  bookmarks: SharedProjectBookmark[];
  loaded: boolean;
  loadBookmarks: () => Promise<void>;
  upsertFromSession: (session: ActiveShareSession) => Promise<void>;
  markStatusByHash: (
    sourceHash: string,
    status: 'active' | 'revoked' | 'expired',
    livePointer?: { p: 'supabase' | 'firebase' | 'gdrive' | 'custom_api'; t: string }
  ) => Promise<void>;
  removeBookmark: (id: string) => Promise<void>;
}

export const useSharedBookmarksStore = create<SharedBookmarksState>((set, get) => ({
  bookmarks: [],
  loaded: false,

  loadBookmarks: async () => {
    const list = await loadEncryptedSharedBookmarks();
    set({ bookmarks: list, loaded: true });
  },

  upsertFromSession: async (session) => {
    let current = get().bookmarks;
    if (!get().loaded) {
      current = await loadEncryptedSharedBookmarks();
    }
    const id = await computeSharedBookmarkId({
      sourceHash: session.sourceHash,
      mode: session.mode,
      livePointer: session.livePointer,
    });
    const existing = current.find((b) => b.id === id);
    const entry = await buildBookmarkFromSession(session, existing);
    const next = [entry, ...current.filter((b) => b.id !== id)].slice(0, 50);
    set({ bookmarks: next, loaded: true });
    await saveEncryptedSharedBookmarks(next);
  },

  markStatusByHash: async (sourceHash, status, livePointer) => {
    let current = get().bookmarks;
    if (!get().loaded) {
      current = await loadEncryptedSharedBookmarks();
    }
    const targetId = await computeSharedBookmarkId({
      sourceHash,
      mode: livePointer ? 'live' : 'snapshot',
      livePointer,
    });
    let changed = false;
    const next = current.map((b) => {
      if (b.id === targetId || b.sourceHash === sourceHash) {
        if (b.status !== status) {
          changed = true;
          return { ...b, status };
        }
      }
      return b;
    });
    if (changed) {
      set({ bookmarks: next, loaded: true });
      await saveEncryptedSharedBookmarks(next);
    }
  },

  removeBookmark: async (id) => {
    const next = get().bookmarks.filter((b) => b.id !== id);
    set({ bookmarks: next, loaded: true });
    await saveEncryptedSharedBookmarks(next);
  },
}));
