import { useTranslation } from "react-i18next";
import { usePageContext } from "vike-react/usePageContext";
import { CtaButton } from "../../../components/ui/cta-button";
import { PageContainer } from "../../../components/ui/page-container";
import { RevealGroup } from "../../../components/ui/reveal-section";
import { ServiceImage } from "../../../components/ui/service-image";
import { localizeHref } from "../../../lib/locale";
import { useBookingCta } from "../../../components/ui/booking-dialog";

export { Page };

// The clinic's enclosed courtyard/parking photo - also used on Klinikánk.
const COURTYARD_IMAGE =
  "https://res.cloudinary.com/dmwulp3dl/image/upload/v1792169413/Alphadent_portfolio_0107_tblmms.webp";

type Highlight = { title: string; text: string };

function Page() {
  const { t } = useTranslation();
  const bookingCta = useBookingCta("service-page");
  const { locale } = usePageContext();

  const paragraphs = t("services.ausztriaiUgyfeleknek.paragraphs", {
    returnObjects: true,
  }) as string[];
  const highlights = t("services.ausztriaiUgyfeleknek.highlights", {
    returnObjects: true,
  }) as Highlight[];

  return (
    <PageContainer className="py-10 md:py-14 space-y-10 md:space-y-12">
      <RevealGroup skip={2}>
        <a
          href={localizeHref(locale, "/szolgaltatasaink")}
          className="text-sm text-brand-gold-muted hover:text-brand-gold"
        >
          ← {t("servicesHub.title")}
        </a>

        <div className="grid items-center gap-8 md:grid-cols-2 md:gap-12">
          <div className="space-y-4">
            <p className="text-xs uppercase tracking-[0.22em] text-brand-gold-muted">
              {t("nav.services")}
            </p>
            <h1 className="text-2xl font-semibold text-brand-gold-light md:text-4xl">
              {t("services.ausztriaiUgyfeleknek.title")}
            </h1>
            <p className="text-lg italic leading-snug text-brand-gold-light/90">
              {t("services.ausztriaiUgyfeleknek.tagline")}
            </p>
            {paragraphs.map((paragraph) => (
              <p key={paragraph} className="text-sm leading-relaxed text-white md:text-base">
                {paragraph}
              </p>
            ))}
          </div>

          <ServiceImage
            src={COURTYARD_IMAGE}
            alt={t("services.ausztriaiUgyfeleknek.imageAlt")}
            caption={t("services.ausztriaiUgyfeleknek.imageCaption")}
          />
        </div>

        <section className="grid gap-4 sm:grid-cols-2">
          {highlights.map((item) => (
            <article
              key={item.title}
              className="rounded-xl border border-brand-gold/25 bg-brand-surface/60 p-5"
            >
              <h2 className="mb-2 text-sm uppercase tracking-[0.15em] text-brand-gold-light">
                {item.title}
              </h2>
              <p className="text-sm leading-relaxed text-white">{item.text}</p>
            </article>
          ))}
        </section>

        <p className="max-w-3xl text-sm italic leading-relaxed text-white">
          {t("services.ausztriaiUgyfeleknek.closing")}
        </p>

        <CtaButton
          href={bookingCta.href}
          onClick={bookingCta.onClick}
          badge={t("nav.contact")}
          title={t("home.intro.ctaButton")}
        />
      </RevealGroup>
    </PageContainer>
  );
}
