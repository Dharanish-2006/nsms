import { userMessage } from "../../api/client";
import { useCallback, useEffect, useState } from "react";

export function useLoad(fetcher, deps) {
  const [tick, setTick] = useState(0);
  const key = `${JSON.stringify(deps)}#${tick}`;
  const [state, setState] = useState({ key: "", data: null, error: "" });
  useEffect(() => {
    let cancelled = false;
    fetcher()
      .then((data) => !cancelled && setState({ key, data, error: "" }))
      .catch(
        (e) =>
          !cancelled &&
          setState({ key, data: null, error: userMessage(e) || "Request failed." }),
      );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data: state.data, error: state.error, loading: state.key !== key, reload };
}

export async function act(fn, reload) {
  try {
    await fn();
    reload?.();
    return "";
  } catch (e) {
    return userMessage(e) || "That did not work.";
  }
}
