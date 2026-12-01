import { NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import {
  getRazorpayKeys,
  hasValidRazorpayCredentials,
  isMockPaymentAllowed,
} from '@/lib/razorpay';
import { calculateAuthoritativeOrder } from '@/lib/serverPricing';
import { generateOrderNumber } from '@/lib/utils';
import { supabaseAdmin, isSupabaseConfigured } from '@/lib/supabase';
import { buildDbOrderRow } from '@/lib/orderMapper';
import { Order } from '@/lib/types';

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

    // 1. Validate shipping & contact details if provided (required for full checkout flow)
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

    // 2. Authoritative server-side pricing & stock verification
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

    const orderNumber = receipt || generateOrderNumber();
    const amountInPaise = Math.round(calc.finalTotal * 100);
    const { keyId, keySecret } = getRazorpayKeys();
    const hasRealKeys = hasValidRazorpayCredentials();

    let razorpayOrderId: string;
    let mockMode = false;

    if (hasRealKeys) {
      try {
        const instance = new Razorpay({
          key_id: keyId,
          key_secret: keySecret,
        });

        const rzpOrder = await instance.orders.create({
          amount: amountInPaise,
          currency,
          receipt: orderNumber,
          payment_capture: true,
          notes: {
            orderNumber,
            customerEmail: customerEmail.trim(),
            customerPhone: customerPhone.trim(),
          },
        });

        razorpayOrderId = rzpOrder.id;
      } catch (sdkError: any) {
        console.error('Razorpay order creation failed with configured credentials:', sdkError);
        return NextResponse.json(
          {
            error:
              sdkError?.error?.description ||
              sdkError?.message ||
              'Could not connect to Razorpay gateway. Please try again.',
          },
          { status: 502 }
        );
      }
    } else if (isMockPaymentAllowed()) {
      console.warn('Creating local sandbox mock Razorpay order (real credentials not configured)');
      razorpayOrderId = `order_test_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
      mockMode = true;
    } else {
      return NextResponse.json(
        { error: 'Payment gateway is not configured on the server yet. Please contact support.' },
        { status: 503 }
      );
    }

    // 3. Persist initial PENDING order in Supabase so webhook & verification can reconcile safely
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
      paymentMethod: 'RAZORPAY',
      razorpayOrderId,
      customerNotes: customerNotes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
      statusHistory: [
        {
          id: `hist_${Date.now()}_1`,
          status: 'ORDER_PLACED',
          notes: 'Awaiting Razorpay payment confirmation.',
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
          console.warn('Supabase pending order insert warning:', dbError.message);
        }
      } catch (err) {
        console.warn('Supabase pending order insert skipped:', err);
      }
    }

    return NextResponse.json({
      success: true,
      orderId: razorpayOrderId,
      orderNumber,
      amount: amountInPaise,
      payableAmount: calc.finalTotal,
      discountAmount: calc.discountAmount,
      appliedCoupon: calc.appliedCoupon,
      currency,
      keyId,
      isMockMode: mockMode,
      pendingOrder,
    });
  } catch (error: any) {
    console.error('Error creating Razorpay order:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to create payment order' },
      { status: 400 }
    );
  }
}
