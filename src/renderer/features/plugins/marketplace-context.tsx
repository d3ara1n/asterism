import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Listing, PackageDetail } from "@asterism-app/runtime/shared/marketplace";
import { runtime } from "../../runtime";

export interface MarketplaceState {
  plugins: Listing[] | null;
  byName: ReadonlyMap<string, Listing>;
  byId: ReadonlyMap<string, Listing>;
  pending: boolean;
  failed: boolean;
  refresh(): void;
  applyListing(listing: Listing): void;
}

const MarketplaceContext = createContext<MarketplaceState | null>(null);

export function MarketplaceProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const [plugins, setPlugins] = useState<Listing[] | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const reload = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    async function load(force: boolean) {
      setPending(true);
      setFailed(false);
      try {
        if (!force) {
          const cached = await runtime.marketplace({ type: "cached" });
          if (disposed) return;
          if (cached.ok && cached.kind === "catalog" && cached.plugins) {
            setPlugins(cached.plugins);
            if (cached.fresh) return;
          }
        }
        const result = await runtime.marketplace({ type: "refresh" });
        if (disposed) return;
        if (result.ok && result.kind === "catalog") setPlugins(result.plugins);
        else setFailed(true);
      } catch {
        if (!disposed) setFailed(true);
      } finally {
        if (!disposed) setPending(false);
      }
    }
    reload.current = () => { void load(true); };
    void load(false);
    return () => { disposed = true; reload.current = null; };
  }, [active]);

  const applyListing = useCallback((listing: Listing) => {
    setPlugins(current => current?.map(item => item.name === listing.name ? listing : item) ?? null);
  }, []);

  const value = useMemo<MarketplaceState>(() => ({
    plugins,
    byName: new Map((plugins ?? []).map(item => [item.name, item])),
    byId: new Map((plugins ?? []).map(item => [item.id, item])),
    pending,
    failed,
    refresh: () => reload.current?.(),
    applyListing,
  }), [plugins, pending, failed, applyListing]);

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

export function usePackageDetail(name: string | null): PackageDetailState {
  const { applyListing } = useMarketplace();
  const [detail, setDetail] = useState<PackageDetail | null>(null);
  const [pending, setPending] = useState(false);
  const [stale, setStale] = useState(false);
  const [failed, setFailed] = useState(false);
  const reload = useRef<(() => void) | null>(null);

  useEffect(() => {
    setDetail(null);
    if (!name) return;
    const pkgName = name;
    let disposed = false;

    async function read(refresh: boolean) {
      const result = await runtime.marketplace({ type: "detail", name: pkgName, refresh });
      if (disposed) return false;
      if (!result.ok || result.kind !== "detail") {
        setFailed(true);
        return false;
      }
      setDetail(result.detail);
      setStale(result.stale);
      if (result.listing) applyListing(result.listing);
      return !result.fresh && !result.stale;
    }

    async function load(force: boolean) {
      setPending(true);
      setFailed(false);
      setStale(false);
      try {
        const revalidate = await read(force);
        if (!force && revalidate && !disposed) await read(true);
      } catch {
        if (!disposed) setFailed(true);
      } finally {
        if (!disposed) setPending(false);
      }
    }

    reload.current = () => { void load(true); };
    void load(false);
    return () => { disposed = true; reload.current = null; };
  }, [name, applyListing]);

  const current = detail?.name === name ? detail : null;
  return {
    detail: current,
    loading: !!name && pending && !current,
    refreshing: pending && !!current,
    stale,
    failed,
    refresh: () => reload.current?.(),
  };
}
