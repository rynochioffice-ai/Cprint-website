import crypto from 'crypto';

export type CashfreeMode = 'sandbox' | 'production';

export const CASHFREE_API_VERSION = '2023-08-01';

export function getCashfreeConfig() {
  const appId = (
    process.env.CASHFREE_APP_ID ||
    process.env.CASHFREE_CLIENT_ID ||
    ''
  ).trim();

  const secretKey = (
    process.env.CASHFREE_SECRET_KEY ||
    process.env.CASHFREE_CLIENT_SECRET ||
    ''
  ).trim();

  const explicitMode = (process.env.NEXT_PUBLIC_CASHFREE_MODE || '').trim().toLowerCase();

  let mode: CashfreeMode = 'sandbox';
  if (explicitMode === 'production') {
    mode = 'production';
  } else if (
    secretKey.startsWith('cfsk_ma_prod_') &&
    !appId.toUpperCase().startsWith('TEST')
  ) {
    mode = 'production';
  }

  const baseUrl =
    mode === 'production'
      ? 'https://api.cashfree.com/pg'
      : 'https://sandbox.cashfree.com/pg';

  return {
    appId,
    secretKey,
    mode,
    baseUrl,
  };
}

export function hasValidCashfreeCredentials(): boolean {
  const { appId, secretKey } = getCashfreeConfig();
  if (!appId || !secretKey) return false;
  if (appId.includes('YOUR_') || secretKey.includes('your_')) return false;
  return true;
}

export async function cashfreeRequest<T = any>(
  endpointPath: string,
  options: { method?: 'GET' | 'POST'; body?: Record<string, any> } = {}
): Promise<T> {
  const { appId, secretKey, baseUrl } = getCashfreeConfig();
  if (!appId || !secretKey) {
    throw new Error('Cashfree credentials are not configured on the server.');
  }

  const url = `${baseUrl}${endpointPath}`;
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      'x-api-version': CASHFREE_API_VERSION,
      'x-client-id': appId,
      'x-client-secret': secretKey,
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    cache: 'no-store',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      data?.message || data?.error || `Cashfree API returned HTTP ${res.status}`
    );
  }
  return data as T;
}

/**
 * Verifies Cashfree Webhook v2 HMAC-SHA256 Base64 signature:
 * expected = Base64(HMAC_SHA256(secretKey, timestamp + rawBody))
 */
export function verifyCashfreeWebhookSignature(
  rawBody: string,
  signature: string,
  timestamp: string,
  secretOverride?: string
): boolean {
  try {
    if (!rawBody || !signature || !timestamp) return false;
    const secretKey = (secretOverride || getCashfreeConfig().secretKey).trim();
    if (!secretKey) return false;

    const signedPayload = `${timestamp}${rawBody}`;
    const expectedSignature = crypto
      .createHmac('sha256', secretKey)
      .update(signedPayload)
      .digest('base64');

    const sigBuf = Buffer.from(signature, 'utf-8');
    const expBuf = Buffer.from(expectedSignature, 'utf-8');
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  } catch (err) {
    console.error('Cashfree webhook signature verification error:', err);
    return false;
  }
}

export function sanitizeCashfreePhone(rawPhone: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}
