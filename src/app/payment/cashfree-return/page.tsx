'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2, ShieldCheck, AlertCircle } from 'lucide-react';
import Logo from '@/components/brand/Logo';
import { useCart, getStoredOrders, saveStoredOrders } from '@/lib/store';

function CashfreeReturnContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const orderId = searchParams.get('order_id') || searchParams.get('orderNumber') || '';
  const { clearCart, removeItems } = useCart();

  const [statusMessage, setStatusMessage] = useState('Verifying your payment securely with Cashfree...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!orderId) {
      setErrorMsg('Missing order reference in payment return URL.');
      return;
    }

    let cancelled = false;

    async function verify() {
      try {
        const res = await fetch('/api/cashfree/verify-payment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId }),
        });

        const data = await res.json();
        if (cancelled) return;

        if (res.ok && data?.paid) {
          if (data.order) {
            const existing = getStoredOrders();
            const exists = existing.some(
              (o) => o.orderNumber.toUpperCase() === data.order.orderNumber.toUpperCase()
            );
            const updated = exists
              ? existing.map((o) =>
                  o.orderNumber.toUpperCase() === data.order.orderNumber.toUpperCase()
                    ? data.order
                    : o
                )
              : [data.order, ...existing];
            saveStoredOrders(updated);
          }
          try {
            const rawPending =
              typeof window !== 'undefined'
                ? sessionStorage.getItem('rynochi_pending_checkout_ids')
                : null;
            const pendingIds = rawPending ? JSON.parse(rawPending) : null;
            if (Array.isArray(pendingIds) && pendingIds.length > 0) {
              removeItems(pendingIds);
              sessionStorage.removeItem('rynochi_pending_checkout_ids');
            } else {
              clearCart();
            }
          } catch {
            clearCart();
          }
          router.replace(`/payment/success?orderNumber=${encodeURIComponent(orderId)}`);
          return;
        }

        const reason =
          data?.orderStatus === 'ACTIVE'
            ? 'Payment was cancelled or left incomplete before authorization.'
            : data?.error || `Payment status: ${data?.orderStatus || 'Not Completed'}`;

        router.replace(`/payment/failure?reason=${encodeURIComponent(reason)}`);
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err?.message || 'Could not confirm payment status.');
        }
      }
    }

    verify();

    return () => {
      cancelled = true;
    };
  }, [orderId, router, clearCart, removeItems]);

  return (
    <div className="min-h-screen bg-[#070C1E] py-16 flex items-center justify-center px-4">
      <div className="max-w-md w-full p-8 rounded-3xl bg-[#091126] border border-[#D4AF37]/40 shadow-2xl text-center space-y-6">
        <div className="flex justify-center">
          <Logo size="md" variant="gold" showTagline={false} />
        </div>

        {errorMsg ? (
          <>
            <div className="w-14 h-14 rounded-full bg-rose-950/80 border border-rose-500/40 flex items-center justify-center text-rose-400 mx-auto">
              <AlertCircle className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl font-serif font-bold text-white">Verification Issue</h1>
              <p className="text-xs text-rose-300">{errorMsg}</p>
            </div>
            <Link
              href="/checkout"
              className="btn-luxury-gold inline-flex items-center justify-center px-6 py-3 rounded-xl text-xs font-bold uppercase tracking-wider text-navy-950"
            >
              Return to Checkout
            </Link>
          </>
        ) : (
          <>
            <Loader2 className="w-12 h-12 text-[#D4AF37] animate-spin mx-auto" />
            <div className="space-y-2">
              <h1 className="text-xl font-serif font-bold text-white">Confirming Payment</h1>
              <p className="text-xs text-gray-300">{statusMessage}</p>
              {orderId && (
                <p className="text-[11px] font-mono text-[#F3E5AB] pt-1">Ref: {orderId}</p>
              )}
            </div>
            <div className="flex items-center justify-center gap-2 text-[11px] text-gray-400">
              <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
              <span>Please do not close or refresh this window</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function CashfreeReturnPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#070C1E] flex items-center justify-center text-xs text-gray-400">
          Verifying Cashfree transaction...
        </div>
      }
    >
      <CashfreeReturnContent />
    </Suspense>
  );
}
