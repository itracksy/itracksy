import { contextBridge, ipcRenderer } from "electron";
import { ANALYTICS_CAPTURE_CHANNEL } from "./analytics-channels";

export type AnalyticsCapturePayload = {
  eventName: string;
  properties?: Record<string, unknown>;
};

export function exposeAnalyticsContext() {
  contextBridge.exposeInMainWorld("electronAnalytics", {
    onCapture: (callback: (payload: AnalyticsCapturePayload) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: AnalyticsCapturePayload) => {
        callback(payload);
      };
      ipcRenderer.on(ANALYTICS_CAPTURE_CHANNEL, handler);
      return () => {
        ipcRenderer.removeListener(ANALYTICS_CAPTURE_CHANNEL, handler);
      };
    },
  });
}
