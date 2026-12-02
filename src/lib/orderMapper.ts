import { Order } from './types';

export function mapDbOrderToModel(row: any): Order {
  const createdAt = row.created_at || new Date().toISOString();
  const isPaid = row.payment_status === 'PAID';
  const statusHistory = [
    {
      id: `hist_${row.id}_1`,
      status: 'ORDER_PLACED' as const,
      notes: 'Order registered online.',
      changedBy: 'SYSTEM',
      createdAt,
    },
    ...(isPaid
      ? [
          {
            id: `hist_${row.id}_2`,
            status: 'PAYMENT_CONFIRMED' as const,
            notes: row.razorpay_payment_id
              ? `Online payment confirmed (Ref: ${row.razorpay_payment_id}).`
              : `Online payment confirmed via ${row.payment_method || 'Online Gateway'}.`,
            changedBy: 'SYSTEM',
            createdAt: row.updated_at || createdAt,
          },
        ]
      : []),
  ];

  return {
    id: row.id,
    orderNumber: row.order_number,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerPhone: row.customer_phone,
    shippingAddress:
      typeof row.shipping_address === 'string'
        ? JSON.parse(row.shipping_address)
        : row.shipping_address,
    items: typeof row.items === 'string' ? JSON.parse(row.items) : row.items,
    subtotal: Number(row.subtotal),
    customizationTotal: Number(row.customization_total || 0),
    shippingFee: Number(row.shipping_fee || 0),
    discountAmount: Number(row.discount_amount || 0),
    taxAmount: Number(row.tax_amount || 0),
    totalAmount: Number(row.total_amount),
    currency: row.currency || 'INR',
    status: row.status,
    paymentStatus: row.payment_status,
    paymentMethod: row.payment_method,
    razorpayOrderId: row.razorpay_order_id || undefined,
    razorpayPaymentId: row.razorpay_payment_id || undefined,
    trackingNumber: row.tracking_number || undefined,
    courierName: row.delivery_partner || undefined,
    deliveryPartner: row.delivery_partner || undefined,
    trackingUrl: row.tracking_url || undefined,
    notes: row.notes || undefined,
    customerNotes: row.notes || undefined,
    createdAt,
    updatedAt: row.updated_at || createdAt,
    statusHistory,
  };
}

export function buildDbOrderRow(order: Order) {
  return {
    id: order.id,
    order_number: order.orderNumber,
    customer_name: order.customerName,
    customer_email: order.customerEmail,
    customer_phone: order.customerPhone,
    shipping_address: order.shippingAddress,
    items: order.items,
    subtotal: order.subtotal,
    customization_total: order.customizationTotal,
    shipping_fee: order.shippingFee,
    discount_amount: order.discountAmount,
    tax_amount: order.taxAmount,
    total_amount: order.totalAmount,
    currency: order.currency,
    status: order.status,
    payment_status: order.paymentStatus,
    payment_method: order.paymentMethod,
    razorpay_order_id: order.razorpayOrderId || null,
    razorpay_payment_id: order.razorpayPaymentId || null,
    tracking_number: order.trackingNumber || null,
    delivery_partner: order.deliveryPartner || order.courierName || null,
    tracking_url: order.trackingUrl || null,
    notes: order.customerNotes || order.notes || null,
    created_at: order.createdAt,
    updated_at: order.updatedAt,
  };
}
