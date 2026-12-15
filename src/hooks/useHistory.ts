import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { sendNotification } from "@tauri-apps/plugin-notification";
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { emptyHistory, mergeHistory, parseHistory, readHistory } from "../history";
import type { ContributionHistory } from "../types";

export function useHistory({
  desktopNotifications,
  appVisibleRef,
  milestoneSoundRef,
}: {
  desktopNotifications: boolean;
  appVisibleRef: MutableRefObject<boolean>;
  milestoneSoundRef: MutableRefObject<boolean>;
}) {
  const [history, setHistory] = useState<ContributionHistory>(() => isTauri() ? emptyHistory() : readHistory());
  const [historyLoaded, setHistoryLoaded] = useState(() => !isTauri());
  const [message, setMessage] = useState<string | null>(null);
  const [milestoneMessage, setMilestoneMessage] = useState<string | null>(null);
  const completionCountRef = useRef<number | null>(null);
  const milestoneCountRef = useRef<number | null>(null);
  const historyEventReceivedRef = useRef(false);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    void invoke<unknown>("get_history")
      .then((stored) => {
        if (!cancelled && stored && !historyEventReceivedRef.current) {
          const parsed = parseHistory(stored);
          completionCountRef.current = parsed.completions.length;
          setHistory(parsed);
        }
      })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setHistoryLoaded(true); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!historyLoaded || isTauri()) return;
    try { localStorage.setItem("boinc-contribution-history-v1", JSON.stringify(history)); }
    catch { queueMicrotask(() => setMessage("Browser storage is full. Export your history to a file to keep a backup.")); }
  }, [history, historyLoaded]);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen<ContributionHistory>("contribution-history-updated", (event) => {
      try {
        const updated = event.payload;
        historyEventReceivedRef.current = true;
        const priorCount = completionCountRef.current;
        if (priorCount !== null && updated.completions.length > priorCount && !appVisibleRef.current && desktopNotifications) {
          for (const completion of updated.completions.slice(priorCount)) {
            sendDesktopNotification("BOINC task completed", `${completion.projectName}: ${completion.taskName}`);
          }
        }
        completionCountRef.current = updated.completions.length;
        setHistory(updated);
      } catch {
        setMessage("Could not read the locally saved contribution history.");
      }
    }).then((stop) => {
      if (cancelled) stop(); else unlisten = stop;
    }).catch(() => undefined);
    return () => { cancelled = true; unlisten?.(); };
  }, [appVisibleRef, desktopNotifications]);

  useEffect(() => {
    if (!historyLoaded) return;
    const currentCount = history.completions.length;
    if (milestoneCountRef.current === null) {
      milestoneCountRef.current = currentCount;
      return;
    }
    const priorCount = milestoneCountRef.current;
    milestoneCountRef.current = currentCount;
    const milestone = [1, 10, 25, 50, 100, 250, 500, 1000].find((count) => priorCount < count && currentCount >= count);
    if (milestone === undefined) return;
    const description = `${milestone.toLocaleString()} locally observed completed task results`;
    setMilestoneMessage(description);
    if (milestoneSoundRef.current) playMilestoneSound();
    if (isTauri() && !appVisibleRef.current && desktopNotifications) {
      sendDesktopNotification("BOINC milestone reached", description);
    }
  }, [appVisibleRef, desktopNotifications, history.completions.length, historyLoaded, milestoneSoundRef]);

  const exportHistory = useCallback(async () => {
    const fileName = `boinc-contribution-history-${new Date().toISOString().slice(0, 10)}.json`;
    if (isTauri()) {
      try {
        const path = await saveDialog({ defaultPath: fileName, filters: [{ name: "JSON", extensions: ["json"] }] });
        if (!path) return;
        await invoke("export_history", { path });
        setMessage("Contribution history saved as a JSON file.");
      } catch {
        setMessage("Could not save contribution history to the selected file.");
      }
      return;
    }
    const content = JSON.stringify(history, null, 2);
    const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [history]);

  const importHistory = useCallback(async (file: File) => {
    try {
      const parsed = parseHistory(JSON.parse(await file.text()));
      const merged = isTauri()
        ? parseHistory(await invoke<unknown>("import_history", { history: parsed }))
        : mergeHistory(history, parsed);
      completionCountRef.current = merged.completions.length;
      milestoneCountRef.current = merged.completions.length;
      historyEventReceivedRef.current = true;
      setHistory(merged);
      setMessage(`Added ${merged.snapshots.length - history.snapshots.length} dated snapshots and ${merged.completions.length - history.completions.length} completion events. Existing entries were preserved.`);
    } catch {
      setMessage("Could not import history. Choose a BOINC contribution-history JSON export.");
    }
  }, [history]);

  return {
    history,
    historyLoaded,
    message,
    milestoneMessage,
    dismissMilestone: () => setMilestoneMessage(null),
    exportHistory,
    importHistory,
  };
}

function sendDesktopNotification(title: string, body: string): void {
  try { sendNotification({ title, body }); } catch { /* Notifications are best effort. */ }
}

function playMilestoneSound(): void {
  try {
    const AudioContextConstructor = window.AudioContext;
    if (!AudioContextConstructor) return;
    const context = new AudioContextConstructor();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 660;
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, context.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.18);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.19);
    oscillator.onended = () => void context.close();
  } catch { /* Audio is optional and browser policy may block it. */ }
}
