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

export const fontScales = fontScaleOptions.map(({ value }) => value) as readonly string[];
export const motionModes = ["system", "reduced", "full"] as const;
