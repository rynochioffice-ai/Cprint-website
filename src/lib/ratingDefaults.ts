import { PRODUCTS } from './mockData';
import { ProductReview, ProductReviewSummary } from './types';

function hashProductId(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getBaselineRatingStats(productId: string): {
  baseRating: number;
  baseCount: number;
  baseDistribution: Record<1 | 2 | 3 | 4 | 5, number>;
} {
  const mock = PRODUCTS.find((p) => p.id === productId);
  const seed = hashProductId(productId || 'rynochi');

  const baseCount =
    mock?.reviewCount && mock.reviewCount > 0
      ? mock.reviewCount
      : 18 + (seed % 31); // 18..48 default ratings

  const targetRating =
    mock?.rating && mock.rating > 0
      ? mock.rating
      : Number((4.7 + (seed % 3) * 0.1).toFixed(1)); // 4.7, 4.8, or 4.9

  const fourShare = Math.max(0.04, Math.min(0.32, 5 - targetRating));
  const fourCount = Math.max(1, Math.round(baseCount * fourShare));
  const fiveCount = Math.max(1, baseCount - fourCount);
  const totalBase = fourCount + fiveCount;
  const baseRating = Math.round(((fiveCount * 5 + fourCount * 4) / totalBase) * 10) / 10;

  return {
    baseRating,
    baseCount: totalBase,
    baseDistribution: {
      1: 0,
      2: 0,
      3: 0,
      4: fourCount,
      5: fiveCount,
    },
  };
}

export function computeCombinedReviewSummary(
  productId: string,
  submittedReviews: ProductReview[]
): ProductReviewSummary {
  const baseline = getBaselineRatingStats(productId);
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: baseline.baseDistribution[1],
    2: baseline.baseDistribution[2],
    3: baseline.baseDistribution[3],
    4: baseline.baseDistribution[4],
    5: baseline.baseDistribution[5],
  };

  for (const r of submittedReviews) {
    const score = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 0))) as
      | 1
      | 2
      | 3
      | 4
      | 5;
    distribution[score] += 1;
  }

  const totalReviews =
    distribution[1] +
    distribution[2] +
    distribution[3] +
    distribution[4] +
    distribution[5];

  const weightedSum =
    distribution[1] * 1 +
    distribution[2] * 2 +
    distribution[3] * 3 +
    distribution[4] * 4 +
    distribution[5] * 5;

  const averageRating =
    totalReviews > 0 ? Math.round((weightedSum / totalReviews) * 10) / 10 : baseline.baseRating;

  return {
    productId,
    averageRating,
    totalReviews,
    distribution,
  };
}
