import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import {
  addProductReview,
  deleteProductReview,
  getProductReviews,
  resolveCanonicalProduct,
} from '@/lib/reviewsStore';
import { isAdminAuthenticated } from '@/lib/serverAuth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// In-memory sliding window rate limit per IP (prevents review spam)
const ipSubmissionLog = new Map<string, number[]>();
const RATE_WINDOW_MS = 5 * 60 * 1000;
const MAX_SUBMISSIONS_PER_WINDOW = 8;

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') || 'unknown';
}

function isRateLimited(ip: string): boolean {
  if (ip === 'unknown') return false;
  const now = Date.now();
  const recent = (ipSubmissionLog.get(ip) || []).filter(
    (ts) => now - ts < RATE_WINDOW_MS
  );
  if (recent.length >= MAX_SUBMISSIONS_PER_WINDOW) {
    ipSubmissionLog.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipSubmissionLog.set(ip, recent);
  return false;
}

function revalidateProductReviewPaths(slug?: string) {
  try {
    revalidatePath('/');
    revalidatePath('/shop');
    revalidatePath('/category/[slug]', 'page');
    if (slug) revalidatePath(`/product/${slug}`);
    revalidatePath('/product/[slug]', 'page');
  } catch {}
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const productIdOrSlug = searchParams.get('productId') || '';

  if (!productIdOrSlug.trim()) {
    return NextResponse.json(
      { error: 'productId query parameter is required' },
      { status: 400 }
    );
  }

  try {
    const result = await getProductReviews(productIdOrSlug);
    return NextResponse.json(
      {
        productId: result.productId,
        reviews: result.reviews,
        averageRating: result.summary.averageRating,
        totalReviews: result.summary.totalReviews,
        distribution: result.summary.distribution,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to load reviews' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    if (isRateLimited(ip)) {
      return NextResponse.json(
        { error: 'Too many ratings submitted. Please try again in a few minutes.' },
        { status: 429 }
      );
    }

    const body = await request.json();
    const rawProductId = String(body?.productId || '').trim();
    const authorName = String(body?.authorName || '').trim();
    const city = String(body?.city || '').trim();
    const title = String(body?.title || '').trim();
    const comment = String(body?.comment || '').trim();
    const orderNumber = String(body?.orderNumber || '').trim();
    const ratingNum = Number(body?.rating);

    if (!rawProductId) {
      return NextResponse.json(
        { error: 'Product identifier is required.' },
        { status: 400 }
      );
    }

    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      return NextResponse.json(
        { error: 'Please select a star rating between 1 and 5.' },
        { status: 400 }
      );
    }

    if (authorName.length < 2 || authorName.length > 60) {
      return NextResponse.json(
        { error: 'Please enter your name (2 to 60 characters).' },
        { status: 400 }
      );
    }

    if (city.length > 50 || title.length > 100 || comment.length > 1000) {
      return NextResponse.json(
        { error: 'Review text exceeds maximum allowed length.' },
        { status: 400 }
      );
    }

    const canonicalProduct = await resolveCanonicalProduct(rawProductId);
    if (!canonicalProduct) {
      return NextResponse.json(
        { error: 'Product not found.' },
        { status: 404 }
      );
    }

    const result = await addProductReview({
      productId: canonicalProduct.id,
      authorName,
      city: city || undefined,
      rating: ratingNum,
      title: title || undefined,
      comment,
      orderNumber: orderNumber || undefined,
    });

    revalidateProductReviewPaths(canonicalProduct.slug);

    return NextResponse.json(
      {
        success: true,
        review: result.review,
        reviews: result.reviews,
        averageRating: result.summary.averageRating,
        totalReviews: result.summary.totalReviews,
        distribution: result.summary.distribution,
      },
      { status: 201 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to submit rating' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json(
      { error: 'Unauthorized: Admin authentication required' },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(request.url);
  const productId = (searchParams.get('productId') || '').trim();
  const reviewId = (searchParams.get('reviewId') || '').trim();

  if (!productId || !reviewId) {
    return NextResponse.json(
      { error: 'productId and reviewId are required' },
      { status: 400 }
    );
  }

  try {
    const canonicalProduct = await resolveCanonicalProduct(productId);
    const result = await deleteProductReview(
      canonicalProduct?.id || productId,
      reviewId
    );
    revalidateProductReviewPaths(canonicalProduct?.slug);
    return NextResponse.json({
      success: true,
      reviews: result.reviews,
      averageRating: result.summary.averageRating,
      totalReviews: result.summary.totalReviews,
      distribution: result.summary.distribution,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to delete review' },
      { status: 500 }
    );
  }
}
