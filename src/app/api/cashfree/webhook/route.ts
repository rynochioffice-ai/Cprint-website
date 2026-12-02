import { NextResponse } from 'next/server';
import { verifyCashfreeWebhookSignature } from '@/lib/cashfree';
import { supabaseAdmin, isSupabaseConfigured } from '@/lib/supabase';
import { mapDbOrderToModel } from '@/lib/orderMapper';
import { decrementProductStock } from '@/lib/serverPricing';

const processedCashfreeEvents = new Set<string>();

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get('x-webhook-signature') || '';
    const timestamp = request.headers.get('x-webhook-timestamp') || '';

    if (!signature || !timestamp) {
      return NextResponse.json(
        { error: 'Missing Cashfree webhook signature headers' },
        { status: 400 }
      );
    }

    const isValid = verifyCashfreeWebhookSignature(rawBody, signature, timestamp);
    if (!isValid) {
      console.warn('Cashfree webhook signature mismatch rejected');
      return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 400 });
    }

    const payload = JSON.parse(rawBody);
    const eventType = String(payload?.type || '');
    const orderId = String(payload?.data?.order?.order_id || '').trim();
    const cfPaymentId = payload?.data?.payment?.cf_payment_id
      ? String(payload.data.payment.cf_payment_id)
      : '';
    const eventKey = `${eventType}:${orderId}:${cfPaymentId}:${timestamp}`;

    if (processedCashfreeEvents.has(eventKey)) {
      return NextResponse.json({ message: 'Webhook event already processed' }, { status: 200 });
    }
    processedCashfreeEvents.add(eventKey);
    if (processedCashfreeEvents.size > 5000) {
      const firstKey = processedCashfreeEvents.values().next().value;
      if (firstKey) processedCashfreeEvents.delete(firstKey);
    }

    if (isSupabaseConfigured && orderId) {
      const { data: existingRow } = await supabaseAdmin
        .from('orders')
        .select('*')
        .ilike('order_number', orderId)
        .maybeSingle();

      if (existingRow) {
        if (
          eventType === 'PAYMENT_SUCCESS_WEBHOOK' &&
          payload?.data?.payment?.payment_status === 'SUCCESS'
        ) {
          if (existingRow.payment_status !== 'PAID') {
            const { data: updatedRow } = await supabaseAdmin
              .from('orders')
              .update({
                status: 'PAYMENT_CONFIRMED',
                payment_status: 'PAID',
                razorpay_payment_id: cfPaymentId || existingRow.razorpay_payment_id,
                updated_at: new Date().toISOString(),
              })
              .eq('id', existingRow.id)
              .select()
              .single();

            if (updatedRow) {
              const orderModel = mapDbOrderToModel(updatedRow);
              await decrementProductStock(orderModel.items);
            }
          }
        } else if (
          (eventType === 'PAYMENT_FAILED_WEBHOOK' ||
            eventType === 'PAYMENT_USER_DROPPED_WEBHOOK') &&
          existingRow.payment_status === 'PENDING'
        ) {
          await supabaseAdmin
            .from('orders')
            .update({
              payment_status: 'FAILED',
              updated_at: new Date().toISOString(),
            })
            .eq('id', existingRow.id);
        } else if (
          eventType === 'REFUND_STATUS_WEBHOOK' &&
          payload?.data?.refund?.refund_status === 'SUCCESS'
        ) {
          await supabaseAdmin
            .from('orders')
            .update({
              payment_status: 'REFUNDED',
              status: 'REFUNDED',
              updated_at: new Date().toISOString(),
            })
            .eq('id', existingRow.id);
        }
      }
    }

    return NextResponse.json({ status: 'ok', received: true });
  } catch (error: any) {
    console.error('Cashfree webhook processing exception:', error);
    return NextResponse.json(
      { error: error?.message || 'Cashfree webhook failed' },
      { status: 500 }
    );
  }
}
