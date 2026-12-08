import { CalendarClock, Mail, Phone } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { CLINIC } from "@/lib/clinic-info";

const PHONE_HREF = `tel:${CLINIC.phoneE164}`;
const EMAIL_HREF = `mailto:${CLINIC.email}`;

const BUTTON_CLASS =
  "inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold-light/70";

// The clinic works by appointment only, so instead of opening hours the hero
// tells visitors to arrange a time before coming, with the phone as the main
// action and e-mail next to it.
export function AppointmentNoticeCard() {
  const { t } = useTranslation();

  return (
    <div
      data-analytics-place="status-card"
      className="w-full max-w-sm rounded-2xl border border-brand-gold/30 bg-black/40 p-4 backdrop-blur-sm lg:bg-black/60 lg:backdrop-blur-md"
    >
      <p className="flex items-center gap-2 text-sm font-semibold text-white">
        <CalendarClock aria-hidden className="size-4 shrink-0 text-brand-gold-light" />
        {t("appointmentOnly.title")}
      </p>
      <p className="mt-1.5 text-sm leading-relaxed text-white/85">{t("appointmentOnly.message")}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={PHONE_HREF}
          className={cn(BUTTON_CLASS, "border-brand-gold-light/60 text-brand-gold-light hover:border-brand-gold-light hover:bg-black/35")}
        >
          <Phone aria-hidden className="size-4" />
          {CLINIC.phoneDisplay}
        </a>
        <a
          href={EMAIL_HREF}
          className={cn(BUTTON_CLASS, "border-white/25 text-white/85 hover:border-brand-gold-light/60 hover:text-brand-gold-light")}
        >
          <Mail aria-hidden className="size-4" />
          {CLINIC.email}
        </a>
      </div>
    </div>
  );
}
