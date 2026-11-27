import { create } from "zustand";

/**
 * Estado de UI del chat GG compartido fuera del widget: el hub de avisos
 * necesita saber si el chat esta abierto (si no, avisa con un toast) y el
 * toast necesita poder abrirlo.
 */
type ChatUiState = {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
};

export const useChatUi = create<ChatUiState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
}));
