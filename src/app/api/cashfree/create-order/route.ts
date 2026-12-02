import { NextResponse } from 'next/server';
import {
  cashfreeRequest,
  getCashfreeConfig,
  hasValidCashfreeCredentials,
  sanitizeCashfreePhone,
} from '@/lib/cashfree';
import { calculateAuthoritativeOrder } from '@/lib/serverPricing';
import { generateOrderNumber } from '@/lib/utils';
import { supabaseAdmin, isSupabaseConfigured } from '@/lib/supabase';
import { buildDbOrderRow } from '@/lib/orderMapper';
import { Order } from '@/lib/types';

function resolveOrigin(request: Request): string {
  const originHeader = request.headers.get('origin');
  if (originHeader && originHeader.startsWith('http')) {
    return originHeader.replace(/\/+$/, '');
  }
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const proto = request.headers.get('x-forwarded-proto') || (host?.includes('localhost') ? 'http' : 'https');
  if (host) {
    return `${proto}://${host}`;
  }
  return (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      items,
      couponCode,
      currency = 'INR',
      receipt,
      customerName,
      customerEmail,
      customerPhone,
      shippingAddress,
      customerNotes,
    } = body;

    if (
      !customerName?.trim() ||
      !customerEmail?.trim() ||
      !customerPhone?.trim() ||
      !shippingAddress?.addressLine1?.trim() ||
      !shippingAddress?.city?.trim() ||
      !shippingAddress?.state?.trim() ||
      !shippingAddress?.postalCode?.trim()
    ) {
      return NextResponse.json(
        { error: 'Please complete all required contact and shipping address fields.' },
        { status: 400 }
      );
    }

    const cleanPhone = sanitizeCashfreePhone(customerPhone);
    if (cleanPhone.length !== 10) {
      return NextResponse.json(
        { error: 'Please enter a valid 10-digit Indian mobile number.' },
        { status: 400 }
      );
    }

    // 1. Authoritative server-side pricing & stock verification
    const calc = await calculateAuthoritativeOrder(items, couponCode);

    if (!calc.settings.razorpayEnabled) {
      return NextResponse.json(
        { error: 'Online payments are currently disabled in store settings.' },
        { status: 403 }
      );
    }

    if (calc.finalTotal <= 0) {
      return NextResponse.json(
        { error: 'Calculated order total must be greater than ₹0.' },
        { status: 400 }
      );
    }

    if (!hasValidCashfreeCredentials()) {
      return NextResponse.json(
        { error: 'Cashfree payment gateway credentials are not configured on the server.' },
        { status: 503 }
      );
    }

    const orderNumber = receipt || generateOrderNumber();
    const { mode } = getCashfreeConfig();
    const origin = resolveOrigin(request);
    const appBaseUrl =
      mode === 'production' && !origin.startsWith('https://')
        ? (process.env.NEXT_PUBLIC_APP_URL?.startsWith('https://')
            ? process.env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, '')
            : 'https://www.rynochi.com')
        : origin;

    // Cashfree customer_id allows alphanumeric, underscore, and hyphen
    const safeCustomerId =
      `cust_${customerEmail.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 32)}_${cleanPhone.slice(-4)}`;

    const orderMeta: Record<string, string> = {
      return_url: `${appBaseUrl}/payment/cashfree-return?order_id={order_id}`,
    };
    if (appBaseUrl.startsWith('https://')) {
      orderMeta.notify_url = `${appBaseUrl}/api/cashfree/webhook`;
    }

    // 2. Create Cashfree PG Order via REST v2023-08-01
    const cfOrder = await cashfreeRequest<{
      cf_order_id: string | number;
      order_id: string;
      payment_session_id: string;
      order_status: string;
      order_amount: number;
      order_currency: string;
    }>('/orders', {
      method: 'POST',
      body: {
        order_id: orderNumber,
        order_amount: Number(calc.finalTotal.toFixed(2)),
        order_currency: currency,
        customer_details: {
          customer_id: safeCustomerId,
          customer_name: customerName.trim().slice(0, 100),
          customer_email: customerEmail.trim(),
          customer_phone: cleanPhone,
        },
        order_meta: orderMeta,
        order_note: `RYNOCHI Order ${orderNumber}`,
      },
    });

    if (!cfOrder?.payment_session_id) {
      throw new Error('Cashfree did not return a payment session ID.');
    }

    // 3. Persist initial PENDING order in Supabase for webhook & return URL reconciliation
    const now = new Date().toISOString();
    const pendingOrder: Order = {
      id: `ord_${Date.now()}`,
      orderNumber,
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim(),
      customerPhone: customerPhone.trim(),
      shippingAddress,
      items: calc.validatedItems,
      subtotal: calc.subtotal,
      customizationTotal: calc.customizationTotal,
      shippingFee: calc.shippingFee,
      discountAmount: calc.discountAmount,
      taxAmount: calc.taxAmount,
      totalAmount: calc.finalTotal,
      currency,
      status: 'ORDER_PLACED',
      paymentStatus: 'PENDING',
      paymentMethod: 'CASHFREE',
      razorpayOrderId: String(cfOrder.cf_order_id || orderNumber),
      customerNotes: customerNotes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
      statusHistory: [
        {
          id: `hist_${Date.now()}_1`,
          status: 'ORDER_PLACED',
          notes: 'Awaiting Cashfree payment confirmation.',
          changedBy: 'SYSTEM',
          createdAt: now,
        },
      ],
    };

    if (isSupabaseConfigured) {
      try {
        const { error: dbError } = await supabaseAdmin
          .from('orders')
          .insert(buildDbOrderRow(pendingOrder));

        if (dbError) {
          console.warn('Supabase pending Cashfree order insert warning:', dbError.message);
        }
      } catch (err) {
        console.warn('Supabase pending order insert skipped:', err);
      }
    }

    return NextResponse.json({
      success: true,
      orderId: orderNumber,
      cfOrderId: String(cfOrder.cf_order_id || ''),
      paymentSessionId: cfOrder.payment_session_id,
      mode,
      payableAmount: calc.finalTotal,
      discountAmount: calc.discountAmount,
      appliedCoupon: calc.appliedCoupon,
      currency,
      pendingOrder,
    });
  } catch (error: any) {
    console.error('Error creating Cashfree order:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to create Cashfree payment order' },
      { status: 400 }
    );
  }
}
