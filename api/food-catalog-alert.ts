import type { VercelRequest, VercelResponse } from '@vercel/node';
import { kv } from '@vercel/kv';

// ─── 푸드 신상품 등록 알림 (북미·유럽 제외 요청) ─────────────────────────────
// 푸드는 북미·유럽에서 팔지 않는다(카탈로그 "Food 제외 (북미·유럽)"). 그런데 Shopify는 신상품을 이 카탈로그에
// 자동으로 넣으므로, 푸드가 등록되면(임시저장 포함) 판매 전에 뺄 수 있도록 슬랙으로 알린다.
// - 임시저장: 한 번만 알림 / 판매 중인데 안 빠져 있으면: 영업일마다 한 번씩 다시 알림
// - 카탈로그에서 빼거나 상품에 not-food 태그를 달면 멈춘다
// ?dry=1 이면 보내지 않고 알릴 상품만 돌려준다.

const PUBLICATION_ID = 'gid://shopify/Publication/244374241334';
const FOOD_COLLECTION_ID = 'gid://shopify/Collection/314698989622';
const ADMIN_URL = 'https://admin.shopify.com/store/lovable-project-lbgum';
const NOT_FOOD_TAG = 'not-food';
const MENTION = '<@U03PUACL9GS>';
const NOTIFIED_KEY = 'food-catalog-alert:notified';
const MAX_PAGES = 60;
// 이 날짜 전에 만든 임시저장 상품(판매 종료·유통기한 지난 옛 상품)은 알리지 않는다. 다시 판매하면 알린다.
const DRAFT_ALERT_SINCE = '2026-12-24';

// 상품 타입 코드 — 30: 강아지 푸드, 33: 고양이 푸드
const FOOD_TYPE = /(^|\|)(30|33)(\||$)/;
// Shopify 분류 — 강아지 사료·간식, 고양이 사료·간식, 비타민/영양제
const FOOD_CATEGORY = /\/(ap-2-3-3|ap-2-3-9|ap-2-2-1|ap-2-2-6|ap-2-42)(-|$)/;
const FOOD_TITLE = /\b(treats?|chews?|jerky|meal|kibble|probiotics?|omega|supplements?|dentisticks?|cookies?|chips|cheese)\b/i;
const NON_FOOD_TITLE = /\b(toys?|nosework|nose-work|bag|bottle|pot|feeder|bowl|pouch|mat)\b/i;

// 평일 공휴일 (해마다 추가)
const HOLIDAYS = new Set([
  '2026-12-25',
  '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-01', '2027-05-05', '2027-05-13', '2027-07-19', '2027-08-16',
  '2027-09-14', '2027-09-15', '2027-09-16', '2027-10-04', '2027-10-11', '2027-12-27',
]);

export interface CatalogProduct {
  id: string;
  title: string;
  status: string;
  productType: string;
  tags: string[];
  category: { id: string } | null;
  inCollection: boolean;
  createdAt: string;
  // 임시저장 상품은 publishedOnPublication이 항상 false라, 카탈로그 포함 여부를 이 목록으로 본다
  resourcePublicationsV2: { nodes: { publication: { id: string } }[] };
}

/** 북미·유럽 카탈로그에 들어 있는지 (임시저장 포함) */
export const inCatalog = (p: CatalogProduct) =>
  p.resourcePublicationsV2.nodes.some((n) => n.publication.id === PUBLICATION_ID);

/** food: 확실한 푸드 / maybe: 이름만 푸드 같음 / null: 푸드 아님 */
export function classifyFood(p: CatalogProduct): 'food' | 'maybe' | null {
  if (p.tags.some((t) => t.toLowerCase() === NOT_FOOD_TAG)) return null;
  if (p.inCollection || FOOD_TYPE.test(p.productType) || FOOD_CATEGORY.test(p.category?.id ?? '')) return 'food';
  return FOOD_TITLE.test(p.title) && !NON_FOOD_TITLE.test(p.title) ? 'maybe' : null;
}

const isSelling = (p: CatalogProduct) => p.status === 'ACTIVE' || p.status === 'UNLISTED';

/** 이전에 알린 기록(임시저장이면 'draft', 판매 중이면 알린 날짜)을 보고 지금 알려야 하는지 */
export function shouldNotify(p: CatalogProduct, last: string | undefined, today: string): boolean {
  return isSelling(p) ? last !== today : !last && p.createdAt >= DRAFT_ALERT_SINCE;
}

/** 한국 시간 평일(공휴일 제외) 10~19시면 오늘 날짜, 아니면 null */
export function businessDate(now: Date): string | null {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const date = kst.toISOString().slice(0, 10);
  const day = kst.getUTCDay();
  const hour = kst.getUTCHours();
  return day === 0 || day === 6 || HOLIDAYS.has(date) || hour < 10 || hour >= 19 ? null : date;
}

async function getAccessToken(): Promise<string> {
  const shop = process.env.VITE_SHOPIFY_STORE_DOMAIN;
  const clientId = process.env.VITE_SHOPIFY_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;
  if (!shop || !clientId || !clientSecret) throw new Error('Missing Shopify credentials');
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
  });
  if (!response.ok) throw new Error(`Token request failed (${response.status})`);
  return (await response.json()).access_token;
}

const PRODUCTS_QUERY = `
  query FoodCatalogProducts($cursor: String, $collectionId: ID!) {
    products(first: 50, after: $cursor, sortKey: CREATED_AT, reverse: true) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id title status createdAt productType tags
        category { id }
        inCollection(id: $collectionId)
        resourcePublicationsV2(first: 10, onlyPublished: false, catalogType: MARKET) { nodes { publication { id } } }
      }
    }
  }
`;

/** 북미·유럽에 아직 열려 있는 상품 전체 */
async function fetchOpenProducts(): Promise<CatalogProduct[]> {
  const token = await getAccessToken();
  const open: CatalogProduct[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const response = await fetch(`https://${process.env.VITE_SHOPIFY_STORE_DOMAIN}/admin/api/2025-07/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
      body: JSON.stringify({
        query: PRODUCTS_QUERY,
        variables: { cursor, collectionId: FOOD_COLLECTION_ID },
      }),
    });
    if (!response.ok) throw new Error(`Admin API error (${response.status})`);
    const json = await response.json();
    if (json.errors?.length) throw new Error(`Admin API GraphQL errors: ${JSON.stringify(json.errors)}`);
    const { nodes, pageInfo } = json.data.products as {
      nodes: CatalogProduct[];
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
    };
    open.push(...nodes.filter((p) => inCatalog(p) && p.status !== 'ARCHIVED'));
    if (!pageInfo.hasNextPage) break;
    cursor = pageInfo.endCursor;
  }
  return open;
}

const slackEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function buildMessage(p: CatalogProduct, kind: 'food' | 'maybe') {
  const selling = isSelling(p);
  const heading = kind === 'maybe'
    ? '푸드인지 확인해주세요'
    : selling ? '푸드가 북미·유럽에서 판매되고 있어요' : '푸드 신상품이 등록됐어요';
  const lines = [
    `${selling ? '🚨' : '🔔'} *${heading}*`,
    MENTION,
    '',
    `*상품:* ${slackEscape(p.title)}`,
    `*상태:* ${selling ? '판매 중 (북미·유럽 포함)' : '임시저장 (판매 전)'}`,
    `*할 일:* \`Food 제외 (북미·유럽)\` 카탈로그에서 이 상품 빼기`,
  ];
  if (kind === 'food' && !p.inCollection) lines.push('*추가 확인:* Food 컬렉션에도 넣어주세요');
  if (kind === 'maybe') lines.push(`*푸드가 아니면:* 상품에 \`${NOT_FOOD_TAG}\` 태그를 달면 알림이 멈춰요`);
  const button = (text: string, url: string) => ({ type: 'button', text: { type: 'plain_text', text }, url });
  return {
    text: `${heading}: ${slackEscape(p.title)}`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } },
      {
        type: 'actions',
        elements: [
          button('상품 열기', `${ADMIN_URL}/products/${p.id.split('/').pop()}`),
        ],
      },
    ],
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // 인증은 다른 정기 작업(api/affiliate-program.ts handleSync)과 같은 방식
  const isCron = !!req.headers['x-vercel-cron'] || String(req.headers['user-agent'] || '').startsWith('vercel-cron/');
  const cronSecret = process.env.CRON_SECRET;
  const authorized = cronSecret ? req.headers.authorization === `Bearer ${cronSecret}` : isCron;
  if (!authorized) return res.status(401).json({ error: 'Unauthorized' });
  // 두 프로젝트가 vercel.json cron을 공유한다 — biteme.one에서만 실행
  if (process.env.SITE_MODE === 'b2c') return res.status(200).json({ skipped: 'runs on biteme.one' });

  const dryRun = req.query.dry === '1';
  const today = businessDate(new Date());
  if (!today && !dryRun) return res.status(200).json({ skipped: 'outside business hours' });

  try {
    const webhook = process.env.SLACK_FOOD_ALERT_WEBHOOK_URL;
    if (!webhook && !dryRun) throw new Error('Missing env var: SLACK_FOOD_ALERT_WEBHOOK_URL');

    const [products, notified] = await Promise.all([
      fetchOpenProducts(),
      kv.hgetall<Record<string, string>>(NOTIFIED_KEY),
    ]);
    const targets = products.flatMap((product) => {
      const kind = classifyFood(product);
      return kind && (dryRun || shouldNotify(product, notified?.[product.id], today!)) ? [{ product, kind }] : [];
    });
    if (dryRun) {
      return res.status(200).json({ dryRun, targets: targets.map((t) => ({ title: t.product.title, kind: t.kind })) });
    }

    for (const { product, kind } of targets) {
      const response = await fetch(webhook!, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildMessage(product, kind)),
      });
      if (!response.ok) throw new Error(`Slack webhook failed (${response.status})`);
      await kv.hset(NOTIFIED_KEY, { [product.id]: isSelling(product) ? today! : 'draft' });
    }
    return res.status(200).json({ ok: true, sent: targets.length });
  } catch (error) {
    console.error('[FoodCatalogAlert] Error:', error);
    return res.status(500).json({ error: 'Food catalog alert failed' });
  }
}
