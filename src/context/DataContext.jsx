import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { api } from "../api";
import { config } from "../config";
import { sortAlerts } from "../lib/alerts";
import { useAuth } from "./AuthContext";
import { isViewer } from "../lib/roles";

const PLANT_KEY = "rmm.plant";
const MAX_BACKOFF_MS = 60000;

const Ctx = createContext(null);

const readPlant = () => {
  try {
    return localStorage.getItem(PLANT_KEY) ?? "";
  } catch {
    return "";
  }
};
const writePlant = (name) => {
  try {
    localStorage.setItem(PLANT_KEY, name);
  } catch {
    // ignore
  }
};

export function DataProvider({ children }) {
  const { user } = useAuth();
  const viewer = isViewer(user);
  const [plants, setPlants] = useState([]);
  // District / state owners start at the mills list every time; nothing is remembered.
  const [plant, setPlantState] = useState(() => (viewer ? "" : readPlant()));
  const [thresholds, setThresholds] = useState([]);
  const [live, setLive] = useState({ machines: [], alerts: [], serverTime: 0 });
  const [staticReady, setStaticReady] = useState(false);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false); // live refresh failing after a good load
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.plants.list(), api.thresholds.list()])
      .then(([p, t]) => {
        if (cancelled) return;
        setPlants(p);
        setThresholds(t);
        setPlantState((cur) => (p.includes(cur) ? cur : viewer ? "" : (p[0] ?? "")));
        setStaticReady(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  // Live readings and alerts. Polls, backs off while the server is failing, and
  // pauses while the tab is hidden.
  useEffect(() => {
    if (!staticReady || (!plant && !viewer)) return undefined;
    let cancelled = false;
    let running = false;
    let failures = 0;
    let timer;
    let controller = new AbortController();

    const run = async () => {
      if (running) return;
      if (document.hidden) {
        timer = setTimeout(run, config.pollMs);
        return;
      }
      running = true;
      controller = new AbortController();
      try {
        const opts = { signal: controller.signal };
        const [m, a] = await Promise.all([
          plant
            ? api.machines.list(plant, opts)
            : { machines: [], serverTime: Date.now() },
          // District / state owners get the alerts of every mill in their area.
          api.alerts.list(viewer ? undefined : plant, opts),
        ]);
        if (cancelled) return;
        failures = 0;
        setLive({ machines: m.machines, alerts: a, serverTime: m.serverTime });
        setOffline(false);
        setStatus("ready");
      } catch (err) {
        if (cancelled || controller.signal.aborted) return;
        failures += 1;
        setOffline(true);
        setError(err.message);
        setStatus((s) => (s === "ready" ? s : "error"));
      } finally {
        running = false;
      }
      if (!cancelled) {
        timer = setTimeout(run, Math.min(config.pollMs * 2 ** failures, MAX_BACKOFF_MS));
      }
    };

    const onVisible = () => {
      if (document.hidden) return;
      clearTimeout(timer);
      run();
    };

    run();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [staticReady, plant, viewer, reloadKey, refreshKey]);

  const refresh = useCallback(() => setRefreshKey((n) => n + 1), []);
  const reload = useCallback(() => {
    setStatus("loading");
    setError("");
    setStaticReady(false);
    setReloadKey((n) => n + 1);
  }, []);

  const setPlant = useCallback(
    (name) => {
      setPlantState(name);
      if (!viewer) writePlant(name);
    },
    [viewer],
  );

  const renamePlant = useCallback(
    async (oldName, newName) => {
      const res = await api.plants.rename(oldName, newName);
      setPlants((list) => list.map((p) => (p === oldName ? res.name : p)));
      if (oldName === plant) {
        setPlantState(res.name);
        writePlant(res.name);
      }
      refresh();
      return res.name;
    },
    [plant, refresh],
  );
  const saveThreshold = useCallback(
    async (t) => {
      await api.thresholds.save(t);
      setThresholds(await api.thresholds.list());
      refresh();
    },
    [refresh],
  );
  const removeThreshold = useCallback(
    async (id) => {
      await api.thresholds.remove(id);
      setThresholds(await api.thresholds.list());
      refresh();
    },
    [refresh],
  );
  const saveMotorRating = useCallback(
    async (id, ratedKw) => {
      await api.machines.update(id, { ratedKw });
      refresh();
    },
    [refresh],
  );
  const saveMachineName = useCallback(
    async (id, patch) => {
      await api.machines.update(id, patch);
      refresh();
    },
    [refresh],
  );

  const alerts = useMemo(() => sortAlerts(live.alerts), [live.alerts]);
  const activeAlertCount = useMemo(
    () => alerts.filter((a) => a.status === "active").length,
    [alerts],
  );

  // An account with no mill (yet) has nothing to poll: it is ready, with an empty list.
  const noMill = staticReady && !plant && !viewer;
  const shownStatus = noMill && status === "loading" ? "ready" : status;
  const value = useMemo(
    () => ({
      plants,
      plant,
      setPlant,
      renamePlant,
      machines: live.machines,
      lastUpdate: live.serverTime,
      alerts,
      activeAlertCount,
      status: shownStatus,
      error,
      offline,
      reload,
      thresholds,
      saveThreshold,
      removeThreshold,
      saveMotorRating,
      saveMachineName,
    }),
    [
      plants,
      plant,
      setPlant,
      renamePlant,
      live,
      alerts,
      activeAlertCount,
      shownStatus,
      error,
      offline,
      reload,
      thresholds,
      saveThreshold,
      removeThreshold,
      saveMotorRating,
      saveMachineName,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useData() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useData must be used inside DataProvider");
  return c;
}
