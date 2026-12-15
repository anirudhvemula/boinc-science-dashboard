import { useEffect, useState } from "react";

export function usePersistentState<T extends string | boolean>(key: string, fallback: T, choices?: readonly T[]) {
  const [value, setValue] = useState<T>(() => {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    if (typeof fallback === "boolean") return (raw === "true") as T;
    return choices && !choices.includes(raw as T) ? fallback : raw as T;
  });
  useEffect(() => { localStorage.setItem(key, String(value)); }, [key, value]);
  return [value, setValue] as const;
}

export function useControlRoom() {
  const [mode, setMode] = usePersistentState<string>("control-room", "on");
  return [mode !== "off", (enabled: boolean) => setMode(enabled ? "on" : "off")] as const;
}
