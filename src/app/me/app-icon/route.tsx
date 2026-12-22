import type { NextRequest } from "next/server";
import { dinezoqIconResponse } from "@/features/customer-account/app-icon";

export function GET(request: NextRequest) {
  return dinezoqIconResponse(request.nextUrl.searchParams.get("size"));
}
