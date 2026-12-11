import type { NextRequest } from "next/server";
import { appIconResponse } from "@/features/customer-account/app-icon";

export function GET(request: NextRequest) {
  return appIconResponse("D", "#c2410c", request.nextUrl.searchParams.get("size"));
}
