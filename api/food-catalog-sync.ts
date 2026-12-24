import type { VercelRequest, VercelResponse } from '@vercel/node';

// ─── 푸드 신상품 북미·유럽 자동 제외 ─────────────────────────────────────────
// Shopify 카탈로그는 컬렉션 규칙으로 제외할 수 없고 신상품이 자동으로 들어간다.
// 그래서 1시간마다 Food 컬렉션을 확인해, 카탈로그 "Food 제외 (북미·유럽)"에 들어 있는 상품을 뺀다.
// 빼기만 하고 다시 넣지는 않는다.
// ?dry=1 이면 바꾸지 않고 뺄 상품 목록만 돌려준다.

const FOOD_COLLECTION_ID = 'gid://shopify/Collection/314698989622';
const PUBLICATION_ID = 'gid://shopify/Publication/244374241334';
const MAX_ITEMS_PER_UPDATE = 50; // publicationUpdate 한 번에 최대 50개

// 카탈로그 수정(write_publications) 권한이 있는 할인봇 앱 자격으로 실행한다 — 사이트 앱은 읽기 권한만 있다.
async function getAccessToken(): Promise<string> {
  const shop = process.env.VITE_SHOPIFY_STORE_DOMAIN;
  const clientId = process.env.SHOPIFY_DISCOUNT_APP_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_DISCOUNT_APP_CLIENT_SECRET;
  if (!shop || !clientId || !clientSecret) throw new Error('Missing discount app credentials');
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
  });
  if (!response.ok) throw new Error(`Token request failed (${response.status})`);
  return (await response.json()).access_token;
}

async function adminGraphQL<T>(token: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const response = await fetch(`https://${process.env.VITE_SHOPIFY_STORE_DOMAIN}/admin/api/2025-07/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok) throw new Error(`Admin API error (${response.status})`);
  const json = await response.json();
  if (json.errors?.length) throw new Error(`Admin API GraphQL errors: ${JSON.stringify(json.errors)}`);
  return json.data as T;
}

interface FoodProduct {
  id: string;
  title: string;
  publishedOnPublication: boolean;
}

interface FoodPage {
  collection: {
    products: { nodes: FoodProduct[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
  } | null;
}

async function fetchFoodToExclude(token: string): Promise<FoodProduct[]> {
  const found: FoodProduct[] = [];
  let cursor: string | null = null;
  do {
    const data: FoodPage = await adminGraphQL<FoodPage>(
      token,
      `query FoodProducts($id: ID!, $publicationId: ID!, $cursor: String) {
        collection(id: $id) {
          products(first: 100, after: $cursor) {
            nodes { id title publishedOnPublication(publicationId: $publicationId) }
            pageInfo { hasNextPage endCursor }
          }
        }
      }`,
      { id: FOOD_COLLECTION_ID, publicationId: PUBLICATION_ID, cursor },
    );
    if (!data.collection) throw new Error('Food collection not found');
    const { nodes, pageInfo } = data.collection.products;
    found.push(...nodes.filter((p) => p.publishedOnPublication));
    cursor = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  } while (cursor);
  return found;
}

async function excludeProducts(token: string, ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += MAX_ITEMS_PER_UPDATE) {
    const data = await adminGraphQL<{ publicationUpdate: { userErrors: { message: string }[] } }>(
      token,
      `mutation ExcludeFood($id: ID!, $input: PublicationUpdateInput!) {
        publicationUpdate(id: $id, input: $input) { userErrors { field message } }
      }`,
      { id: PUBLICATION_ID, input: { publishablesToRemove: ids.slice(i, i + MAX_ITEMS_PER_UPDATE) } },
    );
    const errors = data.publicationUpdate.userErrors;
    if (errors.length) throw new Error(`publicationUpdate: ${errors.map((e) => e.message).join(', ')}`);
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // 인증은 다른 정기 작업(api/affiliate-program.ts handleSync)과 같은 방식
  const isCron = !!req.headers['x-vercel-cron'] || String(req.headers['user-agent'] || '').startsWith('vercel-cron/');
  const cronSecret = process.env.CRON_SECRET;
  const authorized = cronSecret ? req.headers.authorization === `Bearer ${cronSecret}` : isCron;
  if (!authorized) return res.status(401).json({ error: 'Unauthorized' });
  // 두 프로젝트가 vercel.json cron을 공유한다 — biteme.one에서만 실행
  if (process.env.SITE_MODE === 'b2c') return res.status(200).json({ skipped: 'runs on biteme.one' });

  try {
    const token = await getAccessToken();
    const products = await fetchFoodToExclude(token);
    const dryRun = req.query.dry === '1';
    if (!dryRun) await excludeProducts(token, products.map((p) => p.id));
    const titles = products.map((p) => p.title);
    if (titles.length) console.log(`[FoodCatalogSync] ${dryRun ? '제외 예정' : '제외'}:`, titles.join(', '));
    return res.status(200).json({ ok: true, dryRun, excluded: titles });
  } catch (error) {
    console.error('[FoodCatalogSync] Error:', error);
    return res.status(500).json({ error: 'Food catalog sync failed' });
  }
}
