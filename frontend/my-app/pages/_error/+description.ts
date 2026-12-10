import { errorResources } from "../../lib/i18n/error";
import { DEFAULT_LOCALE, type Locale } from "../../lib/locale";

export default function description(pageContext: { locale?: Locale; is404?: boolean }) {
  const { error } = errorResources[pageContext.locale ?? DEFAULT_LOCALE];
  return (pageContext.is404 ? error[404] : error.generic).description;
}
