import { useCallback, useEffect, useState } from "react";
import { getJson, type ApiError } from "../services/api";

interface State<T> {
  path: string | null;
  data: T | null;
  error: ApiError | null;
}

/** Loads a path, optionally again every `intervalMs`. Old data stays visible while reloading. */
export function useApi<T>(path: string | null, intervalMs?: number) {
  const [state, setState] = useState<State<T>>({ path: null, data: null, error: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!path) return;
    let active = true;
    let timer: number | undefined;
    const load = async () => {
      try {
        const data = await getJson<T>(path);
        if (active) setState({ path, data, error: null });
      } catch (error) {
        if (active) setState((old) => ({ path, data: old.data, error: error as ApiError }));
      }
      if (active && intervalMs) timer = window.setTimeout(load, intervalMs);
    };
    void load();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [path, intervalMs, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data: path ? state.data : null, error: state.error, loading: path !== null && state.path !== path, reload };
}
