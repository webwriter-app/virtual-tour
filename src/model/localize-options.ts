import type { LocalizeOptions } from "@webwriter/lit/localize";
// @ts-ignore The Lit localization CLI emits the locale index as JavaScript.
import { sourceLocale, targetLocales } from "../../localization/generated/locale-codes.js";

/** The language setup shared by the widgets: `localize = localizer(this, localizeOptions)`. */
export const localizeOptions: LocalizeOptions = {
    sourceLocale,
    targetLocales,
    prefer: { de: "de-DE" },
    load: (locale) => import(`../../localization/generated/${locale}.ts`),
};
