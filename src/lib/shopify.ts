import { toast } from "sonner";
import { hasCustomerSession, initiateLogin } from '@/lib/customer-auth';
import { createStorefrontCustomerToken, clearStorefrontCustomerToken } from '@/lib/customer-account';
import { useAuthStore } from '@/stores/authStore';
import { isLoggedIn as isCustomerLoggedIn } from '@/lib/customer-auth';
import { IS_B2C_SITE } from '@/lib/site';
import { syncFoodRestriction, wholesaleHeader } from '@/lib/food-region';
import { getAttributionCartAttributes } from '@/lib/affiliate';
import type { SignupOffer } from '@/lib/klaviyo';
import { getCheckoutTrackingAttributes } from '@/lib/checkout-tracking';
import { getCachedStorefrontCustomerToken, fetchCustomerAccount } from '@/lib/customer-account';

// Shopify API - requests go through the server proxy which handles authentication
const SHOPIFY_PROXY_URL = '/api/shopify';
const SHOPIFY_ADMIN_PROXY_URL = '/api/shopify?api=admin';

export interface ShopifyProduct {
  node: {
    id: string;
    title: string;
    description: string;
    descriptionHtml: string;
    handle: string;
    availableForSale?: boolean;
    totalInventory?: number | null;
    productType: string;
    tags: string[];
    vendor: string;
    priceRange: {
      minVariantPrice: {
        amount: string;
        currencyCode: string;
      };
    };
    images: {
      edges: Array<{
        node: {
          url: string;
          altText: string | null;
        };
      }>;
    };
    variants: {
      edges: Array<{
        node: {
          id: string;
          title: string;
          price: {
            amount: string;
            currencyCode: string;
          };
          availableForSale: boolean;
          quantityAvailable: number | null;
          image?: {
            url: string;
            altText: string | null;
          } | null;
          selectedOptions: Array<{
            name: string;
            value: string;
          }>;
        };
      }>;
    };
    options: Array<{
      name: string;
      values: string[];
    }>;
  };
}

// Storefront API helper function - proxied through server for secure token management
export async function storefrontApiRequest(query: string, variables: Record<string, unknown> = {}) {
  const response = await fetch(SHOPIFY_PROXY_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...wholesaleHeader(),
    },
    body: JSON.stringify({
      query,
      variables,
    }),
  });

  syncFoodRestriction(response.headers.get('X-Food-Restricted'));

  if (response.status === 402) {
    toast.error("Shopify: Payment required", {
      description: "Shopify API access requires an active Shopify billing plan. Visit https://admin.shopify.com to upgrade.",
    });
    return null;
  }

  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }

  const data = await response.json();

  if (data.errors) {
    throw new Error(`Error calling Shopify: ${data.errors.map((e: { message: string }) => e.message).join(', ')}`);
  }

  return data;
}

async function adminApiRequest(query: string, variables: Record<string, unknown> = {}) {
  const response = await fetch(SHOPIFY_ADMIN_PROXY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    throw new Error(`Admin API HTTP error: ${response.status}`);
  }

  const data = await response.json();
  if (data.errors) {
    throw new Error(`Admin API error: ${data.errors.map((e: { message: string }) => e.message).join(', ')}`);
  }
  return data;
}

// GraphQL Queries
const GET_PRODUCTS_QUERY = `
  query GetProducts($first: Int!, $query: String, $after: String, $sortKey: ProductSortKeys, $reverse: Boolean) {
    products(first: $first, query: $query, after: $after, sortKey: $sortKey, reverse: $reverse) {
      pageInfo {
        hasNextPage
        endCursor
      }
      edges {
        node {
          id
          title
          description
          handle
          availableForSale
          productType
          tags
          vendor
          priceRange {
            minVariantPrice {
              amount
              currencyCode
            }
          }
          images(first: 5) {
            edges {
              node {
                url
                altText
              }
            }
          }
          variants(first: 50) {
            edges {
              node {
                id
                title
                price {
                  amount
                  currencyCode
                }
                availableForSale
                image {
                  url
                  altText
                }
                selectedOptions {
                  name
                  value
                }
              }
            }
          }
          options {
            name
            values
          }
        }
      }
    }
  }
`;

const GET_PRODUCTS_COUNT_QUERY = `
  query GetProductsCount($query: String, $after: String) {
    products(first: 250, query: $query, after: $after) {
      edges {
        node {
          id
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

const GET_COLLECTION_COUNT_QUERY = `
  query GetCollectionCount($handle: String!, $after: String) {
    collection(handle: $handle) {
      products(first: 250, after: $after) {
        edges { node { id } }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`;

const GET_PRODUCT_BY_HANDLE_QUERY = `
  query GetProductByHandle($handle: String!) {
    productByHandle(handle: $handle) {
      id
      title
      description
      descriptionHtml
      handle
      availableForSale
      productType
      tags
      vendor
      priceRange {
        minVariantPrice {
          amount
          currencyCode
        }
      }
      images(first: 20) {
        edges {
          node {
            url
            altText
          }
        }
      }
      variants(first: 50) {
        edges {
          node {
            id
            title
            price {
              amount
              currencyCode
            }
            availableForSale
            image {
              url
              altText
            }
            selectedOptions {
              name
              value
            }
          }
        }
      }
      options {
        name
        values
      }
    }
  }
`;

const CART_CREATE_MUTATION = `
  mutation cartCreate($input: CartInput!) {
    cartCreate(input: $input) {
      cart {
        id
        checkoutUrl
        totalQuantity
        cost {
          totalAmount {
            amount
            currencyCode
          }
        }
        lines(first: 100) {
          edges {
            node {
              id
              quantity
              merchandise {
                ... on ProductVariant {
                  id
                  title
                  price {
                    amount
                    currencyCode
                  }
                  product {
                    title
                    handle
                  }
                }
              }
            }
          }
        }
      }
      userErrors {
        field
        message
      }
    }
  }
`;

// Collections
export interface ShopifyCollection {
  id: string;
  title: string;
  handle: string;
  description: string;
  image: {
    url: string;
    altText: string | null;
  } | null;
}

const GET_COLLECTIONS_QUERY = `
  query GetCollections($first: Int!) {
    collections(first: $first, sortKey: UPDATED_AT, reverse: true) {
      edges {
        node {
          id
          title
          handle
          description
          image {
            url
            altText
          }
        }
      }
    }
  }
`;

// Navigation Menu (supports nested category depth from Shopify theme)
export interface ShopifyMenuItem {
  id: string;
  title: string;
  url: string;
  type: string;
  resourceId: string | null;
  items: ShopifyMenuItem[];
}

export interface ShopifyMenu {
  id: string;
  handle: string;
  title: string;
  items: ShopifyMenuItem[];
}

const GET_MENU_QUERY = `
  query GetMenu($handle: String!) {
    menu(handle: $handle) {
      id
      handle
      title
      items {
        id
        title
        url
        type
        resourceId
        items {
          id
          title
          url
          type
          resourceId
          items {
            id
            title
            url
            type
            resourceId
            items {
              id
              title
              url
              type
              resourceId
            }
          }
        }
      }
    }
  }
`;

const GET_COLLECTION_PRODUCTS_QUERY = `
  query GetCollectionProducts($handle: String!, $first: Int!, $after: String, $sortKey: ProductCollectionSortKeys, $reverse: Boolean) {
    collection(handle: $handle) {
      id
      title
      handle
      products(first: $first, after: $after, sortKey: $sortKey, reverse: $reverse) {
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            id
            title
            description
            handle
            availableForSale
            productType
            tags
            vendor
            priceRange {
              minVariantPrice {
                amount
                currencyCode
              }
            }
            images(first: 5) {
              edges {
                node {
                  url
                  altText
                }
              }
            }
            variants(first: 50) {
              edges {
                node {
                  id
                  title
                  price {
                    amount
                    currencyCode
                  }
                  availableForSale
                  image {
                    url
                    altText
                  }
                  selectedOptions {
                    name
                    value
                  }
                }
              }
            }
            options {
              name
              values
            }
          }
        }
      }
    }
  }
`;

// Fetch only product IDs from a collection (lightweight, for intersection)
const GET_COLLECTION_IDS_QUERY = `
  query GetCollectionIds($handle: String!, $after: String) {
    collection(handle: $handle) {
      products(first: 250, after: $after) {
        pageInfo { hasNextPage endCursor }
        edges { node { id } }
      }
    }
  }
`;

export async function fetchCollectionProductIds(handle: string): Promise<Set<string>> {
  const ids = new Set<string>();
  let after: string | undefined;
  while (true) {
    const data = await storefrontApiRequest(GET_COLLECTION_IDS_QUERY, { handle, after });
    const products = data?.data?.collection?.products;
    if (!products) break;
    for (const { node } of products.edges) ids.add(node.id);
    if (!products.pageInfo.hasNextPage) break;
    after = products.pageInfo.endCursor;
  }
  return ids;
}

// Return products that belong to ALL given collections (handles ordered 大分→小分)
// e.g. ["ssfw", "toy"] → products in both the ssfw collection AND the toy collection
export async function fetchCollectionIntersection(
  handles: string[],
  first: number = 20,
): Promise<ProductsResponse> {
  if (handles.length === 0) return { products: [], pageInfo: { hasNextPage: false, endCursor: null } };
  if (handles.length === 1) {
    const r = await fetchCollectionProducts(handles[0], first);
    return { products: r.products, pageInfo: r.pageInfo };
  }

  const parentHandles = handles.slice(0, -1);
  const childHandle = handles[handles.length - 1];

  // Fetch parent collection IDs and child products in parallel
  const [parentIdSets, childResponse] = await Promise.all([
    Promise.all(parentHandles.map(fetchCollectionProductIds)),
    fetchCollectionProducts(childHandle, 250),
  ]);

  // Keep only products present in every parent collection
  const filtered = childResponse.products.filter(p =>
    parentIdSets.every(set => set.has(p.node.id))
  );

  return {
    products: filtered,
    pageInfo: { hasNextPage: false, endCursor: null },
  };
}

export async function fetchCollectionIntersectionCount(handles: string[]): Promise<number> {
  if (handles.length === 0) return 0;
  if (handles.length === 1) {
    return fetchCollectionProductCount(handles[0]);
  }
  const allSets = await Promise.all(handles.map(fetchCollectionProductIds));
  const base = allSets[0];
  const rest = allSets.slice(1);
  let count = 0;
  for (const id of base) {
    if (rest.every(set => set.has(id))) count++;
  }
  return count;
}

// Curated Reels (Metaobjects)
export interface ShopifyCuratedReel {
  id: string;
  shortcode: string;   // optional — only needed if Instagram embed is used
  thumbnailUrl: string | null;
  videoUrl: string | null;
  productHandle: string;
  sortOrder: number;
}

const GET_CURATED_REELS_QUERY = `
  query GetCuratedReels($first: Int!) {
    metaobjects(type: "curated_reel", first: $first) {
      edges {
        node {
          id
          fields {
            key
            value
          }
        }
      }
    }
  }
`;

function extractReelShortcode(url: string): string | null {
  const match = url.match(/instagram\.com\/(?:reel|p)\/([A-Za-z0-9_-]+)/);
  return match?.[1] ?? null;
}

export async function fetchCuratedReels(first: number = 20): Promise<ShopifyCuratedReel[]> {
  const data = await adminApiRequest(GET_CURATED_REELS_QUERY, { first });
  if (!data) return [];

  const reels: ShopifyCuratedReel[] = (data.data?.metaobjects?.edges || []).map((edge: { node: { id: string; fields: { key: string; value: string }[] } }) => {
    const fields: Record<string, string> = {};
    for (const f of edge.node.fields) {
      if (f.value) fields[f.key] = f.value;
    }
    // shortcode: 직접 입력 값 우선, 없으면 reel_url에서 Instagram shortcode 추출
    const shortcode = fields.shortcode?.trim()
      || (fields.reel_url ? extractReelShortcode(fields.reel_url) : null)
      || '';

    // reel_url이 재생 불가능한 URL이면 null 처리
    const rawReelUrl = fields.reel_url?.trim() || '';
    const isInstagramUrl = rawReelUrl.includes('instagram.com');
    const isImageUrl = /\.(jpe?g|png|gif|webp|avif|svg)(\?|$)/i.test(rawReelUrl);
    const videoUrl = rawReelUrl && !isInstagramUrl && !isImageUrl ? rawReelUrl : null;

    if (rawReelUrl && (isInstagramUrl || isImageUrl)) {
      console.warn(
        `[curated_reel] product_handle="${fields.product_handle}" 의 reel_url이 재생 불가능한 URL입니다.\n` +
        `→ 이미지/Instagram URL이 아닌 MP4 파일 URL을 입력해야 영상이 재생됩니다.\n` +
        `→ 현재 값: ${rawReelUrl}`
      );
    } else if (!rawReelUrl) {
      console.warn(
        `[curated_reel] product_handle="${fields.product_handle}" 의 reel_url이 비어 있습니다.\n` +
        `→ Shopify Admin에서 reel_url에 MP4 파일 URL을 입력해야 영상이 재생됩니다.`
      );
    }

    return {
      id: edge.node.id,
      shortcode,
      thumbnailUrl: fields.thumbnail_url || null,
      videoUrl,
      productHandle: fields.product_handle?.trim() || '',
      sortOrder: Number(fields.sort_order) || 0,
    };
  });

  return reels
    // productHandle만 필수 — shortcode는 video 재생에 불필요
    .filter(r => r.productHandle.trim())
    // sort_order 미입력(0) 항목은 맨 뒤로
    .sort((a, b) => (a.sortOrder || Infinity) - (b.sortOrder || Infinity));
}

// Banners (Metaobjects)
export interface ShopifyBanner {
  id: string;
  handle: string;
  pcImage: { url: string; altText: string | null } | null;
  mobileImage: { url: string; altText: string | null } | null;
  linkUrl: string | null;
  fields: Record<string, string>;
}

const GET_BANNERS_QUERY = `
  query GetBanners($first: Int!) {
    metaobjects(type: "main_banner", first: $first) {
      edges {
        node {
          id
          handle
          fields {
            key
            value
            type
            reference {
              ... on MediaImage {
                image {
                  url
                  altText
                }
              }
            }
          }
        }
      }
    }
  }
`;


// Shopify Admin API의 metaobjects 커넥션 한 페이지 최대치. 노출용 상위 N개를 고르기 전에
// active/미노출 배너 전부를 먼저 확보해야 sort_order 기준 정렬이 정확해지므로,
// 실제 노출 개수(maxDisplay)와 별개로 항상 이 값으로 전체 메타객체를 조회한다.
const BANNERS_FETCH_LIMIT = 250;

export async function fetchBanners(maxDisplay: number = 10): Promise<ShopifyBanner[]> {
  const data = await adminApiRequest(GET_BANNERS_QUERY, { first: BANNERS_FETCH_LIMIT });
  if (!data) return [];

  const banners = (data.data?.metaobjects?.edges || []).map((edge: any) => {
    const node = edge.node;
    const fields: Record<string, string> = {};
    let pcImage: { url: string; altText: string | null } | null = null;
    let mobileImage: { url: string; altText: string | null } | null = null;

    let linkUrl: string | null = null;

    for (const field of node.fields) {
      if (field.reference?.image) {
        if (field.key === 'img') {
          pcImage = field.reference.image;
        } else if (field.key === 'mobile') {
          mobileImage = field.reference.image;
        }
      }
      if (field.type === 'link' && field.value) {
        try {
          const parsed = JSON.parse(field.value);
          linkUrl = parsed.url || null;
        } catch {
          linkUrl = null;
        }
      } else if (field.value) {
        fields[field.key] = field.value;
      }
    }

    // 노출(active) 배너는 img(PC)/mobile(모바일) 둘 다 필수 — 운영 정책. 하나라도 비어있으면
    // 콘솔 경고 남기고, 아래 필터에서 해당 배너를 노출 대상에서 제외한다(폴백으로 채우지 않음).
    if (fields.active === '노출' && (!pcImage || !mobileImage)) {
      console.warn(
        `[main_banner] handle="${node.handle}" 노출(active) 배너인데 이미지 필드 누락 — ` +
        `img(PC): ${pcImage ? 'OK' : '없음'}, mobile: ${mobileImage ? 'OK' : '없음'} ` +
        `(두 필드 모두 채워야 노출됩니다 — 이 배너는 캐러셀에서 제외됩니다)`
      );
    }

    return { id: node.id, handle: node.handle, pcImage, mobileImage, linkUrl, fields };
  })
  // Active 필드(선택 목록: 노출/미노출)가 '노출'이면서 img/mobile 이미지가 둘 다 채워진 배너만
  // 노출한다. 정책상 노출 배너는 두 필드 모두 필수이므로 하나라도 없으면 노출 대상에서 제외.
  .filter((banner) => banner.fields.active === '노출' && banner.pcImage && banner.mobileImage)
  // start_at/end_at(date_time, 선택) — 값이 있을 때만 해당 방향으로 기간을 제한한다.
  .filter((banner) => {
    const startAt = banner.fields.start_at;
    const endAt = banner.fields.end_at;
    const now = Date.now();
    if (startAt && new Date(startAt).getTime() > now) return false;
    if (endAt && new Date(endAt).getTime() < now) return false;
    return true;
  });

  // sort_order 오름차순 정렬 — 미설정은 뒤로 보낸다. PC/모바일 공통으로 이 순서를 그대로 사용.
  banners.sort((a, b) => {
    const aOrder = a.fields.sort_order;
    const bOrder = b.fields.sort_order;
    if (aOrder == null || aOrder === '') return 1;
    if (bOrder == null || bOrder === '') return -1;
    return Number(aOrder) - Number(bOrder);
  });

  // 정렬된 노출 대상 중 상위 maxDisplay개까지만 캐러셀에 표시한다.
  return banners.slice(0, maxDisplay);
}

// Announcement Bar (Metaobjects)
export interface AnnouncementItem {
  id: string;
  message: string;
  linkUrl: string | null;
  sortOrder: number;
  textColor: string | null;
  backgroundColor: string | null;
  startAt: string | null;
  endAt: string | null;
}

const GET_ANNOUNCEMENTS_QUERY = `
  query GetAnnouncements($first: Int!) {
    metaobjects(type: "announcement_bar", first: $first) {
      edges {
        node {
          id
          handle
          fields {
            key
            value
            type
          }
        }
      }
    }
  }
`;

export async function fetchAnnouncements(first: number = 10): Promise<AnnouncementItem[]> {
  const data = await adminApiRequest(GET_ANNOUNCEMENTS_QUERY, { first });
  if (!data) return [];

  const items = (data.data?.metaobjects?.edges || []).map((edge: any) => {
    const node = edge.node;
    const fields: Record<string, string> = {};

    for (const field of node.fields) {
      if (field.value) fields[field.key] = field.value;
    }

    return {
      id: node.id,
      message: fields.message || '',
      linkUrl: fields.link_url || null,
      sortOrder: Number(fields.sort_order) || 0,
      textColor: fields.text_color || null,
      backgroundColor: fields.background_color || null,
      startAt: fields.start_at || null,
      endAt: fields.end_at || null,
      active: fields.active,
    };
  });

  const now = Date.now();
  return items
    // 노출(active) 필드 — 메인 배너와 동일한 문자열 비교 패턴 ('노출'일 때만 노출 대상)
    .filter((item) => item.active === '노출' && item.message)
    // start_at/end_at(선택) — 값이 있을 때만 해당 방향으로 기간을 제한 (메인 배너와 동일 패턴)
    .filter((item) => {
      if (item.startAt && new Date(item.startAt).getTime() > now) return false;
      if (item.endAt && new Date(item.endAt).getTime() < now) return false;
      return true;
    })
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(({ active, ...item }) => item);
}

// Promo Banner (Metaobjects) — 홈 프로모션 배너. 위치(placement)·사이트(site)·기간을 Shopify 어드민에서 정한다.
//   placement: '세일 아래'(SALE 칸 바로 아래 1장) / '하단 캐러셀'(기존 프로모션 캐러셀)
//   site: '공통' / 'B2C' / 'B2B'
export type PromoPlacement = '세일 아래' | '하단 캐러셀';

export interface PromoBannerItem {
  id: string;
  title: string;
  placement: string;
  linkUrl: string | null;
  pcImage: string;
  mobileImage: string;
}

const GET_PROMO_BANNERS_QUERY = `
  query GetPromoBanners($first: Int!) {
    metaobjects(type: "promo_banner", first: $first) {
      edges {
        node {
          id
          fields {
            key
            value
            reference {
              ... on MediaImage {
                image {
                  url
                }
              }
            }
          }
        }
      }
    }
  }
`;

// 홈의 두 칸이 같은 목록을 쓰므로 한 번만 불러온다
let promoBannersPromise: Promise<PromoBannerItem[]> | null = null;

export function fetchPromoBanners(): Promise<PromoBannerItem[]> {
  if (!promoBannersPromise) {
    promoBannersPromise = loadPromoBanners().catch((error) => {
      promoBannersPromise = null;
      throw error;
    });
  }
  return promoBannersPromise;
}

async function loadPromoBanners(): Promise<PromoBannerItem[]> {
  const data = await adminApiRequest(GET_PROMO_BANNERS_QUERY, { first: 50 });
  if (!data) return [];

  const thisSite = IS_B2C_SITE ? 'B2C' : 'B2B';
  const now = Date.now();

  return (data.data?.metaobjects?.edges || [])
    .map((edge: { node: { id: string; fields: { key: string; value: string | null; reference?: { image?: { url: string } } | null }[] } }) => {
      const fields: Record<string, string> = {};
      const images: Record<string, string> = {};
      for (const field of edge.node.fields) {
        if (field.reference?.image?.url) images[field.key] = field.reference.image.url;
        else if (field.value) fields[field.key] = field.value;
      }
      return {
        id: edge.node.id,
        title: fields.title || '',
        placement: fields.placement || '',
        site: fields.site || '공통',
        active: fields.active,
        sortOrder: fields.sort_order ? Number(fields.sort_order) : Infinity,
        startAt: fields.start_at || null,
        endAt: fields.end_at || null,
        linkUrl: fields.link_url?.trim() || null,
        pcImage: images.img || '',
        mobileImage: images.mobile || '',
      };
    })
    // 노출 + PC·모바일 이미지 둘 다 + 이 사이트 대상 + 기간 안 (메인 배너와 같은 규칙)
    .filter((item) => item.active === '노출' && item.pcImage && item.mobileImage)
    .filter((item) => item.site === '공통' || item.site === thisSite)
    .filter((item) => {
      if (item.startAt && new Date(item.startAt).getTime() > now) return false;
      if (item.endAt && new Date(item.endAt).getTime() < now) return false;
      return true;
    })
    .sort((a, b) => (a.sortOrder - b.sortOrder) || 0)
    .map(({ id, title, placement, linkUrl, pcImage, mobileImage }) => ({ id, title, placement, linkUrl, pcImage, mobileImage }));
}

// Category Season (Metaobject) — 홈 Our Categories 시즌 아이콘. 기간·배경색·카테고리별 이미지를 Shopify 어드민에서 바꾼다.
//   site: '공통' / 'B2C' / 'B2B' (비우면 공통)
//   노출 + 기간 안 + 이 사이트 대상인 항목 중 시작 일시가 가장 늦은 1개를 쓴다. 없으면 기본 아이콘.
//   아이콘 칸(icon_*)을 비우면 그 카테고리만 기본 아이콘.
export interface CategorySeasonConfig {
  /** 카테고리 handle → 이미지 URL */
  icons: Record<string, string>;
  /** 칸마다 순서대로 번갈아 칠하는 배경색 */
  bgColors: string[];
}

// 메타객체 필드 키 → 카테고리 handle (categoryData.ts의 handle과 일치)
const CATEGORY_SEASON_ICON_KEYS: Record<string, string> = {
  icon_all: 'all',
  icon_toy: 'toy',
  icon_food: 'food',
  icon_clothes: 'clothes',
  icon_walk: 'walk',
  icon_supplies: 'supplies',
  icon_cat: 'cat',
  icon_pet_parents: 'for-pet-parents',
};

const CATEGORY_SEASON_DEFAULT_COLORS = ['#B1D8BF', '#F1D5A0'];

const GET_CATEGORY_SEASONS_QUERY = `
  query GetCategorySeasons($first: Int!) {
    metaobjects(type: "category_season", first: $first) {
      edges {
        node {
          fields {
            key
            value
            reference {
              ... on MediaImage {
                image {
                  url
                }
              }
              ... on GenericFile {
                url
              }
            }
          }
        }
      }
    }
  }
`;

// 데스크톱·모바일 두 컴포넌트가 같은 값을 쓰므로 한 번만 불러온다
let categorySeasonPromise: Promise<CategorySeasonConfig | null> | null = null;

export function fetchCategorySeason(): Promise<CategorySeasonConfig | null> {
  if (!categorySeasonPromise) {
    categorySeasonPromise = loadCategorySeason().catch((error) => {
      categorySeasonPromise = null;
      throw error;
    });
  }
  return categorySeasonPromise;
}

async function loadCategorySeason(): Promise<CategorySeasonConfig | null> {
  const data = await adminApiRequest(GET_CATEGORY_SEASONS_QUERY, { first: 20 });
  if (!data) return null;

  const thisSite = IS_B2C_SITE ? 'B2C' : 'B2B';
  const now = Date.now();

  const seasons = (data.data?.metaobjects?.edges || [])
    .map((edge: { node: { fields: { key: string; value: string | null; reference?: { image?: { url: string }; url?: string } | null }[] } }) => {
      const fields: Record<string, string> = {};
      const icons: Record<string, string> = {};
      for (const field of edge.node.fields) {
        const fileUrl = field.reference?.image?.url || field.reference?.url;
        const handle = CATEGORY_SEASON_ICON_KEYS[field.key];
        if (handle && fileUrl) icons[handle] = fileUrl;
        else if (field.value) fields[field.key] = field.value;
      }
      const bgColors = [fields.bg_color_1, fields.bg_color_2].filter(Boolean);
      return {
        active: fields.active,
        site: fields.site || '공통',
        startAt: fields.start_at || null,
        endAt: fields.end_at || null,
        icons,
        bgColors: bgColors.length ? bgColors : CATEGORY_SEASON_DEFAULT_COLORS,
      };
    })
    .filter((s) => s.active === '노출' && Object.keys(s.icons).length > 0)
    .filter((s) => s.site === '공통' || s.site === thisSite)
    .filter((s) => {
      if (s.startAt && new Date(s.startAt).getTime() > now) return false;
      if (s.endAt && new Date(s.endAt).getTime() < now) return false;
      return true;
    })
    .sort((a, b) => (b.startAt ? new Date(b.startAt).getTime() : 0) - (a.startAt ? new Date(a.startAt).getTime() : 0));

  const picked = seasons[0];
  return picked ? { icons: picked.icons, bgColors: picked.bgColors } : null;
}

// Email Popup (Metaobject) — B2C 구독 쿠폰 팝업 운영 설정. 이메일 등록 → 싱글 옵트인, 구독 즉시 Klaviyo 쿠폰 메일.
// 코드는 화면에 보여주지 않는다. 문구·이미지·제안 종류(offer)·노출 기간은 전부 Shopify 어드민 메타객체(email_popup)에서 바꾼다.
// active='노출' + 기간 안인 항목 중 시작 일시가 가장 늦은 것을 쓴다(세일 기간 항목이 상시 항목보다 우선).
// 사이트 팝업(show_popup)·마이페이지 창(mypage_nudge)·결제 직전 창(checkout_nudge)은 각자 칸으로 켜고 끈다(비우면 켜짐).
export interface EmailPopupConfig {
  // 사이트 팝업 노출 여부 (show_popup, 비우면 노출)
  popupActive: boolean;
  // Klaviyo 쿠폰 전용 리스트 ID — 비우면 Vercel 환경변수 VITE_KLAVIYO_COUPON_LIST_ID
  klaviyoListId: string;
  // 구독 유도 창 (마이페이지·결제 직전) — 켜기/끄기·문구·Not now 숨김 일수
  mypageNudge: boolean;
  checkoutNudge: boolean;
  nudgeHideDays: number;
  // {pct} = 할인 표시. 첫 주문용(주문 0건·비로그인·세일 항목)과 다음 주문용(주문 있음)
  nudgeTitleFirst: string;
  nudgeTitleNext: string;
  nudgeSubtitle: string;
  nudgeButton: string;
  // Klaviyo에 넘기는 제안 종류 — 쿠폰 메일 흐름이 이 값으로 보낼 쿠폰을 고른다 (welcome10 / xmas5)
  offer: SignupOffer;
  discountLabel: string;
  delaySeconds: number;
  hideDays: number;
  title: string;
  subtitle: string;
  successTitle: string;
  successMessage: string;
  // 이미지 위에 얹는 글자 — 비우면 이미지만 노출 (메타객체 기본값 없음)
  imageBadge: string;
  imageHeadline: string;
  imageButton: string;
  pcImage: { url: string; altText: string | null } | null;
  mobileImage: { url: string; altText: string | null } | null;
  // 대표 상품 — PC 이미지가 비면 이 상품의 대표 사진을 쓰고, SHOP NOW가 이 상품으로 간다
  productHandle: string | null;
  excludedPaths: string[];
}

const GET_EMAIL_POPUP_QUERY = `
  query GetEmailPopup($first: Int!) {
    metaobjects(type: "email_popup", first: $first) {
      edges {
        node {
          id
          handle
          fields {
            key
            value
            type
            reference {
              ... on MediaImage {
                image {
                  url
                  altText
                }
              }
              ... on Product {
                handle
                status
                featuredMedia {
                  preview {
                    image {
                      url
                      altText
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`;

// 예전 팝업 미리보기 자리표시 코드 — 결제 안내에서 빼기 위해 남겨 둔다 (Checkout.tsx)
export const EMAIL_POPUP_PLACEHOLDER_CODE = 'YOURCODE';

// 메타객체에 값이 비어 있을 때 쓰는 기본값 — zeoy 설계안(11/4) 문구
export const EMAIL_POPUP_DEFAULTS: EmailPopupConfig = {
  popupActive: false,
  klaviyoListId: '',
  mypageNudge: true,
  checkoutNudge: true,
  nudgeHideDays: 7,
  nudgeTitleFirst: 'Get {pct} off your first order',
  nudgeTitleNext: 'Get {pct} off your next order',
  nudgeSubtitle: "Subscribe to our emails and we'll send your code right away.",
  nudgeButton: 'SUBSCRIBE & GET {pct} OFF',
  offer: 'welcome10',
  discountLabel: '10%',
  delaySeconds: 5,
  hideDays: 7,
  title: 'Sign up & get {pct} off\nyour first order',
  subtitle: 'Join our list for exclusive deals and new arrivals for your pup.',
  successTitle: "You're in!\nCheck your inbox",
  successMessage: 'Your {pct} off code is on its way to your inbox.',
  imageBadge: '',
  imageHeadline: '',
  imageButton: '',
  pcImage: null,
  mobileImage: null,
  productHandle: null,
  excludedPaths: ['/cart', '/checkout', '/mypage', '/affiliate', '/a/', '/auth', '/manage', '/admin', '/discount'],
};

const SIGNUP_OFFERS: SignupOffer[] = ['welcome10', 'next10', 'xmas5'];

// preview=true면 노출·기간 조건을 무시하고 보여준다(?email_popup_preview=1 QA용). previewHandle로 항목 지정
export async function fetchEmailPopupConfig(preview = false, previewHandle = ''): Promise<EmailPopupConfig | null> {
  const data = await adminApiRequest(GET_EMAIL_POPUP_QUERY, { first: 10 });
  if (!data) return null;

  const now = Date.now();
  let best: { config: EmailPopupConfig; startAt: number } | null = null;
  for (const edge of data.data?.metaobjects?.edges || []) {
    const fields: Record<string, string> = {};
    let pcImage: EmailPopupConfig['pcImage'] = null;
    let mobileImage: EmailPopupConfig['mobileImage'] = null;
    let productHandle: string | null = null;
    let productImage: EmailPopupConfig['pcImage'] = null;
    for (const field of edge.node.fields) {
      if (field.reference?.image) {
        if (field.key === 'image_pc') pcImage = field.reference.image;
        else if (field.key === 'image_mobile') mobileImage = field.reference.image;
      } else if (field.key === 'featured_product' && field.reference?.handle) {
        // 판매 중(ACTIVE) 상품만 사용 — 보관·초안 상품이면 이미지·링크 없이 폼만
        if (field.reference.status === 'ACTIVE') {
          productHandle = field.reference.handle;
          productImage = field.reference.featuredMedia?.preview?.image ?? null;
        }
      } else if (field.value) {
        fields[field.key] = field.value;
      }
    }

    // 노출 조건 — 메인 배너·띠배너와 같은 패턴(active='노출', start_at/end_at은 값이 있을 때만 제한)
    if (preview) {
      if (previewHandle && edge.node.handle !== previewHandle) continue;
    } else {
      if (fields.active !== '노출') continue;
      if (fields.start_at && new Date(fields.start_at).getTime() > now) continue;
      if (fields.end_at && new Date(fields.end_at).getTime() < now) continue;
    }
    const offerValue = (fields.offer || '').trim().toLowerCase();
    const offer = SIGNUP_OFFERS.find((o) => o === offerValue) || EMAIL_POPUP_DEFAULTS.offer;

    let excludedPaths = EMAIL_POPUP_DEFAULTS.excludedPaths;
    if (fields.excluded_paths) {
      try {
        const parsed = JSON.parse(fields.excluded_paths);
        if (Array.isArray(parsed)) excludedPaths = parsed.filter((p) => typeof p === 'string' && p);
      } catch {
        // 형식이 잘못되면 기본 목록 유지
      }
    }

    const num = (v: string | undefined, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : fallback;
    };

    const config: EmailPopupConfig = {
      popupActive: fields.show_popup !== '미노출',
      klaviyoListId: (fields.klaviyo_list_id || '').trim(),
      // 비우면 켜짐 — '미노출'일 때만 끈다
      mypageNudge: fields.mypage_nudge !== '미노출',
      checkoutNudge: fields.checkout_nudge !== '미노출',
      nudgeHideDays: Math.max(1, num(fields.nudge_hide_days, EMAIL_POPUP_DEFAULTS.nudgeHideDays)),
      nudgeTitleFirst: fields.nudge_title_first || EMAIL_POPUP_DEFAULTS.nudgeTitleFirst,
      nudgeTitleNext: fields.nudge_title_next || EMAIL_POPUP_DEFAULTS.nudgeTitleNext,
      nudgeSubtitle: fields.nudge_subtitle || EMAIL_POPUP_DEFAULTS.nudgeSubtitle,
      nudgeButton: fields.nudge_button || EMAIL_POPUP_DEFAULTS.nudgeButton,
      offer,
      discountLabel: fields.discount_label || EMAIL_POPUP_DEFAULTS.discountLabel,
      delaySeconds: num(fields.delay_seconds, EMAIL_POPUP_DEFAULTS.delaySeconds),
      // 0일이면 ✕ 직후 바로 다시 떠서 닫을 수 없게 된다 — 최소 1일
      hideDays: Math.max(1, num(fields.hide_days, EMAIL_POPUP_DEFAULTS.hideDays)),
      title: fields.form_title || EMAIL_POPUP_DEFAULTS.title,
      subtitle: fields.subtitle || EMAIL_POPUP_DEFAULTS.subtitle,
      successTitle: fields.success_title || EMAIL_POPUP_DEFAULTS.successTitle,
      successMessage: fields.success_message || EMAIL_POPUP_DEFAULTS.successMessage,
      imageBadge: fields.image_badge || '',
      imageHeadline: fields.image_headline || '',
      imageButton: fields.image_button || '',
      pcImage: pcImage ?? productImage,
      mobileImage,
      productHandle,
      excludedPaths,
    };
    // 미리보기는 첫 항목(또는 지정 항목), 실제 노출은 시작 일시가 가장 늦은 항목
    if (preview) return config;
    const startAt = fields.start_at ? new Date(fields.start_at).getTime() || 0 : 0;
    if (!best || startAt > best.startAt) best = { config, startAt };
  }
  return best?.config ?? null;
}

export interface ProductsResponse {
  products: ShopifyProduct[];
  pageInfo: {
    hasNextPage: boolean;
    endCursor: string | null;
  };
}

const GET_BEST_SELLING_PRODUCTS_QUERY = `
  query GetBestSellingProducts($first: Int!) {
    products(first: $first, sortKey: BEST_SELLING) {
      edges {
        node {
          id
          title
          handle
          availableForSale
          productType
          tags
          vendor
          priceRange {
            minVariantPrice { amount currencyCode }
          }
          images(first: 5) {
            edges { node { url altText } }
          }
          variants(first: 50) {
            edges {
              node {
                id
                title
                price { amount currencyCode }
                availableForSale
                image { url altText }
                selectedOptions { name value }
              }
            }
          }
          options { name values }
        }
      }
    }
  }
`;

export async function fetchBestSellingProducts(first: number = 8): Promise<ShopifyProduct[]> {
  const data = await storefrontApiRequest(GET_BEST_SELLING_PRODUCTS_QUERY, { first });
  if (!data) return [];
  return data.data?.products?.edges || [];
}

const GET_BEST_SELLING_PRODUCTS_PAGINATED_QUERY = `
  query GetBestSellingProductsPaginated($first: Int!, $after: String) {
    products(first: $first, after: $after, sortKey: BEST_SELLING) {
      pageInfo {
        hasNextPage
        endCursor
      }
      edges {
        node {
          id
          title
          description
          handle
          availableForSale
          productType
          tags
          vendor
          priceRange {
            minVariantPrice { amount currencyCode }
          }
          images(first: 5) {
            edges { node { url altText } }
          }
          variants(first: 50) {
            edges {
              node {
                id
                title
                price { amount currencyCode }
                availableForSale
                quantityAvailable
                image { url altText }
                selectedOptions { name value }
              }
            }
          }
          options { name values }
        }
      }
    }
  }
`;

export async function fetchBestSellingProductsPaginated(first: number = 12, after?: string): Promise<ProductsResponse> {
  const data = await storefrontApiRequest(GET_BEST_SELLING_PRODUCTS_PAGINATED_QUERY, { first, after });
  if (!data) return { products: [], pageInfo: { hasNextPage: false, endCursor: null } };
  const productsData = data.data?.products;
  return {
    products: productsData?.edges || [],
    pageInfo: productsData?.pageInfo || { hasNextPage: false, endCursor: null },
  };
}

const GET_NEW_PRODUCTS_QUERY = `
  query GetNewProducts($first: Int!, $query: String) {
    products(first: $first, sortKey: CREATED_AT, reverse: true, query: $query) {
      edges {
        node {
          id
          title
          handle
          availableForSale
          productType
          tags
          vendor
          priceRange {
            minVariantPrice { amount currencyCode }
          }
          images(first: 1) {
            edges { node { url altText } }
          }
          variants(first: 50) {
            edges {
              node {
                id
                title
                price { amount currencyCode }
                compareAtPrice { amount currencyCode }
                availableForSale
                quantityAvailable
                image { url altText }
                selectedOptions { name value }
              }
            }
          }
          options { name values }
        }
      }
    }
  }
`;

export async function fetchNewProducts(first: number = 12, filterDays?: number): Promise<ShopifyProduct[]> {
  const variables: Record<string, unknown> = { first };
  if (filterDays) {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - filterDays);
    variables.query = `created_at:>${cutoff.toISOString().split('T')[0]}`;
  }
  const data = await storefrontApiRequest(GET_NEW_PRODUCTS_QUERY, variables);
  if (!data) return [];
  return data.data?.products?.edges || [];
}

// Identical to GET_NEW_PRODUCTS_QUERY (same CREATED_AT-desc sort, same fields) minus
// variants.quantityAvailable, which requires the `unauthenticated_read_product_inventory`
// Storefront scope. Only fetchLatestProducts (home "Just Opened" preview) uses this —
// it never reads quantityAvailable, unlike /new-products (fetchNewProducts), which does
// and must keep requesting it. Do not use this for anything that needs stock-accurate
// sold-out detection.
const GET_LATEST_PRODUCTS_QUERY = `
  query GetLatestProducts($first: Int!) {
    products(first: $first, sortKey: CREATED_AT, reverse: true) {
      edges {
        node {
          id
          title
          handle
          availableForSale
          productType
          tags
          vendor
          priceRange {
            minVariantPrice { amount currencyCode }
          }
          images(first: 1) {
            edges { node { url altText } }
          }
          variants(first: 50) {
            edges {
              node {
                id
                title
                price { amount currencyCode }
                compareAtPrice { amount currencyCode }
                availableForSale
                image { url altText }
                selectedOptions { name value }
              }
            }
          }
          options { name values }
        }
      }
    }
  }
`;

export async function fetchLatestProducts(first: number = 12): Promise<ShopifyProduct[]> {
  const data = await storefrontApiRequest(GET_LATEST_PRODUCTS_QUERY, { first });
  if (!data) return [];
  return data.data?.products?.edges || [];
}

const GET_PRODUCT_RECOMMENDATIONS_QUERY = `
  query GetProductRecommendations($productId: ID!) {
    productRecommendations(productId: $productId) {
      id
      title
      handle
      priceRange {
        minVariantPrice { amount currencyCode }
      }
      images(first: 1) {
        edges { node { url altText } }
      }
      variants(first: 50) {
        edges {
          node {
            id
            title
            price { amount currencyCode }
            availableForSale
            image { url altText }
            selectedOptions { name value }
          }
        }
      }
      options { name values }
    }
  }
`;

export async function fetchProductRecommendations(productId: string): Promise<ShopifyProduct[]> {
  const data = await storefrontApiRequest(GET_PRODUCT_RECOMMENDATIONS_QUERY, { productId });
  if (!data) return [];
  const recommendations = data.data?.productRecommendations || [];
  return recommendations.map((node: any) => ({ node }));
}

// API Functions
export type ProductListSortKey = 'CREATED_AT' | 'BEST_SELLING' | 'PRICE_ASC' | 'PRICE_DESC';

export async function fetchProducts(
  first: number = 20,
  query?: string,
  after?: string,
  sortKey: ProductListSortKey = 'CREATED_AT'
): Promise<ProductsResponse> {
  const data = await storefrontApiRequest(GET_PRODUCTS_QUERY, {
    first,
    query,
    after,
    sortKey: sortKey === 'PRICE_ASC' || sortKey === 'PRICE_DESC' ? 'PRICE' : sortKey,
    reverse: sortKey === 'CREATED_AT' || sortKey === 'PRICE_DESC',
  });
  if (!data) return { products: [], pageInfo: { hasNextPage: false, endCursor: null } };

  const productsData = data.data?.products;
  return {
    products: productsData?.edges || [],
    pageInfo: productsData?.pageInfo || { hasNextPage: false, endCursor: null },
  };
}

export async function fetchProductCount(query?: string): Promise<number> {
  let total = 0;
  let after: string | undefined;
  let more = true;
  while (more) {
    const data = await storefrontApiRequest(GET_PRODUCTS_COUNT_QUERY, { query, after });
    if (!data) return total;
    const p = data.data?.products;
    total += p?.edges?.length || 0;
    more = p?.pageInfo?.hasNextPage || false;
    after = p?.pageInfo?.endCursor ?? undefined;
  }
  return total;
}

export async function fetchCollectionProductCount(handle: string): Promise<number> {
  let total = 0;
  let after: string | undefined;
  let more = true;
  while (more) {
    const data = await storefrontApiRequest(GET_COLLECTION_COUNT_QUERY, { handle, after });
    if (!data) return total;
    const p = data.data?.collection?.products;
    total += p?.edges?.length || 0;
    more = p?.pageInfo?.hasNextPage || false;
    after = p?.pageInfo?.endCursor ?? undefined;
  }
  return total;
}

export async function fetchProductByHandle(handle: string): Promise<ShopifyProduct['node'] | null> {
  const data = await storefrontApiRequest(GET_PRODUCT_BY_HANDLE_QUERY, { handle });
  if (!data) return null;
  return data.data?.productByHandle || null;
}

const PRODUCT_BY_HANDLE_FRAGMENT = `
  id title handle availableForSale productType tags vendor
  priceRange { minVariantPrice { amount currencyCode } }
  images(first: 20) { edges { node { url altText } } }
  variants(first: 50) {
    edges {
      node {
        id title
        price { amount currencyCode }
        availableForSale
        image { url altText }
        selectedOptions { name value }
      }
    }
  }
  options { name values }
`;

// Batch product fetch by handle — GraphQL aliases for exact match (1 request)
export async function fetchProductsByHandles(handles: string[]): Promise<Record<string, ShopifyProduct['node']>> {
  const uniqueHandles = Array.from(new Set(handles));
  if (!uniqueHandles.length) return {};
  const aliases = uniqueHandles.map((h, i) => `p${i}: productByHandle(handle: "${h}") { ${PRODUCT_BY_HANDLE_FRAGMENT} }`).join('\n');
  const data = await storefrontApiRequest(`query { ${aliases} }`, {});
  if (!data) return {};
  const result: Record<string, ShopifyProduct['node']> = {};
  for (let i = 0; i < uniqueHandles.length; i++) {
    const node = data.data?.[`p${i}`];
    if (node) result[uniqueHandles[i]] = node;
  }
  return result;
}

const GET_PRODUCTS_BY_IDS_QUERY = `
  query GetProductsByIds($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Product {
        ${PRODUCT_BY_HANDLE_FRAGMENT}
      }
    }
  }
`;

// Batch product fetch by Storefront GID — preserves input order, nulls for missing/non-product ids
export async function fetchProductsByIds(ids: string[]): Promise<(ShopifyProduct['node'] | null)[]> {
  if (!ids.length) return [];
  const data = await storefrontApiRequest(GET_PRODUCTS_BY_IDS_QUERY, { ids });
  if (!data) return ids.map(() => null);
  return (data.data?.nodes || []).map((node: ShopifyProduct['node'] | null) => node || null);
}

export async function fetchCollections(first: number = 20): Promise<ShopifyCollection[]> {
  const data = await storefrontApiRequest(GET_COLLECTIONS_QUERY, { first });
  if (!data) return [];
  return data.data?.collections?.edges?.map((e: { node: ShopifyCollection }) => e.node) || [];
}

// Fetch navigation menu by handle (e.g., "main-menu", "footer")
export async function fetchMenu(handle: string = "main-menu"): Promise<ShopifyMenu | null> {
  const data = await storefrontApiRequest(GET_MENU_QUERY, { handle });
  if (!data) return null;
  return data.data?.menu || null;
}

// Extract collection handle from a Shopify menu item URL
export function extractHandleFromUrl(url: string): string | null {
  try {
    const urlObj = new URL(url);
    const pathParts = urlObj.pathname.split('/').filter(Boolean);
    // /collections/some-handle → "some-handle"
    if (pathParts.length >= 2 && pathParts[0] === 'collections') {
      return decodeURIComponent(pathParts[1]);
    }
    // /products/some-handle → "some-handle" (for product links)
    if (pathParts.length >= 2 && pathParts[0] === 'products') {
      return decodeURIComponent(pathParts[1]);
    }
    return null;
  } catch {
    return null;
  }
}

export interface CollectionProductsResponse extends ProductsResponse {
  collectionTitle: string | null;
}

export type CollectionSortKey = 'COLLECTION_DEFAULT' | 'BEST_SELLING' | 'CREATED' | 'PRICE_ASC' | 'PRICE_DESC';

export async function fetchCollectionProducts(
  handle: string,
  first: number = 20,
  after?: string,
  sortKey: CollectionSortKey = 'CREATED'
): Promise<CollectionProductsResponse> {
  const data = await storefrontApiRequest(GET_COLLECTION_PRODUCTS_QUERY, {
    handle,
    first,
    after,
    sortKey: sortKey === 'PRICE_ASC' || sortKey === 'PRICE_DESC' ? 'PRICE' : sortKey,
    // CREATED defaults oldest-first in the Storefront API — reverse to get newest-first.
    reverse: sortKey === 'CREATED' || sortKey === 'PRICE_DESC',
  });
  if (!data) return { products: [], pageInfo: { hasNextPage: false, endCursor: null }, collectionTitle: null };

  const collection = data.data?.collection;
  if (!collection) return { products: [], pageInfo: { hasNextPage: false, endCursor: null }, collectionTitle: null };

  return {
    products: collection.products?.edges || [],
    pageInfo: collection.products?.pageInfo || { hasNextPage: false, endCursor: null },
    collectionTitle: collection.title || null,
  };
}

// 결제 화면을 만들 때 붙일 할인 코드 (어필리에이트·팝업 쿠폰). 미리보기도 같은 코드로 계산해야 금액이 맞는다.
function getCheckoutDiscountCode(): string | null {
   const affiliateDiscount = localStorage.getItem('affiliate_discount');
   const blocked = ['BUSINESS'];
   return affiliateDiscount && blocked.includes(affiliateDiscount.toUpperCase()) ? null : affiliateDiscount;
}

export async function createStorefrontCheckout(items: { variantId: string; quantity: number }[]): Promise<string> {
   return createStorefrontCheckoutWithDiscount(items, getCheckoutDiscountCode());
 }

// ── 장바구니 할인 미리보기 (B2C) ──
// Shopify 자동 할인은 상품 가격에 안 들어가고 카트를 만들어야 계산된다.
// 결제와 같은 조건(상품·수량·할인 코드, 고객 정보 없음)으로 미리보기 카트를 만들어 할인 결과만 읽는다.
// 결제 생성 쿼리(CART_CREATE_MUTATION)와 분리 — 미리보기가 실패해도 결제에는 영향이 없다.
const CART_DISCOUNT_PREVIEW_MUTATION = `
  mutation cartDiscountPreview($input: CartInput!) {
    cartCreate(input: $input) {
      cart {
        discountAllocations {
          discountedAmount { amount }
          ... on CartAutomaticDiscountAllocation { title }
          ... on CartCodeDiscountAllocation { code }
          ... on CartCustomDiscountAllocation { title }
        }
        lines(first: 100) {
          edges {
            node {
              merchandise { ... on ProductVariant { id } }
              cost {
                subtotalAmount { amount }
                totalAmount { amount }
              }
              discountAllocations {
                discountedAmount { amount }
                ... on CartAutomaticDiscountAllocation { title }
                ... on CartCodeDiscountAllocation { code }
                ... on CartCustomDiscountAllocation { title }
              }
            }
          }
        }
      }
      userErrors { message }
    }
  }
`;

interface PreviewAllocation {
  discountedAmount: { amount: string };
  title?: string;
  code?: string;
}

export interface CartDiscountPreview {
  /** 옵션 ID별 정가 합계·할인 후 합계 (수량 반영) */
  lines: Record<string, { original: number; discounted: number; titles: string[] }>;
  /** 할인 이름별 할인 금액 (상품 할인 + 주문 전체 할인) */
  discounts: { title: string; amount: number }[];
  totalSavings: number;
}

function allocationTitle(a: PreviewAllocation): string {
  return a.title || a.code || 'Discount';
}

export async function fetchCartDiscountPreview(
  items: { variantId: string; quantity: number }[]
): Promise<CartDiscountPreview | null> {
  if (items.length === 0) return null;
  const input: Record<string, unknown> = {
    lines: items.map((item) => ({ quantity: item.quantity, merchandiseId: item.variantId })),
  };
  const discountCode = getCheckoutDiscountCode();
  if (discountCode) input.discountCodes = [discountCode];

  const data = await storefrontApiRequest(CART_DISCOUNT_PREVIEW_MUTATION, { input });
  const cart = data?.data?.cartCreate?.cart;
  if (!cart) return null;

  const lines: CartDiscountPreview['lines'] = {};
  const byTitle = new Map<string, number>();
  const addDiscount = (a: PreviewAllocation) => {
    const amount = parseFloat(a.discountedAmount.amount) || 0;
    if (amount <= 0) return;
    const title = allocationTitle(a);
    byTitle.set(title, (byTitle.get(title) ?? 0) + amount);
  };

  for (const { node } of cart.lines.edges as Array<{
    node: {
      merchandise: { id: string };
      cost: { subtotalAmount: { amount: string }; totalAmount: { amount: string } };
      discountAllocations: PreviewAllocation[];
    };
  }>) {
    node.discountAllocations.forEach(addDiscount);
    lines[node.merchandise.id] = {
      original: parseFloat(node.cost.subtotalAmount.amount) || 0,
      discounted: parseFloat(node.cost.totalAmount.amount) || 0,
      titles: node.discountAllocations
        .filter((a) => parseFloat(a.discountedAmount.amount) > 0)
        .map(allocationTitle),
    };
  }
  (cart.discountAllocations as PreviewAllocation[]).forEach(addDiscount);

  const discounts = Array.from(byTitle, ([title, amount]) => ({ title, amount }));
  const totalSavings = discounts.reduce((sum, d) => sum + d.amount, 0);
  return { lines, discounts, totalSavings };
}

 // 로그인 세션이 끊겨 결제 페이지로 고객 정보를 못 넘길 때 — 비회원 결제 대신 다시 로그인시킨다.
 async function reloginForCheckout(): Promise<never> {
   toast.info('Please sign in again to keep your member pricing.', { position: 'top-center' });
   await initiateLogin(window.location.pathname + window.location.search);
   throw new Error('Re-login required before checkout');
 }

 // Create checkout with optional discount code for B2B members
 export async function createStorefrontCheckoutWithDiscount(
   items: { variantId: string; quantity: number }[],
   discountCode: string | null
 ): Promise<string> {
  const lines = items.map(item => ({
    quantity: item.quantity,
    merchandiseId: item.variantId,
  }));

   // Build cart input with buyer identity if logged in
   const input: Record<string, unknown> = { lines };
   if (discountCode) {
     input.discountCodes = [discountCode];
   }

   // B2C 사이트는 고객 정보를 넘기지 않는다 — 넘기면 B2B 태그 고객에게 Shopify 자동 도매 할인이 붙는다.
   // B2B 사이트에서 로그인한 고객은 결제 페이지에도 로그인 상태로 넘겨야 도매 할인이 붙는다.
   // 토큰을 못 얻으면 비회원 결제로 보내지 않고 다시 로그인시킨다.
   const withCustomer = hasCustomerSession() && !IS_B2C_SITE;

   // GA4 분류 표시(_site=b2b / _site=b2c / _test=1, 결제 화면에 안 보임): 스토어를 B2B·B2C가 같이 쓰므로
   // Shopify 맞춤 픽셀이 이 표시로 B2B GA4 / D2C GA4 / 전송 안 함을 나눈다 (src/lib/checkout-tracking.ts)
   const [trackingAttributes, storefrontToken] = await Promise.all([
     getCheckoutTrackingAttributes(),
     withCustomer ? createStorefrontCustomerToken() : Promise.resolve(null),
   ]);

   // B2C 어필리에이트: 파트너 링크로 들어온 고객이면 주문 속성(_aff 등, 결제 화면에 안 보임)으로 코드 전달
   const attributes = IS_B2C_SITE
     ? [...trackingAttributes, ...getAttributionCartAttributes()]
     : trackingAttributes;
   if (attributes.length > 0) {
     input.attributes = attributes;
   }

   if (withCustomer) {
     if (!storefrontToken) return reloginForCheckout();
     input.buyerIdentity = { customerAccessToken: storefrontToken };
   }

   let data = await storefrontApiRequest(CART_CREATE_MUTATION, { input });

   const tokenError = data?.data?.cartCreate?.userErrors?.some(
     (e: { field: string[]; message: string }) =>
       e.field?.includes('customerAccessToken') || e.message?.includes('invalid')
   );
   if (withCustomer && (tokenError || !data?.data?.cartCreate?.cart)) {
     // 저장해 둔 토큰이 Shopify에서 만료됐을 수 있다 — 새로 받아 한 번만 다시 시도
     console.warn('[Checkout] Customer token rejected, retrying with a fresh token');
     clearStorefrontCustomerToken();
     const freshToken = await createStorefrontCustomerToken();
     if (!freshToken) return reloginForCheckout();
     input.buyerIdentity = { customerAccessToken: freshToken };
     data = await storefrontApiRequest(CART_CREATE_MUTATION, { input });
     const stillTokenError = data?.data?.cartCreate?.userErrors?.some(
       (e: { field: string[]; message: string }) =>
         e.field?.includes('customerAccessToken') || e.message?.includes('invalid')
     );
     if (stillTokenError) return reloginForCheckout();
   }

  if (!data) {
    throw new Error('Failed to create checkout');
  }

  if (data.data.cartCreate.userErrors.length > 0) {
    throw new Error(`Cart creation failed: ${data.data.cartCreate.userErrors.map((e: { message: string }) => e.message).join(', ')}`);
  }

  const cart = data.data.cartCreate.cart;

  if (!cart.checkoutUrl) {
    throw new Error('No checkout URL returned from Shopify');
  }

  const url = new URL(cart.checkoutUrl);

   // Add discount code to URL as backup (in case cart discount doesn't persist)
   if (discountCode) {
     url.searchParams.set('discount', discountCode);
   }

  // Add return URL for post-checkout redirect
  const returnUrl = `${window.location.origin}/checkout-return`;
  url.searchParams.set('return_to', returnUrl);

  return url.toString();
}

// Customer data - fetch using Shopify Customer Access Token
export interface ShopifyOrder {
  id: string;
  orderNumber: number;
  name: string;
  processedAt: string;
  financialStatus: string;
  fulfillmentStatus: string;
  totalPrice: { amount: string; currencyCode: string };
  statusUrl: string | null;
  shippingAddress: { city?: string; province?: string; country?: string } | null;
  fulfillments: Array<{ trackingCompany: string | null; trackingNumber: string | null; trackingUrl: string | null }>;
  lineItems: Array<{
    title: string;
    quantity: number;
    variant?: { image?: { url: string } } | null;
  }>;
}

export interface ShopifyCustomerProfile {
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  numberOfOrders: string;
  createdAt: string;
  acceptsMarketing: boolean;
  defaultAddress: {
    address1: string | null;
    city: string | null;
    province: string | null;
    zip: string | null;
    country: string | null;
  } | null;
  orders: ShopifyOrder[];
}

const GET_CUSTOMER_DATA_QUERY = `
  query GetCustomerData($customerAccessToken: String!) {
    customer(customerAccessToken: $customerAccessToken) {
      displayName
      firstName
      lastName
      email
      phone
      numberOfOrders
      createdAt
      acceptsMarketing
      defaultAddress {
        address1
        city
        province
        zip
        country
      }
      orders(first: 20, sortKey: PROCESSED_AT, reverse: true) {
        edges {
          node {
            id
            orderNumber
            name
            processedAt
            financialStatus
            fulfillmentStatus
            statusUrl
            shippingAddress {
              city
              province
              country
            }
            successfulFulfillments(first: 5) {
              trackingCompany
              trackingInfo(first: 5) {
                number
                url
              }
            }
            totalPrice {
              amount
              currencyCode
            }
            lineItems(first: 10) {
              edges {
                node {
                  title
                  quantity
                  variant {
                    image {
                      url
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`;

export async function fetchCustomerData(customerAccessToken: string): Promise<ShopifyCustomerProfile | null> {
  const data = await storefrontApiRequest(GET_CUSTOMER_DATA_QUERY, { customerAccessToken });
  if (!data || !data.data?.customer) return null;

  const c = data.data.customer;
  return {
    displayName: c.displayName,
    firstName: c.firstName,
    lastName: c.lastName,
    email: c.email,
    phone: c.phone,
    numberOfOrders: c.numberOfOrders,
    createdAt: c.createdAt,
    acceptsMarketing: c.acceptsMarketing,
    defaultAddress: c.defaultAddress,
    orders: (c.orders?.edges || []).map((edge: any) => {
      const node = edge.node;
      const fulfillments = (node.successfulFulfillments || []).map((f: any) => ({
        trackingCompany: f.trackingCompany,
        trackingNumber: f.trackingInfo?.[0]?.number || null,
        trackingUrl: f.trackingInfo?.[0]?.url || null,
      }));
      return {
        id: node.id,
        orderNumber: node.orderNumber,
        name: node.name,
        processedAt: node.processedAt,
        financialStatus: node.financialStatus,
        fulfillmentStatus: node.fulfillmentStatus,
        statusUrl: node.statusUrl,
        shippingAddress: node.shippingAddress,
        fulfillments,
        totalPrice: node.totalPrice,
        lineItems: (node.lineItems?.edges || []).map((li: any) => ({
          title: li.node.title,
          quantity: li.node.quantity,
          variant: li.node.variant,
        })),
      };
    }),
  };
}

// Customer Authentication
const CUSTOMER_CREATE_MUTATION = `
  mutation customerCreate($input: CustomerCreateInput!) {
    customerCreate(input: $input) {
      customer { id email firstName lastName }
      customerUserErrors { field message code }
    }
  }
`;

const CUSTOMER_ACCESS_TOKEN_CREATE_MUTATION = `
  mutation customerAccessTokenCreate($input: CustomerAccessTokenCreateInput!) {
    customerAccessTokenCreate(input: $input) {
      customerAccessToken { accessToken expiresAt }
      customerUserErrors { field message code }
    }
  }
`;

export async function customerSignUp(
  email: string,
  password: string,
  firstName?: string,
  lastName?: string,
): Promise<{ success: boolean; error?: string; accessToken?: string }> {
  const data = await storefrontApiRequest(CUSTOMER_CREATE_MUTATION, {
    input: { email, password, firstName: firstName || '', lastName: lastName || '' },
  });

  if (!data) return { success: false, error: 'Failed to connect to server' };

  const errors = data.data?.customerCreate?.customerUserErrors || [];
  if (errors.length > 0) {
    const codes = errors.map((e: any) => e.code);
    if (codes.includes('TAKEN') || codes.includes('CUSTOMER_DISABLED')) {
      return { success: false, error: 'This email is already registered. Please log in instead.' };
    }
    return { success: false, error: errors.map((e: any) => e.message).join(', ') };
  }

  const loginResult = await customerLogin(email, password);
  return loginResult;
}

export async function customerLogin(
  email: string,
  password: string,
): Promise<{ success: boolean; error?: string; accessToken?: string }> {
  const data = await storefrontApiRequest(CUSTOMER_ACCESS_TOKEN_CREATE_MUTATION, {
    input: { email, password },
  });

  if (!data) return { success: false, error: 'Failed to connect to server' };

  const errors = data.data?.customerAccessTokenCreate?.customerUserErrors || [];
  if (errors.length > 0) {
    return { success: false, error: errors.map((e: any) => e.message).join(', ') };
  }

  const token = data.data?.customerAccessTokenCreate?.customerAccessToken?.accessToken;
  if (!token) return { success: false, error: 'Failed to get access token' };

  return { success: true, accessToken: token };
}

export async function cancelOrder(orderId: string, customerAccessToken: string): Promise<{ success: boolean; error?: string }> {
  const response = await fetch('/api/cancel-order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId, customerAccessToken }),
  });
  return response.json();
}

// Backward compat
export async function fetchCustomerOrders(customerAccessToken: string): Promise<ShopifyOrder[]> {
  const profile = await fetchCustomerData(customerAccessToken);
  return profile?.orders || [];
}

// Shipping rates - fetch from Shopify delivery profiles
export interface ShippingRate {
  title: string;
  amount: string;
  currencyCode: string;
}

export async function fetchShippingRates(countryCode: string = "US"): Promise<ShippingRate[]> {
  // Step 1: Get a product variant to create a temporary cart
  const productsData = await storefrontApiRequest(GET_PRODUCTS_QUERY, { first: 1 });
  if (!productsData) return [];

  const variant = productsData.data?.products?.edges?.[0]?.node?.variants?.edges?.[0]?.node;
  if (!variant) return [];

  // Step 2: Create cart with the variant
  const cartData = await storefrontApiRequest(CART_CREATE_MUTATION, {
    input: { lines: [{ quantity: 1, merchandiseId: variant.id }] },
  });
  if (!cartData) return [];

  const cartId = cartData.data?.cartCreate?.cart?.id;
  if (!cartId) return [];

  // Step 3: Update buyer identity with country to get delivery options
  const CART_BUYER_IDENTITY_UPDATE = `
    mutation cartBuyerIdentityUpdate($cartId: ID!, $buyerIdentity: CartBuyerIdentityInput!) {
      cartBuyerIdentityUpdate(cartId: $cartId, buyerIdentity: $buyerIdentity) {
        cart {
          deliveryGroups(first: 10) {
            edges {
              node {
                deliveryOptions {
                  title
                  estimatedCost {
                    amount
                    currencyCode
                  }
                }
              }
            }
          }
        }
        userErrors { field message }
      }
    }
  `;

  const deliveryData = await storefrontApiRequest(CART_BUYER_IDENTITY_UPDATE, {
    cartId,
    buyerIdentity: {
      countryCode,
      deliveryAddressPreferences: [{ deliveryAddress: { country: countryCode } }],
    },
  });

  if (!deliveryData) return [];

  const groups = deliveryData.data?.cartBuyerIdentityUpdate?.cart?.deliveryGroups?.edges || [];
  const rates: ShippingRate[] = [];

  for (const group of groups) {
    for (const option of group.node.deliveryOptions || []) {
      rates.push({
        title: option.title,
        amount: option.estimatedCost.amount,
        currencyCode: option.estimatedCost.currencyCode,
      });
    }
  }

  return rates;
}

// Format price helper
export function formatPrice(amount: string, currencyCode: string): string {
  const numAmount = parseFloat(amount);

  // Use appropriate locale based on currency
  const localeMap: Record<string, string> = {
    'JPY': 'ja-JP',
    'USD': 'en-US',
    'CAD': 'en-CA',
    'KRW': 'ko-KR',
    'HKD': 'en-HK',
    'SGD': 'en-SG',
    'EUR': 'en-IE',
    'GBP': 'en-GB',
  };

  const locale = localeMap[currencyCode] || 'en-US';

  const noDecimalCurrencies = ['KRW', 'JPY'];
  const useNoDecimals = noDecimalCurrencies.includes(currencyCode);

  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: currencyCode,
    minimumFractionDigits: useNoDecimals ? 0 : 2,
    maximumFractionDigits: useNoDecimals ? 0 : 2,
  }).format(numAmount);
}
