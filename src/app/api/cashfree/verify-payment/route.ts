import { NextResponse } from 'next/server';
import { cashfreeRequest, hasValidCashfreeCredentials } from '@/lib/cashfree';
import { supabaseAdmin, isSupabaseConfigured } from '@/lib/supabase';
import { mapDbOrderToModel } from '@/lib/orderMapper';
import { decrementProductStock } from '@/lib/serverPricing';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const orderId = String(body?.orderId || body?.orderNumber || '').trim();

    if (!orderId) {
      return NextResponse.json(
        { error: 'Order ID is required to verify payment.' },
        { status: 400 }
      );
    }

    if (!hasValidCashfreeCredentials()) {
      return NextResponse.json(
        { error: 'Cashfree gateway is not configured on the server.' },
        { status: 503 }
      );
    }

    // 1. Authoritative server-to-server check with Cashfree PG API
    const cfOrder = await cashfreeRequest<{
      cf_order_id: string | number;
      order_id: string;
      order_amount: number;
      order_currency: string;
      order_status: 'ACTIVE' | 'PAID' | 'EXPIRED' | 'TERMINATED' | string;
    }>(`/orders/${encodeURIComponent(orderId)}`);

    const isPaid = cfOrder?.order_status === 'PAID';

    // Fetch exact payment transaction record if paid
    let cfPaymentId = '';
    if (isPaid) {
      try {
        const payments = await cashfreeRequest<
          Array<{
            cf_payment_id: string | number;
            payment_status: string;
            payment_amount: number;
          }>
        >(`/orders/${encodeURIComponent(orderId)}/payments`);

        const successTxn = Array.isArray(payments)
          ? payments.find((p) => p.payment_status === 'SUCCESS') || payments[0]
          : null;

        if (successTxn?.cf_payment_id) {
          cfPaymentId = String(successTxn.cf_payment_id);
        }
      } catch (err) {
        console.warn('Cashfree payments fetch warning:', err);
      }
    }

    // 2. Reconcile order in Supabase idempotently
    let confirmedOrder = null;

    if (isSupabaseConfigured) {
      try {
        const { data: existingRow } = await supabaseAdmin
          .from('orders')
          .select('*')
          .ilike('order_number', orderId)
          .maybeSingle();

        if (existingRow) {
          if (isPaid) {
            // Amount integrity guard
            const dbTotal = Number(existingRow.total_amount || 0);
            const paidTotal = Number(cfOrder.order_amount || 0);
            if (dbTotal > 0 && Math.abs(dbTotal - paidTotal) > 1) {
              console.error('Cashfree amount mismatch:', { dbTotal, paidTotal, orderId });
              return NextResponse.json(
                { error: 'Paid amount mismatch detected.' },
                { status: 400 }
              );
            }

            const alreadyPaid = existingRow.payment_status === 'PAID';
            const now = new Date().toISOString();

            const { data: updatedRow, error: updateErr } = await supabaseAdmin
              .from('orders')
              .update({
                status: alreadyPaid ? existingRow.status : 'PAYMENT_CONFIRMED',
                payment_status: 'PAID',
                razorpay_payment_id: cfPaymentId || existingRow.razorpay_payment_id,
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
          } else if (
            cfOrder.order_status === 'EXPIRED' ||
            cfOrder.order_status === 'TERMINATED'
          ) {
            if (existingRow.payment_status === 'PENDING') {
              await supabaseAdmin
                .from('orders')
                .update({
                  payment_status: 'FAILED',
                  updated_at: new Date().toISOString(),
                })
                .eq('id', existingRow.id);
            }
          }
        }
      } catch (dbErr) {
        console.warn('Supabase Cashfree payment reconciliation warning:', dbErr);
      }
    }

    return NextResponse.json({
      success: isPaid,
      paid: isPaid,
      orderStatus: cfOrder.order_status,
      orderId: cfOrder.order_id,
      cfPaymentId,
      order: confirmedOrder,
    });
  } catch (error: any) {
    console.error('Error verifying Cashfree payment:', error);
    return NextResponse.json(
      { error: error?.message || 'Cashfree payment verification failed' },
      { status: 500 }
    );
  }
}
