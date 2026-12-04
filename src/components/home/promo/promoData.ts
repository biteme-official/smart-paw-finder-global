import { useEffect, useState } from "react";
import { fetchPromoBanners, PromoPlacement } from "@/lib/shopify";

export interface PromoDef {
  /** Not rendered — used only for the image's alt text */
  title: string;
  href: string | null;
  pcImage: string;
  mobileImage: string;
}

export const isExternalHref = (href: string) => /^https?:\/\//.test(href);

// 배너는 Shopify 어드민 메타객체(promo_banner)에서 관리한다 — 위치가 맞는 것만 순서대로
export function usePromoBanners(placement: PromoPlacement): PromoDef[] {
  const [promos, setPromos] = useState<PromoDef[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchPromoBanners()
      .then((items) => {
        if (cancelled) return;
        setPromos(
          items
            .filter((item) => item.placement === placement)
            .map((item) => ({
              title: item.title,
              href: item.linkUrl,
              pcImage: item.pcImage,
              mobileImage: item.mobileImage,
            })),
        );
      })
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [placement]);

  return promos;
}
