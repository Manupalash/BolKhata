import { useEffect, useState } from 'react';
import { api } from '../lib/api';

/** GET with loading/error state; re-fetches when the path or `version` changes. */
export function useData<T>(path: string, version: number) {
  const [state, setState] = useState<{ path: string; data: T | null; error: string | null }>({ path, data: null, error: null });
  useEffect(() => {
    let live = true;
    api<T>(path)
      .then((data) => live && setState({ path, data, error: null }))
      .catch((e: Error) => live && setState({ path, data: null, error: e.message }));
    return () => { live = false; };
  }, [path, version]);
  const current = state.path === path;
  return { data: current ? state.data : null, error: current ? state.error : null };
}
