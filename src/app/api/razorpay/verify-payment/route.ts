import { NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import {
  getRazorpayKeys,
  hasValidRazorpayCredentials,
  verifyRazorpaySignature,
} from '@/lib/razorpay';
import { supabaseAdmin, isSupabaseConfigured } from '@/lib/supabase';
import { mapDbOrderToModel } from '@/lib/orderMapper';
import { decrementProductStock } from '@/lib/serverPricing';

export async function POST(request: Request) {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      orderNumber,
    } = await request.json();

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return NextResponse.json(
        { error: 'Missing payment signature verification parameters' },
        { status: 400 }
      );
    }

    // 1. Strict cryptographic HMAC-SHA256 verification
    const isValid = verifyRazorpaySignature(
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature
    );

    if (!isValid) {
      console.warn('Razorpay signature verification failed for order:', razorpay_order_id);
      return NextResponse.json(
        { error: 'Payment signature verification failed' },
        { status: 400 }
      );
    }

    // 2. When real Razorpay credentials exist, double-check payment status & order match via Razorpay API
    if (hasValidRazorpayCredentials()) {
      try {
        const { keyId, keySecret } = getRazorpayKeys();
        const instance = new Razorpay({ key_id: keyId, key_secret: keySecret });
        const paymentEntity = await instance.payments.fetch(razorpay_payment_id);

        if (paymentEntity.order_id && paymentEntity.order_id !== razorpay_order_id) {
          return NextResponse.json(
            { error: 'Payment order mismatch detected.' },
            { status: 400 }
          );
        }

        if (
          paymentEntity.status !== 'captured' &&
          paymentEntity.status !== 'authorized'
        ) {
          return NextResponse.json(
            { error: `Payment status is "${paymentEntity.status}", not confirmed.` },
            { status: 400 }
          );
        }
      } catch (fetchErr: any) {
        console.error('Razorpay server payment fetch verification error:', fetchErr);
        return NextResponse.json(
          { error: 'Could not confirm payment status with Razorpay server.' },
          { status: 502 }
        );
      }
    }

    // 3. Mark order as PAID & PAYMENT_CONFIRMED in Supabase (idempotently)
    let confirmedOrder = null;

    if (isSupabaseConfigured) {
      try {
        let lookup = supabaseAdmin.from('orders').select('*');
        if (orderNumber) {
          lookup = lookup.or(`razorpay_order_id.eq.${razorpay_order_id},order_number.eq.${orderNumber}`);
        } else {
          lookup = lookup.eq('razorpay_order_id', razorpay_order_id);
        }

        const { data: existingRow } = await lookup.maybeSingle();

        if (existingRow) {
          const alreadyPaid = existingRow.payment_status === 'PAID';
          const now = new Date().toISOString();

          const { data: updatedRow, error: updateErr } = await supabaseAdmin
            .from('orders')
            .update({
              status: alreadyPaid ? existingRow.status : 'PAYMENT_CONFIRMED',
              payment_status: 'PAID',
              razorpay_payment_id,
              updated_at: now,
            })
            .eq('id', existingRow.id)
            .select()
            .single();

          if (!updateErr && updatedRow) {
            confirmedOrder = mapDbOrderToModel(updatedRow);
            if (!alreadyPaid) {
              await decrementProductStock(confirmedOrder.items);
            }
          }
        }
      } catch (dbErr) {
        console.warn('Supabase order payment confirmation warning:', dbErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Payment signature verified successfully',
      paymentId: razorpay_payment_id,
      orderId: razorpay_order_id,
      order: confirmedOrder,
    });
  } catch (error: any) {
    console.error('Error verifying payment signature:', error);
    return NextResponse.json(
      { error: error?.message || 'Payment verification failed' },
      { status: 500 }
    );
  }
}
