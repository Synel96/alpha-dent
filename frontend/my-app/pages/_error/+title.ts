import { errorResources } from "../../lib/i18n/error";
import { DEFAULT_LOCALE, type Locale } from "../../lib/locale";

// Without this the error page fell back to the home page's title, so a
// broken link showed "Alphadent ..." home text in the browser tab.
export default function title(pageContext: { locale?: Locale; is404?: boolean; abortStatusCode?: number }) {
  const { error } = errorResources[pageContext.locale ?? DEFAULT_LOCALE];
  const entry = pageContext.is404
    ? error[404]
    : pageContext.abortStatusCode && pageContext.abortStatusCode >= 500
      ? error[500]
      : error.generic;
  return `${entry.title} | Alphadent`;
}
