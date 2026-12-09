// 내부 테스트 판별 목록 — Klaviyo "Popup Submitted" 이벤트의 is_test 값을 정한다 (src/lib/klaviyo.ts).
// 테스트 이메일은 여기 한 곳에서만 관리한다.
// 주의: 브라우저 코드에 포함되므로 사이트 소스에서 볼 수 있다. 공개돼도 괜찮은 주소만 적는다.

// 이 도메인의 이메일은 모두 내부 테스트로 본다 (@ 뒤 부분, 소문자)
export const INTERNAL_EMAIL_DOMAINS: string[] = [
  'biteme.co.kr',
];

// 내부 도메인이 아닌 개인 테스트 이메일 (소문자로 적기)
export const TEST_EMAILS: string[] = [
  // 'someone+test@gmail.com',
];

export function isTestEmail(email: string): boolean {
  const value = email.trim().toLowerCase();
  const domain = value.split('@').pop() || '';
  return INTERNAL_EMAIL_DOMAINS.includes(domain) || TEST_EMAILS.includes(value);
}
