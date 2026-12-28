import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Listing, PackageDetail } from "@asterism-app/runtime/shared/marketplace";
import { runtime } from "../../runtime";

export interface MarketplaceState {
  plugins: Listing[] | null;
  byName: ReadonlyMap<string, Listing>;
  byId: ReadonlyMap<string, Listing>;
  pending: boolean;
  failed: boolean;
  checkedAt: number | null;
  metricsUpdatedAt: string | null;
  refresh(): void;
  /** Reflect a freshly fetched package detail into the in-memory catalog immediately without waiting for a catalog reload. */
  applyDetail(detail: PackageDetail): void;
}

const MarketplaceContext = createContext<MarketplaceState | null>(null);

export function MarketplaceProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const [plugins, setPlugins] = useState<Listing[] | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [metricsUpdatedAt, setMetricsUpdatedAt] = useState<string | null>(null);
  const [refreshes, setRefreshes] = useState(0);
  const loadedOnce = useRef(false);

  useEffect(() => {
    if (!active && !loadedOnce.current) return;
    if (!active) return;
    let disposed = false;
    async function load() {
      setPending(true);
      setFailed(false);
      if (!refreshes) {
        const cached = await runtime.marketplace({ type: "cached" });
        if (disposed) return;
        if (cached.ok && cached.kind === "catalog" && cached.plugins) {
          loadedOnce.current = true;
          setPlugins(cached.plugins);
          setCheckedAt(cached.checkedAt);
          setMetricsUpdatedAt(cached.metricsUpdatedAt);
          if (cached.fresh) {
            setPending(false);
            return;
          }
        }
      }
      const result = await runtime.marketplace({ type: "refresh" });
      if (disposed) return;
      if (result.ok && result.kind === "catalog") {
        loadedOnce.current = true;
        setPlugins(result.plugins);
        setCheckedAt(result.checkedAt);
        setMetricsUpdatedAt(result.metricsUpdatedAt);
      } else {
        setFailed(true);
      }
      setPending(false);
    }
    void load();
    return () => { disposed = true; };
  }, [active, refreshes]);

  const refresh = useCallback(() => {
    setRefreshes(count => count + 1);
  }, []);

  const applyDetail = useCallback((detail: PackageDetail) => {
    setPlugins(current => {
      if (!current) return current;
      let changed = false;
      const next = current.map(item => {
        if (item.name !== detail.name) return item;
        changed = true;
        const links = { ...item.links, ...detail.links };
        const peers = Object.keys(detail.peers).length
          ? Object.fromEntries(Object.entries(detail.peers).filter(([key]) =>
              key === "@asterism-app/sdk" || key === "@asterism-app/builtin-api" || key.startsWith("@asterism-plugins/")))
          : item.peers;
        return {
          ...item,
          ...(detail.latest ? { version: detail.latest } : {}),
          ...(detail.publishedAt ? { publishedAt: detail.publishedAt } : {}),
          ...(detail.weeklyDownloads !== null ? { weeklyDownloads: detail.weeklyDownloads } : {}),
          ...(detail.license ? { license: detail.license } : {}),
          ...(Object.keys(links).length ? { links } : {}),
          ...(peers && Object.keys(peers).length ? { peers } : {}),
        };
      });
      return changed ? next : current;
    });
  }, []);

  const value = useMemo<MarketplaceState>(() => ({
    plugins,
    byName: new Map((plugins ?? []).map(item => [item.name, item])),
    byId: new Map((plugins ?? []).map(item => [item.id, item])),
    pending,
    failed,
    checkedAt,
    metricsUpdatedAt,
    refresh,
    applyDetail,
  }), [plugins, pending, failed, checkedAt, metricsUpdatedAt, refresh, applyDetail]);

  return <MarketplaceContext.Provider value={value}>{children}</MarketplaceContext.Provider>;
}

export function useMarketplace(): MarketplaceState {
  const value = useContext(MarketplaceContext);
  if (!value) throw new Error("Marketplace state requires MarketplaceProvider.");
  return value;
}

export interface PackageDetailState {
  detail: PackageDetail | null;
  loading: boolean;
  refreshing: boolean;
  stale: boolean;
  failed: boolean;
  refresh(): void;
}

/** Cache-first package detail reader with background revalidation when stale and manual refresh support. */
export function usePackageDetail(name: string | null): PackageDetailState {
  const { applyDetail } = useMarketplace();
  const [detail, setDetail] = useState<PackageDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!name) {
      setDetail(null);
      setLoading(false);
      setRefreshing(false);
      setStale(false);
      setFailed(false);
      return;
    }
    const pkgName = name;
    let disposed = false;

    async function load() {
      setFailed(false);
      setStale(false);
      const force = attempt > 0;
      if (!force) {
        setLoading(true);
        const cached = await runtime.marketplace({ type: "detail", name: pkgName });
        if (disposed) return;
        if (cached.ok && cached.kind === "detail") {
          setDetail(cached.detail);
          setStale(cached.stale);
          applyDetail(cached.detail);
          setLoading(false);
          if (cached.fresh) return;
          setRefreshing(true);
        }
      } else {
        setRefreshing(true);
      }

      const fresh = await runtime.marketplace({ type: "detail", name: pkgName, refresh: true });
      if (disposed) return;
      if (fresh.ok && fresh.kind === "detail") {
        setDetail(fresh.detail);
        setStale(fresh.stale);
        applyDetail(fresh.detail);
      } else {
        setFailed(true);
      }
      setLoading(false);
      setRefreshing(false);
    }

    void load();
    return () => { disposed = true; };
  }, [name, attempt, applyDetail]);

  const refresh = useCallback(() => {
    setAttempt(count => count + 1);
  }, []);

  return { detail, loading, refreshing, stale, failed, refresh };
}
