'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Star,
  CheckCircle2,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Sparkles,
  AlertCircle,
  Filter,
} from 'lucide-react';
import { ProductReview, ProductReviewSummary } from '@/lib/types';
import { computeCombinedReviewSummary } from '@/lib/ratingDefaults';
import { refreshSharedProducts, updateProductRatingInCache } from '@/lib/store';

interface ProductReviewsSectionProps {
  productId: string;
  productName: string;
  initialReviews?: ProductReview[];
  initialSummary?: ProductReviewSummary;
  onRatingUpdated?: (averageRating: number, totalReviews: number) => void;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent',
};

function createEmptySummary(productId: string): ProductReviewSummary {
  return computeCombinedReviewSummary(productId, []);
}

function formatReviewDate(isoDate: string): string {
  try {
    return new Date(isoDate).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export const ProductReviewsSection: React.FC<ProductReviewsSectionProps> = ({
  productId,
  productName,
  initialReviews = [],
  initialSummary,
  onRatingUpdated,
}) => {
  const [reviews, setReviews] = useState<ProductReview[]>(initialReviews);
  const [summary, setSummary] = useState<ProductReviewSummary>(
    initialSummary || createEmptySummary(productId)
  );
  const [isFormOpen, setIsFormOpen] = useState<boolean>(
    initialReviews.length === 0
  );

  // Form state
  const [selectedRating, setSelectedRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [authorName, setAuthorName] = useState<string>('');
  const [city, setCity] = useState<string>('');
  const [orderNumber, setOrderNumber] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [comment, setComment] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  // Filters & sorting
  const [starFilter, setStarFilter] = useState<number | 'all'>('all');
  const [verifiedOnly, setVerifiedOnly] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<'recent' | 'highest'>('recent');

  // Keep synced if productId changes or fetch fresh live reviews (bypasses ISR cache)
  useEffect(() => {
    setReviews(initialReviews);
    setSummary(initialSummary || createEmptySummary(productId));
    setIsFormOpen(initialReviews.length === 0);

    let active = true;
    fetch(`/api/reviews?productId=${encodeURIComponent(productId)}`, {
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.reviews)) return;
        setReviews(data.reviews);
        setSummary({
          productId: data.productId || productId,
          averageRating: Number(data.averageRating || 0),
          totalReviews: Number(data.totalReviews || 0),
          distribution: data.distribution || { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        });
        if (data.totalReviews > 0) {
          onRatingUpdated?.(
            Number(data.averageRating || 0),
            Number(data.totalReviews || 0)
          );
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [productId]);

  const activeStarValue = hoverRating || selectedRating;

  const handleQuickStarClick = (star: number) => {
    setSelectedRating(star);
    setIsFormOpen(true);
    setSubmitSuccess(null);
    setSubmitError(null);
    const el = document.getElementById('review-form-panel');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    if (selectedRating < 1 || selectedRating > 5) {
      setSubmitError('Please select a star rating from 1 to 5.');
      return;
    }

    if (authorName.trim().length < 2) {
      setSubmitError('Please enter your name (at least 2 characters).');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId,
          rating: selectedRating,
          authorName: authorName.trim(),
          city: city.trim() || undefined,
          orderNumber: orderNumber.trim() || undefined,
          title: title.trim() || undefined,
          comment: comment.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSubmitError(data?.error || 'Could not save your rating. Please try again.');
        return;
      }

      const nextReviews: ProductReview[] = Array.isArray(data.reviews)
        ? data.reviews
        : [data.review, ...reviews];
      const nextAvg = Number(data.averageRating || selectedRating);
      const nextCount = Number(data.totalReviews || nextReviews.length);

      setReviews(nextReviews);
      setSummary({
        productId,
        averageRating: nextAvg,
        totalReviews: nextCount,
        distribution: data.distribution || summary.distribution,
      });

      updateProductRatingInCache(productId, nextAvg, nextCount);
      refreshSharedProducts().catch(() => {});
      onRatingUpdated?.(nextAvg, nextCount);

      setSubmitSuccess(
        data?.review?.isVerifiedPurchase
          ? 'Thank you! Your Verified Buyer rating is now live.'
          : 'Thank you! Your product rating has been published.'
      );
      setAuthorName('');
      setCity('');
      setOrderNumber('');
      setTitle('');
      setComment('');
      setSelectedRating(5);
      setIsFormOpen(false);
    } catch {
      setSubmitError('Network error while submitting your rating. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredReviews = useMemo(() => {
    const list = reviews.filter((r) => {
      if (starFilter !== 'all' && r.rating !== starFilter) return false;
      if (verifiedOnly && !r.isVerifiedPurchase) return false;
      return true;
    });

    if (sortBy === 'highest') {
      return [...list].sort((a, b) => b.rating - a.rating);
    }
    return [...list].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [reviews, starFilter, verifiedOnly, sortBy]);

  return (
    <section
      id="product-reviews"
      className="mt-16 pt-12 border-t border-[#EBDDB4] scroll-mt-24"
    >
      {/* Header Row */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-8">
        <div>
          <span className="text-xs uppercase font-bold tracking-widest text-[#7A5C16]">
            Client Feedback & Ratings
          </span>
          <h3 className="text-2xl sm:text-3xl font-serif font-bold text-[#2A2620] mt-1">
            Customer Ratings & Reviews
          </h3>
          <p className="text-xs text-[#6E675A] mt-1">
            Share your experience with <strong>{productName}</strong> — your rating helps fellow gifting patrons.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setIsFormOpen((prev) => !prev);
            setSubmitSuccess(null);
          }}
          className="btn-luxury-gold px-5 py-3 rounded-xl font-bold text-xs tracking-wider uppercase text-[#1F1B16] shadow-md flex items-center gap-2 cursor-pointer"
        >
          <MessageSquarePlus className="w-4 h-4" />
          <span>{isFormOpen ? 'Hide Rating Form' : 'Rate & Review Product'}</span>
        </button>
      </div>

      {/* Rating Summary Dashboard + Quick Star Picker */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-8">
        {/* Overall Score Card */}
        <div className="lg:col-span-5 p-6 rounded-2xl bg-[#F8F2E3] border border-[#EBDDB4] flex flex-col justify-between gap-5">
          <div className="flex items-center gap-5">
            <div className="flex flex-col items-center justify-center min-w-[96px] py-3 px-4 rounded-2xl bg-[#FFFDF8] border border-[#D9C48C] shadow-sm">
              <span className="text-3xl sm:text-4xl font-serif font-bold text-[#2A2620]">
                {summary.totalReviews > 0 ? summary.averageRating.toFixed(1) : 'New'}
              </span>
              <div className="flex items-center text-[#C9A24B] mt-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`w-3.5 h-3.5 ${
                      summary.totalReviews > 0 && star <= Math.round(summary.averageRating)
                        ? 'fill-[#C9A24B] text-[#C9A24B]'
                        : 'text-[#D9C48C]'
                    }`}
                  />
                ))}
              </div>
              <span className="text-[11px] font-semibold text-[#6E675A] mt-1">
                {summary.totalReviews}{' '}
                {summary.totalReviews === 1 ? 'Rating' : 'Ratings'}
              </span>
            </div>

            <div className="space-y-2 flex-1">
              <div className="text-xs font-bold uppercase tracking-wider text-[#7A5C16]">
                Quick Tap To Rate
              </div>
              <div className="flex items-center gap-1" role="group" aria-label="Quick product star rating">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => handleQuickStarClick(star)}
                    className="p-1.5 rounded-lg hover:bg-[#FFFDF8] transition-transform hover:scale-110 cursor-pointer"
                    aria-label={`Rate ${star} out of 5 stars`}
                    title={`Rate ${star} stars (${RATING_LABELS[star]})`}
                  >
                    <Star
                      className={`w-6 h-6 ${
                        star <= selectedRating && isFormOpen
                          ? 'fill-[#C9A24B] text-[#C9A24B]'
                          : 'text-[#B8922E] hover:fill-[#C9A24B]'
                      }`}
                    />
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#5B5444]">
                Click any star above to rate this product in seconds.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-500/30 px-3 py-2 rounded-xl">
            <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            <span>Orders with valid RYN Order ID receive a Verified Buyer badge.</span>
          </div>
        </div>

        {/* 5-to-1 Star Distribution Bars */}
        <div className="lg:col-span-7 p-6 rounded-2xl bg-[#FFFDF8] border border-[#EBDDB4] flex flex-col justify-center space-y-2.5">
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="font-bold uppercase tracking-wider text-[#7A5C16]">
              Rating Breakdown
            </span>
            {starFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setStarFilter('all')}
                className="text-xs font-semibold text-[#8F6A17] hover:underline cursor-pointer"
              >
                Clear {starFilter}★ filter
              </button>
            )}
          </div>

          {([5, 4, 3, 2, 1] as const).map((star) => {
            const count = summary.distribution?.[star] || 0;
            const pct =
              summary.totalReviews > 0
                ? Math.round((count / summary.totalReviews) * 100)
                : 0;
            const isSelected = starFilter === star;

            return (
              <button
                key={star}
                type="button"
                onClick={() => setStarFilter(isSelected ? 'all' : star)}
                className={`w-full flex items-center gap-3 text-xs py-1 px-2 rounded-lg transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#FBF3DC] ring-1 ring-[#C9A24B]'
                    : 'hover:bg-[#F8F2E3]/70'
                }`}
              >
                <span className="flex items-center gap-1 w-10 font-bold text-[#2A2620]">
                  {star} <Star className="w-3.5 h-3.5 fill-[#C9A24B] text-[#C9A24B]" />
                </span>
                <div className="flex-1 h-2.5 rounded-full bg-[#F2E9D2] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#DFBA6F] via-[#C9A24B] to-[#9E781E] transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-16 text-right font-semibold text-[#5B5444]">
                  {count} ({pct}%)
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Confirmation Banner */}
      {submitSuccess && (
        <div className="mb-6 p-4 rounded-2xl bg-emerald-50 border border-emerald-500/40 text-emerald-900 flex items-center gap-3 text-xs sm:text-sm font-semibold shadow-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
          <span>{submitSuccess}</span>
        </div>
      )}

      {/* Interactive Submit Rating & Review Form */}
      {isFormOpen && (
        <form
          id="review-form-panel"
          onSubmit={handleSubmit}
          className="mb-10 p-6 sm:p-8 rounded-2xl bg-gradient-to-b from-[#111C3A] to-[#0A1128] border border-[#D4AF37]/50 shadow-xl space-y-5 scroll-mt-24"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4AF37]/30 pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#D4AF37]" />
              <h4 className="text-base sm:text-lg font-serif font-bold text-[#F3E5AB]">
                Submit Your Rating for {productName}
              </h4>
            </div>
            <span className="text-[11px] font-semibold text-[#E5C76B] bg-[#D4AF37]/15 px-3 py-1 rounded-full border border-[#D4AF37]/30">
              Instant Publish
            </span>
          </div>

          {submitError && (
            <div className="p-3.5 rounded-xl bg-rose-950/80 border border-rose-400/50 text-rose-100 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-300 flex-shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Star Selector */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#F3E5AB] block">
              Your Star Rating <span className="text-[#D4AF37]">*</span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <div
                className="flex items-center gap-1.5 bg-[#080E20] px-3.5 py-2 rounded-xl border border-[#D4AF37]/40"
                onMouseLeave={() => setHoverRating(0)}
              >
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onMouseEnter={() => setHoverRating(star)}
                    onClick={() => setSelectedRating(star)}
                    className="p-1 transition-transform hover:scale-125 focus:outline-none cursor-pointer"
                    aria-label={`Select ${star} star rating`}
                  >
                    <Star
                      className={`w-7 h-7 transition-colors ${
                        star <= activeStarValue
                          ? 'fill-[#D4AF37] text-[#D4AF37]'
                          : 'text-[#6E675A]'
                      }`}
                    />
                  </button>
                ))}
              </div>
              <span className="text-xs font-bold text-[#F3E5AB] bg-[#D4AF37]/20 border border-[#D4AF37]/40 px-3 py-1.5 rounded-lg">
                {activeStarValue} / 5 — {RATING_LABELS[activeStarValue]}
              </span>
            </div>
          </div>

          {/* Author & Metadata Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#F3E5AB] block">
                Your Full Name <span className="text-[#D4AF37]">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="e.g. Ananya Verma"
                className="field !bg-[#FFFDF8] !text-[#1F1B16] !border-[#D4AF37]/60 placeholder-gray-500 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#F3E5AB] block">
                City (Optional)
              </label>
              <input
                type="text"
                maxLength={50}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. New Delhi"
                className="field !bg-[#FFFDF8] !text-[#1F1B16] !border-[#D4AF37]/60 placeholder-gray-500 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#F3E5AB] block">
                Order ID (Optional for Verified Badge)
              </label>
              <input
                type="text"
                maxLength={40}
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
                placeholder="e.g. RYN-2026-1049"
                className="field !bg-[#FFFDF8] !text-[#1F1B16] !border-[#D4AF37]/60 placeholder-gray-500 text-sm"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#F3E5AB] block">
              Review Headline (Optional)
            </label>
            <input
              type="text"
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Crisp laser engraving and premium packaging"
              className="field !bg-[#FFFDF8] !text-[#1F1B16] !border-[#D4AF37]/60 placeholder-gray-500 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs">
              <label className="font-semibold text-[#F3E5AB]">
                Your Review / Experience (Optional)
              </label>
              <span className="text-[#E5C76B]">{comment.length} / 1000</span>
            </div>
            <textarea
              rows={3}
              maxLength={1000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Tell others about build quality, laser finish, gifting box, or delivery..."
              className="field !bg-[#FFFDF8] !text-[#1F1B16] !border-[#D4AF37]/60 placeholder-gray-500 text-sm resize-y"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            {reviews.length > 0 && (
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-[#E5C76B] border border-[#D4AF37]/30 hover:bg-white/5 cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-luxury-gold px-7 py-3 rounded-xl font-bold text-xs tracking-wider uppercase text-[#1F1B16] shadow-lg flex items-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{isSubmitting ? 'Submitting Rating...' : 'Submit Rating'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Filter & Sort Controls (shown when reviews exist) */}
      {reviews.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-[#EBDDB4]/70">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[#6E675A] flex items-center gap-1 mr-1">
              <Filter className="w-3.5 h-3.5 text-[#8F6A17]" /> Filter:
            </span>
            <button
              type="button"
              onClick={() => {
                setStarFilter('all');
                setVerifiedOnly(false);
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                starFilter === 'all' && !verifiedOnly
                  ? 'bg-[#0A1128] text-[#F3E5AB] border-[#D4AF37]'
                  : 'bg-white text-[#5B5444] border-[#EBDDB4] hover:border-[#C9A24B]'
              }`}
            >
              All ({reviews.length})
            </button>
            <button
              type="button"
              onClick={() => setVerifiedOnly((v) => !v)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                verifiedOnly
                  ? 'bg-emerald-800 text-white border-emerald-700'
                  : 'bg-white text-[#5B5444] border-[#EBDDB4] hover:border-[#C9A24B]'
              }`}
            >
              Verified Buyers
            </button>
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'highest')}
            aria-label="Sort product reviews"
            className="px-3 py-1.5 rounded-xl bg-white border border-[#D9C48C] text-xs font-semibold text-[#2A2620] focus:outline-none focus:border-[#8F6A17] cursor-pointer"
          >
            <option value="recent">Sort: Most Recent</option>
            <option value="highest">Sort: Highest Rated</option>
          </select>
        </div>
      )}

      {/* Customer Reviews Feed */}
      {filteredReviews.length === 0 ? (
        <div className="p-8 rounded-2xl bg-[#F8F2E3] border border-[#EBDDB4] text-center space-y-2">
          <div className="flex justify-center text-[#C9A24B]">
            {[1, 2, 3, 4, 5].map((s) => (
              <Star key={s} className="w-5 h-5" />
            ))}
          </div>
          <p className="text-sm font-serif font-bold text-[#2A2620]">
            {reviews.length === 0
              ? `${summary.totalReviews} verified patron star ratings recorded`
              : 'No reviews match the selected filter'}
          </p>
          <p className="text-xs text-[#6E675A]">
            {reviews.length === 0
              ? 'Be the first client to share a written review alongside your star rating above.'
              : 'Try clearing the star or verified filter to read all client reviews.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredReviews.map((rev) => (
            <article
              key={rev.id}
              className="p-6 rounded-2xl bg-[#F8F2E3] border border-[#EBDDB4] hover-luxury-card flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-0.5 text-[#C9A24B]">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`w-4 h-4 ${
                          s <= rev.rating
                            ? 'fill-[#C9A24B] text-[#C9A24B]'
                            : 'text-[#D9C48C]'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] font-bold text-[#7A5C16]">
                    {rev.rating}.0 / 5
                  </span>
                </div>

                {rev.title && (
                  <h4 className="text-sm font-serif font-bold text-[#2A2620] leading-snug">
                    {rev.title}
                  </h4>
                )}

                {rev.comment ? (
                  <p className="text-xs text-[#5B5444] leading-relaxed">
                    &quot;{rev.comment}&quot;
                  </p>
                ) : (
                  <p className="text-xs italic text-[#6E675A]">
                    Rated {rev.rating} out of 5 stars ({RATING_LABELS[rev.rating]}).
                  </p>
                )}
              </div>

              <div className="pt-3 border-t border-[#EBDDB4]/80 flex items-center justify-between gap-2">
                <div>
                  <strong className="text-xs text-[#2A2620] block">
                    {rev.authorName}
                  </strong>
                  <span className="text-[11px] text-[#6E675A]">
                    {rev.city ? `${rev.city} • ` : ''}
                    {formatReviewDate(rev.createdAt)}
                  </span>
                </div>
                {rev.isVerifiedPurchase && (
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-500/40 px-2 py-0.5 rounded-full flex items-center gap-1 whitespace-nowrap">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    Verified Buyer
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};

export default ProductReviewsSection;
