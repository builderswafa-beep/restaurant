import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RestaurantOperationsForm, RestaurantProfileForm } from "@/features/settings/components/settings-forms";
import { LogoUploader } from "@/features/settings/components/logo-uploader";
import { TaxRulesManager } from "@/features/settings/components/tax-rules-manager";
import { DeliverySettings } from "@/features/delivery/components/delivery-settings";
import { loadDeliverySettings } from "@/features/delivery/data";
import { restaurantLogoUrl } from "@/lib/storage";
import { requirePermission } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { SUPPORTED_CURRENCIES } from "@/lib/validation/restaurant";

export const metadata: Metadata = { title: "Restaurant settings" };

type Currency = (typeof SUPPORTED_CURRENCIES)[number];

function listTimezones(current: string): string[] {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return all.includes(current) ? all : [current, ...all];
}

export default async function SettingsPage({ params }: PageProps<"/dashboard/[slug]/settings">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "settings.manage");
  const { restaurant } = ctx;
  const supabase = await getSupabaseServerClient();
  const [{ data: settings }, { data: taxRules }, { data: taxedItems }, delivery] = await Promise.all([
    supabase.from("restaurant_settings").select("*").eq("restaurant_id", restaurant.id).maybeSingle(),
    supabase.from("tax_rules").select("*").eq("restaurant_id", restaurant.id).order("name"),
    supabase.from("menu_items").select("tax_rule_id").eq("restaurant_id", restaurant.id).not("tax_rule_id", "is", null),
    loadDeliverySettings(restaurant.id),
  ]);
  const parseComponents = (value: unknown) =>
    Array.isArray(value)
      ? value.flatMap((c) =>
          c && typeof c === "object" && "name" in c && "rate_bps" in c ? [{ name: String(c.name), ratePercent: Number(c.rate_bps) / 100 }] : [],
        )
      : [];

  const currency = (SUPPORTED_CURRENCIES as readonly string[]).includes(restaurant.currency)
    ? (restaurant.currency as Currency)
    : "INR";

  return (
    <>
      <PageHeader title="Restaurant settings" description={`Configuration for ${restaurant.name}. Changes are recorded in the audit log.`} />
      <Tabs defaultValue="profile">
        <TabsList className="mb-6">
          <TabsTrigger value="profile">Profile and branding</TabsTrigger>
          <TabsTrigger value="operations">Operations</TabsTrigger>
          <TabsTrigger value="taxes">Taxes</TabsTrigger>
          <TabsTrigger value="delivery">Delivery apps</TabsTrigger>
        </TabsList>
        <TabsContent value="profile">
          {currency !== restaurant.currency && (
            <Alert className="mb-6">
              <AlertDescription>
                The stored currency ({restaurant.currency}) is not in the supported list. Saving will change it to {currency}.
              </AlertDescription>
            </Alert>
          )}
          <LogoUploader
            slug={restaurant.slug}
            restaurantId={restaurant.id}
            restaurantName={restaurant.name}
            logoUrl={restaurantLogoUrl(restaurant.logo_path)}
            canEdit={ctx.can("settings.manage")}
          />
          <RestaurantProfileForm
            slug={restaurant.slug}
            canEdit={ctx.can("settings.manage")}
            timezones={listTimezones(restaurant.timezone)}
            defaults={{
              name: restaurant.name,
              legalName: restaurant.legal_name ?? "",
              brandPrimary: restaurant.brand_primary,
              brandAccent: restaurant.brand_accent,
              currency,
              timezone: restaurant.timezone,
              defaultLocale: restaurant.default_locale,
              taxRegistrationId: restaurant.tax_registration_id ?? "",
            }}
          />
        </TabsContent>
        <TabsContent value="operations">
          {settings ? (
            <RestaurantOperationsForm
              slug={restaurant.slug}
              canEdit={ctx.can("settings.manage")}
              defaults={{
                welcomeMessage: settings.welcome_message ?? "",
                pricesIncludeTax: settings.prices_include_tax,
                serviceChargePercent: settings.service_charge_bps / 100,
                requireTablePin: settings.require_table_pin,
                requireWaiterApproval: settings.require_waiter_approval,
                guestSessionTtlMinutes: settings.guest_session_ttl_minutes,
                allowCustomerBillRequest: settings.allow_customer_bill_request,
                kitchenDelayMinutes: settings.kitchen_delay_minutes,
                orderNumberPrefix: settings.order_number_prefix,
                invoicePrefix: settings.invoice_prefix,
                receiptHeader: settings.receipt_header ?? "",
                receiptFooter: settings.receipt_footer ?? "",
                googleReviewUrl: settings.google_review_url ?? "",
                upiVpa: settings.upi_vpa ?? "",
              }}
            />
          ) : (
            <Alert variant="destructive">
              <AlertDescription>
                Operations settings are missing for this restaurant. This normally means it was not created through onboarding;
                a platform administrator needs to insert its <code>restaurant_settings</code> row.
              </AlertDescription>
            </Alert>
          )}
        </TabsContent>
        <TabsContent value="taxes">
          <TaxRulesManager
            slug={restaurant.slug}
            canEdit={ctx.can("settings.manage")}
            rules={(taxRules ?? []).map((r) => ({
              id: r.id,
              name: r.name,
              ratePercent: r.rate_bps / 100,
              components: parseComponents(r.components),
              hsnSacCode: r.hsn_sac_code ?? "",
              isDefault: r.is_default,
              isActive: r.is_active,
              itemCount: (taxedItems ?? []).filter((i) => i.tax_rule_id === r.id).length,
            }))}
          />
        </TabsContent>
        <TabsContent value="delivery">
          <DeliverySettings slug={restaurant.slug} data={delivery} />
        </TabsContent>
      </Tabs>
    </>
  );
}
