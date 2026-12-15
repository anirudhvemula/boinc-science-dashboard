export const fontScaleOptions = [
  { value: "auto", label: "Auto" },
  { value: "compact", label: "90%" },
  { value: "standard", label: "100%" },
  { value: "large", label: "110%" },
  { value: "larger", label: "120%" },
  { value: "xlarge", label: "130%" },
  { value: "xxlarge", label: "140%" },
  { value: "maximum", label: "150%" },
] as const;

export const fontScales = fontScaleOptions.map(({ value }) => value);
export const motionModes = ["system", "reduced", "full"] as const;
export const numberFormatOptions = [
  { value: "system", label: "System default" },
  { value: "international", label: "International · 1,000,000" },
  { value: "compact", label: "Compact · 39.9M" },
] as const;
export const numberFormats = numberFormatOptions.map(({ value }) => value);

export type FontScale = typeof fontScales[number];
export type MotionMode = typeof motionModes[number];
export type NumberFormat = typeof numberFormats[number];
