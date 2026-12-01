import { NextResponse } from 'next/server';
import { generateOrderNumber } from '@/lib/utils';
import { Order, OrderStatus } from '@/lib/types';
import { SAMPLE_ORDERS } from '@/lib/mockData';
import { supabaseAdmin, isSupabaseConfigured } from '@/lib/supabase';
import { mapDbOrderToModel, buildDbOrderRow } from '@/lib/orderMapper';
import { calculateAuthoritativeOrder, decrementProductStock } from '@/lib/serverPricing';
import { verifyRazorpaySignature } from '@/lib/razorpay';
import { isAdminAuthenticated } from '@/lib/serverAuth';

// In-memory orders cache as immediate fallback when Supabase is not reachable
const globalOrders: Order[] = [...SAMPLE_ORDERS];

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const userEmail = searchParams.get('email')?.trim() || '';
  const orderNumbersParam = searchParams.get('orderNumbers')?.trim() || '';
  const isAdmin = isAdminAuthenticated();

  // Protect customer PII: unfiltered order listing requires admin authentication
  if (!isAdmin && !userEmail && !orderNumbersParam) {
    return NextResponse.json(
      { error: 'Unauthorized: email, orderNumbers, or admin session required' },
      { status: 401 }
    );
  }

  const orderNumbers = orderNumbersParam
    ? orderNumbersParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  if (isSupabaseConfigured) {
    try {
      let query = supabaseAdmin
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false });

      if (!isAdmin) {
        if (userEmail) {
          query = query.ilike('customer_email', userEmail);
        } else if (orderNumbers.length > 0) {
          query = query.in('order_number', orderNumbers);
        }
      }

      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        const orders = data.map(mapDbOrderToModel);
        return NextResponse.json({ orders });
      }
    } catch (err) {
      console.warn('Supabase orders fetch error, falling back to cache:', err);
    }
  }

  // Fallback to cache / sample data
  if (!isAdmin) {
    if (userEmail) {
      const userOrders = globalOrders.filter(
        (o) => o.customerEmail.toLowerCase() === userEmail.toLowerCase()
      );
      return NextResponse.json({ orders: userOrders });
    }
    if (orderNumbers.length > 0) {
      const set = new Set(orderNumbers.map((n) => n.toUpperCase()));
      return NextResponse.json({
        orders: globalOrders.filter((o) => set.has(o.orderNumber.toUpperCase())),
      });
    }
  }

  return NextResponse.json({ orders: globalOrders });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      customerName,
      customerEmail,
      customerPhone,
      shippingAddress,
      items,
      couponCode,
      paymentMethod,
      customerNotes,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
    } = body;

    if (
      !customerName?.trim() ||
      !customerEmail?.trim() ||
      !customerPhone?.trim() ||
      !shippingAddress?.addressLine1?.trim() ||
      !shippingAddress?.city?.trim() ||
      !shippingAddress?.state?.trim() ||
      !shippingAddress?.postalCode?.trim() ||
      !Array.isArray(items) ||
      items.length === 0
    ) {
      return NextResponse.json(
        { error: 'Missing required order, contact, or shipping fields' },
        { status: 400 }
      );
    }

    // 1. Authoritative server-side pricing & stock verification (never trust client amounts)
    const calc = await calculateAuthoritativeOrder(items, couponCode);

    const isCod = paymentMethod === 'CASH_ON_DELIVERY';

    if (isCod && !calc.settings.codEnabled) {
      return NextResponse.json(
        { error: 'Cash on Delivery is currently disabled in store settings.' },
        { status: 403 }
      );
    }

    // 2. For online payments, strictly require verified Razorpay signature
    if (!isCod) {
      if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
        return NextResponse.json(
          { error: 'Payment verification parameters are required for online orders.' },
          { status: 400 }
        );
      }

      const isValidSig = verifyRazorpaySignature(
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature
      );

      if (!isValidSig) {
        return NextResponse.json(
          { error: 'Invalid payment signature. Order cannot be confirmed.' },
          { status: 400 }
        );
      }
    }

    const orderNumber = generateOrderNumber();
    const now = new Date().toISOString();
    const isPaid = !isCod;

    const newOrder: Order = {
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
      currency: 'INR',
      status: isPaid ? 'PAYMENT_CONFIRMED' : 'ORDER_PLACED',
      paymentStatus: isPaid ? 'PAID' : 'PENDING',
      paymentMethod: isCod ? 'CASH_ON_DELIVERY' : 'RAZORPAY',
      razorpayOrderId,
      razorpayPaymentId,
      customerNotes: customerNotes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
      statusHistory: [
        {
          id: `hist_${Date.now()}_1`,
          status: 'ORDER_PLACED',
          notes: isCod
            ? 'Order registered via Cash on Delivery.'
            : 'Order placed online.',
          changedBy: 'SYSTEM',
          createdAt: now,
        },
        ...(isPaid
          ? [
              {
                id: `hist_${Date.now()}_2`,
                status: 'PAYMENT_CONFIRMED' as OrderStatus,
                notes: `Online payment confirmed via Razorpay (${razorpayPaymentId}).`,
                changedBy: 'SYSTEM',
                createdAt: now,
              },
            ]
          : []),
      ],
    };

    // 3. Insert into Supabase if configured
    if (isSupabaseConfigured) {
      try {
        const { error: dbError } = await supabaseAdmin
          .from('orders')
          .insert(buildDbOrderRow(newOrder));

        if (dbError) {
          console.warn('Supabase order insert warning:', dbError.message);
        } else {
          await decrementProductStock(newOrder.items);
        }
      } catch (err) {
        console.warn('Supabase insert failed, order saved in runtime cache:', err);
      }
    }

    // 4. Keep in local runtime cache
    globalOrders.unshift(newOrder);

    return NextResponse.json({
      success: true,
      order: newOrder,
    });
  } catch (error: any) {
    console.error('Error creating order:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to create order' },
      { status: 400 }
    );
  }
}
