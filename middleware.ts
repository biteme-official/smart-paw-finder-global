// Vercel Routing Middleware — B2C 사이트(biteme-us.com) 미국 외 접속을 biteme.one으로 보낸다.
// 기존 Vercel 방화벽 규칙은 고정 주소로만 보내 상품 경로가 빠졌기 때문에, 경로·쿼리를 유지해 이동한다.
// B2B 사이트(biteme.one)에서는 아무것도 하지 않는다.
//
// 예외 — Google 쇼핑·광고로 들어온 방문은 접속 국가와 상관없이 미국몰을 그대로 보여준다.
// (Merchant Center 정책: 피드에 등록한 상품 주소는 누가 열어도 같은 상품 페이지가 나와야 함)
// - 주소에 광고·쇼핑 표시(gclid 등)나 피드 전용 표시(mkt=us)가 있으면 이동시키지 않고,
//   이후 페이지 이동·API 호출도 미국몰에 머물도록 쿠키를 남긴다.
// - 사람·검색봇을 구분하지 않는 같은 규칙이라, 봇에게만 다른 화면을 보여주는 클로킹이 아니다.

const B2B_SITE_ORIGIN = 'https://biteme.one';
const OFFICE_IP = '58.72.6.180';
const BYPASS_PATHS = new Set(['/product-feed.xml', '/product-feed-gmc.xml', '/robots.txt', '/sitemap.xml']);

// 피드 상품 링크에 붙이는 표시 (api/product-feed.ts 의 FEED_MARKET_PARAM 과 같은 값)
const FEED_MARKET_PARAM = 'mkt';
const FEED_MARKET_VALUE = 'us';
// Google 광고·쇼핑 클릭 시 Google이 주소에 붙이는 값 (gclid: 광고 자동 태그, gbraid/wbraid: iOS 광고, srsltid: 무료 쇼핑 목록)
const GOOGLE_CLICK_PARAMS = ['gclid', 'gbraid', 'wbraid', 'srsltid'];

const STAY_COOKIE = 'us_mall_stay';
const STAY_MAX_AGE = 60 * 60 * 24 * 7; // 7일 — 광고로 들어온 고객이 며칠 뒤 다시 와도 미국몰 유지 (머무는 동안 매 요청마다 갱신)

function isGoogleShoppingVisit(url: URL): boolean {
  if (url.searchParams.get(FEED_MARKET_PARAM) === FEED_MARKET_VALUE) return true;
  return GOOGLE_CLICK_PARAMS.some((key) => url.searchParams.has(key));
}

function hasStayCookie(request: Request): boolean {
  const cookie = request.headers.get('cookie') || '';
  return cookie.split(';').some((c) => c.trim() === `${STAY_COOKIE}=1`);
}

// 요청은 그대로 진행하면서 응답에 쿠키만 붙인다.
// @vercel/functions 의 next()와 같은 방식(x-middleware-next 헤더) — 의존성 추가 없이 직접 작성.
function continueWithStayCookie(): Response {
  const headers = new Headers();
  headers.set('x-middleware-next', '1');
  headers.append('set-cookie', `${STAY_COOKIE}=1; Max-Age=${STAY_MAX_AGE}; Path=/; Secure; SameSite=Lax`);
  return new Response(null, { headers });
}

export default function middleware(request: Request): Response | undefined {
  if (process.env.SITE_MODE !== 'b2c') return;
  if (process.env.VERCEL_ENV !== 'production') return;

  const url = new URL(request.url);
  // 화면 파일(/assets/)·데이터 요청(/api/)은 넘기지 않는다 — 페이지 이동만 판정한다.
  // Google 쇼핑 유입 고객의 이후 요청이 쿠키 없이도 미국몰에서 끊기지 않게 하기 위함.
  if (BYPASS_PATHS.has(url.pathname) || url.pathname.startsWith('/api/') || url.pathname.startsWith('/assets/')) return;

  const country = request.headers.get('x-vercel-ip-country');
  if (country === 'US') return;

  const ip = request.headers.get('x-real-ip');
  if (ip === OFFICE_IP) return;

  // Google 쇼핑·광고 유입: 이동 없이 미국몰 유지 + 머무는 동안 쿠키 갱신
  if (isGoogleShoppingVisit(url) || hasStayCookie(request)) return continueWithStayCookie();

  return Response.redirect(`${B2B_SITE_ORIGIN}${url.pathname}${url.search}`, 307);
}
