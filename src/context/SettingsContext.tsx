import type { FontScale, MotionMode, NumberFormat } from "../lib/settings";
import { createContext, useContext, type ReactNode } from "react";

export type SettingsValue = {
  port: string;
  error: string | null;
  fontScale: FontScale;
  motionMode: MotionMode;
  milestoneSound: boolean;
  desktopNotifications: boolean;
  closeToTray: boolean;
  closeBehaviorError: string | null;
  notificationError: string | null;
  autostart: boolean;
  autostartError: string | null;
  numberFormat: NumberFormat;
  ambientSound: boolean;
  remoteTelemetry: boolean;
  remotePending: boolean;
  remoteEndpoint: string;
  remoteToken: string;
  remoteDestination: string;
  remoteGistId: string;
  remoteGistPublic: boolean;
  remoteIntervalMinutes: string;
  remoteError: string | null;
  remotePreview: string | null;
  remoteStatus: string | null;
  onPort: (value: string) => void;
  onCommitPort: () => void;
  onRefresh: () => void;
  onFontScale: (value: FontScale) => void;
  onMotionMode: (value: MotionMode) => void;
  onMilestoneSound: (value: boolean) => void;
  onDesktopNotifications: (value: boolean) => void;
  onCloseToTray: (value: boolean) => void;
  onAutostart: (value: boolean) => void;
  onNumberFormat: (value: NumberFormat) => void;
  onAmbientSound: (value: boolean) => void;
  onRemoteTelemetry: (value: boolean) => void;
  onRemoteEndpoint: (value: string) => void;
  onRemoteToken: (value: string) => void;
  onRemoteDestination: (value: string) => void;
  onRemoteGistId: (value: string) => void;
  onRemoteGistPublic: (value: boolean) => void;
  onRemoteIntervalMinutes: (value: string) => void;
  onRemotePreview: () => void;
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
