import "server-only";
import { alertRules } from "../../alerts.config.ts";
import { getDailyBudgets, getDataSource } from "../runs/index.ts";
import { cachedCheck } from "./cache.ts";
import { checkAlerts } from "./check.ts";

/** The configured rules against the configured data source. */
export function checkNow(now?: Date) {
  return checkAlerts(getDataSource, alertRules, getDailyBudgets(), now);
}

/** For pages: at most a minute old. */
export const currentAlerts = cachedCheck(checkNow, 60_000);
