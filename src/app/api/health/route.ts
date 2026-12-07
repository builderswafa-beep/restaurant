import { NextResponse } from "next/server";
import { isConfiguredAtRuntime } from "@/components/config-gate";

export async function GET() {
  const configured = await isConfiguredAtRuntime();
  return NextResponse.json(
    {
      ok: true,
      configured,
      timestamp: new Date().toISOString(),
    },
    { status: 200 },
  );
}
