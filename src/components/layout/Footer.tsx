import { useState } from "react";
import { Link } from "react-router-dom";
import { IS_B2C_SITE } from "@/lib/site";
import { SUPPORT_CHAT_URL, openSupportChat } from "@/lib/support-chat";

const SUPPORT_LINKS = [
  { label: "Shipping & Returns", to: "/refund-policy" },
  ...(IS_B2C_SITE ? [] : [{ label: "B2B Inquiry", to: "/mypage/b2b-apply" }]),
];

const COMPANY_LINKS = [
  { label: "About Us", to: "/about" },
  { label: "Terms of Use", to: "/terms" },
  { label: "Privacy Policy", to: "/privacy" },
];

function NavColumn({ title, links }: { title: string; links: { label: string; to: string }[] }) {
  return (
    <div className="space-y-2.5">
      <p className="text-xs font-semibold text-white uppercase tracking-wide">{title}</p>
      <ul className="space-y-1.5">
        {links.map(({ label, to }, i) => (
          <li key={`${to}-${i}`}>
            <Link to={to} className="text-xs text-zinc-500 hover:text-white transition-colors">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AccordionSection({ title, links }: { title: string; links: { label: string; to: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-zinc-800">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center justify-between py-3.5"
      >
        <span className="text-xs font-semibold text-white uppercase tracking-wide">{title}</span>
        <span className="text-white text-base leading-none">{open ? "−" : "+"}</span>
      </button>
      {open && (
        <ul className="pb-3.5 space-y-1.5">
          {links.map(({ label, to }, i) => (
            <li key={`${to}-${i}`}>
              <Link to={to} className="text-xs text-zinc-500 hover:text-white transition-colors">
                {label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AboutContactColumn() {
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-white uppercase tracking-wide">About us</p>
        <p className="text-xs text-zinc-500 leading-relaxed">
          {/* 미국몰은 Merchant Center 사업자 정보와 같은 공식 영문 법인명 사용 (주식회사 바잇미) */}
          {IS_B2C_SITE ? "© BITE ME INC." : "© BITE ME Co., Ltd."}
          <br />
          CEO: Jaeeun Kwak
          <br />
          Business Registration No.: 210-87-00613
          <br />
          Mail-order Business Report No.: 2019-SeoulGangnam-05372
          <br />
          8F, 10 Teheran-ro 20-gil, Gangnam-gu,
          <br />
          {IS_B2C_SITE ? "Seoul, Republic of Korea" : "Seoul, Korea"}
        </p>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-white uppercase tracking-wide">Contact us</p>
        <p className="text-xs text-zinc-500 leading-relaxed">
          Tel: +82 70-4888-6191
          <br />
          Business Inquiry: mates@biteme.co.kr
          <br />
          {/* 고객 문의 채팅 — B2C 사이트 전용 */}
          {IS_B2C_SITE && (
            <>
              Consumer Inquiry:{" "}
              <a href={SUPPORT_CHAT_URL} onClick={openSupportChat} target="_blank" rel="noopener noreferrer" className="underline hover:text-white transition-colors">
                Chat with us
              </a>
              <br />
            </>
          )}
          We're here M–F 10am – 7pm KST
        </p>
      </div>
    </div>
  );
}

export function Footer() {
  return (
    <footer className="bg-zinc-900 text-white mt-auto">
      <div className="w-full max-w-6xl mx-auto px-6 pt-10 pb-8">
        {/* Desktop/tablet: all sections always expanded, side by side */}
        <div className="hidden md:grid grid-cols-3 gap-8">
          <NavColumn title="Support" links={SUPPORT_LINKS} />
          <NavColumn title="Company" links={COMPANY_LINKS} />
          <AboutContactColumn />
        </div>

        {/* Mobile: About us/Contact us stay expanded, link lists collapse into an accordion */}
        <div className="md:hidden space-y-6">
          <AboutContactColumn />
          <div>
            <AccordionSection title="Support" links={SUPPORT_LINKS} />
            <AccordionSection title="Company" links={COMPANY_LINKS} />
          </div>
        </div>
      </div>

      <div className="border-t border-zinc-800">
        <div className="w-full max-w-6xl mx-auto px-6 py-4 text-center">
          <p className="text-xs text-zinc-500">© 2026 BITE ME. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}
