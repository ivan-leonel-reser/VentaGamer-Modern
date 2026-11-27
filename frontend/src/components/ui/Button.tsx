import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useTranslation } from "react-i18next";

type Variant = "primary" | "magenta" | "ghost" | "danger" | "neutral";
type Size = "sm" | "md";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  /** Texto mientras `loading` (default: "Procesando…"). */
  loadingLabel?: string;
  leadingIcon?: ReactNode;
};

const variantClass: Record<Variant, string> = {
  primary: "btn btn-primary",
  magenta: "btn btn-magenta",
  ghost: "btn btn-ghost",
  danger: "btn btn-danger",
  neutral: "btn",
};

export function Button({
  variant = "neutral",
  size = "md",
  loading,
  loadingLabel,
  leadingIcon,
  children,
  className = "",
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  const { t } = useTranslation();
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`${variantClass[variant]} ${size === "sm" ? "btn-sm" : ""} ${className}`}
    >
      {loading ? (
        <>
          <span
            aria-hidden
            className="inline-block w-2 h-2 bg-current rounded-full animate-glow-pulse"
          />
          <span>{loadingLabel ?? t("common.processing")}</span>
        </>
      ) : (
        <>
          {leadingIcon && (
            <span aria-hidden className="text-current">
              {leadingIcon}
            </span>
          )}
          {children}
        </>
      )}
    </button>
  );
}
