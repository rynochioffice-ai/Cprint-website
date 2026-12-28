'use client';

import { useState, useEffect, useMemo } from 'react';
import { Product, Category, Order, CartItem, WebsiteSettings } from './types';
import { PRODUCTS, CATEGORIES, SAMPLE_ORDERS, INITIAL_SETTINGS } from './mockData';
import { getBaselineRatingStats } from './ratingDefaults';
import { supabase } from './supabase';
import { computeCartTotals, DEFAULT_PRICING_RULES, normalizeCouponCode, VALID_COUPONS } from './pricing';

const CART_STORAGE_KEY = 'rynochi_cart_items_v1';
const COUPON_STORAGE_KEY = 'rynochi_coupon_v1';
const ORDERS_STORAGE_KEY = 'rynochi_orders_v1';
const PRODUCTS_STORAGE_KEY = 'rynochi_products_v3';
const CATEGORIES_STORAGE_KEY = 'rynochi_categories_v4';
const SETTINGS_STORAGE_KEY = 'rynochi_settings_v1';

// Module-level shared memory cache + in-flight request deduplication
// Eliminates redundant /api/products & WebSocket storms across Navbar, Footer, Category & Product cards
const CACHE_TTL_MS = 30_000;
let memoryProducts: Product[] | null = null;
let memoryProductsAt = 0;
let inFlightProductsPromise: Promise<Product[] | null> | null = null;
let productsRealtimeBound = false;

let memoryCategories: Category[] | null = null;
let memoryCategoriesAt = 0;
let inFlightCategoriesPromise: Promise<Category[] | null> | null = null;
let categoriesRealtimeBound = false;

let memorySettings: WebsiteSettings | null = null;
let memorySettingsAt = 0;
let inFlightSettingsPromise: Promise<WebsiteSettings | null> | null = null;
let settingsRealtimeBound = false;

export function getStoredCoupon(): string {
  if (typeof window === 'undefined') return '';
  try {
    return normalizeCouponCode(localStorage.getItem(COUPON_STORAGE_KEY) || '');
  } catch {
    return '';
  }
}

export function saveStoredCoupon(code: string): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized = normalizeCouponCode(code);
    if (normalized) {
      localStorage.setItem(COUPON_STORAGE_KEY, normalized);
    } else {
      localStorage.removeItem(COUPON_STORAGE_KEY);
    }
    window.dispatchEvent(new Event('rynochi-cart-updated'));
  } catch (e) {
    console.error('Failed to save coupon to storage', e);
  }
}

export function getStoredCart(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item: any) => item && item.product && typeof item.product === 'object')
      .map((item: any) => ({
        ...item,
        id: item.id || `item_${Date.now()}`,
        productId: item.productId || item.product?.id || '',
        variantId: item.variantId || '',
        quantity: Math.max(1, Number(item.quantity) || 1),
        unitPrice: Number(item.unitPrice) || Number(item.product?.basePrice) || 0,
        customizationCharges: Number(item.customizationCharges) || 0,
        totalPrice: Number(item.totalPrice) || 0,
        product: sanitizeProduct(item.product),
      }));
  } catch (e) {
    console.error('Failed to load cart from storage', e);
    return [];
  }
}

export function saveStoredCart(items: CartItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new Event('rynochi-cart-updated'));
  } catch (e) {
    console.error('Failed to save cart to storage', e);
  }
}

export function getStoredOrders(): Order[] {
  if (typeof window === 'undefined') return SAMPLE_ORDERS;
  try {
    const raw = localStorage.getItem(ORDERS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(SAMPLE_ORDERS));
      return SAMPLE_ORDERS;
    }
    return JSON.parse(raw);
  } catch (e) {
    return SAMPLE_ORDERS;
  }
}

export function saveStoredOrders(orders: Order[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(orders));
    window.dispatchEvent(new Event('rynochi-orders-updated'));
  } catch (e) {
    console.error('Failed to save orders to storage', e);
  }
}

function sanitizeProduct(p: any): Product {
  let images: string[] = ['/images/products-optimized/1.png'];
  if (Array.isArray(p?.images) && p.images.length > 0) {
    images = p.images.filter((img: any) => typeof img === 'string' && img.trim().length > 0);
  } else if (typeof p?.images === 'string' && p.images.trim().length > 0) {
    try {
      const parsed = JSON.parse(p.images);
      if (Array.isArray(parsed)) {
        images = parsed.filter((img: any) => typeof img === 'string' && img.trim().length > 0);
      } else {
        images = [p.images.trim()];
      }
    } catch {
      images = [p.images.trim()];
    }
  }
  if (images.length === 0) {
    images = ['/images/products-optimized/1.png'];
  }

  const fallbackId = p?.id || `prod_${Date.now()}`;
  const hasExplicitStats = Number(p?.reviewCount) > 0 && Number(p?.rating) > 0;
  const baseline = hasExplicitStats ? null : getBaselineRatingStats(fallbackId);

  return {
    ...p,
    id: fallbackId,
    name: p?.name || 'Personalized Luxury Item',
    slug: p?.slug || 'product',
    sku: p?.sku || 'RYN-ITEM',
    shortDescription: p?.shortDescription || '',
    description: p?.description || '',
    categoryId: p?.categoryId || 'cat-keychain',
    categoryName: p?.categoryName || 'Keychain',
    basePrice: Number(p?.basePrice) || 999,
    discountPrice: p?.discountPrice ? Number(p?.discountPrice) : undefined,
    stock: Number(p?.stock) || 50,
    minOrderQty: Number(p?.minOrderQty) || 1,
    isCustomizable: Boolean(p?.isCustomizable !== false),
    isFeatured: Boolean(p?.isFeatured),
    isBestseller: Boolean(p?.isBestseller),
    isNewArrival: Boolean(p?.isNewArrival),
    isActive: Boolean(p?.isActive !== false),
    rating: hasExplicitStats ? Number(p.rating) : baseline?.baseRating,
    reviewCount: hasExplicitStats ? Number(p.reviewCount) : baseline?.baseCount,
    images,
  };
}

export function getStoredProducts(): Product[] {
  if (memoryProducts && memoryProducts.length > 0) return memoryProducts;
  if (typeof window === 'undefined') return PRODUCTS;
  try {
    const raw = localStorage.getItem(PRODUCTS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(PRODUCTS));
      memoryProducts = PRODUCTS;
      return PRODUCTS;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return PRODUCTS;
    const sanitized = parsed.map(sanitizeProduct);
    memoryProducts = sanitized;
    return sanitized;
  } catch (e) {
    return PRODUCTS;
  }
}

export function saveStoredProducts(products: Product[]): void {
  memoryProducts = products;
  memoryProductsAt = Date.now();
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(products));
    window.dispatchEvent(new Event('rynochi-products-updated'));
  } catch (e) {
    console.error('Failed to save products to storage', e);
  }
}

export function getStoredCategories(): Category[] {
  if (memoryCategories && memoryCategories.length > 0) return memoryCategories;
  if (typeof window === 'undefined') return CATEGORIES;
  try {
    const raw = localStorage.getItem(CATEGORIES_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(CATEGORIES));
      memoryCategories = CATEGORIES;
      return CATEGORIES;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.some((c: any) => c?.id === 'cat-keychain' || c?.slug === 'keychain')) {
      localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(CATEGORIES));
      memoryCategories = CATEGORIES;
      return CATEGORIES;
    }
    const mapped = parsed.map((c: any) => ({
      id: c?.id || `cat-${Date.now()}`,
      name: c?.name || 'Collection',
      slug: c?.slug || 'collection',
      description: c?.description || '',
      imageUrl: c?.imageUrl || '/images/products-optimized/1.png',
      productCount: Number(c?.productCount || 0),
      displayOrder: Number(c?.displayOrder || 0),
      isActive: Boolean(c?.isActive !== false),
    }));
    memoryCategories = mapped;
    return mapped;
  } catch (e) {
    return CATEGORIES;
  }
}

export function saveStoredCategories(categories: Category[]): void {
  memoryCategories = categories;
  memoryCategoriesAt = Date.now();
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(categories));
    window.dispatchEvent(new Event('rynochi-categories-updated'));
  } catch (e) {
    console.error('Failed to save categories to storage', e);
  }
}

export function getStoredSettings(): WebsiteSettings {
  if (memorySettings) return memorySettings;
  if (typeof window === 'undefined') return INITIAL_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(INITIAL_SETTINGS));
      memorySettings = INITIAL_SETTINGS;
      return INITIAL_SETTINGS;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return INITIAL_SETTINGS;
    const merged: WebsiteSettings = {
      ...INITIAL_SETTINGS,
      ...parsed,
      socialLinks: {
        ...INITIAL_SETTINGS.socialLinks,
        ...((parsed && parsed.socialLinks) || {}),
      },
    };
    memorySettings = merged;
    return merged;
  } catch (e) {
    return INITIAL_SETTINGS;
  }
}

export function saveStoredSettings(settings: WebsiteSettings): void {
  memorySettings = settings;
  memorySettingsAt = Date.now();
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new Event('rynochi-settings-updated'));
  } catch (e) {
    console.error('Failed to save settings to storage', e);
  }
}

async function fetchSharedProducts(force = false): Promise<Product[] | null> {
  const now = Date.now();
  if (!force && memoryProducts && now - memoryProductsAt < CACHE_TTL_MS) {
    return memoryProducts;
  }
  if (!force && inFlightProductsPromise) {
    return inFlightProductsPromise;
  }

  inFlightProductsPromise = fetch(force ? `/api/products?_t=${now}` : '/api/products', {
    cache: force ? 'no-store' : 'default',
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data?.products && Array.isArray(data.products) && data.products.length > 0) {
        const sanitized = data.products.map(sanitizeProduct);
        saveStoredProducts(sanitized);
        return sanitized;
      }
      return null;
    })
    .catch((err) => {
      console.warn('Live products fetch error:', err);
      return null;
    })
    .finally(() => {
      inFlightProductsPromise = null;
    });

  return inFlightProductsPromise;
}

export function refreshSharedProducts(): Promise<Product[] | null> {
  return fetchSharedProducts(true);
}

export function updateProductRatingInCache(
  productId: string,
  rating: number,
  reviewCount: number
): void {
  const current = getStoredProducts();
  if (!Array.isArray(current) || current.length === 0) return;
  const updated = current.map((p) =>
    p.id === productId ? { ...p, rating, reviewCount } : p
  );
  saveStoredProducts(updated);
}

function ensureProductsRealtime() {
  if (productsRealtimeBound || typeof window === 'undefined') return;
  productsRealtimeBound = true;
  try {
    supabase
      .channel('shared-storefront-products')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'products' },
        () => {
          fetchSharedProducts(true);
        }
      )
      .subscribe();
  } catch {
    productsRealtimeBound = false;
  }
}

async function fetchSharedCategories(force = false): Promise<Category[] | null> {
  const now = Date.now();
  if (!force && memoryCategories && now - memoryCategoriesAt < CACHE_TTL_MS) {
    return memoryCategories;
  }
  if (!force && inFlightCategoriesPromise) {
    return inFlightCategoriesPromise;
  }

  inFlightCategoriesPromise = Promise.resolve(
    supabase
      .from('categories')
      .select('*')
      .eq('is_active', true)
      .order('display_order')
  )
    .then(({ data, error }) => {
      if (!error && data && data.length > 0) {
        const mapped: Category[] = data.map((c: any) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          description: c.description || '',
          imageUrl: c.image_url || '/images/products-optimized/1.png',
          productCount: c.product_count || 0,
          displayOrder: Number(c.display_order || 0),
          isActive: Boolean(c.is_active !== false),
        }));
        saveStoredCategories(mapped);
        return mapped;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inFlightCategoriesPromise = null;
    });

  return inFlightCategoriesPromise;
}

function ensureCategoriesRealtime() {
  if (categoriesRealtimeBound || typeof window === 'undefined') return;
  categoriesRealtimeBound = true;
  try {
    supabase
      .channel('shared-storefront-categories')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'categories' },
        () => {
          fetchSharedCategories(true);
        }
      )
      .subscribe();
  } catch {
    categoriesRealtimeBound = false;
  }
}

async function fetchSharedSettings(force = false): Promise<WebsiteSettings | null> {
  const now = Date.now();
  if (!force && memorySettings && now - memorySettingsAt < CACHE_TTL_MS) {
    return memorySettings;
  }
  if (!force && inFlightSettingsPromise) {
    return inFlightSettingsPromise;
  }

  inFlightSettingsPromise = Promise.resolve(
    supabase
      .from('store_settings')
      .select('*')
      .eq('id', 'default')
      .maybeSingle()
  )
    .then(({ data, error }) => {
      if (!error && data) {
        const mapped: WebsiteSettings = {
          businessName: data.business_name || 'RYNOCHI',
          logoUrl: data.logo_url || '/images/brand/rynochi-gold-logo.png',
          announcementText: data.announcement_text || '',
          announcementActive: data.announcement_active !== false,
          whatsappNumber: data.whatsapp_number || '917277338436',
          supportEmail: data.support_email || 'rynochioffice@gmail.com',
          supportPhone: data.support_phone || '+91 72773 38436',
          officeAddress: data.office_address || '',
          shippingFee: Number(data.shipping_fee || 99),
          freeShippingThreshold: Number(data.free_shipping_threshold || 999),
          taxRatePercent: Number(data.tax_rate_percent || 18),
          razorpayEnabled: data.razorpay_enabled !== false,
          codEnabled: data.cod_enabled === true,
          socialLinks: data.social_links || INITIAL_SETTINGS.socialLinks,
        };
        saveStoredSettings(mapped);
        return mapped;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inFlightSettingsPromise = null;
    });

  return inFlightSettingsPromise;
}

export function refreshSharedSettings(): Promise<WebsiteSettings | null> {
  return fetchSharedSettings(true);
}

function ensureSettingsRealtime() {
  if (settingsRealtimeBound || typeof window === 'undefined') return;
  settingsRealtimeBound = true;
  try {
    supabase
      .channel('shared-storefront-settings')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'store_settings' },
        () => {
          fetchSharedSettings(true);
        }
      )
      .subscribe();
  } catch {
    settingsRealtimeBound = false;
  }
}

let globalCartOpen = false;

function setCartDrawerOpen(open: boolean | ((prev: boolean) => boolean)) {
  const next = typeof open === 'function' ? open(globalCartOpen) : Boolean(open);
  globalCartOpen = next;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('rynochi-cart-open-changed'));
  }
}

// React Hook for Cart
export function useCart() {
  const [items, setItems] = useState<CartItem[]>([]);
  const [couponCode, setCouponCode] = useState<string>('');
  const [pricingRules, setPricingRules] = useState(DEFAULT_PRICING_RULES);
  const [isOpen, setIsOpenState] = useState<boolean>(globalCartOpen);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    setItems(getStoredCart());
    setCouponCode(getStoredCoupon());
    setIsOpenState(globalCartOpen);
    const storedSettings = getStoredSettings();
    setPricingRules({
      shippingFee: Number(storedSettings.shippingFee ?? DEFAULT_PRICING_RULES.shippingFee),
      freeShippingThreshold: Number(
        storedSettings.freeShippingThreshold ?? DEFAULT_PRICING_RULES.freeShippingThreshold
      ),
      taxRatePercent: Number(storedSettings.taxRatePercent ?? DEFAULT_PRICING_RULES.taxRatePercent),
    });
    setIsLoaded(true);

    const handleUpdate = () => {
      setItems(getStoredCart());
      setCouponCode(getStoredCoupon());
    };

    const handleOpenChange = () => {
      setIsOpenState(globalCartOpen);
    };

    const handleSettingsUpdate = () => {
      const next = getStoredSettings();
      setPricingRules({
        shippingFee: Number(next.shippingFee ?? DEFAULT_PRICING_RULES.shippingFee),
        freeShippingThreshold: Number(
          next.freeShippingThreshold ?? DEFAULT_PRICING_RULES.freeShippingThreshold
        ),
        taxRatePercent: Number(next.taxRatePercent ?? DEFAULT_PRICING_RULES.taxRatePercent),
      });
    };

    window.addEventListener('rynochi-cart-updated', handleUpdate);
    window.addEventListener('rynochi-cart-open-changed', handleOpenChange);
    window.addEventListener('rynochi-settings-updated', handleSettingsUpdate);
    return () => {
      window.removeEventListener('rynochi-cart-updated', handleUpdate);
      window.removeEventListener('rynochi-cart-open-changed', handleOpenChange);
      window.removeEventListener('rynochi-settings-updated', handleSettingsUpdate);
    };
  }, []);

  const addItem = (item: CartItem) => {
    const current = getStoredCart();
    const existingIndex = current.findIndex(
      (i) =>
        i.productId === item.productId &&
        i.variantId === item.variantId &&
        JSON.stringify(i.customization) === JSON.stringify(item.customization)
    );

    let updated: CartItem[];
    if (existingIndex > -1) {
      updated = [...current];
      updated[existingIndex].quantity += item.quantity;
      updated[existingIndex].totalPrice =
        (updated[existingIndex].unitPrice + updated[existingIndex].customizationCharges) *
        updated[existingIndex].quantity;
    } else {
      updated = [item, ...current];
    }

    saveStoredCart(updated);
    setItems(updated);
    setCartDrawerOpen(true);
  };

  const updateQuantity = (id: string, delta: number) => {
    const current = getStoredCart();
    const updated = current
      .map((item) => {
        if (item.id === id) {
          const newQty = item.quantity + delta;
          if (newQty <= 0) return null;
          return {
            ...item,
            quantity: newQty,
            totalPrice: (item.unitPrice + item.customizationCharges) * newQty,
          };
        }
        return item;
      })
      .filter(Boolean) as CartItem[];

    saveStoredCart(updated);
    setItems(updated);
  };

  const removeItem = (id: string) => {
    const current = getStoredCart();
    const updated = current.filter((i) => i.id !== id);
    if (updated.length === 0) {
      saveStoredCoupon('');
      setCouponCode('');
    }
    saveStoredCart(updated);
    setItems(updated);
  };

  const removeItems = (ids: string[]) => {
    if (!Array.isArray(ids) || ids.length === 0) return;
    const idSet = new Set(ids);
    const current = getStoredCart();
    const updated = current.filter((i) => !idSet.has(i.id));
    if (updated.length === 0) {
      saveStoredCoupon('');
      setCouponCode('');
    }
    saveStoredCart(updated);
    setItems(updated);
  };

  const clearCart = () => {
    saveStoredCart([]);
    saveStoredCoupon('');
    setItems([]);
    setCouponCode('');
  };

  const applyCoupon = (rawCode: string): { valid: boolean; error?: string } => {
    const normalized = normalizeCouponCode(rawCode);
    if (!normalized || !VALID_COUPONS[normalized]) {
      return { valid: false, error: 'Invalid coupon code. Try "RYNOCHI10"' };
    }
    saveStoredCoupon(normalized);
    setCouponCode(normalized);
    return { valid: true };
  };

  const removeCoupon = () => {
    saveStoredCoupon('');
    setCouponCode('');
  };

  const totalItemCount = (items || []).reduce((sum, item) => sum + (Number(item?.quantity) || 0), 0);
  const {
    subtotal,
    customizationTotal,
    discountAmount,
    appliedCoupon,
    shippingFee,
    taxAmount,
    finalTotal,
  } = computeCartTotals(items || [], couponCode, pricingRules);

  return {
    items,
    isLoaded,
    isOpen,
    setIsOpen: setCartDrawerOpen,
    addItem,
    updateQuantity,
    removeItem,
    removeItems,
    clearCart,
    couponCode: appliedCoupon || '',
    applyCoupon,
    removeCoupon,
    discountAmount,
    subtotal,
    customizationTotal,
    shippingFee,
    freeShippingThreshold: pricingRules.freeShippingThreshold,
    taxAmount,
    finalTotal,
    totalItemCount,
  };
}

// -------------------------------------------------------------
// Deduplicated Realtime Storefront Hooks
// -------------------------------------------------------------

export function useLiveProducts(filterCategory?: string, initialData?: Product[]) {
  const [products, setProducts] = useState<Product[]>(
    initialData && initialData.length > 0 ? initialData : memoryProducts || PRODUCTS
  );

  useEffect(() => {
    const localList = getStoredProducts();
    if (localList && localList.length > 0) {
      setProducts(localList);
    }

    fetchSharedProducts(false).then((fresh) => {
      if (fresh && fresh.length > 0) {
        setProducts(fresh);
      }
    });

    ensureProductsRealtime();

    const handleUpdate = () => {
      setProducts(getStoredProducts());
    };
    window.addEventListener('rynochi-products-updated', handleUpdate);
    return () => {
      window.removeEventListener('rynochi-products-updated', handleUpdate);
    };
  }, []);

  const filtered = useMemo(() => {
    if (!filterCategory || filterCategory === 'all') return products;
    return products.filter((p) => p.categoryId === filterCategory);
  }, [products, filterCategory]);

  return {
    products: filtered,
    allProducts: products,
    isLoading: false,
  };
}

export function useLiveProduct(slugOrId: string, initialProduct?: Product) {
  const [product, setProduct] = useState<Product | null>(
    initialProduct ||
      (memoryProducts || PRODUCTS).find((p) => p.slug === slugOrId || p.id === slugOrId) ||
      null
  );

  useEffect(() => {
    if (!slugOrId) return;

    const syncFromStore = () => {
      const list = getStoredProducts();
      const match = list.find((p) => p.slug === slugOrId || p.id === slugOrId);
      if (match) setProduct(match);
    };

    // Immediate in-memory match (0ms)
    syncFromStore();

    // Reuse shared catalog fetch if stale (>30s), avoiding duplicate per-product requests unless missing
    const existingList = getStoredProducts();
    const hasMatch = existingList.some((p) => p.slug === slugOrId || p.id === slugOrId);

    if (!hasMatch) {
      fetch(`/api/products/${encodeURIComponent(slugOrId)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.product) {
            const sanitized = sanitizeProduct(data.product);
            setProduct(sanitized);
            const list = getStoredProducts();
            const updated = [...list.filter((p) => p.id !== sanitized.id), sanitized];
            saveStoredProducts(updated);
          }
        })
        .catch(() => {});
    } else {
      fetchSharedProducts(false).then((fresh) => {
        if (fresh) {
          const match = fresh.find((p) => p.slug === slugOrId || p.id === slugOrId);
          if (match) setProduct(match);
        }
      });
    }

    ensureProductsRealtime();

    const handleUpdate = () => syncFromStore();
    window.addEventListener('rynochi-products-updated', handleUpdate);
    return () => {
      window.removeEventListener('rynochi-products-updated', handleUpdate);
    };
  }, [slugOrId]);

  return { product };
}

export function useLiveCategories() {
  const [categories, setCategories] = useState<Category[]>(memoryCategories || CATEGORIES);

  useEffect(() => {
    setCategories(getStoredCategories());

    fetchSharedCategories(false).then((fresh) => {
      if (fresh && fresh.length > 0) {
        setCategories(fresh);
      }
    });

    ensureCategoriesRealtime();

    const handleUpdate = () => setCategories(getStoredCategories());
    window.addEventListener('rynochi-categories-updated', handleUpdate);
    return () => {
      window.removeEventListener('rynochi-categories-updated', handleUpdate);
    };
  }, []);

  return { categories };
}

export function useLiveSettings() {
  const [settings, setSettings] = useState<WebsiteSettings>(memorySettings || INITIAL_SETTINGS);

  useEffect(() => {
    setSettings(getStoredSettings());

    fetchSharedSettings(false).then((fresh) => {
      if (fresh) {
        setSettings(fresh);
      }
    });

    ensureSettingsRealtime();

    const handleUpdate = () => setSettings(getStoredSettings());
    window.addEventListener('rynochi-settings-updated', handleUpdate);
    return () => {
      window.removeEventListener('rynochi-settings-updated', handleUpdate);
    };
  }, []);

  return { settings };
}
