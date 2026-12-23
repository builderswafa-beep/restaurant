import type { NextRequest } from "next/server";
import { dinezoqIconResponse } from "@/features/customer-account/app-icon";

/** Dark version of the icon, so staff can tell it from the customer app. */
export function GET(request: NextRequest) {
  return dinezoqIconResponse(request.nextUrl.searchParams.get("size"), { background: "#222320", ink: "#fbf8f2" });
}
