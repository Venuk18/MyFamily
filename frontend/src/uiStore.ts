import { create } from "zustand";

const ACTIVE_FAMILY_KEY = "myfamily.activeFamilyId";

function readStoredFamilyId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_FAMILY_KEY);
  } catch {
    return null;
  }
}

type UiState = {
  mobileNavOpen: boolean;
  activeFamilyId: string | null;
  closeMobileNav: () => void;
  toggleMobileNav: () => void;
  setActiveFamilyId: (familyId: string | null) => void;
};

export const useUiStore = create<UiState>((set) => ({
  mobileNavOpen: false,
  activeFamilyId: readStoredFamilyId(),
  closeMobileNav: () => set({ mobileNavOpen: false }),
  toggleMobileNav: () => set((state) => ({ mobileNavOpen: !state.mobileNavOpen })),
  setActiveFamilyId: (familyId) => {
    try {
      if (familyId) {
        window.localStorage.setItem(ACTIVE_FAMILY_KEY, familyId);
      } else {
        window.localStorage.removeItem(ACTIVE_FAMILY_KEY);
      }
    } catch {
      // ignore storage errors
    }
    set({ activeFamilyId: familyId });
  },
}));
