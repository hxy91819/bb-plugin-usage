import type { UsageMessages } from "../i18n.js";
import zhCN from "./zh-CN.json";
import zhTW from "./zh-TW.json";

export const USAGE_LOCALE_CATALOGS = {
  "zh-CN": zhCN,
  "zh-TW": zhTW,
} satisfies Readonly<Record<string, Partial<UsageMessages>>>;
