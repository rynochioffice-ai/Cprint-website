import React from 'react';
import { notFound } from 'next/navigation';
import { PRODUCTS } from '@/lib/mockData';
import { getProductStructuredData, getBreadcrumbStructuredData } from '@/lib/seo';
import ProductDetailLive from '@/components/product/ProductDetailLive';
import { supabaseAdmin, isSupabaseConfigured } from '@/lib/supabase';
import { mapDbProductToModel } from '@/lib/productMapper';
import { Product } from '@/lib/types';
import { attachReviewSummariesToProducts, getProductReviews } from '@/lib/reviewsStore';

interface ProductDetailPageProps {
  params: {
    slug: string;
  };
}

// Fast Edge ISR caching (60s) + instant on-demand revalidation on Admin edits
export const revalidate = 60;

async function getProduct(slug: string): Promise<Product | null> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabaseAdmin
        .from('products')
        .select('*')
        .or(`slug.eq.${slug},id.eq.${slug}`)
        .maybeSingle();

      if (!error && data) {
        return mapDbProductToModel(data);
      }
    } catch (err) {
      console.warn('Supabase product fetch error:', err);
    }
  }

  return PRODUCTS.find((p) => p.slug === slug || p.id === slug) || null;
}

export async function generateStaticParams() {
  return PRODUCTS.map((p) => ({ slug: p.slug }));
}

export default async function ProductDetailPage({ params }: ProductDetailPageProps) {
  const product = await getProduct(params.slug);

  if (!product) {
    notFound();
  }

  const [reviewData, enrichedList] = await Promise.all([
    getProductReviews(product.id),
    attachReviewSummariesToProducts([product]),
  ]);
  const enrichedProduct = enrichedList[0] || product;

  // Structured Data for Google SEO
  const productJsonLd = getProductStructuredData(enrichedProduct);
  const breadcrumbJsonLd = getBreadcrumbStructuredData([
    { name: 'Home', url: 'https://rynochi.com' },
    { name: 'Shop', url: 'https://rynochi.com/shop' },
    { name: enrichedProduct.categoryName, url: `https://rynochi.com/category/${enrichedProduct.categoryId}` },
    { name: enrichedProduct.name, url: `https://rynochi.com/product/${enrichedProduct.slug}` },
  ]);

  return (
    <div className="min-h-screen bg-[#FFFDF8] py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />

      <ProductDetailLive
        initialProduct={enrichedProduct}
        slug={params.slug}
        initialReviews={reviewData.reviews}
        initialReviewSummary={reviewData.summary}
      />
    </div>
  );
}
