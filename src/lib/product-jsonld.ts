// 상품 상세 페이지의 구조화 데이터(JSON-LD) — Google 검색·Merchant Center가 가격·재고·배송을 읽는 곳.
//
// 옵션(variant)이 여러 개인 상품은 ProductGroup + 옵션별 Product/Offer로 낸다.
// 상품 피드는 옵션 단위(g:id = Variant ID)라, 옵션마다 가격·재고·주소(?variant=)가 피드와 1:1로 맞아야 한다.
//
// 사이트별 차이
// - B2C(미국몰): 배송비는 실제 규칙($75 이상 무료 / 미만 $30), 판매자명은 BITE ME INC.
// - B2B(biteme.one): 배송비·판매자명은 기존 값 그대로 (이번 작업에서 바꾸지 않음)

export interface JsonLdVariant {
  id: string;
  title: string;
  price: { amount: string; currencyCode: string };
  availableForSale: boolean;
  image?: { url: string } | null;
  selectedOptions: { name: string; value: string }[];
}

export interface JsonLdProductInput {
  id: string;
  title: string;
  handle: string;
  description: string;
  images: string[];
  variants: JsonLdVariant[];
}

interface BuildOptions {
  siteUrl: string;
  isB2C: boolean;
  /** GEO 상세 원본에서 가져온 추가 정보(색상·소재·스펙 등) — 이름·이미지·가격은 덮어쓰지 않는다 */
  extra?: Record<string, unknown>;
}

/** 미국몰 배송 규칙 — Shipx 실제 요금과 같아야 한다 (12/2 체크아웃 확인: $9·$25 → $30, $100 → 무료) */
export const B2C_FREE_SHIPPING_THRESHOLD = 75;
export const B2C_FLAT_SHIPPING_RATE = 30;
/** 미국몰 공식 사업자명 — Merchant Center 사업자 정보와 같아야 한다 */
export const B2C_BUSINESS_NAME = 'BITE ME INC.';

const B2B_SELLER_NAME = 'BITE ME';
const GROUP_EXCLUDED_EXTRA = new Set(['sku', 'mpn', 'gtin', 'gtin8', 'gtin12', 'gtin13', 'gtin14', 'offers', 'url', 'hasVariant', 'productGroupID', 'variesBy', 'isVariantOf']);

export function numericShopifyId(gid: string): string {
  return gid.split('/').pop() || gid;
}

/** 옵션 이름 → schema.org 속성 (Google이 옵션 축으로 인식하는 값만) */
function variesByProperty(optionName: string): string | null {
  const n = optionName.toLowerCase();
  if (n.includes('color') || n.includes('colour') || n.includes('컬러') || n.includes('색상')) return 'https://schema.org/color';
  if (n.includes('size') || n.includes('사이즈')) return 'https://schema.org/size';
  if (n.includes('material') || n.includes('소재')) return 'https://schema.org/material';
  if (n.includes('pattern')) return 'https://schema.org/pattern';
  return null;
}

function meaningfulOptions(variant: JsonLdVariant) {
  return variant.selectedOptions.filter((o) => o.name.toLowerCase() !== 'title');
}

/** 피드의 상품명 규칙과 같게: "상품명 - 옵션1 / 옵션2" (api/product-feed.ts buildVariantTitle) */
function variantName(productTitle: string, variant: JsonLdVariant): string {
  const opts = meaningfulOptions(variant);
  return opts.length ? `${productTitle} - ${opts.map((o) => o.value).join(' / ')}` : productTitle;
}

function deliveryTime() {
  return {
    '@type': 'ShippingDeliveryTime',
    handlingTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 3, unitCode: 'DAY' },
    transitTime: { '@type': 'QuantitativeValue', minValue: 7, maxValue: 21, unitCode: 'DAY' },
  };
}

/**
 * 상품 1개(수량 1) 기준 배송비.
 * B2C: $75 이상 무료, 미만 $30 — Google은 상품 1개를 담았을 때의 배송비로 비교한다.
 * B2B: 기존 값($0) 그대로.
 */
function shippingDetails(isB2C: boolean, price: number, currency: string) {
  const value = isB2C ? (price >= B2C_FREE_SHIPPING_THRESHOLD ? 0 : B2C_FLAT_SHIPPING_RATE) : 0;
  return {
    '@type': 'OfferShippingDetails',
    shippingRate: { '@type': 'MonetaryAmount', value: value.toFixed(isB2C ? 2 : 0), currency: isB2C ? currency : 'USD' },
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'US' },
    deliveryTime: deliveryTime(),
  };
}

const RETURN_POLICY = {
  '@type': 'MerchantReturnPolicy',
  applicableCountry: 'US',
  returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
  merchantReturnDays: 14,
  returnMethod: 'https://schema.org/ReturnByMail',
  returnFees: 'https://schema.org/ReturnShippingFees',
};

function buildOffer(variant: JsonLdVariant, url: string, opts: BuildOptions) {
  const price = parseFloat(variant.price.amount);
  return {
    '@type': 'Offer',
    url,
    priceCurrency: variant.price.currencyCode,
    price: variant.price.amount,
    availability: variant.availableForSale ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    itemCondition: 'https://schema.org/NewCondition',
    seller: {
      '@type': 'Organization',
      name: opts.isB2C ? B2C_BUSINESS_NAME : B2B_SELLER_NAME,
      url: opts.siteUrl,
    },
    hasMerchantReturnPolicy: RETURN_POLICY,
    shippingDetails: shippingDetails(opts.isB2C, price, variant.price.currencyCode),
  };
}

export function variantUrl(siteUrl: string, handle: string, variantGid: string): string {
  return `${siteUrl}/product/${handle}?variant=${numericShopifyId(variantGid)}`;
}

export function buildProductJsonLd(product: JsonLdProductInput, opts: BuildOptions): Record<string, unknown> {
  const baseUrl = `${opts.siteUrl}/product/${product.handle}`;
  const brand = { '@type': 'Brand', name: 'BITE ME' };
  const variants = product.variants;

  // 옵션 1개 상품: 기존처럼 Product 하나 (가격·재고는 그 옵션 기준)
  if (variants.length <= 1) {
    const v = variants[0];
    const ld: Record<string, unknown> = {
      '@context': 'https://schema.org/',
      '@type': 'Product',
      name: product.title,
      description: product.description,
      image: product.images,
      brand,
      sku: v ? numericShopifyId(v.id) : product.handle,
      mpn: product.handle,
      itemCondition: 'https://schema.org/NewCondition',
      ...(v ? { offers: buildOffer(v, baseUrl, opts) } : {}),
    };
    // 기존과 같은 순서: GEO 원본 정보가 설명 등 기본값을 덮어쓴다 (호출부에서 이름·이미지·가격은 미리 뺀다)
    return { ...ld, ...opts.extra };
  }

  // 옵션 여러 개 상품: ProductGroup + 옵션별 Product
  const optionNames = Array.from(new Set(variants.flatMap((v) => meaningfulOptions(v).map((o) => o.name))));
  const variesBy = Array.from(new Set(optionNames.map(variesByProperty).filter((p): p is string => !!p)));

  const hasVariant = variants.map((v) => {
    const url = variantUrl(opts.siteUrl, product.handle, v.id);
    const attrs: Record<string, string> = {};
    for (const o of meaningfulOptions(v)) {
      const prop = variesByProperty(o.name);
      if (prop) attrs[prop.replace('https://schema.org/', '')] = o.value;
    }
    return {
      '@type': 'Product',
      name: variantName(product.title, v),
      sku: numericShopifyId(v.id),
      image: v.image?.url || product.images[0],
      url,
      ...attrs,
      offers: buildOffer(v, url, opts),
    };
  });

  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org/',
    '@type': 'ProductGroup',
    name: product.title,
    description: product.description,
    image: product.images,
    url: baseUrl,
    brand,
    productGroupID: numericShopifyId(product.id),
    ...(variesBy.length ? { variesBy } : {}),
    hasVariant,
  };
  // GEO 원본의 옵션 단위 값(sku 등)은 그룹에 맞지 않아 뺀다
  const groupExtra = Object.fromEntries(
    Object.entries(opts.extra ?? {}).filter(([k]) => !GROUP_EXCLUDED_EXTRA.has(k)),
  );
  return { ...ld, ...groupExtra };
}
