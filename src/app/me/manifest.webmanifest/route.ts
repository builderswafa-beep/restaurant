import { manifestResponse } from "@/features/customer-account/app-icon";

export function GET() {
  return manifestResponse({ name: "My Dinezoq", shortName: "Dinezoq", startUrl: "/me", scope: "/", iconBase: "/me/app-icon", theme: "#c2410c" });
}
