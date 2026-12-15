import { describe, expect, it } from "vitest";
import { formatDuration, formatFlops, formatPercent, runModeLabel, suspendReasonLabel } from "./format";

describe("BOINC labels and formatting", () => {
  it("explains BOINC suspend mode and its reason", () => {
    expect(runModeLabel(2)).toBe("Run based on preferences");
    expect(runModeLabel(3)).toBe("Suspended in BOINC Manager");
    expect(suspendReasonLabel(4)).toBe("paused by user");
    expect(suspendReasonLabel(0)).toBe("reason 0");
  });

  it("formats time and reported peak capability", () => {
    expect(formatDuration(90)).toBe("2m");
    expect(formatDuration(30)).toBe("1m");
    expect(formatDuration(3599)).toBe("1h 0m");
    expect(formatFlops(2.4e12)).toBe("2.4 TFLOPS");
    expect(formatFlops(null)).toBe("—");
    expect(formatPercent(48.6)).toBe("49%");
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(null)).toBe("—");
  });
});
