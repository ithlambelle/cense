// Created with Claude Code (2026-12-23). The browser's side of correcting
// what counts as spending. Every call goes through the app's own API.
import type { paths } from "../../../../api/openapi";
import { apiRequest, type ApiData } from "./client";
import { runOutcome } from "./safe-to-spend";

export type SpendingData = ApiData<"/safe-to-spend/spending/{month}", "get">;
type CorrectionBody = NonNullable<paths["/safe-to-spend/spending/{month}/{key}"]["put"]["requestBody"]>["content"]["application/json"];

export function loadSpending(month: string) {
  return runOutcome(apiRequest("get", "/safe-to-spend/spending/{month}", { pathParams: { month } }));
}

export function saveCorrection(month: string, key: string, body: CorrectionBody) {
  return runOutcome(apiRequest("put", "/safe-to-spend/spending/{month}/{key}", { pathParams: { month, key }, body }));
}

export function undoCorrection(month: string, key: string) {
  return runOutcome(apiRequest("delete", "/safe-to-spend/spending/{month}/{key}", { pathParams: { month, key } }));
}
