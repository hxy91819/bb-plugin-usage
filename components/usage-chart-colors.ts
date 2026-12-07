import { BRAND_COLORS, modelLogoId } from "./provider-logo";

export const USAGE_SERIES_COLORS = [
  "#0EA5E9",
  "#F59E0B",
  "#EC4899",
  "#14B8A6",
  "#8B5CF6",
  "#EF4444",
  "#84CC16",
  "#6366F1",
  "#F97316",
  "#06B6D4",
];

export function usageSeriesColor(id: string) {
  const normalized = id.toLowerCase();
  let hash = 0;
  for (const character of normalized)
    hash = ((hash << 5) - hash + character.charCodeAt(0)) | 0;
  if (normalized.startsWith("model:")) {
    const brand = modelLogoId(normalized.slice(6));
    const base = brand ? BRAND_COLORS[brand] : null;
    if (base) {
      const strength = 100 - (Math.abs(hash) % 4) * 12;
      return strength === 100
        ? base
        : `color-mix(in oklch, ${base} ${strength}%, var(--canvas))`;
    }
  }
  return (
    BRAND_COLORS[normalized] ??
    USAGE_SERIES_COLORS[Math.abs(hash) % USAGE_SERIES_COLORS.length]
  );
}
