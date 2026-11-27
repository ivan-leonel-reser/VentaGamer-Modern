import type { ReactNode } from "react";

type Props = {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  /**
   * Nivel del titulo. `1` cuando el EmptyState ES la pagina (acceso
   * restringido, error de carga): asi el foco de navegacion tiene un h1.
   */
  headingLevel?: 1 | 2 | 3;
};

export function EmptyState({ icon, title, description, action, headingLevel = 3 }: Props) {
  const Heading = `h${headingLevel}` as "h1" | "h2" | "h3";
  return (
    <div className="panel corners py-14 px-6 text-center relative">
      <div aria-hidden className="text-neon-cyan opacity-70 mb-4 flex justify-center text-4xl">
        {icon ?? "◌"}
      </div>
      <Heading className="h-display text-xl mb-2">{title}</Heading>
      {description && <div className="text-fg-muted text-sm max-w-md mx-auto">{description}</div>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}
