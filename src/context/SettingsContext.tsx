import { createContext, useContext, type ReactNode } from "react";

export type SettingsValue = {
  port: string;
  error: string | null;
  fontScale: string;
  motionMode: string;
  milestoneSound: boolean;
  desktopNotifications: boolean;
  closeToTray: boolean;
  closeBehaviorError: string | null;
  notificationError: string | null;
  autostart: boolean;
  autostartError: string | null;
  onPort: (value: string) => void;
  onCommitPort: () => void;
  onRefresh: () => void;
  onFontScale: (value: string) => void;
  onMotionMode: (value: string) => void;
  onMilestoneSound: (value: boolean) => void;
  onDesktopNotifications: (value: boolean) => void;
  onCloseToTray: (value: boolean) => void;
  onAutostart: (value: boolean) => void;
};

const SettingsContext = createContext<SettingsValue | null>(null);

export function SettingsProvider({ value, children }: { value: SettingsValue; children: ReactNode }) {
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettingsContext(): SettingsValue {
  const settings = useContext(SettingsContext);
  if (!settings) throw new Error("SettingsPage must be rendered inside SettingsProvider.");
  return settings;
}
