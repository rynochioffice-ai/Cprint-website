import { NextResponse } from 'next/server';
import { verifyRazorpayWebhookSignature } from '@/lib/razorpay';
import { supabaseAdmin, isSupabaseConfigured } from '@/lib/supabase';
import { mapDbOrderToModel } from '@/lib/orderMapper';
import { decrementProductStock } from '@/lib/serverPricing';

// In-memory set to prevent duplicate webhook processing within a single runtime instance
const processedWebhookEventIds = new Set<string>();

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get('x-razorpay-signature') || '';
    const deliveryEventId = request.headers.get('x-razorpay-event-id') || '';

    if (!signature) {
      return NextResponse.json({ error: 'Missing webhook signature' }, { status: 400 });
    }

    const isValid = verifyRazorpayWebhookSignature(rawBody, signature);
    if (!isValid) {
      console.warn('Webhook signature mismatch rejected');
      return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 400 });
    }

    const event = JSON.parse(rawBody);
    const eventId = deliveryEventId || event?.event_id || event?.id || `evt_${Date.now()}`;

    if (processedWebhookEventIds.has(eventId)) {
      return NextResponse.json({ message: 'Event already processed' }, { status: 200 });
    }
    processedWebhookEventIds.add(eventId);
    if (processedWebhookEventIds.size > 5000) {
      const firstKey = processedWebhookEventIds.values().next().value;
      if (firstKey) processedWebhookEventIds.delete(firstKey);
    }

    const eventType = event.event;

    switch (eventType) {
      case 'payment.captured':
      case 'order.paid': {
        const paymentEntity = event.payload?.payment?.entity;
        const orderEntity = event.payload?.order?.entity;
        const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id;
        const razorpayPaymentId = paymentEntity?.id;

        if (isSupabaseConfigured && razorpayOrderId) {
          const { data: existingRow } = await supabaseAdmin
            .from('orders')
            .select('*')
            .eq('razorpay_order_id', razorpayOrderId)
            .maybeSingle();

          if (existingRow && existingRow.payment_status !== 'PAID') {
            const { data: updatedRow } = await supabaseAdmin
              .from('orders')
              .update({
                status: 'PAYMENT_CONFIRMED',
                payment_status: 'PAID',
                razorpay_payment_id: razorpayPaymentId || existingRow.razorpay_payment_id,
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
        }
        break;
      }

      case 'payment.failed': {
        const paymentEntity = event.payload?.payment?.entity;
        const razorpayOrderId = paymentEntity?.order_id;
        if (isSupabaseConfigured && razorpayOrderId) {
          await supabaseAdmin
            .from('orders')
            .update({
              payment_status: 'FAILED',
              updated_at: new Date().toISOString(),
            })
            .eq('razorpay_order_id', razorpayOrderId)
            .eq('payment_status', 'PENDING');
        }
        break;
      }

      case 'refund.processed': {
        const refundEntity = event.payload?.refund?.entity;
        const razorpayPaymentId = refundEntity?.payment_id;
        if (isSupabaseConfigured && razorpayPaymentId) {
          await supabaseAdmin
            .from('orders')
            .update({
              payment_status: 'REFUNDED',
              status: 'REFUNDED',
              updated_at: new Date().toISOString(),
            })
            .eq('razorpay_payment_id', razorpayPaymentId);
        }
        break;
      }

      default:
        break;
    }

    return NextResponse.json({ status: 'ok', received: true });
  } catch (error: any) {
    console.error('Webhook processing exception:', error);
    return NextResponse.json({ error: error?.message || 'Webhook failed' }, { status: 500 });
  }
}
