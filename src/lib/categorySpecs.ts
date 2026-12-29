import { Product } from './types';

export type ProductKind =
  | 'PEN'
  | 'KEYCHAIN'
  | 'DIARY'
  | 'CARD_HOLDER'
  | 'PEN_AND_KEYCHAIN'
  | 'DIARY_AND_PEN'
  | 'COMBO';

export function getProductKind(
  categoryId?: string,
  categoryName?: string,
  productName?: string,
  sku?: string
): ProductKind {
  const catHay = `${categoryId || ''} ${categoryName || ''}`.toLowerCase();
  const fullHay = `${catHay} ${productName || ''} ${sku || ''}`.toLowerCase();

  if (
    categoryId === 'cat-pen-keychain' ||
    (catHay.includes('pen') && catHay.includes('keychain'))
  ) {
    return 'PEN_AND_KEYCHAIN';
  }
  if (
    categoryId === 'cat-gift-sets' ||
    categoryId === 'cat-pen-diary-card' ||
    (catHay.includes('diary') && catHay.includes('pen'))
  ) {
    return 'DIARY_AND_PEN';
  }
  if (
    categoryId === 'cat-keychain' ||
    (catHay.includes('keychain') && !catHay.includes('pen')) ||
    (fullHay.includes('keychain') && !fullHay.includes('pen'))
  ) {
    return 'KEYCHAIN';
  }
  if (
    categoryId === 'cat-diaries' ||
    (catHay.includes('diar') && !catHay.includes('pen'))
  ) {
    return 'DIARY';
  }
  if (
    categoryId === 'cat-card-holder' ||
    categoryId === 'cat-cards-holder' ||
    (catHay.includes('card') && !catHay.includes('pen') && !catHay.includes('diar'))
  ) {
    return 'CARD_HOLDER';
  }
  if (
    categoryId === 'cat-combo-sets' ||
    categoryId === 'cat-combo-gift-sets' ||
    categoryId === 'cat-corporate' ||
    catHay.includes('combo') ||
    catHay.includes('corporate')
  ) {
    return fullHay.includes('pen') ? 'DIARY_AND_PEN' : 'COMBO';
  }
  if (
    categoryId === 'cat-pens' ||
    categoryId === 'cat-metal-pens' ||
    categoryId === 'cat-stylus' ||
    fullHay.includes('pen') ||
    fullHay.includes('stylus')
  ) {
    return 'PEN';
  }

  return 'COMBO';
}

export function isPenProductOrCategory(
  categoryId?: string,
  categoryName?: string,
  productName?: string,
  sku?: string
): boolean {
  const kind = getProductKind(categoryId, categoryName, productName, sku);
  return kind === 'PEN' || kind === 'PEN_AND_KEYCHAIN' || kind === 'DIARY_AND_PEN';
}

export function getPlacementOptionsForProduct(
  product?: Partial<Product> | null
): string[] {
  const kind = getProductKind(
    product?.categoryId,
    product?.categoryName,
    product?.name,
    product?.sku
  );

  switch (kind) {
    case 'KEYCHAIN':
      return ['Front Metal Plate', 'Back Side Engraving'];
    case 'DIARY':
      return ['Center Brass Nameplate', 'Bottom Corner Emboss'];
    case 'CARD_HOLDER':
      return ['Front Metal Strip', 'Cover Center'];
    case 'PEN_AND_KEYCHAIN':
      return ['Both Pen & Keychain', 'Keychain Plate Only'];
    case 'DIARY_AND_PEN':
      return ['Both Diary & Pen', 'Center Brass Nameplate'];
    case 'COMBO':
      return ['All Pieces in Set', 'Primary Gift Box Plaque'];
    case 'PEN':
    default:
      return ['Pen Barrel Center', 'Pen Clip Top Section'];
  }
}

export function getSpecPlaceholdersForCategory(
  categoryId?: string,
  categoryName?: string
): {
  subtitle: string;
  productTypePlaceholder: string;
  materialPlaceholder: string;
  designPlaceholder: string;
} {
  const kind = getProductKind(categoryId, categoryName);

  switch (kind) {
    case 'KEYCHAIN':
      return {
        subtitle: 'Product Type, Material, Main Colour, Accent Colour & Design',
        productTypePlaceholder: 'e.g. Metal Keychain, Leather Keyring',
        materialPlaceholder: 'e.g. Solid Zinc Alloy, PU Leather',
        designPlaceholder: 'e.g. Laser-Etched Photo & Name Charm',
      };
    case 'DIARY':
      return {
        subtitle: 'Product Type, Material, Main Colour, Accent Colour & Closure',
        productTypePlaceholder: 'e.g. A5 Executive Diary, Personal Journal',
        materialPlaceholder: 'e.g. Vegan Leatherette & Solid Brass',
        designPlaceholder: 'e.g. Magnetic Strap with Brass Nameplate',
      };
    case 'CARD_HOLDER':
      return {
        subtitle: 'Product Type, Material, Main Colour, Accent Colour & Capacity',
        productTypePlaceholder: 'e.g. Pocket Business Card Holder',
        materialPlaceholder: 'e.g. Stainless Steel & Vegan Leather',
        designPlaceholder: 'e.g. Slim Magnetic Flap',
      };
    case 'COMBO':
    case 'DIARY_AND_PEN':
    case 'PEN_AND_KEYCHAIN':
      return {
        subtitle:
          kind === 'COMBO'
            ? 'Product Type, Material, Main Colour, Accent Colour & Finish'
            : 'Product Type, Material, Main Colour, Accent Colour & Pen Mechanism',
        productTypePlaceholder: 'e.g. Personalized Gift Set, Combo Hamper',
        materialPlaceholder: 'e.g. Machined Brass & Leatherette Box',
        designPlaceholder: 'e.g. Matched Gift Box Ensemble',
      };
    case 'PEN':
    default:
      return {
        subtitle: 'Product Type, Material, Main Colour, Accent Colour & Pen Mechanism',
        productTypePlaceholder: 'e.g. Ball Pen, Rollerball Pen, Stylus Pen',
        materialPlaceholder: 'e.g. Metal, Solid Machined Brass',
        designPlaceholder: 'e.g. Textured Designer Grip',
      };
  }
}

export function getDefaultSpecsForCategory(
  categoryId?: string,
  categoryName?: string
): Record<string, string> {
  const kind = getProductKind(categoryId, categoryName);

  const base: Record<string, string> = {
    Brand: 'RYNOCHI',
    'Main Colour': 'Black',
    'Accent Colour': 'Gold',
    Personalization: 'Custom Name Engraving',
    Style: 'Luxury Executive',
    Collection: 'Premium Collection',
    'Ideal For': 'Men & Women',
  };

  switch (kind) {
    case 'KEYCHAIN':
      return {
        ...base,
        'Product Type': 'Personalized Keychain',
        Material: 'Solid Metallic Alloy & Leatherette',
        Design: 'Precision Laser-Etched Keyring',
      };
    case 'DIARY':
      return {
        ...base,
        'Product Type': 'A5 Executive Diary',
        Material: 'Full Grain Vegan Leatherette & Brass',
        Design: 'Handcrafted Hardcover Journal',
      };
    case 'CARD_HOLDER':
      return {
        ...base,
        'Product Type': 'Personalized Card Holder',
        Material: 'Brushed Steel & Vegan Leather',
        Design: 'Slim Pocket Metal Strip Case',
      };
    case 'PEN_AND_KEYCHAIN':
      return {
        ...base,
        'Product Type': 'Pen & Keychain Combo',
        'Pen Mechanism': 'Twist Mechanism',
        Material: 'Solid Machined Brass & Alloy',
        Design: 'Matching Personalized Duo',
      };
    case 'DIARY_AND_PEN':
      return {
        ...base,
        'Product Type': 'Diary & Pen Gift Set',
        'Pen Mechanism': 'Twist Mechanism',
        Material: 'Vegan Leatherette & Solid Brass',
        Design: 'Presentation Box Gift Ensemble',
      };
    case 'COMBO':
      return {
        ...base,
        'Product Type': 'Curated Corporate Gift Set',
        Material: 'Premium Alloy & Leatherette',
        Design: 'Signature Executive Hamper',
      };
    case 'PEN':
    default:
      return {
        ...base,
        'Product Type': 'Ball Pen',
        'Pen Mechanism': 'Twist Mechanism',
        Material: 'Solid Machined Brass',
        Design: 'Textured Designer Grip',
      };
  }
}

export function sanitizeSpecsForCategory(
  specs: Record<string, string> | undefined,
  categoryId?: string,
  categoryName?: string,
  productName?: string,
  sku?: string
): Record<string, string> {
  const cleaned = { ...(specs || {}) };
  if (!isPenProductOrCategory(categoryId, categoryName, productName, sku)) {
    delete cleaned['Pen Mechanism'];
  }
  return cleaned;
}

export function doesProductBelongToCategory(
  p: Partial<Product> | null | undefined,
  category?: { id?: string; slug?: string; name?: string } | null
): boolean {
  if (!p || !category) return false;
  const catSlug = (category.slug || '').toLowerCase();
  const catId = (category.id || '').toLowerCase();
  const catName = (category.name || '').toLowerCase();
  const pCatId = (p.categoryId || '').toLowerCase();
  const pCatName = (p.categoryName || '').toLowerCase();
  const pName = (p.name || '').toLowerCase();
  const pSku = (p.sku || '').toLowerCase();

  if ((catId && pCatId === catId) || (catName && pCatName === catName)) {
    return true;
  }

  const isDiaryProduct =
    pCatId === 'cat-diaries' ||
    pCatName.includes('diary') ||
    pName.includes('diary') ||
    pName.includes('notebook') ||
    pName.includes('journal');

  const isKeychainProduct =
    pCatId === 'cat-keychain' ||
    pCatName.includes('keychain') ||
    pName.includes('keychain') ||
    pName.includes('keyring');

  const isCardHolderProduct =
    pCatId === 'cat-cards-holder' ||
    pCatId === 'cat-card-holder' ||
    pCatName.includes('card') ||
    pName.includes('card holder') ||
    pName.includes('card case');

  const isComboProduct =
    pCatId === 'cat-gift-sets' ||
    pCatId === 'cat-pen-keychain' ||
    pCatId === 'cat-pen-diary-card' ||
    pCatId === 'cat-combo-gift-sets' ||
    pCatId === 'cat-combo-sets' ||
    pCatId === 'cat-corporate' ||
    pCatName.includes('gift set') ||
    pCatName.includes('combo') ||
    pCatName.includes('pen and keychain') ||
    (pCatName.includes('card holder') && pCatName.includes('pen'));

  const isSinglePenProduct =
    pCatId === 'cat-pens' ||
    pCatId === 'cat-metal-pens' ||
    pCatId === 'cat-stylus' ||
    (!isDiaryProduct &&
      !isKeychainProduct &&
      !isCardHolderProduct &&
      !isComboProduct &&
      pName.includes('pen'));

  switch (catSlug) {
    case 'personalized-pens':
      return isSinglePenProduct;
    case 'premium-metal-pens':
      return (
        pCatId === 'cat-metal-pens' ||
        (isSinglePenProduct &&
          (pName.includes('metal') ||
            pName.includes('brass') ||
            pName.includes('rollerball') ||
            pName.includes('lotus') ||
            pName.includes('rose gold')))
      );
    case 'customized-diaries':
      return (
        pCatId === 'cat-diaries' ||
        (isDiaryProduct &&
          !isComboProduct &&
          !pName.includes('pen') &&
          !pName.includes('gift set'))
      );
    case 'diary-and-pen-gift-sets':
      return (
        pCatId === 'cat-gift-sets' ||
        (isDiaryProduct && pName.includes('pen') && !isCardHolderProduct)
      );
    case 'corporate-gifts':
      return (
        pCatId === 'cat-corporate' ||
        pSku.includes('corp') ||
        isComboProduct
      );
    case 'stylus-pens-accessories':
      return (
        pCatId === 'cat-stylus' ||
        pName.includes('stylus') ||
        (p.shortDescription || '').toLowerCase().includes('stylus')
      );
    case 'keychain':
      return (
        pCatId === 'cat-keychain' ||
        (isKeychainProduct && !pName.includes('pen'))
      );
    case 'pen-and-keychain':
      return (
        pCatId === 'cat-pen-keychain' ||
        (isKeychainProduct && pName.includes('pen'))
      );
    case 'cards-holder':
      return (
        pCatId === 'cat-cards-holder' ||
        pCatId === 'cat-card-holder' ||
        (isCardHolderProduct && !isDiaryProduct && !pName.includes('pen'))
      );
    case 'pen-diary-and-card-holder':
      return (
        pCatId === 'cat-pen-diary-card' ||
        (isCardHolderProduct && isDiaryProduct)
      );
    case 'combo-gift-sets':
      return (
        pCatId === 'cat-combo-gift-sets' ||
        pCatId === 'cat-combo-sets' ||
        isComboProduct
      );
    default:
      return false;
  }
}
