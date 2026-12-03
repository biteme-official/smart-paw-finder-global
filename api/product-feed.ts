import type { VercelRequest, VercelResponse } from '@vercel/node';

// ─── Meta/Google 상품 피드 — biteme.one 도메인 기준 ────────────────────────────
// Shopify 스토어 기본 도메인(lovable-project-lbgum.myshopify.com)과 실제 서비스
// 도메인(biteme.one)이 달라, Shopify 앱 연동 카탈로그의 상품 URL이 광고 소스
// URL과 불일치하는 문제를 해결하기 위해 자체 피드를 생성한다.
// RSS 2.0 + g: 네임스페이스 포맷 — Meta 커머스 매니저 / Google Merchant Center 공통 지원.

// B2C 사이트는 Vercel 환경변수 VITE_SITE_URL로 자기 도메인 지정 (없으면 B2B 사이트 biteme.one)
const SITE_URL = process.env.VITE_SITE_URL || 'https://biteme.one';
const IS_B2C = process.env.SITE_MODE === 'b2c';

// ─── B2C(미국몰) 전용 — Google Merchant Center 쇼핑 연동 ─────────────────────────
// biteme.one 피드(Meta 카탈로그 등)는 아래 값을 쓰지 않아 기존과 완전히 같다.
// - 상품 링크에 옵션(variant)을 붙여, 피드 가격과 상품 페이지에 보이는 옵션 가격을 맞춘다.
// - mkt=us 는 미국 밖에서 열어도 biteme.one으로 넘기지 않는 표시 (middleware.ts 의 FEED_MARKET_PARAM 과 같은 값)
// - checkout_link_template: Google 쇼핑에서 바로 결제 페이지로 가는 주소. {id} 자리에 g:id(= Shopify Variant ID)가 들어간다.
const B2C_FEED_MARKET_QUERY = 'mkt=us';
const B2C_CHECKOUT_LINK_TEMPLATE = 'https://shop.biteme-us.com/cart/{id}:1';
const DEFAULT_BRAND = 'BITE ME';
const PRODUCTS_PER_PAGE = 100;
const MAX_PAGES = 30; // 안전장치 — 최대 3,000개 상품까지 수집

let cachedToken: string | null = null;
let tokenExpiresAt = 0;

async function getAccessToken(): Promise<string> {
  const now = Date.now();
  if (cachedToken && now < tokenExpiresAt - 5 * 60 * 1000) return cachedToken;

  const shop = process.env.VITE_SHOPIFY_STORE_DOMAIN;
  const clientId = process.env.VITE_SHOPIFY_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;
  if (!shop || !clientId || !clientSecret) {
    throw new Error(`Missing env vars: shop=${!!shop}, clientId=${!!clientId}, secret=${!!clientSecret}`);
  }

  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Token request failed (${response.status}): ${text.slice(0, 200)}`);
  }

  const data = await response.json();
  cachedToken = data.access_token;
  tokenExpiresAt = now + data.expires_in * 1000;
  return cachedToken!;
}

async function adminGraphQL(token: string, query: string, variables: Record<string, unknown> = {}) {
  const shop = process.env.VITE_SHOPIFY_STORE_DOMAIN;
  const res = await fetch(`https://${shop}/admin/api/2025-07/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`Admin API error (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const json = await res.json();
  if (json.errors?.length) throw new Error(`Admin API GraphQL errors: ${JSON.stringify(json.errors)}`);
  return json;
}

interface ShopifyVariant {
  id: string;
  sku: string | null;
  availableForSale: boolean;
  price: string;
  compareAtPrice: string | null;
  image: { url: string } | null;
  selectedOptions: { name: string; value: string }[];
}

interface ShopifyProduct {
  id: string;
  handle: string;
  title: string;
  descriptionHtml: string;
  vendor: string;
  productType: string;
  featuredImage: { url: string } | null;
  variants: { edges: { node: ShopifyVariant }[] };
}

const PRODUCT_FEED_QUERY = `
  query ProductFeed($cursor: String, $perPage: Int!) {
    products(first: $perPage, after: $cursor, query: "status:active") {
      pageInfo { hasNextPage endCursor }
      edges {
        node {
          id
          handle
          title
          descriptionHtml
          vendor
          productType
          featuredImage { url }
          variants(first: 100) {
            edges {
              node {
                id
                sku
                availableForSale
                price
                compareAtPrice
                image { url }
                selectedOptions { name value }
              }
            }
          }
        }
      }
    }
  }
`;

async function fetchShopCurrency(token: string): Promise<string> {
  const json = await adminGraphQL(token, `query { shop { currencyCode } }`);
  return json.data?.shop?.currencyCode || 'USD';
}

async function fetchAllProducts(token: string): Promise<ShopifyProduct[]> {
  const products: ShopifyProduct[] = [];
  let cursor: string | null = null;
  let hasNextPage = true;
  let page = 0;

  while (hasNextPage && page < MAX_PAGES) {
    const json = await adminGraphQL(token, PRODUCT_FEED_QUERY, { cursor, perPage: PRODUCTS_PER_PAGE });
    const connection = json.data?.products;
    for (const edge of connection?.edges ?? []) {
      products.push(edge.node);
    }
    hasNextPage = connection?.pageInfo?.hasNextPage ?? false;
    cursor = connection?.pageInfo?.endCursor ?? null;
    page += 1;
  }

  return products;
}

function numericId(gid: string): string {
  return gid.split('/').pop() || gid;
}

// ─── Shopify 자동 할인 — 사이트 할인 표시(?type=auto-discounts) + 피드 sale_price ─────
// 사이트 앱에는 할인 읽기 권한(read_discounts)이 없어, 할인봇 앱 자격으로 읽는다.
// 자격(SHOPIFY_DISCOUNT_APP_CLIENT_ID/SECRET)이 없으면 할인 없이 동작한다.
// 모든 고객 대상 · 최소 금액 없음 · % 할인 · 특정 상품/옵션 대상인 자동 할인만 고른다
// (도매 전용 business 60% 같은 고객 한정 할인은 제외).

interface AutoDiscount {
  title: string;
  /** 상품 배지 문구 — 할인 이름에서 숫자 앞부분 (Christmas 20% OFF → CHRISTMAS) */
  badge: string;
  /** 0~1 */
  rate: number;
  startsAt: string;
  endsAt: string | null;
  variantIds: string[];
  /** 상품 전체가 대상인 경우 */
  productIds: string[];
  /** variantIds 옵션들의 상품 (홈 SALE 칸용) */
  variantProductIds: string[];
}

interface DiscountNode {
  automaticDiscount: {
    __typename: string;
    title?: string;
    status?: string;
    startsAt?: string;
    endsAt?: string | null;
    minimumRequirement?: { __typename: string } | null;
    context?: { __typename: string } | null;
    customerGets?: {
      value: { __typename: string; percentage?: number };
      items: {
        __typename: string;
        products?: { nodes: { id: string }[] };
        productVariants?: { nodes: { id: string; product: { id: string } }[] };
      };
    };
  };
}

let discountToken: string | null = null;
let discountTokenExpiresAt = 0;

async function getDiscountAppToken(): Promise<string | null> {
  const shop = process.env.VITE_SHOPIFY_STORE_DOMAIN;
  const clientId = process.env.SHOPIFY_DISCOUNT_APP_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_DISCOUNT_APP_CLIENT_SECRET;
  if (!shop || !clientId || !clientSecret) return null;
  const now = Date.now();
  if (discountToken && now < discountTokenExpiresAt - 5 * 60 * 1000) return discountToken;
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
  });
  if (!response.ok) throw new Error(`Discount app token failed (${response.status})`);
  const data = await response.json();
  discountToken = data.access_token;
  discountTokenExpiresAt = now + data.expires_in * 1000;
  return discountToken;
}

const AUTO_DISCOUNTS_QUERY = `
  query AutoDiscounts($cursor: String) {
    automaticDiscountNodes(first: 50, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes {
        automaticDiscount {
          __typename
          ... on DiscountAutomaticBasic {
            title status startsAt endsAt
            minimumRequirement { __typename }
            context { __typename }
            customerGets {
              value { __typename ... on DiscountPercentage { percentage } }
              items {
                __typename
                ... on DiscountProducts {
                  products(first: 250) { nodes { id } }
                  productVariants(first: 250) { nodes { id product { id } } }
                }
              }
            }
          }
        }
      }
    }
  }
`;

function badgeFromTitle(title: string): string {
  const head = title.split(/\d/)[0].replace(/[\s\-–:|]+$/, '').trim().toUpperCase();
  return head && head.length <= 16 ? head : 'SALE';
}

function toAutoDiscount(node: DiscountNode): AutoDiscount | null {
  const d = node.automaticDiscount;
  const gets = d.customerGets;
  if (d.__typename !== 'DiscountAutomaticBasic' || !gets || !d.title || !d.startsAt) return null;
  if (d.status !== 'ACTIVE' && d.status !== 'SCHEDULED') return null;
  if (d.context?.__typename !== 'DiscountBuyerSelectionAll' || d.minimumRequirement) return null;
  if (gets.value.__typename !== 'DiscountPercentage' || !gets.value.percentage) return null;
  if (gets.items.__typename !== 'DiscountProducts') return null;
  const variants = gets.items.productVariants?.nodes ?? [];
  return {
    title: d.title,
    badge: badgeFromTitle(d.title),
    rate: gets.value.percentage,
    startsAt: d.startsAt,
    endsAt: d.endsAt ?? null,
    variantIds: variants.map((v) => numericId(v.id)),
    productIds: (gets.items.products?.nodes ?? []).map((p) => numericId(p.id)),
    variantProductIds: [...new Set(variants.map((v) => numericId(v.product.id)))],
  };
}

/** 진행 중이거나 예약된 자동 할인. 자격이 없으면 빈 목록 */
async function fetchAutoDiscounts(): Promise<AutoDiscount[]> {
  const token = await getDiscountAppToken();
  if (!token) return [];
  const out: AutoDiscount[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 10; page++) {
    const json = await adminGraphQL(token, AUTO_DISCOUNTS_QUERY, { cursor });
    const connection = json.data?.automaticDiscountNodes;
    for (const node of (connection?.nodes ?? []) as DiscountNode[]) {
      const d = toAutoDiscount(node);
      if (d) out.push(d);
    }
    if (!connection?.pageInfo?.hasNextPage) break;
    cursor = connection.pageInfo.endCursor;
  }
  return out;
}

/** 옵션별로 가장 큰 자동 할인 (끝난 할인 제외) */
function buildVariantDiscountMap(discounts: AutoDiscount[], products: ShopifyProduct[]): Map<string, AutoDiscount> {
  const now = Date.now();
  const live = discounts.filter((d) => !d.endsAt || Date.parse(d.endsAt) > now);
  const byProduct = new Map<string, string[]>(
    products.map((p) => [numericId(p.id), p.variants.edges.map((e) => numericId(e.node.id))]),
  );
  const map = new Map<string, AutoDiscount>();
  const put = (variantId: string, d: AutoDiscount) => {
    const cur = map.get(variantId);
    if (!cur || d.rate > cur.rate) map.set(variantId, d);
  };
  for (const d of live) {
    d.variantIds.forEach((v) => put(v, d));
    d.productIds.forEach((p) => (byProduct.get(p) ?? []).forEach((v) => put(v, d)));
  }
  return map;
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 5000);
}

// 상품 설명의 카피 템플릿 제목 정리 — src/lib/product-description.ts 의 cleanDescriptionText 와 같은 규칙
const DESC_TEXT_RULES: [RegExp, string][] = [
  [/(\b\d+\.\s*)?The Hero Hook\s*/g, ''],
  [/(\b\d+\.\s*)?The \\?"Why\\?" Section/g, 'Why It Matters'],
  [/(\b\d+\.\s*)?The 3 Core Pillars(\s*\(Features\))?/g, 'Key Features'],
  [/(\b\d+\.\s*)?\\?"Why ([^"\\]+?)\?\\?"\s*\(The Brand Story\)/g, 'Why $2?'],
  [/(\b\d+\.\s*)?Scannable Product Specs/g, 'Specifications'],
  [/\b\d+\.\s*(?=About This Product|Quality & Safety Evidence)/g, ''],
];

function cleanDescriptionText(text: string): string {
  return DESC_TEXT_RULES.reduce((s, [re, to]) => s.replace(re, to), text);
}

function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function cdata(s: string): string {
  return `<![CDATA[${s.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
}

function buildVariantTitle(productTitle: string, options: { name: string; value: string }[]): string {
  const meaningful = options.filter((o) => o.name.toLowerCase() !== 'title');
  if (meaningful.length === 0) return productTitle;
  return `${productTitle} - ${meaningful.map((o) => o.value).join(' / ')}`;
}

function buildFeedItem(product: ShopifyProduct, variant: ShopifyVariant, currency: string, autoDiscount?: AutoDiscount): string {
  const productNumericId = numericId(product.id);
  const variantNumericId = numericId(variant.id);
  const link = IS_B2C
    ? `${SITE_URL}/product/${product.handle}?variant=${variantNumericId}&${B2C_FEED_MARKET_QUERY}`
    : `${SITE_URL}/product/${product.handle}`;
  const image = variant.image?.url || product.featuredImage?.url || '';
  const title = buildVariantTitle(product.title, variant.selectedOptions);
  const description = cleanDescriptionText(stripHtml(product.descriptionHtml)) || product.title;
  const availability = variant.availableForSale ? 'in stock' : 'out of stock';
  const brand = product.vendor || DEFAULT_BRAND;

  const price = parseFloat(variant.price);
  const compareAtPrice = variant.compareAtPrice ? parseFloat(variant.compareAtPrice) : null;
  const onSale = compareAtPrice !== null && compareAtPrice > price;

  // compare-at 세일이 없으면 자동 할인(진행 중·예약)을 sale_price + 적용 기간으로 넣는다 — 기간 밖엔 광고가 정가를 쓴다
  const autoSaleFields = autoDiscount
    ? `<g:price>${price.toFixed(2)} ${currency}</g:price>\n    <g:sale_price>${(price * (1 - autoDiscount.rate)).toFixed(2)} ${currency}</g:sale_price>` +
      (autoDiscount.endsAt ? `\n    <g:sale_price_effective_date>${autoDiscount.startsAt}/${autoDiscount.endsAt}</g:sale_price_effective_date>` : '')
    : null;

  const priceFields = onSale
    ? `<g:price>${compareAtPrice!.toFixed(2)} ${currency}</g:price>\n    <g:sale_price>${price.toFixed(2)} ${currency}</g:sale_price>`
    : autoSaleFields ?? `<g:price>${price.toFixed(2)} ${currency}</g:price>`;

  return `  <item>
    <g:id>${xmlEscape(variantNumericId)}</g:id>
    <g:item_group_id>${xmlEscape(productNumericId)}</g:item_group_id>
    <title>${cdata(title)}</title>
    <description>${cdata(description)}</description>
    <g:link>${xmlEscape(link)}</g:link>${IS_B2C ? `
    <g:checkout_link_template>${xmlEscape(B2C_CHECKOUT_LINK_TEMPLATE)}</g:checkout_link_template>` : ''}
    <g:image_link>${xmlEscape(image)}</g:image_link>
    <g:availability>${availability}</g:availability>
    ${priceFields}
    <g:condition>new</g:condition>
    <g:brand>${cdata(brand)}</g:brand>
    <g:product_type>${cdata(product.productType || '')}</g:product_type>
    ${variant.sku ? `<g:mpn>${xmlEscape(variant.sku)}</g:mpn>` : ''}
  </item>`;
}

function buildFeedXml(products: ShopifyProduct[], currency: string, discounts: AutoDiscount[] = []): string {
  const variantDiscounts = buildVariantDiscountMap(discounts, products);
  const items = products
    .flatMap((product) =>
      product.variants.edges
        .map((edge) => edge.node)
        .filter((variant) => !!variant.price)
        .map((variant) => buildFeedItem(product, variant, currency, variantDiscounts.get(numericId(variant.id))))
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
  <title>BITE ME Product Feed</title>
  <link>${SITE_URL}</link>
  <description>BITE ME global product catalog feed for Meta Commerce Manager</description>
${items}
</channel>
</rss>`;
}

// ─── 사이트맵 / robots.txt — 검색엔진에 공개 페이지 주소 목록 제공 ─────────────────
// /sitemap.xml, /robots.txt 가 vercel.json rewrite로 이 함수(type=sitemap|robots)에 연결된다.
// SITE_URL 기준이라 B2B·B2C 사이트가 각자 자기 주소로 출력한다.

// 블로그 글 목록 — src/data/blog/posts.ts 와 동일하게 유지 (api 함수는 src를 import하지 않는 구조)
const BLOG_POSTS: { slug: string; publishedAt: string }[] = [
  { slug: 'how-to-choose-nosework-toy-dog-skill-level', publishedAt: '2026-06-02' },
  { slug: 'tug-toys-vs-fetch-toys-which-does-your-dog-need', publishedAt: '2026-06-09' },
  { slug: 'summer-dog-toy-safety-materials-heat', publishedAt: '2026-06-16' },
  { slug: 'why-korean-pet-toys-taking-over-instagram', publishedAt: '2026-06-23' },
  { slug: 'dog-dental-health-toys-that-actually-clean-teeth', publishedAt: '2026-06-30' },
  { slug: 'rainy-day-indoor-activities-keep-dog-busy', publishedAt: '2026-07-07' },
  { slug: 'how-to-choose-right-dog-harness-size-guide', publishedAt: '2026-07-14' },
  { slug: 'traveling-with-your-dog-packing-essentials', publishedAt: '2026-07-21' },
  { slug: 'understanding-dog-play-styles-toy-matching', publishedAt: '2026-07-28' },
  { slug: 'first-time-dog-owner-toy-starter-kit', publishedAt: '2026-08-04' },
];

const STATIC_PATHS = ['/', '/about', '/blog', '/new-products', '/popup-offline-stores', '/contact', '/refund-policy', '/privacy', '/terms'];

const SITEMAP_QUERY = `
  query SitemapProducts($cursor: String) {
    products(first: 250, after: $cursor, query: "status:active") {
      pageInfo { hasNextPage endCursor }
      edges { node { handle updatedAt } }
    }
  }
`;

async function fetchSitemapProducts(token: string): Promise<{ handle: string; updatedAt: string }[]> {
  const items: { handle: string; updatedAt: string }[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const json = await adminGraphQL(token, SITEMAP_QUERY, { cursor });
    const connection = json.data?.products;
    for (const edge of connection?.edges ?? []) items.push(edge.node);
    if (!connection?.pageInfo?.hasNextPage) break;
    cursor = connection.pageInfo.endCursor;
  }
  return items;
}

function buildSitemapXml(products: { handle: string; updatedAt: string }[]): string {
  const url = (loc: string, lastmod?: string) =>
    `  <url><loc>${xmlEscape(loc)}</loc>${lastmod ? `<lastmod>${lastmod.slice(0, 10)}</lastmod>` : ''}</url>`;
  const lines = [
    ...STATIC_PATHS.map((p) => url(`${SITE_URL}${p === '/' ? '/' : p}`)),
    ...BLOG_POSTS.map((post) => url(`${SITE_URL}/blog/${post.slug}`, post.publishedAt)),
    ...products.map((p) => url(`${SITE_URL}/product/${p.handle}`, p.updatedAt)),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${lines.join('\n')}
</urlset>`;
}

function buildRobotsTxt(): string {
  return ['Googlebot', 'Bingbot', 'Twitterbot', 'facebookexternalhit', '*']
    .map((agent) => `User-agent: ${agent}\nAllow: /`)
    .join('\n\n') + `\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (req.query.type === 'robots') {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.status(200).send(buildRobotsTxt());
  }

  if (req.query.type === 'sitemap') {
    try {
      const token = await getAccessToken();
      const xml = buildSitemapXml(await fetchSitemapProducts(token));
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
      return res.status(200).send(xml);
    } catch (error) {
      console.error('[Sitemap] Error:', error);
      return res.status(500).json({ error: 'Failed to generate sitemap' });
    }
  }

  if (req.query.type === 'auto-discounts') {
    try {
      if (!process.env.SHOPIFY_DISCOUNT_APP_CLIENT_ID) {
        return res.status(503).json({ error: 'Discount app not configured' });
      }
      const discounts = await fetchAutoDiscounts();
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
      return res.status(200).json({ discounts });
    } catch (error) {
      console.error('[Auto Discounts] Error:', error);
      return res.status(500).json({ error: 'Failed to load auto discounts' });
    }
  }

  try {
    const token = await getAccessToken();
    const [currency, products, discounts] = await Promise.all([
      fetchShopCurrency(token),
      fetchAllProducts(token),
      // 할인을 못 읽어도 피드는 정가로 나가야 한다
      fetchAutoDiscounts().catch((error) => {
        console.error('[Product Feed] Auto discounts skipped:', error);
        return [] as AutoDiscount[];
      }),
    ]);
    const xml = buildFeedXml(products, currency, discounts);

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    return res.status(200).send(xml);
  } catch (error) {
    console.error('[Product Feed] Error:', error);
    return res.status(500).json({ error: 'Failed to generate product feed' });
  }
}
