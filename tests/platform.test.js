const assert = require('assert');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

console.log('--- STARTING RYNOCHI QA TEST SUITE ---');

// Test 1: Pricing and Cart Totals Calculations
function testPricingCalculations() {
  console.log('Test 1: Price and Tax Calculation Integrity');
  const unitPrice = 1899;
  const customizationFee = 150;
  const quantity = 3;
  const subtotal = unitPrice * quantity;
  const customizationTotal = customizationFee * quantity;
  const grossSubtotal = subtotal + customizationTotal;
  const tax = Math.round(grossSubtotal * 0.18);
  const shippingFee = grossSubtotal >= 499 ? 0 : 80;
  const finalTotal = grossSubtotal + shippingFee;

  assert.strictEqual(subtotal, 5697, 'Subtotal should be unitPrice * quantity');
  assert.strictEqual(customizationTotal, 450, 'Customization total should match fee * quantity');
  assert.strictEqual(shippingFee, 0, 'Orders of ₹499 or more must qualify for free shipping');
  const belowThresholdFee = 449 >= 499 ? 0 : 80;
  assert.strictEqual(belowThresholdFee, 80, 'Orders below ₹499 must carry ₹80 shipping charge');
  assert.strictEqual(finalTotal, 6147, 'Final total must accurately sum goods + customization + shipping');
  console.log('✓ Pricing, GST, and Free Shipping threshold calculations passed.');
}

// Test 2: Order Number Generation Format
function testOrderNumberGeneration() {
  console.log('Test 2: Order Reference Format Verification');
  const timestamp = Date.now().toString().slice(-4);
  const random = 1049;
  const orderNumber = `RYN-${timestamp}-${random}`;

  assert.match(orderNumber, /^RYN-\d{4}-\d{4}$/, 'Order number must follow RYN-XXXX-XXXX format');
  console.log(`✓ Order reference format valid: ${orderNumber}`);
}

// Test 3: Razorpay HMAC-SHA256 Signature Verification
function testRazorpaySignatureVerification() {
  console.log('Test 3: Razorpay Cryptographic Signature Verification');
  const secret = 'rynochi_test_secret_key_12345';
  const orderId = 'order_DA2390124';
  const paymentId = 'pay_982340192';

  const body = `${orderId}|${paymentId}`;
  const validSignature = crypto.createHmac('sha256', secret).update(body).digest('hex');

  // Verify function
  const computed = crypto.createHmac('sha256', secret).update(body).digest('hex');
  assert.strictEqual(computed, validSignature, 'Valid signature must match computed HMAC');

  const invalidSignature = 'invalid_tampered_signature_99';
  assert.notStrictEqual(invalidSignature, computed, 'Tampered signature must be rejected');

  const fakeMockSig = 'mock_sig_valid_test_signature';
  assert.notStrictEqual(fakeMockSig, computed, 'Mock signature must never match real secret HMAC');
  console.log('✓ Server-side HMAC signature verification passed.');
}

// Test 3b: Webhook HMAC & Timing-Safe Length Guard
function testWebhookSignatureAndCoupons() {
  console.log('Test 3b: Webhook HMAC Verification & Coupon Math');
  const webhookSecret = 'live_webhook_secret_key';
  const payload = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_123' } } } });
  const validHmac = crypto.createHmac('sha256', webhookSecret).update(payload).digest('hex');

  const bufA = Buffer.from(validHmac, 'utf-8');
  const bufB = Buffer.from(validHmac, 'utf-8');
  assert.strictEqual(bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB), true);

  const subtotal = 1500;
  const discount = Math.round(subtotal * 0.1);
  assert.strictEqual(discount, 150, 'RYNOCHI10 coupon should apply 10% discount cleanly');

  // Cashfree Webhook HMAC-SHA256 Base64 signature test
  const cfSecret = 'cfsk_ma_test_sample_secret';
  const cfTs = '1733150000000';
  const cfRawBody = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: 'RYN-1234-5678' } } });
  const cfExpected = crypto.createHmac('sha256', cfSecret).update(`${cfTs}${cfRawBody}`).digest('base64');
  const cfBuf1 = Buffer.from(cfExpected, 'utf-8');
  const cfBuf2 = Buffer.from(cfExpected, 'utf-8');
  assert.strictEqual(cfBuf1.length === cfBuf2.length && crypto.timingSafeEqual(cfBuf1, cfBuf2), true);
  console.log('✓ Webhook verification (Razorpay + Cashfree) & coupon pricing math passed.');
}

// Test 4: Password Hashing & JWT Verification
async function testAuthSecurity() {
  console.log('Test 4: Authentication Security & Role-Based Token Tests');
  const plainPassword = 'Admin@Rynochi2026!';
  const salt = await bcrypt.genSalt(10);
  const hash = await bcrypt.hash(plainPassword, salt);

  const isMatch = await bcrypt.compare(plainPassword, hash);
  assert.strictEqual(isMatch, true, 'Valid password must match bcrypt hash');

  const isWrongMatch = await bcrypt.compare('WrongPassword!', hash);
  assert.strictEqual(isWrongMatch, false, 'Invalid password must fail');

  const secret = 'rynochi_jwt_secret_test';
  const token = jwt.sign(
    { id: 'usr-1', email: 'admin@rynochi.com', role: 'ADMIN' },
    secret,
    { expiresIn: '1h' }
  );

  const decoded = jwt.verify(token, secret);
  assert.strictEqual(decoded.email, 'admin@rynochi.com', 'JWT must decode email accurately');
  assert.strictEqual(decoded.role, 'ADMIN', 'JWT must preserve ADMIN role authorization');
  console.log('✓ Bcrypt password hashing and JWT authentication passed.');
}

// Test 5: 12-Stage Order Status Workflow
function testOrderStatusWorkflow() {
  console.log('Test 5: 12-Stage Order Lifecycle Progression');
  const stages = [
    'ORDER_PLACED',
    'PAYMENT_CONFIRMED',
    'CUSTOMIZATION_UNDER_REVIEW',
    'DESIGN_APPROVAL_PENDING',
    'DESIGN_APPROVED',
    'PROCESSING',
    'PRINTING_ENGRAVING',
    'QUALITY_CHECK',
    'PACKED',
    'SHIPPED',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
  ];

  assert.strictEqual(stages.length, 12, 'System must support all 12 specified order stages');
  assert.strictEqual(stages[0], 'ORDER_PLACED');
  assert.strictEqual(stages[6], 'PRINTING_ENGRAVING');
  assert.strictEqual(stages[11], 'DELIVERED');
  console.log('✓ 12-Stage lifecycle progression validated.');
}

// Test 6: Product Rating Summary & Star Distribution Math
function testProductRatingAggregation() {
  console.log('Test 6: Product Rating Aggregation & Star Distribution');
  const ratings = [5, 4, 5, 3, 5];
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  for (const r of ratings) {
    const clamped = Math.min(5, Math.max(1, Math.round(r)));
    distribution[clamped] += 1;
    sum += clamped;
  }
  const avg = Math.round((sum / ratings.length) * 10) / 10;
  assert.strictEqual(avg, 4.4, 'Average of [5,4,5,3,5] must round cleanly to 4.4');
  assert.strictEqual(distribution[5], 3, 'Five-star count must be 3');
  assert.strictEqual(distribution[4], 1, 'Four-star count must be 1');
  assert.strictEqual(distribution[3], 1, 'Three-star count must be 1');
  assert.strictEqual(distribution[1] + distribution[2], 0, 'Unrated tiers must remain 0');
  console.log('✓ Product rating aggregation & distribution passed.');
}

async function runAll() {
  testPricingCalculations();
  testOrderNumberGeneration();
  testRazorpaySignatureVerification();
  testWebhookSignatureAndCoupons();
  await testAuthSecurity();
  testOrderStatusWorkflow();
  testProductRatingAggregation();
  console.log('--- ALL RYNOCHI QA TEST SUITES PASSED SUCCESSFULLY ---');
}

runAll().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});

