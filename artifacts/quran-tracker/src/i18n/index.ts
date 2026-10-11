import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./en.json";
import ar from "./ar.json";

export const SUPPORTED_LANGUAGES = ["en", "ar"] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

const STORAGE_KEY = "qurantracker.language";

function getInitialLanguage(): SupportedLanguage {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "ar") return stored;
  } catch {
    /* ignore */
  }
  // Arabic is the default for new users; once a language is chosen it is
  // stored above and always wins.
  return "ar";
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ar: { translation: ar },
  },
  lng: getInitialLanguage(),
  // Fall back to English so that any missing Arabic plural form (Arabic
  // needs 6 forms: zero/one/two/few/many/other vs English's one/other)
  // renders a readable English string rather than the raw key path.
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function applyDocumentLanguage(lang: SupportedLanguage) {
  const html = document.documentElement;
  html.lang = lang;
  html.dir = lang === "ar" ? "rtl" : "ltr";
}

export function setLanguage(lang: SupportedLanguage) {
  if (i18n.language !== lang) {
    void i18n.changeLanguage(lang);
  }
  applyDocumentLanguage(lang);
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* ignore */
  }
}

/**
 * A language picked on a screen that cannot save to the server (the public
 * landing page, or the tour) is remembered here until the next settings
 * sync pushes it up. Without this, a brand-new guest/account whose server
 * settings still hold the default language would be flipped straight back
 * to it the moment they enter the app.
 */
const PENDING_KEY = "qurantracker.language.pending";

export function markLanguageChoicePending(lang: SupportedLanguage) {
  try {
    localStorage.setItem(PENDING_KEY, lang);
  } catch {
    /* ignore */
  }
}

export function readPendingLanguageChoice(): SupportedLanguage | null {
  try {
    const v = localStorage.getItem(PENDING_KEY);
    return v === "en" || v === "ar" ? v : null;
  } catch {
    return null;
  }
}

export function clearPendingLanguageChoice() {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
}

applyDocumentLanguage(getInitialLanguage());

export default i18n;
