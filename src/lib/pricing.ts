export const VALID_COUPONS: Record<string, { discountPercent: number; maxDiscount?: number; label: string }> = {
  RYNOCHI10: { discountPercent: 10, label: '10% Off First Luxury Order' },
};

export interface PricingRules {
  shippingFee: number;
  freeShippingThreshold: number;
  taxRatePercent: number;
}

export const DEFAULT_PRICING_RULES: PricingRules = {
  shippingFee: 99,
  freeShippingThreshold: 999,
  taxRatePercent: 18,
};

export interface PriceableLineItem {
  unitPrice: number;
  customizationCharges: number;
  quantity: number;
}

export function normalizeCouponCode(code?: string | null): string {
  return (code || '').trim().toUpperCase();
}

export function computeCartTotals(
  items: PriceableLineItem[],
  couponCode?: string | null,
  rules: PricingRules = DEFAULT_PRICING_RULES
) {
  const subtotal = items.reduce(
    (sum, item) => sum + Math.max(0, Number(item.unitPrice) || 0) * Math.max(1, Number(item.quantity) || 1),
    0
  );
  const customizationTotal = items.reduce(
    (sum, item) =>
      sum + Math.max(0, Number(item.customizationCharges) || 0) * Math.max(1, Number(item.quantity) || 1),
    0
  );

  const normalizedCode = normalizeCouponCode(couponCode);
  const couponRule = normalizedCode ? VALID_COUPONS[normalizedCode] : undefined;

  let discountAmount = 0;
  if (couponRule && subtotal > 0) {
    discountAmount = Math.round(subtotal * (couponRule.discountPercent / 100));
    if (couponRule.maxDiscount) {
      discountAmount = Math.min(discountAmount, couponRule.maxDiscount);
    }
  }

  const shippingFee =
    items.length === 0 || subtotal >= rules.freeShippingThreshold ? 0 : rules.shippingFee;

  const netMerchandise = Math.max(0, subtotal + customizationTotal - discountAmount);
  const taxRate = (Number(rules.taxRatePercent) || 18) / 100;
  const taxAmount = Math.round(netMerchandise * taxRate);

  // Prices shown across RYNOCHI are tax-inclusive; shipping is added above when under threshold
  const finalTotal = Math.max(0, netMerchandise + shippingFee);

  return {
    subtotal,
    customizationTotal,
    discountAmount,
    appliedCoupon: couponRule ? normalizedCode : null,
    shippingFee,
    taxAmount,
    finalTotal,
  };
}
