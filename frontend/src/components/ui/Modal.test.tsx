import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Modal } from "./Modal";

function Harness({ error }: { error?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        abrir
      </button>
      <Modal open={open} title="Editar" onClose={() => setOpen(false)} error={error}>
        <input aria-label="nombre" />
        <button type="button">guardar</button>
      </Modal>
    </>
  );
}

describe("Modal (B2)", () => {
  it("es un dialogo modal con titulo, el foco entra y vuelve al disparador al cerrar con Esc", () => {
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: "abrir" });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Editar" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("Tab no se escapa del dialogo", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "abrir" }));
    const dialog = screen.getByRole("dialog");
    const focusables = dialog.querySelectorAll<HTMLElement>("button, input");
    const last = focusables[focusables.length - 1];
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(last);
  });

  it("muestra el error de la operacion DENTRO del dialogo", () => {
    render(<Harness error="No se pudo guardar" />);
    fireEvent.click(screen.getByRole("button", { name: "abrir" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("No se pudo guardar");
  });
});
