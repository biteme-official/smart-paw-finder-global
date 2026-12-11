// Klaviyo 사이트 추적 — 상품 조회(Viewed Product)·장바구니 담기(Added to Cart)·고객 식별(identify).
// 장바구니 담기 이탈·최근 본 상품 자동 메일용. 주문·고객·결제 시작(Checkout Started)은
// Klaviyo↔Shopify 연동으로 이미 들어오므로 여기서 보내지 않는다.
//
// - 공개키(VITE_KLAVIYO_PUBLIC_KEY)만 사용한다. 값이 없으면 아무것도 하지 않는다.
// - B2C(biteme-us.com)는 미국 외 방문자가 biteme.one으로 리다이렉트되므로 국가 확인 없이 바로 로드한다.
// - B2B(biteme.one)는 EU(EEA)·영국·스위스 방문자에게 로드하지 않는다(동의 배너가 없어서).
//   국가 판단은 vercel.json rewrite(/klaviyo-region → public/klaviyo-region/*.json, x-vercel-ip-country 조건)로 한다.
// - 두 사이트(B2B biteme.one / B2C biteme-us.com)가 같은 Klaviyo 계정을 쓰므로 모든 이벤트에 site 값을 넣는다.

import { IS_B2C_SITE, SITE_URL } from '@/lib/site';
import { isTestEmail } from '@/config/test-emails';

type KlaviyoCommand = [string, ...unknown[]];

declare global {
  interface Window {
    _klOnsite?: KlaviyoCommand[];
  }
}

const PUBLIC_KEY: string = import.meta.env.VITE_KLAVIYO_PUBLIC_KEY || '';
const SITE = IS_B2C_SITE ? 'b2c' : 'b2b';
const REGION_CACHE_KEY = 'bm_klaviyo_region_v1';

// pending: 국가 확인 중(명령은 큐에 쌓임) / enabled: 로드됨 / disabled: 키 없음·동의 필요 지역·확인 실패
let state: 'pending' | 'enabled' | 'disabled' = PUBLIC_KEY ? 'pending' : 'disabled';

function push(command: KlaviyoCommand) {
  if (state === 'disabled' || typeof window === 'undefined') return;
  window._klOnsite = window._klOnsite || [];
  window._klOnsite.push(command);
}

// 동의가 필요한 지역(EU·EEA·영국·스위스, 국가 불명 포함)인지 확인. 확인에 실패하면 로드하지 않는다(안전한 쪽).
async function isConsentRequiredRegion(): Promise<boolean> {
  // B2C는 미국 방문자만 남으므로 확인하지 않는다
  if (IS_B2C_SITE) return false;
  // 로컬 개발 서버에는 Vercel 국가 헤더·rewrite가 없다
  if (import.meta.env.DEV) return false;
  try {
    const cached = sessionStorage.getItem(REGION_CACHE_KEY);
    if (cached !== null) return cached !== 'allowed';
    const res = await fetch('/klaviyo-region');
    // rewrite가 안 걸리면 index.html이 와서 JSON 파싱이 실패 → catch에서 로드 안 함
    const data: { klaviyo?: boolean } = await res.json();
    const allowed = res.ok && data.klaviyo === true;
    sessionStorage.setItem(REGION_CACHE_KEY, allowed ? 'allowed' : 'blocked');
    return !allowed;
  } catch {
    return true;
  }
}

// 앱 시작 시 한 번 호출 (src/main.tsx)
export async function initKlaviyo(): Promise<void> {
  if (state !== 'pending') return;
  if (await isConsentRequiredRegion()) {
    state = 'disabled';
    window._klOnsite = [];
    return;
  }
  state = 'enabled';
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://static.klaviyo.com/onsite/js/klaviyo.js?company_id=${encodeURIComponent(PUBLIC_KEY)}`;
  document.head.appendChild(script);
}

function numericId(gid: string): string {
  return gid.split('/').pop() || gid;
}

function productUrl(handle: string): string {
  return `${SITE_URL}/product/${handle}`;
}

export interface KlaviyoProduct {
  id: string; // Shopify 상품 GID
  title: string;
  handle: string;
  vendor?: string;
  productType?: string;
  imageUrl?: string;
}

// 상품 상세 진입 시 — Viewed Product 이벤트 + 최근 본 상품(trackViewedItem)
export function klaviyoViewedProduct(product: KlaviyoProduct, price?: { amount: string; currencyCode: string }) {
  const productId = numericId(product.id);
  const url = productUrl(product.handle);
  const categories = product.productType ? [product.productType] : [];
  const priceValue = price ? parseFloat(price.amount) : undefined;

  push(['track', 'Viewed Product', {
    ProductName: product.title,
    ProductID: productId,
    Categories: categories,
    ImageURL: product.imageUrl,
    URL: url,
    Brand: product.vendor,
    Price: priceValue,
    Currency: price?.currencyCode,
    site: SITE,
  }]);

  push(['trackViewedItem', {
    Title: product.title,
    ItemId: productId,
    Categories: categories,
    ImageUrl: product.imageUrl,
    Url: url,
    Metadata: {
      Brand: product.vendor,
      Price: priceValue,
      Currency: price?.currencyCode,
      site: SITE,
    },
  }]);
}

export interface KlaviyoCartLine {
  product: KlaviyoProduct;
  quantity: number;
  price: { amount: string; currencyCode: string };
}

// 장바구니 담기 시 — 담은 상품 + 장바구니 전체 목록·합계
export function klaviyoAddedToCart(added: KlaviyoCartLine, cart: KlaviyoCartLine[]) {
  const items = cart.map((line) => {
    const itemPrice = parseFloat(line.price.amount);
    return {
      ProductID: numericId(line.product.id),
      ProductName: line.product.title,
      Quantity: line.quantity,
      ItemPrice: itemPrice,
      RowTotal: itemPrice * line.quantity,
      ProductURL: productUrl(line.product.handle),
      ImageURL: line.product.imageUrl,
      ProductCategories: line.product.productType ? [line.product.productType] : [],
      Brand: line.product.vendor,
    };
  });
  const total = items.reduce((sum, item) => sum + item.RowTotal, 0);

  push(['track', 'Added to Cart', {
    $value: total,
    Currency: added.price.currencyCode,
    AddedItemProductName: added.product.title,
    AddedItemProductID: numericId(added.product.id),
    AddedItemCategories: added.product.productType ? [added.product.productType] : [],
    AddedItemImageURL: added.product.imageUrl,
    AddedItemURL: productUrl(added.product.handle),
    AddedItemPrice: parseFloat(added.price.amount),
    AddedItemQuantity: added.quantity,
    AddedItemBrand: added.product.vendor,
    ItemNames: items.map((item) => item.ProductName),
    Items: items,
    site: SITE,
  }]);
}

// 이메일을 아는 순간(쿠폰 팝업 제출·로그인 완료) Klaviyo에 고객을 알려준다
export function klaviyoIdentify(email: string) {
  const value = email.trim();
  if (!value) return;
  push(['identify', { email: value }]);
}

// 쿠폰 구독 요청(비로그인) — 쿠폰 전용 Klaviyo 리스트(싱글 옵트인)에 등록한다. 확인 메일 없이 바로 리스트에 가입되고,
// 리스트 가입 → 쿠폰 메일 흐름이 signup_offer 값으로 어떤 쿠폰을 보낼지 골라 구독 즉시 쿠폰 메일을 보낸다.
// - 로그인 고객은 이 함수 대신 Shopify 수신 동의를 켜고 klaviyoSetSignupOffer로 속성만 남긴다.
//   (12/4 변경: Shopify→Klaviyo 동기화 리스트 = 쿠폰 리스트. 리스트에 직접 신청하면 확인 메일이 2번 간다)
// - 이미 리스트에 있는 고객은 새로 가입되지 않으므로 쿠폰 메일 흐름도 다시 시작되지 않는다.
const COUPON_LIST_ID: string = import.meta.env.VITE_KLAVIYO_COUPON_LIST_ID || '';
const KLAVIYO_REVISION = '2025-01-15';

export type SignupOffer = 'welcome10' | 'next10' | 'xmas5';
export type SignupSource = 'popup' | 'signup' | 'mypage' | 'checkout';

// listId: Shopify 메타객체(email_popup.klaviyo_list_id) 값. 비어 있으면 환경변수 값을 쓴다
export async function klaviyoSubscribe(email: string, offer: SignupOffer, source: SignupSource, listId = ''): Promise<void> {
  const value = email.trim().toLowerCase();
  const list = listId.trim() || COUPON_LIST_ID;
  if (!PUBLIC_KEY || !list) throw new Error('Klaviyo coupon list is not configured');
  const res = await fetch(`https://a.klaviyo.com/client/subscriptions?company_id=${encodeURIComponent(PUBLIC_KEY)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/vnd.api+json', revision: KLAVIYO_REVISION },
    body: JSON.stringify({
      data: {
        type: 'subscription',
        attributes: {
          custom_source: `biteme-us ${source}`,
          profile: {
            data: {
              type: 'profile',
              attributes: {
                email: value,
                properties: { signup_offer: offer, signup_source: source, signup_site: SITE },
              },
            },
          },
        },
        relationships: { list: { data: { type: 'list', id: list } } },
      },
    }),
  });
  // 성공은 202(본문 없음)
  if (!res.ok) throw new Error(`Klaviyo subscribe failed (${res.status})`);
  klaviyoIdentify(value);
}

export interface PopupSubmittedInfo {
  popupId: string;
  offer: string; // 팝업 제목 문구 ({pct} 채운 값)
  offerCode: SignupOffer;
}

// 팝업 제출 기록 — 팝업으로 제출한 인원을 따로 셀 수 있도록 Klaviyo에 "Popup Submitted" 이벤트를 남긴다.
// 구독 성공 직후 한 번 호출한다. 기다리지 않고, 실패해도 팝업·구독에 영향이 없도록 콘솔 경고만 남긴다.
// 이벤트만 보내고 구독 정보(subscriptions)는 넣지 않으므로 수신 동의가 생기지 않는다.
export function klaviyoPopupSubmitted(email: string, info: PopupSubmittedInfo): void {
  const value = email.trim().toLowerCase();
  if (!PUBLIC_KEY || !value) return;
  fetch(`https://a.klaviyo.com/client/events?company_id=${encodeURIComponent(PUBLIC_KEY)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/vnd.api+json', revision: KLAVIYO_REVISION },
    keepalive: true,
    body: JSON.stringify({
      data: {
        type: 'event',
        attributes: {
          properties: {
            popup_id: info.popupId,
            page_url: typeof window !== 'undefined' ? window.location.href : '',
            offer: info.offer,
            offer_code: info.offerCode,
            is_test: isTestEmail(value),
            site: SITE,
          },
          metric: { data: { type: 'metric', attributes: { name: 'Popup Submitted' } } },
          profile: { data: { type: 'profile', attributes: { email: value } } },
        },
      },
    }),
  })
    .then((res) => {
      if (!res.ok) console.warn(`[Klaviyo] Popup Submitted failed (${res.status})`);
    })
    .catch((error: unknown) => {
      console.warn('[Klaviyo] Popup Submitted failed', error);
    });
}

// 로그인 고객 — 리스트 신청 없이 프로필 속성(signup_offer·signup_source)만 남긴다.
// Shopify 수신 동의 → Klaviyo 동기화로 쿠폰 리스트에 들어가면 쿠폰 메일 흐름이 이 값으로 쿠폰을 고른다.
export async function klaviyoSetSignupOffer(email: string, offer: SignupOffer, source: SignupSource): Promise<void> {
  const value = email.trim().toLowerCase();
  if (!PUBLIC_KEY || !value) return;
  const res = await fetch(`https://a.klaviyo.com/client/profiles?company_id=${encodeURIComponent(PUBLIC_KEY)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/vnd.api+json', revision: KLAVIYO_REVISION },
    body: JSON.stringify({
      data: {
        type: 'profile',
        attributes: {
          email: value,
          properties: { signup_offer: offer, signup_source: source, signup_site: SITE },
        },
      },
    }),
  });
  if (!res.ok) throw new Error(`Klaviyo profile update failed (${res.status})`);
  klaviyoIdentify(value);
}
