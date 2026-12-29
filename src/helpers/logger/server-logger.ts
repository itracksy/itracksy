import { app } from "electron";
import { v4 as uuidv4 } from "uuid";
import * as fs from "fs";
import * as path from "path";
import { LogLevel } from "./types";

/**
 * Valid log argument types
 */
export type LogArg = unknown;

// Log levels configuration
const LOG_CONFIG = {
  development: {
    console: [LogLevel.DEBUG, LogLevel.INFO, LogLevel.WARN, LogLevel.ERROR, LogLevel.FATAL],
    file: [LogLevel.INFO, LogLevel.WARN, LogLevel.ERROR, LogLevel.FATAL],
  },
  production: {
    console: [LogLevel.INFO, LogLevel.WARN, LogLevel.ERROR, LogLevel.FATAL],
    file: [LogLevel.DEBUG, LogLevel.INFO, LogLevel.WARN, LogLevel.ERROR, LogLevel.FATAL],
  },
};

export class ServerLogger {
  private logPath: string;
  private userId: string | null = null;
  private sessionId: string;
  private environment: "development" | "production";

  constructor() {
    this.environment = process.env.NODE_ENV === "production" ? "production" : "development";
    this.sessionId = uuidv4();
    const userDataPath = app?.getPath("userData") ?? "";
    this.logPath = path.join(userDataPath, "logs.txt");
    console.log("Log path:", this.logPath);
  }

  setUserInformation({ userId, sessionId }: { userId: string; sessionId: string }) {
    this.userId = userId;
    this.sessionId = sessionId;
  }

  private async logToFile(level: LogLevel, message: string, ...args: LogArg[]) {
    const timestamp = Date.now();
    const logEntry = {
      timestamp,
      level,
      message,
      sessionId: this.sessionId,
      userId: this.userId,
      args,
    };

    try {
      await fs.promises.appendFile(this.logPath, JSON.stringify(logEntry) + "\n", "utf8");
    } catch (error) {
      console.error("Failed to write to log file:", error);
    }
  }

  private shouldLog(level: LogLevel, target: "console" | "file"): boolean {
    const config = LOG_CONFIG[this.environment];
    return config[target].includes(level);
  }

  debug(message: string, ...args: LogArg[]) {
    if (this.shouldLog(LogLevel.DEBUG, "file")) {
      this.logToFile(LogLevel.DEBUG, message, ...args);
    }
    if (this.shouldLog(LogLevel.DEBUG, "console")) {
      console.debug(message, ...args);
    }
  }

  info(message: string, ...args: LogArg[]) {
    if (this.shouldLog(LogLevel.INFO, "file")) {
      this.logToFile(LogLevel.INFO, message, ...args);
    }
    if (this.shouldLog(LogLevel.INFO, "console")) {
      console.info(message, ...args);
    }
  }

  warn(message: string, ...args: LogArg[]) {
    if (this.shouldLog(LogLevel.WARN, "file")) {
      this.logToFile(LogLevel.WARN, message, ...args);
    }
    if (this.shouldLog(LogLevel.WARN, "console")) {
      console.warn(message, ...args);
    }
  }

  error(message: string, ...args: LogArg[]) {
    if (this.shouldLog(LogLevel.ERROR, "file")) {
      this.logToFile(LogLevel.ERROR, message, ...args);
    }
    if (this.shouldLog(LogLevel.ERROR, "console")) {
      console.error(message, ...args);
    }
  }

  fatal(message: string, ...args: LogArg[]) {
    if (this.shouldLog(LogLevel.FATAL, "file")) {
      this.logToFile(LogLevel.FATAL, message, ...args);
    }
    if (this.shouldLog(LogLevel.FATAL, "console")) {
      console.error("FATAL:", message, ...args);
    }
  }

  async clearLogFile(): Promise<void> {
    try {
      await fs.promises.writeFile(this.logPath, "", { encoding: "utf-8" });
      this.debug("[ServerLogger] Log file cleared successfully");
    } catch (error) {
      this.error("[ServerLogger] Failed to clear log file", error);
    }
  }

  async getFileContent(): Promise<string> {
    try {
      const content = await fs.promises.readFile(this.logPath, "utf8");
      return content;
    } catch (error) {
      console.error("Failed to read log file:", error);
      return "";
    }
  }

  getFilePath(): string {
    return this.logPath;
  }
}
