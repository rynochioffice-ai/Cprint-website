'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import {
  ShieldCheck,
  CreditCard,
  Truck,
  ArrowRight,
  Lock,
  ChevronLeft,
  AlertCircle,
  Tag,
} from 'lucide-react';
import { useCart, useLiveSettings, saveStoredOrders, getStoredOrders } from '@/lib/store';
import { formatCurrency } from '@/lib/utils';
import { ShippingAddress } from '@/lib/types';
import Logo from '@/components/brand/Logo';

declare global {
  interface Window {
    Razorpay: any;
  }
}

const getItemImage = (item: any): string =>
  (Array.isArray(item?.product?.images) && item.product.images[0]) ||
  (typeof item?.product?.images === 'string' && item.product.images) ||
  '/images/products-optimized/1.png';

export default function CheckoutPage() {
  const router = useRouter();
  const { settings } = useLiveSettings();
  const {
    items,
    isLoaded,
    subtotal,
    customizationTotal,
    discountAmount,
    couponCode,
    applyCoupon,
    removeCoupon,
    shippingFee,
    taxAmount,
    finalTotal,
    clearCart,
  } = useCart();

  // Clean empty form state for real customer checkout
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    postalCode: '',
    country: 'India',
    orderNotes: '',
  });

  const [couponInput, setCouponInput] = useState('');
  const [couponError, setCouponError] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'RAZORPAY' | 'CASH_ON_DELIVERY'>('RAZORPAY');
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const razorpayEnabled = settings?.razorpayEnabled !== false;
  const codEnabled = settings?.codEnabled !== false;

  // Keep selected payment method aligned with active store settings
  useEffect(() => {
    if (!razorpayEnabled && codEnabled && paymentMethod === 'RAZORPAY') {
      setPaymentMethod('CASH_ON_DELIVERY');
    } else if (razorpayEnabled && !codEnabled && paymentMethod === 'CASH_ON_DELIVERY') {
      setPaymentMethod('RAZORPAY');
    }
  }, [razorpayEnabled, codEnabled, paymentMethod]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const handleApplyCoupon = () => {
    setCouponError('');
    const result = applyCoupon(couponInput);
    if (!result.valid) {
      setCouponError(result.error || 'Invalid coupon code.');
    } else {
      setCouponInput('');
    }
  };

  // Helper to load official Razorpay checkout script
  const loadRazorpayScript = (): Promise<boolean> => {
    return new Promise((resolve) => {
      if (window.Razorpay) {
        resolve(true);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const validateShippingForm = (): string | null => {
    const cleanDigitsPhone = formData.phone.replace(/\D/g, '');
    if (cleanDigitsPhone.length < 10) {
      return 'Please enter a valid 10-digit mobile number for delivery updates.';
    }
    if (!/^\d{6}$/.test(formData.postalCode.trim())) {
      return 'Please enter a valid 6-digit Indian PIN code.';
    }
    if (!formData.fullName.trim() || !formData.email.trim() || !formData.addressLine1.trim()) {
      return 'Please fill in all required contact and shipping address fields.';
    }
    return null;
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (items.length === 0) {
      setErrorMessage('Your shopping cart is empty.');
      return;
    }

    if (!razorpayEnabled && !codEnabled) {
      setErrorMessage('Checkout is temporarily paused in store settings. Please contact support.');
      return;
    }

    const validationError = validateShippingForm();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsProcessing(true);

    try {
      const shippingAddress: ShippingAddress = {
        fullName: formData.fullName.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        addressLine1: formData.addressLine1.trim(),
        addressLine2: formData.addressLine2.trim() || undefined,
        city: formData.city.trim(),
        state: formData.state.trim(),
        postalCode: formData.postalCode.trim(),
        country: formData.country,
      };

      // 1. Online Payment via Razorpay
      if (paymentMethod === 'RAZORPAY') {
        const res = await fetch('/api/razorpay/create-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items,
            couponCode,
            customerName: formData.fullName.trim(),
            customerEmail: formData.email.trim(),
            customerPhone: formData.phone.trim(),
            shippingAddress,
            customerNotes: formData.orderNotes.trim(),
          }),
        });

        const data = await res.json();
        if (!res.ok || !data.orderId) {
          throw new Error(data.error || 'Could not initiate payment order');
        }

        const scriptLoaded = await loadRazorpayScript();

        // Only allow simulated sandbox flow in non-production when placeholder keys are in use
        if ((!scriptLoaded || typeof window.Razorpay === 'undefined') && data.isMockMode) {
          const mockPaymentId = `pay_mock_${Date.now()}`;
          const mockSignature = 'mock_sig_valid_test_signature';

          const verifyRes = await fetch('/api/razorpay/verify-payment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              razorpay_order_id: data.orderId,
              razorpay_payment_id: mockPaymentId,
              razorpay_signature: mockSignature,
              orderNumber: data.orderNumber,
            }),
          });

          const verifyData = await verifyRes.json();
          if (!verifyRes.ok) {
            throw new Error(verifyData.error || 'Payment verification failed');
          }

          const confirmedOrder = verifyData.order || {
            ...data.pendingOrder,
            status: 'PAYMENT_CONFIRMED',
            paymentStatus: 'PAID',
            razorpayPaymentId: mockPaymentId,
          };

          const currentOrders = getStoredOrders();
          saveStoredOrders([confirmedOrder, ...currentOrders]);
          clearCart();
          router.push(`/payment/success?orderNumber=${data.orderNumber}`);
          return;
        }

        if (!scriptLoaded || typeof window.Razorpay === 'undefined') {
          throw new Error(
            'Could not load Razorpay secure payment window. Please check your internet connection or disable ad-blockers and try again.'
          );
        }

        const options = {
          key: data.keyId,
          amount: data.amount,
          currency: data.currency,
          name: settings?.businessName || 'RYNOCHI Luxury Gifting',
          description: `Order ${data.orderNumber}`,
          order_id: data.orderId,
          prefill: {
            name: formData.fullName.trim(),
            email: formData.email.trim(),
            contact: formData.phone.trim(),
          },
          notes: {
            orderNumber: data.orderNumber,
          },
          theme: {
            color: '#0B132B',
          },
          handler: async function (response: any) {
            try {
              const verifyRes = await fetch('/api/razorpay/verify-payment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  ...response,
                  orderNumber: data.orderNumber,
                }),
              });

              const verifyData = await verifyRes.json();
              if (!verifyRes.ok) {
                router.push(
                  `/payment/failure?reason=${encodeURIComponent(
                    verifyData.error || 'signature_verification_failed'
                  )}`
                );
                return;
              }

              const confirmedOrder = verifyData.order || {
                ...data.pendingOrder,
                status: 'PAYMENT_CONFIRMED',
                paymentStatus: 'PAID',
                razorpayPaymentId: response.razorpay_payment_id,
              };

              const currentOrders = getStoredOrders();
              saveStoredOrders([confirmedOrder, ...currentOrders]);
              clearCart();
              router.push(`/payment/success?orderNumber=${data.orderNumber}`);
            } catch {
              router.push('/payment/failure?reason=post_payment_processing_error');
            }
          },
          modal: {
            ondismiss: function () {
              setIsProcessing(false);
            },
          },
        };

        const rzp = new window.Razorpay(options);
        rzp.on('payment.failed', function (resp: any) {
          setIsProcessing(false);
          const reason =
            resp?.error?.description ||
            resp?.error?.reason ||
            'Payment was declined or cancelled by the bank.';
          setErrorMessage(reason);
        });
        rzp.open();
      } else {
        // 2. Cash on Delivery — persist authoritatively to Supabase via /api/orders
        const orderRes = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: formData.fullName.trim(),
            customerEmail: formData.email.trim(),
            customerPhone: formData.phone.trim(),
            shippingAddress,
            items,
            couponCode,
            paymentMethod: 'CASH_ON_DELIVERY',
            customerNotes: formData.orderNotes.trim(),
          }),
        });

        const orderData = await orderRes.json();
        if (!orderRes.ok || !orderData.order) {
          throw new Error(orderData.error || 'Could not place COD order. Please try again.');
        }

        const currentOrders = getStoredOrders();
        saveStoredOrders([orderData.order, ...currentOrders]);
        clearCart();
        router.push(`/payment/success?orderNumber=${orderData.order.orderNumber}`);
      }
    } catch (err: any) {
      console.error(err);
      setErrorMessage(err?.message || 'An error occurred during checkout. Please try again.');
      setIsProcessing(false);
    }
  };

  if (!isLoaded) {
    return (
      <div className="min-h-screen bg-[#FFFDF8] flex items-center justify-center p-6 text-xs text-[#6E675A]">
        Loading secure checkout...
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="min-h-screen bg-[#FFFDF8] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <h1 className="text-2xl font-serif font-bold text-[#2A2620]">Your bag is empty</h1>
        <p className="text-xs text-[#6E675A]">
          Please add items to your cart before proceeding to checkout.
        </p>
        <Link
          href="/shop"
          className="px-6 py-2.5 rounded-xl text-xs font-semibold bg-[#D4AF37] text-navy-950 uppercase tracking-wider"
        >
          Return to Shop
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FFFDF8] py-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-[#EBDDB4] pb-4">
          <div className="flex items-center gap-4">
            <Logo size="sm" variant="gold" showTagline={false} />
            <div className="border-l border-[#EBDDB4] pl-4">
              <h1 className="text-xl sm:text-2xl font-serif font-bold text-[#2A2620]">
                Executive Checkout
              </h1>
              <p className="text-xs text-[#6E675A] font-sans">
                Enter shipping destination & select preferred payment mode.
              </p>
            </div>
          </div>
          <Link
            href="/cart"
            className="text-xs text-[#D4AF37] hover:text-[#7A5C16] flex items-center gap-1 font-semibold"
          >
            <ChevronLeft className="w-4 h-4" />
            Edit Bag
          </Link>
        </div>

        {errorMessage && (
          <div className="mb-6 p-4 rounded-xl bg-rose-950/90 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handlePlaceOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          {/* Left: Customer Information & Shipping Form (7 Cols) */}
          <div className="lg:col-span-7 space-y-6">
            {/* Contact Details */}
            <div className="p-6 rounded-2xl bg-[#F8F2E3] border border-[#EBDDB4] space-y-4">
              <h2 className="text-sm font-serif font-bold text-[#7A5C16] uppercase tracking-wider flex items-center gap-2">
                <span>1. Contact Information</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1">
                  <label className="text-[#5B5444] block font-medium">
                    Full Name <span className="text-[#D4AF37]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    name="fullName"
                    placeholder="e.g. Aarav Sharma"
                    value={formData.fullName}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#D9C48C] text-[#2A2620] placeholder-gray-400 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[#5B5444] block font-medium">
                    Email Address <span className="text-[#D4AF37]">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    name="email"
                    placeholder="you@example.com"
                    value={formData.email}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#D9C48C] text-[#2A2620] placeholder-gray-400 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[#5B5444] block font-medium">
                    Mobile Number (for WhatsApp dispatch tracking){' '}
                    <span className="text-[#D4AF37]">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    name="phone"
                    placeholder="+91 98XXXXXXXX"
                    value={formData.phone}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#D9C48C] text-[#2A2620] placeholder-gray-400 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>
            </div>

            {/* Shipping Address */}
            <div className="p-6 rounded-2xl bg-[#F8F2E3] border border-[#EBDDB4] space-y-4">
              <h2 className="text-sm font-serif font-bold text-[#7A5C16] uppercase tracking-wider flex items-center gap-2">
                <span>2. Delivery Address (India)</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[#5B5444] block font-medium">
                    Flat / House No. / Building Name / Street{' '}
                    <span className="text-[#D4AF37]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    name="addressLine1"
                    placeholder="House / Flat No., Building & Street"
                    value={formData.addressLine1}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#D9C48C] text-[#2A2620] placeholder-gray-400 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[#5B5444] block font-medium">
                    Area / Landmark (Optional)
                  </label>
                  <input
                    type="text"
                    name="addressLine2"
                    placeholder="Sector, Colony, or Nearby Landmark"
                    value={formData.addressLine2}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#D9C48C] text-[#2A2620] placeholder-gray-400 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[#5B5444] block font-medium">
                    City <span className="text-[#D4AF37]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    name="city"
                    placeholder="e.g. Mumbai / Delhi"
                    value={formData.city}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#D9C48C] text-[#2A2620] placeholder-gray-400 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[#5B5444] block font-medium">
                    State <span className="text-[#D4AF37]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    name="state"
                    placeholder="e.g. Maharashtra"
                    value={formData.state}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#D9C48C] text-[#2A2620] placeholder-gray-400 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[#5B5444] block font-medium">
                    PIN Code <span className="text-[#D4AF37]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    name="postalCode"
                    placeholder="6-digit PIN"
                    value={formData.postalCode}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#D9C48C] text-[#2A2620] placeholder-gray-400 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[#5B5444] block font-medium">Country</label>
                  <input
                    type="text"
                    disabled
                    value="India"
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#EBDDB4] text-[#6E675A]"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[#5B5444] block font-medium">
                    Delivery Instructions / Special Notes (Optional)
                  </label>
                  <textarea
                    rows={2}
                    name="orderNotes"
                    placeholder="Gift wrap requests or delivery timing preferences..."
                    value={formData.orderNotes}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#D9C48C] text-[#2A2620] placeholder-gray-400 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>
            </div>

            {/* Payment Method Selector */}
            <div className="p-6 rounded-2xl bg-[#F8F2E3] border border-[#EBDDB4] space-y-4">
              <h2 className="text-sm font-serif font-bold text-[#7A5C16] uppercase tracking-wider flex items-center gap-2">
                <span>3. Payment Method</span>
              </h2>

              <div className="space-y-3">
                {razorpayEnabled && (
                  <label
                    className={`flex items-center justify-between p-4 rounded-xl border cursor-pointer transition-all ${
                      paymentMethod === 'RAZORPAY'
                        ? 'border-[#D4AF37] bg-[#D4AF37]/10 text-[#2A2620]'
                        : 'border-[#EBDDB4] bg-white text-[#6E675A]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="paymentMethod"
                        checked={paymentMethod === 'RAZORPAY'}
                        onChange={() => setPaymentMethod('RAZORPAY')}
                        className="accent-[#D4AF37]"
                      />
                      <div>
                        <span className="text-xs font-semibold text-[#2A2620] block">
                          Online Payment (Razorpay)
                        </span>
                        <span className="text-[11px] text-[#6E675A]">
                          UPI (Google Pay, PhonePe, Paytm), Cards, Wallets & Net Banking
                        </span>
                      </div>
                    </div>
                    <CreditCard className="w-5 h-5 text-[#D4AF37]" />
                  </label>
                )}

                {codEnabled && (
                  <label
                    className={`flex items-center justify-between p-4 rounded-xl border cursor-pointer transition-all ${
                      paymentMethod === 'CASH_ON_DELIVERY'
                        ? 'border-[#D4AF37] bg-[#D4AF37]/10 text-[#2A2620]'
                        : 'border-[#EBDDB4] bg-white text-[#6E675A]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="paymentMethod"
                        checked={paymentMethod === 'CASH_ON_DELIVERY'}
                        onChange={() => setPaymentMethod('CASH_ON_DELIVERY')}
                        className="accent-[#D4AF37]"
                      />
                      <div>
                        <span className="text-xs font-semibold text-[#2A2620] block">
                          Cash on Delivery
                        </span>
                        <span className="text-[11px] text-[#6E675A]">
                          Subject to telephone/WhatsApp verification
                        </span>
                      </div>
                    </div>
                    <Truck className="w-5 h-5 text-[#6E675A]" />
                  </label>
                )}
              </div>
            </div>
          </div>

          {/* Right: Order Review & Confirmation (5 Cols) */}
          <div className="lg:col-span-5 space-y-6">
            <div className="p-6 rounded-2xl bg-[#F8F2E3] border border-[#D4AF37]/30 shadow-xl space-y-4">
              <h3 className="text-base font-serif font-bold text-[#2A2620] border-b border-[#EBDDB4] pb-3">
                Items in this Order ({items.length})
              </h3>

              <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
                {items.map((item) => (
                  <div key={item.id} className="flex gap-3 text-xs">
                    <div className="relative w-14 h-14 rounded-lg overflow-hidden bg-white border border-[#EBDDB4] flex-shrink-0">
                      <Image
                        src={getItemImage(item)}
                        alt={item.product?.name || 'Personalized Gift'}
                        fill
                        className="object-contain p-1 mix-blend-multiply"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="font-semibold text-gray-800 line-clamp-2 leading-snug">
                        {item.product?.name || 'Personalized Gift'}
                      </h4>
                      <p className="text-[11px] text-[#6E675A]">Qty: {item.quantity}</p>
                      {item.customization?.customText && (
                        <p className="text-[10px] text-[#D4AF37] truncate">
                          Engraved: &quot;{item.customization.customText}&quot;
                        </p>
                      )}
                    </div>
                    <div className="text-right font-serif font-semibold text-[#2A2620]">
                      {formatCurrency(item.totalPrice)}
                    </div>
                  </div>
                ))}
              </div>

              {/* Coupon Input inside Checkout */}
              {!couponCode && (
                <div className="pt-2 border-t border-[#EBDDB4]">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value)}
                      placeholder="Promo code (e.g. RYNOCHI10)"
                      className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#D9C48C] text-[#2A2620] text-xs uppercase placeholder-gray-400 focus:outline-none focus:border-[#D4AF37]"
                    />
                    <button
                      type="button"
                      onClick={handleApplyCoupon}
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-white border border-[#D9C48C] text-[#7A5C16] hover:bg-[#D4AF37] hover:text-navy-950 transition-colors"
                    >
                      Apply
                    </button>
                  </div>
                  {couponError && <p className="text-[11px] text-rose-500 mt-1">{couponError}</p>}
                </div>
              )}

              {/* Price Details */}
              <div className="pt-3 border-t border-[#EBDDB4] space-y-2 text-xs text-[#5B5444]">
                <div className="flex justify-between">
                  <span>Subtotal:</span>
                  <span className="text-[#2A2620] font-medium">{formatCurrency(subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Laser Personalization:</span>
                  <span className="text-emerald-600 font-medium">FREE</span>
                </div>
                {customizationTotal > 0 && (
                  <div className="flex justify-between">
                    <span>Artwork Setup:</span>
                    <span>{formatCurrency(customizationTotal)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Shipping Fee:</span>
                  <span>{shippingFee === 0 ? 'FREE' : formatCurrency(shippingFee)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Estimated GST ({settings?.taxRatePercent ?? 18}% incl.):</span>
                  <span>{formatCurrency(taxAmount)}</span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-600 font-semibold">
                    <span className="flex items-center gap-1">
                      <Tag className="w-3 h-3" /> Discount ({couponCode}):
                    </span>
                    <div className="flex items-center gap-2">
                      <span>-{formatCurrency(discountAmount)}</span>
                      <button
                        type="button"
                        onClick={removeCoupon}
                        className="text-[10px] text-rose-500 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex justify-between text-base font-bold text-[#2A2620] pt-2 border-t border-[#EBDDB4]">
                  <span>Payable Amount:</span>
                  <span className="text-xl text-[#D4AF37] font-serif">
                    {formatCurrency(finalTotal)}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={isProcessing || (!razorpayEnabled && !codEnabled)}
                className="btn-luxury-gold w-full py-4 px-6 rounded-xl font-bold text-sm tracking-wide text-navy-950 shadow-xl shadow-[#D4AF37]/25 flex items-center justify-center gap-2 group/btn disabled:opacity-50"
              >
                {isProcessing ? (
                  <span>Processing Secure Order...</span>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>
                      {paymentMethod === 'RAZORPAY'
                        ? `Pay ${formatCurrency(finalTotal)} via Razorpay`
                        : `Confirm COD Order (${formatCurrency(finalTotal)})`}
                    </span>
                    <ArrowRight className="w-4 h-4 group-hover/btn:translate-x-1 transition-transform duration-300" />
                  </>
                )}
              </button>

              <div className="flex items-center justify-center gap-2 text-[11px] text-[#6E675A] pt-1">
                <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Encrypted 256-bit Secure Transaction</span>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
