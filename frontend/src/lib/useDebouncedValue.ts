import { useEffect, useState } from "react";

/**
 * Devuelve `value` con `delay` ms de retraso. Pensado para busquedas en vivo:
 *
 * ```tsx
 * const [input, setInput] = useState("");
 * const search = useDebouncedValue(input, 350);
 * useQuery({ queryKey: ["products", search], ... });
 * ```
 *
 * Con `delay <= 0` devuelve el valor sin retraso (util para desactivarlo).
 */
export function useDebouncedValue<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), Math.max(0, delay));
    return () => window.clearTimeout(timer);
  }, [value, delay]);

  return delay <= 0 ? value : debounced;
}

export default useDebouncedValue;
