import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { priceListsService } from "@/services/price-lists.service";
import { productsService } from "@/services/products.service";
import type { PriceList, Product, ProductBarcode } from "@/types/entities";
import { storageKeys } from "@/utils/local-storage";
import { resolveProductImageUrl } from "@/utils/product-image.utils";

const normalizeBarcode = (value: string | null | undefined): string =>
  (value ?? "").trim().replace(/\s+/g, "");

const sortByName = (rows: Product[]): Product[] =>
  [...rows].sort((a, b) => a.name.localeCompare(b.name));

const CATALOG_IDB_NAME = "pos-v2-catalog-cache";
const CATALOG_IDB_STORE = "catalog";

const openCatalogDb = (): Promise<IDBDatabase | null> => {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(CATALOG_IDB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(CATALOG_IDB_STORE)) {
          db.createObjectStore(CATALOG_IDB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

const indexedDbCatalogStorage: StateStorage = {
  getItem: async (name: string): Promise<string | null> => {
    const db = await openCatalogDb();
    if (db) {
      const fromIdb = await new Promise<string | null>((resolve) => {
        try {
          const tx = db.transaction(CATALOG_IDB_STORE, "readonly");
          const req = tx.objectStore(CATALOG_IDB_STORE).get(name);
          req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (fromIdb !== null) return fromIdb;
    }

    // Migración única desde localStorage si existía caché previa (y limpieza para liberar cuota de 5MB)
    try {
      const legacy = window.localStorage.getItem(name);
      if (legacy && db) {
        await indexedDbCatalogStorage.setItem(name, legacy);
        window.localStorage.removeItem(name);
      }
      return legacy;
    } catch {
      return null;
    }
  },
  setItem: async (name: string, value: string): Promise<void> => {
    const db = await openCatalogDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(CATALOG_IDB_STORE, "readwrite");
          tx.objectStore(CATALOG_IDB_STORE).put(value, name);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
      try {
        window.localStorage.removeItem(name);
      } catch {
        // ignore
      }
      return;
    }
    try {
      window.localStorage.setItem(name, value);
    } catch (err) {
      console.warn("No se pudo persistir el catálogo en localStorage", err);
    }
  },
  removeItem: async (name: string): Promise<void> => {
    const db = await openCatalogDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(CATALOG_IDB_STORE, "readwrite");
          tx.objectStore(CATALOG_IDB_STORE).delete(name);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    }
    try {
      window.localStorage.removeItem(name);
    } catch {
      // ignore
    }
  },
};

interface ProductsCatalogState {
  products: Product[];
  allBarcodes: ProductBarcode[];
  primaryBarcodes: Record<string, string>;
  priceLists: PriceList[];
  loadedTenantId: string | null;
  lastLoadedAt: number | null;
  isLoading: boolean;
  isBackgroundRefreshing: boolean;
  error: string | null;

  loadCatalog: (tenantId: string, force?: boolean) => Promise<void>;
  upsertProduct: (product: Product) => void;
  removeProduct: (productId: string) => void;
  patchPrimaryBarcode: (productId: string, barcode: string) => void;
  updateProductStock: (productId: string, newStock: number) => void;
  clearCatalog: () => void;
}

export const useProductsStore = create<ProductsCatalogState>()(
  persist(
    (set, get) => ({
      products: [],
      allBarcodes: [],
      primaryBarcodes: {},
      priceLists: [],
      loadedTenantId: null,
      lastLoadedAt: null,
      isLoading: false,
      isBackgroundRefreshing: false,
      error: null,

      loadCatalog: async (tenantId: string, force = false) => {
        if (!tenantId) {
          get().clearCatalog();
          return;
        }

        const CATALOG_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutos de vigencia de cache
        const state = get();
        const isSameTenant = state.loadedTenantId === tenantId;
        const hasData = state.products.length > 0;
        const isFresh = Boolean(state.lastLoadedAt && Date.now() - state.lastLoadedAt < CATALOG_CACHE_TTL_MS);

        // Si ya tenemos datos en memoria para el mismo tenant, estan vigentes y no se forzo recarga:
        // CERO consumo de red / egress
        if (isSameTenant && hasData && !force && isFresh) {
          return;
        }

        // Si ya tenemos datos pero expiro la ventana de frescura: revalidar en segundo plano
        if (isSameTenant && hasData && !force) {
          set({ isBackgroundRefreshing: true });
        } else {
          set({ isLoading: true, error: null });
        }

    try {
      const [list, barcodes, lists] = await Promise.all([
        productsService.getAllByTenant(tenantId),
        productsService.getBarcodesByTenant(tenantId),
        priceListsService.getAllByTenant(tenantId),
      ]);

      const barcodeMap: Record<string, string> = {};
      const activeBarcodes: ProductBarcode[] = [];

      for (const barcode of barcodes) {
        if (!barcode.barcode || !barcode.product_id) continue;
        if (barcode.is_primary || !barcodeMap[barcode.product_id]) {
          barcodeMap[barcode.product_id] = barcode.barcode;
        }
        activeBarcodes.push(barcode);
      }

      for (const product of list) {
        if (!barcodeMap[product.id] && product.code) {
          barcodeMap[product.id] = product.code;
        }
      }

      // Herencia inteligente (Opción B): los productos sin foto propia heredan automáticamente
      // la foto oficial del Catálogo Maestro Global de Cloudflare R2 sin tocar otros datos del tenant.
      const enrichedProducts = list.map((product) => {
        if (product.image_url && product.image_url.trim()) return product;
        const barcode = barcodeMap[product.id] || product.code;
        const inheritedUrl = resolveProductImageUrl(null, barcode);
        return inheritedUrl ? { ...product, image_url: inheritedUrl } : product;
      });

      set({
        products: sortByName(enrichedProducts),
        allBarcodes: activeBarcodes,
        primaryBarcodes: barcodeMap,
        priceLists: lists.sort((a, b) => a.name.localeCompare(b.name)),
        loadedTenantId: tenantId,
        lastLoadedAt: Date.now(),
        isLoading: false,
        isBackgroundRefreshing: false,
        error: null,
      });
    } catch {
      set({
        isLoading: false,
        isBackgroundRefreshing: false,
        error: "No se pudieron cargar los productos",
      });
    }
  },

  upsertProduct: (product: Product) => {
    set((state) => {
      const barcode = state.primaryBarcodes[product.id] || product.code;
      const safeProduct = {
        ...product,
        image_url: resolveProductImageUrl(product.image_url, barcode),
      };
      const withoutCurrent = state.products.filter((item) => item.id !== safeProduct.id);
      return {
        products: sortByName([...withoutCurrent, safeProduct]),
      };
    });
  },

  removeProduct: (productId: string) => {
    set((state) => {
      const nextPrimary = { ...state.primaryBarcodes };
      delete nextPrimary[productId];

      return {
        products: state.products.filter((item) => item.id !== productId),
        primaryBarcodes: nextPrimary,
        allBarcodes: state.allBarcodes.filter((row) => row.product_id !== productId),
      };
    });
  },

  patchPrimaryBarcode: (productId: string, barcodeValue: string) => {
    const normalized = normalizeBarcode(barcodeValue);

    set((state) => {
      const nextPrimary = { ...state.primaryBarcodes };
      if (!normalized) {
        delete nextPrimary[productId];
      } else {
        nextPrimary[productId] = normalized;
      }

      // Cada producto tiene un único código de barra: eliminar cualquier código previo de este producto
      const filtered = state.allBarcodes.filter((row) => row.product_id !== productId);

      const nextAll = normalized
        ? [
            ...filtered,
            {
              id: `temp-${productId}`,
              tenant_id: state.loadedTenantId ?? "",
              product_id: productId,
              barcode: normalized,
              is_primary: true,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
          ]
        : filtered;

      return {
        primaryBarcodes: nextPrimary,
        allBarcodes: nextAll,
      };
    });
  },

  updateProductStock: (productId: string, newStock: number) => {
    set((state) => ({
      products: state.products.map((item) =>
        item.id === productId
          ? { ...item, stock_current: newStock, stock: newStock }
          : item
      ),
    }));
  },

      clearCatalog: () => {
        set({
          products: [],
          allBarcodes: [],
          primaryBarcodes: {},
          priceLists: [],
          loadedTenantId: null,
          lastLoadedAt: null,
          isLoading: false,
          isBackgroundRefreshing: false,
          error: null,
        });
      },
    }),
    {
      name: storageKeys.productsCatalog,
      storage: createJSONStorage(() => indexedDbCatalogStorage),
      partialize: (state) => ({
        products: state.products,
        allBarcodes: state.allBarcodes,
        primaryBarcodes: state.primaryBarcodes,
        priceLists: state.priceLists,
        loadedTenantId: state.loadedTenantId,
        lastLoadedAt: state.lastLoadedAt,
      }),
    }
  )
);
