// 결제(장바구니) 주문 속성으로 넘기는 GA4 분류 표시
//
// 스토어 하나를 B2B 사이트(biteme.one)와 B2C 사이트(biteme-us.com)가 같이 쓰므로,
// Shopify 맞춤 픽셀(docs/shopify-custom-pixel-ga4.js)이 아래 표시를 보고 어느 GA4로 보낼지 정한다.
//   _test=1        고객 태그에 test → 어느 GA4로도 보내지 않음
//   _site=b2b      biteme.one에서 로그인한 고객에게 B2B 태그 → B2B GA4(G-H7171JQ75N)
//   _site=b2c      biteme-us.com 주문 → D2C GA4 (표시 없는 주문도 D2C GA4)
//   _ga_client / _ga_session
//                  biteme.one 주문 전부(로그인 여부 무관): biteme.one의 _ga, _ga_H7171JQ75N 쿠키 값.
//                  픽셀은 _site=b2b 주문에서만 이 값을 쓴다.
//                  결제 화면(shop.biteme-us.com)은 도메인이 달라 biteme.one 쿠키를 못 읽으므로
//                  주문 속성으로 넘겨 B2B 사이트 방문 세션과 구매를 이어 붙인다.
//                  biteme-us.com 주문: biteme-us.com의 _ga, _ga_LKM994B6GS 쿠키 값.
//                  픽셀은 결제 화면 쿠키를 먼저 쓰고, 못 읽었을 때(Shop Pay 등)만 이 값을 쓴다.
//   _landing / _landing_ref
//                  두 사이트 모두: 세션 첫 페이지 경로 + gclid·gbraid·wbraid·utm 값, 외부 리퍼러 도메인
//                  (src/lib/browser-utils.ts saveLanding). 픽셀이 사이트 세션을 못 이어 붙여
//                  새 세션을 시작할 때 이 값으로 유입 경로(google / cpc 등)를 GA4에 알린다.
//   _touch_first / _touch_last
//                  두 사이트 모두: 30일 안 최초 유입 · 최근 유효 유입(광고 · 캠페인 값, 들어온 경로, 외부 리퍼러, 시각)
//                  (src/lib/browser-utils.ts saveTouches). GA4 로는 보내지 않고, Shopify 주문에서 GA4 유입과 대조하는 용도.
// 밑줄(_)로 시작하는 속성은 결제 화면에 보이지 않는다.

import { useAuthStore } from '@/stores/authStore';
import { hasCustomerSession } from '@/lib/customer-auth';
import { IS_B2C_SITE } from '@/lib/site';
import { getLanding, getTouches, type Touch } from '@/lib/browser-utils';

type CartAttribute = { key: string; value: string };

const B2B_GA4_SESSION_COOKIE = '_ga_H7171JQ75N';
const D2C_GA4_SESSION_COOKIE = '_ga_LKM994B6GS';
const MAX_ATTRIBUTE_LENGTH = 500;
const TAG_TIMEOUT_MS = 3000;

function readCookie(name: string): string {
  const prefix = `${name}=`;
  const found = document.cookie.split('; ').find((c) => c.startsWith(prefix));
  if (!found) return '';
  // 깨진 쿠키 값이면 decodeURIComponent가 오류를 내 결제가 막히므로 빈 값으로 넘긴다
  try {
    return decodeURIComponent(found.slice(prefix.length));
  } catch {
    return '';
  }
}

// 결제 직전의 고객 태그 (실패하면 null → 로그인 때 받아 둔 B2B 여부로 대신 판단)
async function fetchCustomerTags(email: string): Promise<string[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TAG_TIMEOUT_MS);
  try {
    const res = await fetch('/api/customer-tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data: { tags?: unknown } = await res.json();
    return Array.isArray(data.tags) ? data.tags.filter((t): t is string => typeof t === 'string') : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getCheckoutTrackingAttributes(): Promise<CartAttribute[]> {
  const { user, isLoggedIn, isB2B: knownB2B } = useAuthStore.getState();
  const email = user?.shopifyEmail || user?.email;
  const loggedIn = isLoggedIn && !!email && hasCustomerSession();

  const tags = loggedIn && email ? await fetchCustomerTags(email) : null;
  const hasTag = (tag: string) => !!tags?.some((t) => t.toUpperCase() === tag);

  // test 계정은 B2B 태그도 같이 갖고 있다 → 픽셀은 _test를 _site보다 먼저 본다
  const attrs: CartAttribute[] = hasTag('TEST') ? [{ key: '_test', value: '1' }] : [];

  if (IS_B2C_SITE) {
    return [
      { key: '_site', value: 'b2c' },
      ...attrs,
      ...gaSessionAttributes(D2C_GA4_SESSION_COOKIE),
      ...landingAttributes(),
      ...touchAttributes(),
    ];
  }

  // 태그를 못 받아 왔으면(응답 실패·빈 응답) 로그인 때 확인해 둔 B2B 여부를 쓴다
  const isB2B = loggedIn && (hasTag('B2B') || (!tags?.length && knownB2B));
  if (isB2B) attrs.unshift({ key: '_site', value: 'b2b' });

  // biteme.one 방문 세션 값은 로그인·B2B 여부와 상관없이 항상 넘긴다.
  // (픽셀은 _site=b2b 주문에서만 이 값을 쓴다. 표시가 빠진 주문도 나중에 어느 세션이었는지 대조할 수 있게 남김)
  return [...attrs, ...gaSessionAttributes(B2B_GA4_SESSION_COOKIE), ...landingAttributes(), ...touchAttributes()];
}

// 이 사이트 GA4의 방문자(_ga)·세션(_ga_XXXX) 쿠키 값
function gaSessionAttributes(sessionCookie: string): CartAttribute[] {
  const attrs: CartAttribute[] = [];
  const gaClient = readCookie('_ga');
  const gaSession = readCookie(sessionCookie);
  if (gaClient) attrs.push({ key: '_ga_client', value: gaClient });
  if (gaSession) attrs.push({ key: '_ga_session', value: gaSession });
  return attrs;
}

// 세션 첫 유입 정보 (너무 긴 값은 픽셀이 쓰지 못하게 넘기지 않는다)
function landingAttributes(): CartAttribute[] {
  const landing = getLanding();
  if (!landing) return [];
  const attrs: CartAttribute[] = [];
  if (landing.path.length <= MAX_ATTRIBUTE_LENGTH) attrs.push({ key: '_landing', value: landing.path });
  if (landing.ref && landing.ref.length <= MAX_ATTRIBUTE_LENGTH) attrs.push({ key: '_landing_ref', value: landing.ref });
  return attrs;
}

// 최초 · 최근 유효 유입 — "utm_source=...&gclid=...&path=/product/x&ref=https://host/&at=ISO" (너무 길면 넘기지 않는다)
function touchValue(t: Touch): string {
  const q = new URLSearchParams(t.params);
  q.set('path', t.path);
  if (t.ref) q.set('ref', t.ref);
  q.set('at', t.at);
  return q.toString();
}

function touchAttributes(): CartAttribute[] {
  const { first, last } = getTouches();
  const attrs: CartAttribute[] = [];
  for (const [key, t] of [['_touch_first', first], ['_touch_last', last]] as const) {
    if (!t) continue;
    const value = touchValue(t);
    if (value.length <= MAX_ATTRIBUTE_LENGTH) attrs.push({ key, value });
  }
  return attrs;
}
