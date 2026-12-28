import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { supabaseAdmin, isSupabaseConfigured } from '@/lib/supabase';
import { PRODUCTS, CATEGORIES } from '@/lib/mockData';
import { mapDbProductToModel } from '@/lib/productMapper';
import { isAdminAuthenticated } from '@/lib/serverAuth';
import { attachReviewSummariesToProducts } from '@/lib/reviewsStore';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function revalidateCatalogRoutes(slug?: string) {
  try {
    revalidatePath('/');
    revalidatePath('/shop');
    revalidatePath('/category/[slug]', 'page');
    if (slug) revalidatePath(`/product/${slug}`);
    revalidatePath('/product/[slug]', 'page');
  } catch {}
}

export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
  const { id } = params;

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabaseAdmin
        .from('products')
        .select('*')
        .or(`id.eq.${id},slug.eq.${id}`)
        .maybeSingle();

      if (!error && data) {
        const [enriched] = await attachReviewSummariesToProducts([
          mapDbProductToModel(data),
        ]);
        return NextResponse.json(
          { product: enriched },
          { headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120' } }
        );
      }
    } catch (err) {
      console.warn('Supabase product fetch failed:', err);
    }
  }

  const fallback = PRODUCTS.find((p) => p.id === id || p.slug === id);
  if (fallback) {
    const [enriched] = await attachReviewSummariesToProducts([fallback]);
    return NextResponse.json(
      { product: enriched },
      { headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120' } }
    );
  }

  return NextResponse.json({ error: 'Product not found' }, { status: 404 });
}

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: 'Unauthorized: Admin authentication required' }, { status: 401 });
  }
  const { id } = params;
  try {
    const body = await request.json();
    const updates: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };

    if (body.name !== undefined) updates.name = body.name;
    if (body.slug !== undefined) updates.slug = body.slug;
    if (body.sku !== undefined) updates.sku = body.sku;
    if (body.shortDescription !== undefined) updates.short_description = body.shortDescription;
    if (body.description !== undefined) updates.description = body.description;
    if (body.categoryId !== undefined) updates.category_id = body.categoryId;
    if (body.categoryName !== undefined) updates.category_name = body.categoryName;
    if (body.basePrice !== undefined) updates.base_price = Number(body.basePrice);
    if (body.discountPrice !== undefined) updates.discount_price = body.discountPrice ? Number(body.discountPrice) : null;
    if (body.stock !== undefined) updates.stock = Number(body.stock);
    if (body.minOrderQty !== undefined) updates.min_order_qty = Number(body.minOrderQty);
    if (body.isCustomizable !== undefined) updates.is_customizable = Boolean(body.isCustomizable);
    if (body.engravingType !== undefined) updates.engraving_type = body.engravingType;
    if (body.additionalCustomizationFee !== undefined) updates.additional_customization_fee = Number(body.additionalCustomizationFee);
    if (body.isFeatured !== undefined) updates.is_featured = Boolean(body.isFeatured);
    if (body.isBestseller !== undefined) updates.is_bestseller = Boolean(body.isBestseller);
    if (body.isNewArrival !== undefined) updates.is_new_arrival = Boolean(body.isNewArrival);
    if (body.isActive !== undefined) updates.is_active = Boolean(body.isActive);
    if (body.images !== undefined) updates.images = body.images;
    if (body.colors !== undefined) updates.colors = body.colors;
    if (body.fonts !== undefined) updates.fonts = body.fonts;
    if (body.customizationFields !== undefined) updates.customization_fields = body.customizationFields;
    if (body.specifications !== undefined) updates.specifications = body.specifications;

    if (isSupabaseConfigured) {
      if (body.categoryId) {
        const matchedCat = CATEGORIES.find((c) => c.id === body.categoryId);
        if (matchedCat) {
          try {
            await supabaseAdmin.from('categories').upsert(
              {
                id: matchedCat.id,
                name: matchedCat.name,
                slug: matchedCat.slug,
                description: matchedCat.description,
                image_url: matchedCat.imageUrl,
                product_count: matchedCat.productCount || 0,
                display_order: matchedCat.displayOrder,
                is_active: true,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'id' }
            );
          } catch {}
        }
      }

      const { data, error } = await supabaseAdmin
        .from('products')
        .update(updates)
        .or(`id.eq.${id},slug.eq.${id}`)
        .select()
        .maybeSingle();

      if (error) {
        console.error('Supabase product update error:', error);
        return NextResponse.json(
          { error: error.message || 'Database rejected product update' },
          { status: 500 }
        );
      }

      if (data) {
        revalidateCatalogRoutes(data.slug);
        return NextResponse.json({ success: true, product: mapDbProductToModel(data) });
      }
    }

    return NextResponse.json({ success: true, message: 'Product updated', updates });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to update product' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: 'Unauthorized: Admin authentication required' }, { status: 401 });
  }
  const { id } = params;
  try {
    if (isSupabaseConfigured) {
      try {
        const { error } = await supabaseAdmin
          .from('products')
          .delete()
          .or(`id.eq.${id},slug.eq.${id}`);

        if (error) {
          console.warn('Supabase product delete error:', error);
          return NextResponse.json({ error: error.message }, { status: 500 });
        }
        revalidateCatalogRoutes();
      } catch (err) {
        console.warn('Supabase product delete exception:', err);
      }
    }

    return NextResponse.json({ success: true, message: `Product ${id} deleted` });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to delete product' }, { status: 500 });
  }
}
