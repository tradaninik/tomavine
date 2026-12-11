"use client";

// ─────────────────────────────────────────────────────────────
// Mission T2G — the shared "Chat on WhatsApp" CTA (spec
// docs/t2-procurement-spec.md section 6.10, decision 17).
//
// Buyer-initiated chat with ONE nursery: opens
// https://wa.me/<Nursery.phone> with a localized prefilled
// first message (t2_wa_prefill_*). One component, four
// contexts — the nursery page, the product page, the public
// quotation page and the order tracking page; the T2C
// quotation cards and T2E booking cards reuse it later.
// No login, no API call, no schema: the number always arrives
// via the `phone` prop (never hardcoded — Nursery.phone is
// NOT NULL), and the prefill follows the buyer's UI language
// through the t() convention.
//
// ShareRow stays a separate affordance: share (no number,
// generic text) vs chat (the nursery's number, context
// prefill). Styling: ShareRow's outline button, class for
// class. SSR-safe by construction — the href is a pure
// function of the props; no effect, no window access, so
// server HTML and hydration always match.
// ─────────────────────────────────────────────────────────────

import { useLang } from "@/lib/i18n";
import { whatsappLink } from "@/lib/settings-shared";

const OUTLINE =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-[#1C3A2A]/20 bg-white px-4 py-2 text-sm font-semibold text-[#1C3A2A] transition hover:bg-[#F7F3E8]";

export type WaContext = "nursery" | "product" | "quote" | "order";

export type WaChatProps = {
  phone: string;
  context: WaContext;
  name?: string;
  quoteRef?: string;
  orderCode?: string;
};

export function WaChat({ phone, context, name, quoteRef, orderCode }: WaChatProps) {
  const { t } = useLang();

  if (phone.trim().length === 0) {
    return null;
  }

  const label =
    context === "nursery"
      ? t("t2_wa_chat_nursery")
      : context === "product"
        ? t("t2_wa_chat_product")
        : context === "quote"
          ? t("t2_wa_chat_quote")
          : t("t2_wa_chat_order");

  const prefill =
    context === "nursery"
      ? t("t2_wa_prefill_nursery", { name: name ?? "" })
      : context === "product"
        ? t("t2_wa_prefill_product", { name: name ?? "" })
        : context === "quote"
          ? t("t2_wa_prefill_quote", { ref: quoteRef ?? "" })
          : t("t2_wa_prefill_order", { code: orderCode ?? "" });

  return (
    <a href={whatsappLink(phone, prefill)} target="_blank" rel="noopener noreferrer" className={OUTLINE}>
      {label}
    </a>
  );
}
