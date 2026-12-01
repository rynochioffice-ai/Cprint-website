import { PRODUCTS, INITIAL_SETTINGS } from './mockData';
import { supabaseAdmin, isSupabaseConfigured } from './supabase';
import { computeCartTotals, DEFAULT_PRICING_RULES, PricingRules } from './pricing';
import { OrderItem, Product } from './types';

export interface ServerStoreSettings {
  shippingFee: number;
  freeShippingThreshold: number;
  taxRatePercent: number;
  razorpayEnabled: boolean;
  codEnabled: boolean;
}

export async function getAuthoritativeSettings(): Promise<ServerStoreSettings> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabaseAdmin
        .from('store_settings')
        .select('shipping_fee, free_shipping_threshold, tax_rate_percent, razorpay_enabled, cod_enabled')
        .eq('id', 'default')
        .maybeSingle();

      if (!error && data) {
        return {
          shippingFee: Number(data.shipping_fee ?? DEFAULT_PRICING_RULES.shippingFee),
          freeShippingThreshold: Number(
            data.free_shipping_threshold ?? DEFAULT_PRICING_RULES.freeShippingThreshold
          ),
          taxRatePercent: Number(data.tax_rate_percent ?? DEFAULT_PRICING_RULES.taxRatePercent),
          razorpayEnabled: data.razorpay_enabled !== false,
          codEnabled: data.cod_enabled !== false,
        };
      }
    } catch (err) {
      console.warn('Authoritative settings fetch fallback:', err);
    }
  }

  return {
    shippingFee: INITIAL_SETTINGS.shippingFee,
    freeShippingThreshold: INITIAL_SETTINGS.freeShippingThreshold,
    taxRatePercent: INITIAL_SETTINGS.taxRatePercent,
    razorpayEnabled: INITIAL_SETTINGS.razorpayEnabled,
    codEnabled: INITIAL_SETTINGS.codEnabled,
  };
}

interface CatalogLookupResult {
  id: string;
  name: string;
  sku: string;
  basePrice: number;
  discountPrice?: number;
  additionalCustomizationFee: number;
  stock: number;
  isActive: boolean;
  imageUrl: string;
  variants: Array<{ id: string; priceAdjustment?: number; sku?: string; imageUrl?: string }>;
}

async function fetchCatalogProductsMap(productIds: string[]): Promise<Map<string, CatalogLookupResult>> {
  const map = new Map<string, CatalogLookupResult>();

  // Seed with built-in catalog as baseline fallback
  for (const p of PRODUCTS) {
    if (productIds.includes(p.id)) {
      map.set(p.id, {
        id: p.id,
        name: p.name,
        sku: p.sku,
        basePrice: Number(p.basePrice),
        discountPrice: p.discountPrice ? Number(p.discountPrice) : undefined,
        additionalCustomizationFee: Number(p.additionalCustomizationFee || 0),
        stock: Number(p.stock ?? 0),
        isActive: p.isActive !== false,
        imageUrl: p.images?.[0] || '/images/products-optimized/1.png',
        variants: p.variants || [],
      });
    }
  }

  // Override with live Supabase records (authoritative for admin price edits & newly created products)
  if (isSupabaseConfigured && productIds.length > 0) {
    try {
      const { data, error } = await supabaseAdmin
        .from('products')
        .select('id, name, sku, base_price, discount_price, additional_customization_fee, stock, is_active, images')
        .in('id', productIds);

      if (!error && Array.isArray(data)) {
        for (const row of data) {
          let imgs: string[] = [];
          if (Array.isArray(row.images)) imgs = row.images;
          else if (typeof row.images === 'string') {
            try {
              const parsed = JSON.parse(row.images);
              if (Array.isArray(parsed)) imgs = parsed;
            } catch {}
          }
          const existingFallback = map.get(row.id);
          map.set(row.id, {
            id: row.id,
            name: row.name || existingFallback?.name || 'Personalized Gift',
            sku: row.sku || existingFallback?.sku || 'RYN-PROD',
            basePrice: Number(row.base_price),
            discountPrice: row.discount_price ? Number(row.discount_price) : undefined,
            additionalCustomizationFee: Number(row.additional_customization_fee ?? 0),
            stock: Number(row.stock ?? 0),
            isActive: row.is_active !== false,
            imageUrl: imgs[0] || existingFallback?.imageUrl || '/images/products-optimized/1.png',
            variants: existingFallback?.variants || [],
          });
        }
      }
    } catch (err) {
      console.warn('Authoritative products lookup fallback:', err);
    }
  }

  return map;
}

const ARTWORK_SETUP_FEE = 150;

export async function calculateAuthoritativeOrder(rawItems: any[], couponCode?: string | null) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error('Cart items are required.');
  }

  const productIds = Array.from(
    new Set(rawItems.map((item) => String(item?.productId || item?.product?.id || '').trim()).filter(Boolean))
  );

  if (productIds.length === 0) {
    throw new Error('Invalid cart items: missing product IDs.');
  }

  const [catalogMap, settings] = await Promise.all([
    fetchCatalogProductsMap(productIds),
    getAuthoritativeSettings(),
  ]);

  const validatedItems: OrderItem[] = [];
  const priceableItems: Array<{ unitPrice: number; customizationCharges: number; quantity: number }> = [];

  for (const raw of rawItems) {
    const productId = String(raw?.productId || raw?.product?.id || '').trim();
    const catalogProd = catalogMap.get(productId);
    if (!catalogProd) {
      throw new Error(`Product "${raw?.productName || productId}" is no longer available.`);
    }
    if (!catalogProd.isActive) {
      throw new Error(`Product "${catalogProd.name}" is currently unavailable.`);
    }

    const qty = Math.floor(Number(raw?.quantity) || 0);
    if (qty < 1 || qty > 500) {
      throw new Error(`Invalid quantity for "${catalogProd.name}".`);
    }

    if (catalogProd.stock < qty) {
      throw new Error(`Insufficient stock for "${catalogProd.name}". Only ${catalogProd.stock} available.`);
    }

    const variantId = raw?.variantId ? String(raw.variantId) : undefined;
    const matchedVariant = variantId
      ? catalogProd.variants.find((v) => v.id === variantId)
      : undefined;

    const variantAdjustment = Number(matchedVariant?.priceAdjustment || 0);
    const unitPrice = (catalogProd.discountPrice || catalogProd.basePrice) + variantAdjustment;

    const hasArtwork = Boolean(
      raw?.customization?.artworkFileName || raw?.customization?.artworkUrl
    );
    const customCharge =
      (catalogProd.additionalCustomizationFee || 0) + (hasArtwork ? ARTWORK_SETUP_FEE : 0);

    const lineTotal = (unitPrice + customCharge) * qty;

    priceableItems.push({
      unitPrice,
      customizationCharges: customCharge,
      quantity: qty,
    });

    validatedItems.push({
      id: raw?.id ? String(raw.id) : `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      productId: catalogProd.id,
      productName: catalogProd.name,
      productSku: matchedVariant?.sku || catalogProd.sku,
      productImageUrl: matchedVariant?.imageUrl || catalogProd.imageUrl,
      unitPrice,
      customizationCharge: customCharge,
      quantity: qty,
      totalPrice: lineTotal,
      customization: raw?.customization
        ? {
            customerName: raw.customization.customerName,
            customText: raw.customization.customText,
            fontName: raw.customization.fontName,
            fontColor: raw.customization.fontColor,
            placement: raw.customization.placement,
            artworkUrl: raw.customization.artworkUrl,
            artworkFileName: raw.customization.artworkFileName,
            specialInstructions: raw.customization.specialInstructions,
            extraCharges: hasArtwork ? ARTWORK_SETUP_FEE : 0,
          }
        : undefined,
    });
  }

  const rules: PricingRules = {
    shippingFee: settings.shippingFee,
    freeShippingThreshold: settings.freeShippingThreshold,
    taxRatePercent: settings.taxRatePercent,
  };

  const totals = computeCartTotals(priceableItems, couponCode, rules);

  return {
    validatedItems,
    settings,
    ...totals,
  };
}

/**
 * Safely decrements stock in Supabase for verified paid or COD orders.
 */
export async function decrementProductStock(items: OrderItem[]) {
  if (!isSupabaseConfigured || !Array.isArray(items) || items.length === 0) return;

  for (const item of items) {
    try {
      const { data } = await supabaseAdmin
        .from('products')
        .select('stock')
        .eq('id', item.productId)
        .maybeSingle();

      if (data && data.stock !== null && data.stock !== undefined && !Number.isNaN(Number(data.stock))) {
        const nextStock = Math.max(0, Number(data.stock) - (Number(item.quantity) || 1));
        await supabaseAdmin
          .from('products')
          .update({ stock: nextStock, updated_at: new Date().toISOString() })
          .eq('id', item.productId);
      }
    } catch (err) {
      console.warn(`Stock decrement skipped for ${item.productId}:`, err);
    }
  }
}
