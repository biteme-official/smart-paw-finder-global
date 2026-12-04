import holidayPc from "@/assets/promo/holiday-2612-pc.jpg";
import holidayMobile from "@/assets/promo/holiday-2612-mobile.jpg";

// 2026 홀리데이 세일(12/4~12/20) 배너 — 행사 끝(12/20 23:59:59 KST)이 지나면 저절로 숨는다
const ENDS_AT = Date.parse("2026-12-20T14:59:59Z");

export function HolidayBanner() {
  if (Date.now() > ENDS_AT) return null;

  return (
    <section className="px-4 md:px-0 md:mt-16">
      <picture>
        <source media="(min-width: 768px)" srcSet={holidayPc} />
        <img
          src={holidayMobile}
          alt="Holiday Sale Dec 4–20 — Up to 20% off + extra 5% coupon, free shipping on orders $75+"
          className="w-full aspect-[2/1] md:aspect-[5/1] object-cover"
        />
      </picture>
    </section>
  );
}
