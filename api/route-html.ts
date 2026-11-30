import type { VercelRequest, VercelResponse } from '@vercel/node';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { blogPosts } from '../src/data/blog/posts.js';
import autoDiscounts from '../src/data/autoDiscounts.json';
import { cleanDescriptionText } from '../src/lib/product-description.js';

// Keep the built SPA document and its exact assets/scripts. Only the response head/status changes.
const SITE = (process.env.VITE_SITE_URL || 'https://biteme.one').replace(/\/$/, '');
const SHOP = process.env.VITE_SHOPIFY_STORE_DOMAIN;
const HOME_TITLE = 'BITE ME | Premium K-Pet Lifestyle Brand — Dog Toys & Treats';
const HOME_DESCRIPTION = 'Shop the trendiest K-Pet lifestyle brand. Discover premium dog toys, healthy treats, and stylish supplies designed for modern pet parents. Worldwide shipping from BITE ME.';
const B2C = process.env.SITE_MODE === 'b2c' || process.env.VITE_SITE_MODE === 'b2c';
const staticPages: Record<string, [string, string]> = {
  '/': [HOME_TITLE, HOME_DESCRIPTION],
  '/about': ['About BITE ME | Premium K-Pet Lifestyle Brand', 'Learn about BITE ME, a premium K-Pet lifestyle brand from Seoul, South Korea.'],
  '/blog': ['Blog | BITE ME — K-Pet Lifestyle Tips & Guides', 'Explore BITE ME guides on dog toys, treats, and K-Pet lifestyle.'],
  '/new-products': ['New Products | BITE ME', 'Explore the latest products from BITE ME.'],
  '/contact': ['Contact Us | BITE ME', 'Contact BITE ME about products and orders.'],
  '/privacy': ['Privacy Policy | BITE ME', 'Read the BITE ME privacy policy.'],
  '/terms': ['Terms of Use | BITE ME', 'Read the BITE ME terms of use.'],
  '/refund-policy': ['Refund Policy | BITE ME', 'Read the BITE ME refund and return policy.'],
  '/popup-offline-stores': ['Popup & Offline Stores | BITE ME', 'Find BITE ME popup events and offline stores.'],
};
const privateRoutes = [
  /^\/checkout(?:-return)?$/, /^\/guest-order$/, /^\/auth\/callback$/,
  /^\/mypage(?:\/(?:order-history|store-credit|favorites|affiliate|b2b-apply))?$/,
  /^\/favorites$/, /^\/wishlist$/, /^\/admin$/, /^\/manage(?:\/(?:b2b|affiliate))?$/,
  /^\/affiliate(?:-terms)?$/, /^\/discount\/[^/]+$/, /^\/a\/[^/]+$/,
];

type Metadata = { title: string; description: string; url: string; image?: string; type?: string; schema?: unknown; noindex?: boolean };
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const plainText = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const shorten = (s: string) => s.length > 155 ? `${s.slice(0, 155).replace(/\s+\S*$/, '')}…` : s;
const tag = (key: string, value: string) => `<meta ${key} content="${escapeHtml(value)}" />`;

export function applyMetadata(shell: string, meta: Metadata): string {
  const title = escapeHtml(meta.title);
  const desc = escapeHtml(meta.description);
  const url = escapeHtml(meta.url);
  const image = escapeHtml(meta.image || `${SITE}/og-image.jpg`);
  // Replace the existing home tags rather than add duplicates.
  let html = shell.replace(/<title>[^<]*<\/title>/i, `<title>${title}</title>`);
  html = html.replace(/<meta name="description"[^>]*>/i, tag('name="description"', meta.description));
  html = html.replace(/<link rel="canonical"[^>]*>/i, `<link rel="canonical" href="${url}" />`);
  for (const [name, value] of [
    ['og:title', meta.title], ['og:description', meta.description], ['og:url', meta.url],
    ['og:type', meta.type || 'website'], ['og:image', meta.image || `${SITE}/og-image.jpg`],
  ]) html = html.replace(new RegExp(`<meta property="${name}"[^>]*>`, 'i'), tag(`property="${name}"`, value));
  for (const [name, value] of [
    ['twitter:title', meta.title], ['twitter:description', meta.description], ['twitter:image', meta.image || `${SITE}/og-image.jpg`],
  ]) html = html.replace(new RegExp(`<meta name="${name}"[^>]*>`, 'i'), tag(`name="${name}"`, value));
  if (meta.schema) html = html.replace('</head>', `<script id="server-route-jsonld" type="application/ld+json">${safeJson(meta.schema)}</script>\n</head>`);
  if (meta.noindex) html = html.replace('</head>', '<meta name="robots" content="noindex" />\n</head>');
  return html;
}

interface Product {
  title: string;
  description: string;
  handle: string;
  availableForSale: boolean;
  priceRange: { minVariantPrice: { amount: string; currencyCode: string } };
  images: { edges: { node: { url: string } }[] };
  variants: { edges: { node: { id: string; price: { amount: string; currencyCode: string } } }[] };
}
export async function fetchProduct(handle: string, buyerIp?: string): Promise<Product | null | undefined> {
  const token = process.env.SHOPIFY_STOREFRONT_PRIVATE_TOKEN;
  if (!SHOP || !token) return undefined;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Shopify-Storefront-Private-Token': token };
    if (buyerIp) headers['Shopify-Storefront-Buyer-IP'] = buyerIp;
    const response = await fetch(`https://${SHOP}/api/2025-07/graphql.json`, {
      method: 'POST', headers, signal: AbortSignal.timeout(7000),
      body: JSON.stringify({ query: `query RouteProduct($handle:String!) { productByHandle(handle:$handle) { title description handle availableForSale priceRange { minVariantPrice { amount currencyCode } } images(first:10) { edges { node { url } } } variants(first:1) { edges { node { id price { amount currencyCode } } } } } }`, variables: { handle } }),
    });
    if (!response.ok) return undefined;
    const data = await response.json() as { data?: { productByHandle?: Product | null }; errors?: unknown[] };
    if (data.errors?.length || !data.data) return undefined;
    return data.data.productByHandle ?? null;
  } catch { return undefined; }
}

function productMetadata(product: Product, handle: string): Metadata {
  const url = `${SITE}/product/${encodeURIComponent(handle)}`;
  const description = shorten(cleanDescriptionText(plainText(product.description || product.title)));
  const image = product.images.edges[0]?.node.url;
  const variant = product.variants.edges[0]?.node;
  const basePrice = variant?.price || product.priceRange.minVariantPrice;
  const variantId = variant?.id.split('/').pop() || '';
  const discount = Date.now() <= new Date(autoDiscounts.endsAt).getTime()
    ? (autoDiscounts.variants as Record<string, number>)[variantId] || 0 : 0;
  const displayPrice = discount ? (Number(basePrice.amount) * (1 - discount / 100)).toFixed(2) : basePrice.amount;
  const offer = {
    '@type': 'Offer', url, price: displayPrice,
    priceCurrency: basePrice.currencyCode,
    availability: product.availableForSale ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    itemCondition: 'https://schema.org/NewCondition', seller: { '@type': 'Organization', name: 'BITE ME', url: SITE },
  };
  return {
    title: `${product.title} | BITE ME`, description, url, image, type: 'product',
    schema: { '@context': 'https://schema.org', '@graph': [
      { '@type': 'Product', name: product.title, description: cleanDescriptionText(plainText(product.description || product.title)),
        image: product.images.edges.map(e => e.node.url), brand: { '@type': 'Brand', name: 'BITE ME' },
        sku: product.variants.edges[0]?.node.id.split('/').pop() || handle,
        mpn: handle, itemCondition: 'https://schema.org/NewCondition', offers: offer },
      { '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: product.title, item: url },
      ] },
    ] },
  };
}

export async function resolveRoute(pathname: string, buyerIp?: string): Promise<{status:number; meta:Metadata}> {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const url = `${SITE}${path}`;
  if (path.startsWith('/product/')) {
    const handle = path.slice('/product/'.length);
    if (/^[a-z0-9-]+$/i.test(handle)) {
      const product = await fetchProduct(handle, buyerIp);
      if (product) return { status: 200, meta: productMetadata(product, handle) };
      if (product === undefined) return { status: 503, meta: { title: 'Product temporarily unavailable | BITE ME', description: '', url, noindex: true } };
    }
    return { status: 404, meta: { title: 'Product not found | BITE ME', description: '', url, noindex: true } };
  }
  if (path.startsWith('/blog/')) {
    const post = blogPosts.find(p => `/blog/${p.slug}` === path);
    if (!post) return { status: 404, meta: { title: 'Post not found | BITE ME', description: '', url, noindex: true } };
    const image = new URL(post.coverImage, SITE).href;
    return { status: 200, meta: {
      title: `${post.title} | Biteme Blog`, description: post.description, url, image, type: 'article',
      schema: { '@context': 'https://schema.org', '@type': 'Article', headline: post.title,
        description: post.description, image, datePublished: post.publishedAt,
        author: { '@type': 'Organization', name: post.author },
        publisher: { '@type': 'Organization', name: 'Biteme Global' }, mainEntityOfPage: url },
    } };
  }
  if (staticPages[path]) {
    const [title, description] = staticPages[path];
    return { status: 200, meta: { title, description, url } };
  }
  const allowed = privateRoutes.some(re => re.test(path)) && !(B2C && path === '/mypage/b2b-apply') && !(!B2C && (path.startsWith('/a/') || path === '/mypage/affiliate'));
  if (allowed) return { status: 200, meta: { title: HOME_TITLE, description: HOME_DESCRIPTION, url, noindex: true } };
  return { status: 404, meta: { title: 'Page not found | BITE ME', description: '', url, noindex: true } };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const pathValue = req.query.path;
  const pathname = typeof pathValue === 'string' && pathValue.startsWith('/') ? pathValue : '/';
  const buyerIp = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const { status, meta } = await resolveRoute(pathname, buyerIp);
  try {
    const shell = readFileSync(resolve(process.cwd(), 'dist/index.html'), 'utf8');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    if (status !== 200) res.setHeader('X-Robots-Tag', 'noindex');
    res.status(status).send(applyMetadata(shell, meta));
  } catch (error) {
    console.error('[route-html] built document unavailable', error);
    res.status(500).send('Page temporarily unavailable');
  }
}
