import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { PRODUCTS, CATEGORIES } from '@/lib/mockData';
import { supabaseAdmin, isSupabaseConfigured } from '@/lib/supabase';
import { mapDbProductToModel } from '@/lib/productMapper';
import { isAdminAuthenticated } from '@/lib/serverAuth';
import { attachReviewSummariesToProducts } from '@/lib/reviewsStore';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

async function ensureCategoryExists(categoryId?: string, categoryName?: string) {
  if (!isSupabaseConfigured || !categoryId) return;
  try {
    const matched =
      CATEGORIES.find((c) => c.id === categoryId) ||
      CATEGORIES.find((c) => c.name.toLowerCase() === (categoryName || '').toLowerCase());

    await supabaseAdmin.from('categories').upsert(
      {
        id: categoryId,
        name: matched?.name || categoryName || 'Custom Collection',
        slug:
          matched?.slug ||
          (categoryName || categoryId)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)+/g, ''),
        description: matched?.description || '',
        image_url: matched?.imageUrl || '/images/products-optimized/1.png',
        product_count: matched?.productCount || 0,
        display_order: matched?.displayOrder || 99,
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
  } catch (err) {
    console.warn('Category ensure warning:', err);
  }
}

function revalidateCatalogRoutes(slug?: string) {
  try {
    revalidatePath('/');
    revalidatePath('/shop');
    revalidatePath('/category/[slug]', 'page');
    if (slug) revalidatePath(`/product/${slug}`);
    revalidatePath('/product/[slug]', 'page');
  } catch {}
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const includeInactive = searchParams.get('all') === 'true' || searchParams.get('admin') === 'true';
  const cacheHeader = includeInactive
    ? 'no-store'
    : 'public, s-maxage=30, stale-while-revalidate=120';

  if (isSupabaseConfigured) {
    try {
      let query = supabaseAdmin.from('products').select('*').order('created_at', { ascending: false });
      if (!includeInactive) {
        query = query.eq('is_active', true);
      }

      const { data, error } = await query;

      if (!error && data && data.length > 0) {
        const products = await attachReviewSummariesToProducts(
          data.map(mapDbProductToModel)
        );
        return NextResponse.json(
          { products },
          { headers: { 'Cache-Control': cacheHeader } }
        );
      }
    } catch (err) {
      console.warn('Supabase products fetch failed, using fallback:', err);
    }
  }

  const fallbackRaw = includeInactive ? PRODUCTS : PRODUCTS.filter((p) => p.isActive);
  const fallback = await attachReviewSummariesToProducts(fallbackRaw);
  return NextResponse.json(
    { products: fallback },
    { headers: { 'Cache-Control': cacheHeader } }
  );
}

export async function POST(request: Request) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: 'Unauthorized: Admin authentication required' }, { status: 401 });
  }
  try {
    const product = await request.json();
    if (!product.name || !product.basePrice) {
      return NextResponse.json({ error: 'Name and Base Price are required' }, { status: 400 });
    }

    const id = product.id || `prod_${Date.now()}`;
    const baseSlug =
      product.slug ||
      product.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '') ||
      `product-${Date.now()}`;
    const categoryId = product.categoryId || 'cat-keychain';
    const categoryName = product.categoryName || 'Keychain';

    if (isSupabaseConfigured) {
      await ensureCategoryExists(categoryId, categoryName);

      // Avoid slug collision if same product title already exists
      const { data: slugConflict } = await supabaseAdmin
        .from('products')
        .select('id')
        .eq('slug', baseSlug)
        .neq('id', id)
        .maybeSingle();

      const finalSlug = slugConflict ? `${baseSlug}-${id.slice(-4)}` : baseSlug;

      const { data, error } = await supabaseAdmin
        .from('products')
        .upsert(
          {
            id,
            name: product.name,
            slug: finalSlug,
            sku: product.sku || `RYN-${Date.now().toString().slice(-4)}`,
            short_description: product.shortDescription || '',
            description: product.description || '',
            category_id: categoryId,
            category_name: categoryName,
            base_price: Number(product.basePrice),
            discount_price: product.discountPrice ? Number(product.discountPrice) : null,
            stock: Number(product.stock ?? 100),
            is_customizable: product.isCustomizable !== false,
            is_featured: Boolean(product.isFeatured),
            is_bestseller: Boolean(product.isBestseller),
            is_new_arrival: Boolean(product.isNewArrival),
            is_active: product.isActive !== false,
            images: product.images || [],
            colors: product.colors || [],
            fonts: product.fonts || [],
            specifications: product.specifications || {},
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        )
        .select()
        .single();

      if (error) {
        console.error('Supabase product upsert error:', error);
        return NextResponse.json(
          { error: error.message || 'Database rejected product save' },
          { status: 500 }
        );
      }

      if (data) {
        revalidateCatalogRoutes(finalSlug);
        return NextResponse.json({ success: true, product: mapDbProductToModel(data) });
      }
    }

    return NextResponse.json({ success: true, product: { ...product, id, slug: baseSlug } });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to create product' }, { status: 500 });
  }
}
