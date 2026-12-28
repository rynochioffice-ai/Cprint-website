'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  Upload,
  CheckCircle2,
  ShieldCheck,
  Truck,
  MessageCircle,
  HelpCircle,
  AlertCircle,
  ShoppingBag,
  Zap,
  Star,
} from 'lucide-react';
import { Product, ProductVariant, CustomizationDetails } from '@/lib/types';
import { getBaselineRatingStats } from '@/lib/ratingDefaults';
import { getPlacementOptionsForProduct, isPenProductOrCategory } from '@/lib/categorySpecs';
import { formatCurrency, calculateDiscountPercentage } from '@/lib/utils';
import { useCart } from '@/lib/store';
import EngravingPreviewCanvas from './EngravingPreviewCanvas';

interface CustomizationEngineProps {
  product: Product;
}

export const CustomizationEngine: React.FC<CustomizationEngineProps> = ({ product }) => {
  const router = useRouter();
  const { addItem } = useCart();

  const safeSku = product?.sku || '';
  const placementOptions = useMemo(() => getPlacementOptionsForProduct(product), [product]);
  const showsPenCapField = isPenProductOrCategory(
    product?.categoryId,
    product?.categoryName,
    product?.name,
    safeSku
  );

  // Selected variant
  const [selectedVariant, setSelectedVariant] = useState<ProductVariant | undefined>(
    product?.variants?.[0]
  );

  // Customization Form State
  const [primaryText, setPrimaryText] = useState('Saurabh Kumar');
  const [secondaryText, setSecondaryText] = useState('');
  const [selectedFont, setSelectedFont] = useState('Great Vibes');
  const [selectedPlacement, setSelectedPlacement] = useState(
    placementOptions[0] || 'Center Brass Nameplate'
  );

  useEffect(() => {
    setSelectedPlacement(placementOptions[0] || 'Center Brass Nameplate');
  }, [product?.id, placementOptions]);
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [uploadedLogo, setUploadedLogo] = useState<{
    file: File | null;
    previewUrl: string | null;
    name: string;
  }>({ file: null, previewUrl: null, name: '' });
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Quantity
  const [quantity, setQuantity] = useState(product.minOrderQty || 1);
  const [activeTab, setActiveTab] = useState<'preview' | 'specs'>('preview');

  // Handle Logo Upload with validation & CDN upload
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    // Allowed MIME types: PNG, JPEG, SVG, PDF
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml', 'application/pdf'];
    if (!allowedTypes.includes(file.type)) {
      setUploadError('Please upload an image file (PNG, JPG, SVG) or PDF artwork.');
      return;
    }

    // Size limit: 10MB
    if (file.size > 10 * 1024 * 1024) {
      setUploadError('Artwork file size must be under 10MB.');
      return;
    }

    const objectUrl = file.type === 'application/pdf' ? null : URL.createObjectURL(file);
    setUploadedLogo({
      file,
      previewUrl: objectUrl,
      name: file.name,
    });

    // Upload to CDN / server so admin panel receives downloadable permanent URL
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('bucket', 'product-images');
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (res.ok && data?.url) {
        setUploadedLogo({
          file,
          previewUrl: data.url,
          name: file.name,
        });
      }
    } catch {
      // Keep local preview fallback if offline
    }
  };

  // Pricing calculations
  const variantPriceAdjustment = selectedVariant?.priceAdjustment || 0;
  const currentBasePrice = (product.discountPrice || product.basePrice) + variantPriceAdjustment;
  const logoExtraCharge = uploadedLogo.file ? 150 : 0;
  const unitCustomizationCharge = product.additionalCustomizationFee + logoExtraCharge;
  const finalUnitPrice = currentBasePrice + unitCustomizationCharge;
  const totalPrice = finalUnitPrice * quantity;

  const discountPercent = calculateDiscountPercentage(
    product.basePrice + variantPriceAdjustment,
    currentBasePrice
  );

  // Cart addition
  const handleAddToCart = (buyNow: boolean = false) => {
    const customizationData: CustomizationDetails = {
      customerName: primaryText.trim() || undefined,
      customText: primaryText.trim() || undefined,
      fontName: selectedFont,
      fontColor: 'Metallic Brass Gold',
      placement: selectedPlacement,
      artworkUrl: uploadedLogo.previewUrl || undefined,
      artworkFileName: uploadedLogo.name || undefined,
      specialInstructions: specialInstructions.trim() || undefined,
      extraCharges: logoExtraCharge,
    };

    addItem({
      id: `${product.id}-${selectedVariant?.id || 'default'}-${Date.now()}`,
      productId: product.id,
      product,
      variantId: selectedVariant?.id,
      variantName: selectedVariant?.name,
      quantity,
      unitPrice: currentBasePrice,
      customizationCharges: unitCustomizationCharge,
      customization: customizationData,
      totalPrice,
    });

    if (buyNow) {
      router.push('/checkout');
    }
  };

  // WhatsApp Enquiry Link Generator
  const generateWhatsAppLink = () => {
    const businessPhone = '917277338436';
    const text = encodeURIComponent(
      `Hello RYNOCHI Team! I'm interested in personalizing:\n\n*Product:* ${product.name} (SKU: ${product.sku})\n*Engraved Name:* ${primaryText || 'Not specified'}\n*Quantity:* ${quantity}\n*Variant:* ${selectedVariant?.name || 'Standard'}\n\nPlease share design assistance and delivery estimates.`
    );
    return `https://wa.me/${businessPhone}?text=${text}`;
  };

  return (
    <div id="customization-form" className="flex flex-col gap-8 w-full scroll-mt-24">
      {/* Title & Pricing Header */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <span className="px-2.5 py-0.5 rounded text-xs font-semibold uppercase tracking-wider bg-gold-400/20 text-[#D4AF37] border border-gold-400/30">
            {product.categoryName}
          </span>
          <span className="text-xs text-[#6E675A]">SKU: {selectedVariant?.sku || product.sku}</span>
          {product.stock > 0 ? (
            <span className="text-xs text-emerald-400 font-medium flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
              In Stock (Ships in 24h)
            </span>
          ) : (
            <span className="text-xs text-rose-400 font-medium">Out of Stock</span>
          )}
        </div>

        <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif font-bold text-[#2A2620] tracking-tight leading-snug">
          {product.name}
        </h1>

        {(() => {
          const baseline = getBaselineRatingStats(product.id);
          const ratingValue =
            product.rating && Number(product.rating) > 0
              ? Number(product.rating)
              : baseline.baseRating;
          const ratingCount =
            product.reviewCount && Number(product.reviewCount) > 0
              ? Number(product.reviewCount)
              : baseline.baseCount;

          return (
            <a
              href="#product-reviews"
              className="inline-flex items-center gap-2 mt-2 text-xs font-semibold text-[#7A5C16] hover:text-[#5C430D] group/rate"
            >
              <span className="flex items-center gap-0.5 text-[#C9A24B]">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    className={`w-4 h-4 ${
                      s <= Math.round(ratingValue)
                        ? 'fill-[#C9A24B] text-[#C9A24B]'
                        : 'text-[#D9C48C]'
                    }`}
                  />
                ))}
              </span>
              <span className="font-bold text-[#2A2620]">{ratingValue.toFixed(1)}</span>
              <span className="text-[#6E675A] underline decoration-[#D9C48C] underline-offset-4 group-hover/rate:decoration-[#8F6A17]">
                ({ratingCount} Ratings) · Rate Product
              </span>
            </a>
          );
        })()}

        <div className="flex items-baseline gap-3 mt-3">
          <span className="text-3xl font-bold text-[#D4AF37] font-serif">
            {formatCurrency(finalUnitPrice)}
          </span>
          {product.discountPrice && (
            <>
              <span className="text-lg text-gray-500 line-through">
                {formatCurrency(product.basePrice + variantPriceAdjustment)}
              </span>
              <span className="px-2 py-0.5 text-xs font-bold text-emerald-800 bg-emerald-100 border border-emerald-500/40 rounded">
                Save {discountPercent}%
              </span>
            </>
          )}
          <span className="text-xs text-[#6E675A] font-sans">Inclusive of all taxes & engraving</span>
        </div>
      </div>

      {/* Interactive Mockup Canvas on Mobile or Tablet */}
      <div className="lg:hidden w-full">
        <EngravingPreviewCanvas
          productImage={selectedVariant?.imageUrl || product?.images?.[0] || '/images/products-optimized/1.png'}
          productName={product?.name || 'Personalized Gift'}
          engravedText={primaryText}
          secondaryText={secondaryText}
          selectedFont={selectedFont}
          placement={selectedPlacement}
          uploadedLogoUrl={uploadedLogo.previewUrl}
          sku={safeSku}
          categoryId={product?.categoryId}
          categoryName={product?.categoryName}
        />
      </div>

      {/* Color / Variant Selection */}
      {product.variants && product.variants.length > 0 && (
        <div className="space-y-2">
          <label className="text-xs font-semibold uppercase tracking-wider text-[#5B5444]">
            Select Color / Finish: <span className="text-[#D4AF37]">{selectedVariant?.colorName}</span>
          </label>
          <div className="flex items-center gap-3">
            {product.variants.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setSelectedVariant(v)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
                  selectedVariant?.id === v.id
                    ? 'border-[#8F6A17] bg-[#FBF3DC] text-[#7A5C16] ring-1 ring-[#D4AF37]'
                    : 'border-[#EBDDB4] bg-white text-[#2A2620] hover:border-[#C9A24B]'
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full border border-black/30 shadow-sm"
                  style={{ backgroundColor: v.colorCode }}
                />
                {v.colorName}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Personalization Engine Box */}
      <div className="p-6 rounded-2xl bg-gradient-to-b from-[#111C3A] to-[#0A1128] border border-[#D4AF37]/40 shadow-xl space-y-5">
        <div className="flex items-center justify-between border-b border-[#D4AF37]/30 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#D4AF37]" />
            <h2 className="text-base font-serif font-bold text-[#F3E5AB] tracking-wide">
              Laser Engraving Studio
            </h2>
          </div>
          <span className="text-xs text-[#E5C158] bg-[#D4AF37]/15 px-2.5 py-0.5 rounded border border-[#D4AF37]/30 font-medium">
            Complimentary Preview
          </span>
        </div>

        {/* 1. Enter Engraving Name */}
        <div className="space-y-1.5">
          <div className="flex justify-between items-center text-xs">
            <label className="font-semibold text-[#F3E5AB]">
              Personalized Name or Text to Engrave <span className="text-[#D4AF37]">*</span>
            </label>
            <span className="text-[#E5C76B]">{primaryText.length} / 25 chars</span>
          </div>
          <input
            type="text"
            maxLength={25}
            value={primaryText}
            onChange={(e) => setPrimaryText(e.target.value)}
            placeholder="e.g. Aarav Sharma"
            className="w-full px-4 py-2.5 rounded-xl !bg-[#FFFDF8] border border-[#D4AF37]/60 !text-[#1F1B16] font-semibold placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-[#D4AF37] transition-all text-sm tracking-wide"
          />
          <p className="text-[11px] text-[#E5C76B]">
            Precision laser-etched in enduring metallic golden brass.
          </p>
        </div>

        {/* 2. Secondary Text (e.g. Pen cap or designation) */}
        {showsPenCapField && (
          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs">
              <label className="font-semibold text-[#F3E5AB]">
                Designation / Organization (Optional)
              </label>
              <span className="text-[#E5C76B]">{secondaryText.length} / 20 chars</span>
            </div>
            <input
              type="text"
              maxLength={20}
              value={secondaryText}
              onChange={(e) => setSecondaryText(e.target.value)}
              placeholder="e.g. CEO / Doctor / TechCorp"
              className="w-full px-4 py-2 rounded-xl !bg-[#FFFDF8] border border-[#D9C48C] !text-[#1F1B16] font-medium placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-[#D4AF37] transition-all text-sm"
            />
          </div>
        )}

        {/* 3. Typography Selection */}
        <div className="space-y-2">
          <label className="text-xs font-semibold text-[#F3E5AB] block">
            Choose Typography Style:
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { id: 'Great Vibes', name: 'Great Vibes', sample: 'Calligraphy', style: "var(--font-great-vibes), 'Great Vibes', cursive" },
              { id: 'Cinzel', name: 'Cinzel', sample: 'CLASSIC SERIF', style: "var(--font-cinzel), 'Cinzel', serif" },
              { id: 'Playfair Display', name: 'Playfair', sample: 'Editorial', style: "var(--font-cormorant), 'Playfair Display', serif" },
              { id: 'Montserrat', name: 'Montserrat', sample: 'MODERN SANS', style: "var(--font-montserrat), 'Montserrat', sans-serif" },
            ].map((font) => (
              <button
                key={font.id}
                type="button"
                onClick={() => setSelectedFont(font.id)}
                className={`flex flex-col items-center justify-center p-2.5 rounded-xl border text-center transition-all ${
                  selectedFont === font.id
                    ? 'border-[#D4AF37] bg-[#D4AF37]/25 text-[#F3E5AB] shadow-md ring-1 ring-[#D4AF37]'
                    : 'border-[#D4AF37]/30 bg-[#0A1128] text-gray-200 hover:border-[#D4AF37]/70'
                }`}
              >
                <span className="text-xs text-[#F3E5AB] truncate max-w-full" style={{ fontFamily: font.style }}>
                  {font.sample}
                </span>
                <span className="text-[10px] text-[#C5A059] mt-1">{font.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 4. Placement Option */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#F3E5AB] block">
            Engraving Placement:
          </label>
          <div className="flex flex-wrap gap-2">
            {placementOptions.map((place) => (
              <button
                key={place}
                type="button"
                onClick={() => setSelectedPlacement(place)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                  selectedPlacement === place
                    ? 'border-[#D4AF37] bg-[#D4AF37]/25 text-[#F3E5AB] font-semibold'
                    : 'border-[#D4AF37]/30 bg-[#0A1128] text-gray-200 hover:border-[#D4AF37]/70'
                }`}
              >
                {place}
              </button>
            ))}
          </div>
        </div>

        {/* 5. Logo / Artwork Upload (Optional for corporate) */}
        <div className="space-y-1.5">
          <div className="flex justify-between items-center text-xs">
            <label className="font-semibold text-[#F3E5AB] flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
              Upload Corporate Logo or Monogram (Optional)
            </label>
            <span className="text-[#E5C158] font-medium">+₹150 for setup</span>
          </div>

          <label className="flex flex-col items-center justify-center p-3 border-2 border-dashed border-[#D9C48C] hover:border-[#D4AF37] rounded-xl cursor-pointer bg-[#FFFDF8] transition-colors">
            <span className="text-xs font-medium text-[#2A2620]">
              {uploadedLogo.name ? (
                <span className="text-emerald-700 font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> {uploadedLogo.name}
                </span>
              ) : (
                'Click to upload PNG, SVG, JPG or PDF artwork'
              )}
            </span>
            <span className="text-[10px] text-[#6E675A] mt-0.5">Max size 10MB</span>
            <input
              type="file"
              accept=".png,.jpg,.jpeg,.svg,.pdf"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>
          {uploadError && (
            <p className="text-xs text-rose-400 flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" /> {uploadError}
            </p>
          )}
        </div>

        {/* 6. Special Instructions */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#F3E5AB] block">
            Special Instructions for Craftsman (Optional):
          </label>
          <textarea
            rows={2}
            value={specialInstructions}
            onChange={(e) => setSpecialInstructions(e.target.value)}
            placeholder="Any specific engraving alignment or capitalization notes..."
            className="w-full px-3 py-2 rounded-xl !bg-[#FFFDF8] border border-[#D9C48C] !text-[#1F1B16] font-medium placeholder-gray-500 text-xs focus:outline-none focus:ring-2 focus:ring-[#D4AF37]"
          />
        </div>
      </div>

      {/* Quantity & Order Actions */}
      <div className="space-y-4">
        <div className="flex items-center gap-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#5B5444] block">Quantity:</label>
            <div className="flex items-center border border-[#D9C48C] bg-white rounded-xl overflow-hidden shadow-sm">
              <button
                type="button"
                onClick={() => setQuantity(Math.max(product.minOrderQty || 1, quantity - 1))}
                className="px-3.5 py-2 text-[#7A5C16] hover:text-[#2A2620] hover:bg-[#F8F2E3] transition-colors font-bold"
              >
                -
              </button>
              <span className="px-4 py-2 text-sm font-bold text-[#2A2620] min-w-[2.5rem] text-center">
                {quantity}
              </span>
              <button
                type="button"
                onClick={() => setQuantity(quantity + 1)}
                className="px-3.5 py-2 text-[#7A5C16] hover:text-[#2A2620] hover:bg-[#F8F2E3] transition-colors font-bold"
              >
                +
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-1">
            <span className="text-xs text-[#6E675A] font-medium">Total Payable Amount:</span>
            <div className="text-2xl font-bold text-[#8F6A17] font-serif">
              {formatCurrency(totalPrice)}
            </div>
          </div>
        </div>

        {/* Primary CTA Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          <button
            type="button"
            onClick={() => handleAddToCart(false)}
            className="btn-luxury-gold w-full py-3.5 px-6 rounded-xl font-bold text-sm tracking-wide text-navy-950 shadow-lg shadow-[#D4AF37]/25 flex items-center justify-center gap-2 group/btn"
          >
            <ShoppingBag className="w-4 h-4 group-hover/btn:scale-110 transition-transform duration-300" />
            <span>Add To Cart</span>
          </button>

          <button
            type="button"
            onClick={() => handleAddToCart(true)}
            className="btn-luxury-gold w-full py-3.5 px-6 rounded-xl font-bold text-sm tracking-wide text-navy-950 shadow-lg shadow-[#D4AF37]/25 flex items-center justify-center gap-2 group/btn"
          >
            <Zap className="w-4 h-4 group-hover/btn:scale-110 transition-transform duration-300" />
            <span>Buy Now</span>
          </button>
        </div>

        {/* Alternative: WhatsApp Enquiry CTA with Official WhatsApp Logo */}
        <a
          href={generateWhatsAppLink()}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full py-3.5 px-5 rounded-xl text-xs sm:text-sm font-bold text-white bg-[#25D366] hover:bg-[#1FB858] border border-emerald-400/50 flex items-center justify-center gap-2.5 transition-all duration-300 shadow-lg shadow-[#25D366]/25 active:scale-95"
        >
          <svg
            className="w-5 h-5 fill-current flex-shrink-0"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2zm.01 1.67c2.2 0 4.26.86 5.82 2.41a8.17 8.17 0 0 1 2.41 5.83c0 4.54-3.7 8.24-8.24 8.24-1.48 0-2.93-.4-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.196 8.196 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.24-8.24zm4.52 11.66c-.25-.13-1.47-.72-1.7-.81-.23-.08-.39-.13-.56.13-.17.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.13-1.05-.39-2-1.23-.74-.66-1.24-1.47-1.38-1.72-.14-.25-.02-.38.11-.5.11-.11.25-.29.37-.43.13-.15.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.13-.56-1.35-.77-1.85-.2-.49-.41-.42-.56-.43h-.48c-.17 0-.44.06-.67.31-.23.25-.88.86-.88 2.1 0 1.24.9 2.44 1.03 2.61.13.17 1.77 2.7 4.29 3.79.6.26 1.07.41 1.44.53.61.19 1.16.17 1.6.1.49-.07 1.47-.6 1.68-1.18.21-.58.21-1.07.15-1.18-.06-.11-.22-.18-.47-.3z" />
          </svg>
          <span>Enquire or Order via WhatsApp (Instant Support)</span>
        </a>
      </div>

      {/* Trust & Guarantee Badges */}
      <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[#EBDDB4] text-center">
        <div className="flex flex-col items-center gap-1 text-[11px] text-[#6E675A]">
          <ShieldCheck className="w-5 h-5 text-[#D4AF37]" />
          <span>Permanent Laser Etch Guarantee</span>
        </div>
        <div className="flex flex-col items-center gap-1 text-[11px] text-[#6E675A]">
          <Truck className="w-5 h-5 text-[#D4AF37]" />
          <span>Express 24-48h Dispatch</span>
        </div>
        <div className="flex flex-col items-center gap-1 text-[11px] text-[#6E675A]">
          <HelpCircle className="w-5 h-5 text-[#D4AF37]" />
          <span>100% Free Defect Replacement</span>
        </div>
      </div>
    </div>
  );
};

export default CustomizationEngine;

