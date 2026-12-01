import crypto from 'crypto';

const PLACEHOLDER_KEY_MARKERS = ['DEMO', 'mock', 'placeholder', 'your_'];

export function getRazorpayKeys() {
  const keyId =
    process.env.RAZORPAY_KEY_ID ||
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
    '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET || '';
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || '';

  return {
    keyId: keyId.trim(),
    keySecret: keySecret.trim(),
    webhookSecret: webhookSecret.trim(),
  };
}

export function isPlaceholderCredential(val: string): boolean {
  if (!val) return true;
  const lower = val.toLowerCase();
  return PLACEHOLDER_KEY_MARKERS.some((marker) => lower.includes(marker.toLowerCase()));
}

/**
 * True when genuine Razorpay credentials (either rzp_live_* or non-placeholder rzp_test_*) are set.
 */
export function hasValidRazorpayCredentials(): boolean {
  const { keyId, keySecret } = getRazorpayKeys();
  return (
    Boolean(keyId && keySecret) &&
    (keyId.startsWith('rzp_live_') || keyId.startsWith('rzp_test_')) &&
    !isPlaceholderCredential(keyId) &&
    !isPlaceholderCredential(keySecret)
  );
}

export function isLiveRazorpayMode(): boolean {
  const { keyId } = getRazorpayKeys();
  return hasValidRazorpayCredentials() && keyId.startsWith('rzp_live_');
}

/**
 * Mock signatures / simulated checkouts are strictly disallowed in production or whenever real keys are set.
 */
export function isMockPaymentAllowed(): boolean {
  if (process.env.NODE_ENV === 'production') return false;
  return !hasValidRazorpayCredentials();
}

function timingSafeHexCompare(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyRazorpaySignature(
  orderId: string,
  paymentId: string,
  signature: string,
  secret?: string
): boolean {
  try {
    if (!orderId || !paymentId || !signature) return false;

    const keySecret = (secret || getRazorpayKeys().keySecret).trim();
    if (!keySecret) return false;

    // Allow mock signatures ONLY in local non-production mode without real keys
    if (!secret && isMockPaymentAllowed() && signature.startsWith('mock_sig_')) {
      return true;
    }

    const body = `${orderId}|${paymentId}`;
    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(body)
      .digest('hex');

    return timingSafeHexCompare(expectedSignature, signature);
  } catch (error) {
    console.error('Signature verification error:', error);
    return false;
  }
}

export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signature: string,
  secret?: string
): boolean {
  try {
    if (!rawBody || !signature) return false;

    const webhookSecret = (secret || getRazorpayKeys().webhookSecret).trim();
    if (!webhookSecret || isPlaceholderCredential(webhookSecret)) {
      // Allow mock webhooks only when mock payment mode is active in non-prod
      if (!secret && isMockPaymentAllowed() && signature.startsWith('mock_')) {
        return true;
      }
      if (!webhookSecret) return false;
    }

    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    return timingSafeHexCompare(expectedSignature, signature);
  } catch (error) {
    console.error('Webhook signature verification error:', error);
    return false;
  }
}
