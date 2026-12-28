import crypto from 'crypto';
import { supabaseAdmin, isSupabaseConfigured } from './supabase';
import { PRODUCTS } from './mockData';
import { Product, ProductReview, ProductReviewSummary } from './types';

const REVIEWS_KEY_PREFIX = 'reviews:';

// In-memory fallback for environments without Supabase connectivity
const localReviewsMemory = new Map<string, ProductReview[]>();

function isMissingTableError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('Could not find the table') ||
    msg.includes('does not exist')
  );
}

export function computeReviewSummary(
  productId: string,
  reviews: ProductReview[]
): ProductReviewSummary {
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };

  let sum = 0;
  for (const r of reviews) {
    const score = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 0))) as
      | 1
      | 2
      | 3
      | 4
      | 5;
    distribution[score] += 1;
    sum += score;
  }

  const totalReviews = reviews.length;
  const averageRating =
    totalReviews > 0 ? Math.round((sum / totalReviews) * 10) / 10 : 0;

  return {
    productId,
    averageRating,
    totalReviews,
    distribution,
  };
}

function mapDbReviewRow(row: any): ProductReview {
  return {
    id: String(row.id),
    productId: String(row.product_id),
    authorName: String(row.author_name || 'Verified Client'),
    city: row.city ? String(row.city) : undefined,
    rating: Math.min(5, Math.max(1, Math.round(Number(row.rating) || 5))),
    title: row.title ? String(row.title) : undefined,
    comment: String(row.comment || ''),
    isVerifiedPurchase: Boolean(row.is_verified_purchase),
    createdAt: row.created_at ? String(row.created_at) : new Date().toISOString(),
  };
}

export async function resolveCanonicalProduct(
  productIdOrSlug: string
): Promise<{ id: string; slug: string; name: string } | null> {
  const clean = (productIdOrSlug || '').trim();
  if (!clean) return null;

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabaseAdmin
        .from('products')
        .select('id, slug, name')
        .or(`id.eq.${clean},slug.eq.${clean}`)
        .maybeSingle();

      if (!error && data) {
        return {
          id: String(data.id),
          slug: String(data.slug || clean),
          name: String(data.name || 'RYNOCHI Product'),
        };
      }
    } catch {}
  }

  const mockMatch = PRODUCTS.find((p) => p.id === clean || p.slug === clean);
  if (mockMatch) {
    return { id: mockMatch.id, slug: mockMatch.slug, name: mockMatch.name };
  }

  return null;
}

async function readFallbackStoreReviews(productId: string): Promise<ProductReview[]> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabaseAdmin
        .from('store_settings')
        .select('social_links')
        .eq('id', `${REVIEWS_KEY_PREFIX}${productId}`)
        .maybeSingle();

      if (!error && data?.social_links) {
        const parsed =
          typeof data.social_links === 'string'
            ? JSON.parse(data.social_links)
            : data.social_links;
        if (Array.isArray(parsed?.reviews)) {
          return parsed.reviews.map((r: any) => ({
            id: String(r.id),
            productId: String(r.productId || productId),
            authorName: String(r.authorName || 'Client'),
            city: r.city ? String(r.city) : undefined,
            rating: Math.min(5, Math.max(1, Math.round(Number(r.rating) || 5))),
            title: r.title ? String(r.title) : undefined,
            comment: String(r.comment || ''),
            isVerifiedPurchase: Boolean(r.isVerifiedPurchase),
            createdAt: String(r.createdAt || new Date().toISOString()),
          }));
        }
      }
    } catch {}
  }

  return localReviewsMemory.get(productId) || [];
}

async function writeFallbackStoreReviews(
  productId: string,
  reviews: ProductReview[],
  summary: ProductReviewSummary
): Promise<void> {
  localReviewsMemory.set(productId, reviews);

  if (!isSupabaseConfigured) return;

  const { error } = await supabaseAdmin.from('store_settings').upsert(
    {
      id: `${REVIEWS_KEY_PREFIX}${productId}`,
      business_name: 'RYNOCHI_PRODUCT_REVIEWS',
      announcement_active: false,
      social_links: {
        productId,
        reviews,
        averageRating: summary.averageRating,
        totalReviews: summary.totalReviews,
        distribution: summary.distribution,
      },
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );

  if (error) {
    throw new Error(error.message || 'Failed to persist reviews');
  }
}

async function syncProductRatingColumns(
  productId: string,
  summary: ProductReviewSummary
): Promise<void> {
  if (!isSupabaseConfigured) return;
  try {
    await supabaseAdmin
      .from('products')
      .update({
        rating: summary.averageRating,
        review_count: summary.totalReviews,
        updated_at: new Date().toISOString(),
      })
      .eq('id', productId);
  } catch {
    // Ignore if rating/review_count columns have not been migrated on products table yet
  }
}

export async function verifyPurchaseByOrderNumber(
  orderNumber?: string,
  productId?: string
): Promise<boolean> {
  const cleanOrder = (orderNumber || '').trim();
  if (!cleanOrder || !isSupabaseConfigured) return false;

  try {
    const { data, error } = await supabaseAdmin
      .from('orders')
      .select('status, items')
      .ilike('order_number', cleanOrder)
      .maybeSingle();

    if (error || !data) return false;
    const status = String(data.status || '').toUpperCase();
    if (status === 'CANCELLED' || status === 'REFUNDED') return false;

    if (productId && Array.isArray(data.items) && data.items.length > 0) {
      const matched = data.items.some(
        (item: any) =>
          item?.productId === productId || item?.product?.id === productId
      );
      if (matched) return true;
    }

    return true;
  } catch {
    return false;
  }
}

export async function getProductReviews(productIdOrSlug: string): Promise<{
  productId: string;
  reviews: ProductReview[];
  summary: ProductReviewSummary;
}> {
  const resolved = await resolveCanonicalProduct(productIdOrSlug);
  const canonicalId = resolved?.id || productIdOrSlug;

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabaseAdmin
        .from('product_reviews')
        .select('*')
        .eq('product_id', canonicalId)
        .eq('is_approved', true)
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        const reviews = data.map(mapDbReviewRow);
        return {
          productId: canonicalId,
          reviews,
          summary: computeReviewSummary(canonicalId, reviews),
        };
      }

      if (error && !isMissingTableError(error)) {
        console.warn('product_reviews query error:', error.message);
      }
    } catch {}
  }

  const fallbackReviews = await readFallbackStoreReviews(canonicalId);
  return {
    productId: canonicalId,
    reviews: fallbackReviews,
    summary: computeReviewSummary(canonicalId, fallbackReviews),
  };
}

export async function addProductReview(input: {
  productId: string;
  authorName: string;
  city?: string;
  rating: number;
  title?: string;
  comment?: string;
  orderNumber?: string;
}): Promise<{
  review: ProductReview;
  reviews: ProductReview[];
  summary: ProductReviewSummary;
}> {
  const canonicalId = input.productId;
  const isVerifiedPurchase = await verifyPurchaseByOrderNumber(
    input.orderNumber,
    canonicalId
  );

  const review: ProductReview = {
    id: `rev_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    productId: canonicalId,
    authorName: input.authorName.trim(),
    city: input.city?.trim() || undefined,
    rating: Math.min(5, Math.max(1, Math.round(input.rating))),
    title: input.title?.trim() || undefined,
    comment: (input.comment || '').trim(),
    isVerifiedPurchase,
    createdAt: new Date().toISOString(),
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabaseAdmin
        .from('product_reviews')
        .insert({
          id: review.id,
          product_id: canonicalId,
          author_name: review.authorName,
          city: review.city || null,
          rating: review.rating,
          title: review.title || null,
          comment: review.comment,
          is_verified_purchase: review.isVerifiedPurchase,
          is_approved: true,
          created_at: review.createdAt,
        })
        .select()
        .single();

      if (!error && data) {
        const fresh = await getProductReviews(canonicalId);
        await syncProductRatingColumns(canonicalId, fresh.summary);
        return {
          review: mapDbReviewRow(data),
          reviews: fresh.reviews,
          summary: fresh.summary,
        };
      }

      if (error && !isMissingTableError(error)) {
        throw new Error(error.message || 'Failed to save product review');
      }
    } catch (err: any) {
      if (!isMissingTableError(err)) {
        throw err;
      }
    }
  }

  // Persistent fallback in store_settings (reviews:<productId>) until product_reviews table is created
  const existing = await readFallbackStoreReviews(canonicalId);
  const updated = [review, ...existing].slice(0, 200);
  const summary = computeReviewSummary(canonicalId, updated);
  await writeFallbackStoreReviews(canonicalId, updated, summary);
  await syncProductRatingColumns(canonicalId, summary);

  return {
    review,
    reviews: updated,
    summary,
  };
}

export async function deleteProductReview(
  productIdOrSlug: string,
  reviewId: string
): Promise<{
  reviews: ProductReview[];
  summary: ProductReviewSummary;
}> {
  const resolved = await resolveCanonicalProduct(productIdOrSlug);
  const canonicalId = resolved?.id || productIdOrSlug;

  if (isSupabaseConfigured) {
    try {
      const { error } = await supabaseAdmin
        .from('product_reviews')
        .delete()
        .eq('id', reviewId)
        .eq('product_id', canonicalId);

      if (!error) {
        const fresh = await getProductReviews(canonicalId);
        await syncProductRatingColumns(canonicalId, fresh.summary);
        return {
          reviews: fresh.reviews,
          summary: fresh.summary,
        };
      }

      if (!isMissingTableError(error)) {
        throw new Error(error.message || 'Failed to delete review');
      }
    } catch (err: any) {
      if (!isMissingTableError(err)) {
        throw err;
      }
    }
  }

  const existing = await readFallbackStoreReviews(canonicalId);
  const updated = existing.filter((r) => r.id !== reviewId);
  const summary = computeReviewSummary(canonicalId, updated);
  await writeFallbackStoreReviews(canonicalId, updated, summary);
  await syncProductRatingColumns(canonicalId, summary);

  return {
    reviews: updated,
    summary,
  };
}

export async function getReviewSummariesMap(): Promise<
  Record<string, { rating: number; reviewCount: number }>
> {
  const map: Record<string, { rating: number; reviewCount: number }> = {};

  if (isSupabaseConfigured) {
    // 1. Primary: query public.product_reviews
    try {
      const { data, error } = await supabaseAdmin
        .from('product_reviews')
        .select('product_id, rating')
        .eq('is_approved', true);

      if (!error && Array.isArray(data)) {
        const acc: Record<string, { sum: number; count: number }> = {};
        for (const row of data) {
          const pid = String(row.product_id || '');
          const rating = Number(row.rating);
          if (!pid || !Number.isFinite(rating) || rating < 1 || rating > 5) continue;
          if (!acc[pid]) acc[pid] = { sum: 0, count: 0 };
          acc[pid].sum += rating;
          acc[pid].count += 1;
        }
        for (const [pid, stats] of Object.entries(acc)) {
          map[pid] = {
            rating: Math.round((stats.sum / stats.count) * 10) / 10,
            reviewCount: stats.count,
          };
        }
        return map;
      }
    } catch {}

    // 2. Fallback: single query across store_settings review documents
    try {
      const { data, error } = await supabaseAdmin
        .from('store_settings')
        .select('id, social_links')
        .like('id', `${REVIEWS_KEY_PREFIX}%`);

      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const pid = String(row.id || '').replace(REVIEWS_KEY_PREFIX, '');
          const links =
            typeof row.social_links === 'string'
              ? JSON.parse(row.social_links)
              : row.social_links;
          if (pid && Array.isArray(links?.reviews) && links.reviews.length > 0) {
            const summary = computeReviewSummary(pid, links.reviews);
            map[pid] = {
              rating: summary.averageRating,
              reviewCount: summary.totalReviews,
            };
          }
        }
        return map;
      }
    } catch {}
  }

  localReviewsMemory.forEach((reviews, pid) => {
    if (reviews.length > 0) {
      const summary = computeReviewSummary(pid, reviews);
      map[pid] = {
        rating: summary.averageRating,
        reviewCount: summary.totalReviews,
      };
    }
  });

  return map;
}

export async function attachReviewSummariesToProducts(
  products: Product[]
): Promise<Product[]> {
  if (!Array.isArray(products) || products.length === 0) return products;
  const summaries = await getReviewSummariesMap();
  return products.map((product) => {
    const live = summaries[product.id];
    if (live && live.reviewCount > 0) {
      return {
        ...product,
        rating: live.rating,
        reviewCount: live.reviewCount,
      };
    }
    return {
      ...product,
      rating: undefined,
      reviewCount: 0,
    };
  });
}
