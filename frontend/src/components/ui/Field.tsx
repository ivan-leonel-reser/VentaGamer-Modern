import { cloneElement, isValidElement, useId } from "react";
import type { ReactElement, ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Props que `Field` inyecta al control (id + wiring de a11y). */
export type FieldControlProps = {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
  "aria-required"?: true;
};

type Props = {
  label: string;
  required?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  /** Forzar el id del control (si no, se genera con `useId`). */
  htmlFor?: string;
  className?: string;
  /**
   * El control. Puede ser:
   * - un elemento (`<input className="input" />`) → se le clona el `id`
   * - una render-prop → `{(control) => <input {...control} />}`
   */
  children: ReactNode | ((control: FieldControlProps) => ReactNode);
};

/**
 * Label + control + hint + error, con la semantica correcta:
 * `<label htmlFor>` apuntando al control, `aria-invalid`,
 * `aria-describedby` hacia hint/error y `role="alert"` en el error.
 *
 * El hint va FUERA del `<label>`: adentro pasaba a formar parte del nombre
 * accesible del control y el lector lo leia dos veces.
 */
export function Field({
  label,
  required,
  hint,
  error,
  htmlFor,
  className = "",
  children,
}: Props) {
  const { t } = useTranslation();
  const generatedId = useId();
  const controlId = htmlFor ?? `field-${generatedId}`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  const control: FieldControlProps = {
    id: controlId,
    ...(error ? { "aria-invalid": true as const } : {}),
    ...(describedBy ? { "aria-describedby": describedBy } : {}),
    ...(required ? { "aria-required": true as const } : {}),
  };

  let renderedControl: ReactNode;
  if (typeof children === "function") {
    renderedControl = children(control);
  } else if (isValidElement(children)) {
    const element = children as ReactElement<Record<string, unknown>>;
    const existingId = element.props.id;
    renderedControl = cloneElement(element, {
      ...control,
      id: typeof existingId === "string" && existingId ? existingId : controlId,
    });
  } else {
    renderedControl = children;
  }

  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={controlId} className="label">
          {label}
          {required && (
            <span className="text-neon-magenta ml-1" aria-hidden>
              *
            </span>
          )}
          {required && <span className="sr-only"> {t("common.required")}</span>}
        </label>
        {hint && (
          <span
            id={hintId}
            className="text-fg-muted text-[0.7rem] tracking-normal normal-case font-normal mb-[0.4rem]"
          >
            {hint}
          </span>
        )}
      </div>
      {renderedControl}
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs font-mono text-neon-red">
          <span aria-hidden>&gt; </span>
          {error}
        </p>
      )}
    </div>
  );
}
