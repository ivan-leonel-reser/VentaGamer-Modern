import { useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { tabId, tabPanelId } from "./tabIds";

export type TabItem<T extends string> = {
  id: T;
  label: ReactNode;
};

type TabListProps<T extends string> = {
  /** Prefijo unico para los ids de tabs y paneles (`${idPrefix}-tab-${id}`). */
  idPrefix: string;
  /** Nombre accesible del grupo de pestanas. */
  label: string;
  tabs: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
};

/**
 * Pestanas accesibles (patron WAI-ARIA "tabs" con activacion automatica):
 * `role=tablist/tab`, `aria-selected`, `aria-controls`, tabindex itinerante
 * y flechas / Home / End para moverse.
 */
export function TabList<T extends string>({
  idPrefix,
  label,
  tabs,
  value,
  onChange,
  className = "",
}: TabListProps<T>) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === value);
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    event.preventDefault();
    const target = tabs[next];
    onChange(target.id);
    refs.current[target.id]?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={`flex items-center gap-1 border-b border-line overflow-x-auto no-scrollbar ${className}`}
    >
      {tabs.map((tab) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={(node) => {
              refs.current[tab.id] = node;
            }}
            type="button"
            role="tab"
            id={tabId(idPrefix, tab.id)}
            aria-selected={selected}
            // Solo el panel activo existe en el DOM: aria-controls a un id
            // inexistente es invalido (axe aria-valid-attr-value).
            aria-controls={selected ? tabPanelId(idPrefix, tab.id) : undefined}
            tabIndex={selected ? 0 : -1}
            className={`tab shrink-0 ${selected ? "tab-active" : ""}`}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
