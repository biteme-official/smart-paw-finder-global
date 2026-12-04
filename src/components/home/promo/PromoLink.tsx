import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { isExternalHref } from "./promoData";

// 링크가 없으면 이미지만, 외부 주소면 새 탭, 사이트 안 경로면 라우터 이동
export function PromoLink({ href, className, children }: { href: string | null; className: string; children: ReactNode }) {
  if (!href) return <div className={className}>{children}</div>;
  if (isExternalHref(href)) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link to={href} className={className}>
      {children}
    </Link>
  );
}
