// Vercel Routing Middleware — B2C 사이트(biteme-us.com) 미국 외 접속을 biteme.one으로 보낸다.
// 기존 Vercel 방화벽 규칙은 고정 주소로만 보내 상품 경로가 빠졌기 때문에, 경로·쿼리를 유지해 이동한다.
// B2B 사이트(biteme.one)에서는 아무것도 하지 않는다.

const B2B_SITE_ORIGIN = 'https://biteme.one';
const OFFICE_IP = '58.72.6.180';
const BYPASS_PATHS = new Set(['/product-feed.xml']);

export default function middleware(request: Request): Response | undefined {
  if (process.env.SITE_MODE !== 'b2c') return;
  if (process.env.VERCEL_ENV !== 'production') return;

  const url = new URL(request.url);
  if (BYPASS_PATHS.has(url.pathname)) return;

  const country = request.headers.get('x-vercel-ip-country');
  if (country === 'US') return;

  const ip = request.headers.get('x-real-ip');
  if (ip === OFFICE_IP) return;

  return Response.redirect(`${B2B_SITE_ORIGIN}${url.pathname}${url.search}`, 307);
}
