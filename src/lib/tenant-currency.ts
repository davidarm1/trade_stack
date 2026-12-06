import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { normalizeCurrencyCode } from "@/lib/format-currency";
import {
  PAYMENT_TERMS_OPTIONS_SETTING_KEY,
  PAYMENT_TERMS_PRESETS,
  parsePaymentTermsOptions,
} from "@/lib/payment-terms";

/** Per-request cached ISO 4217 code from `tenants.currency` (Settings → currency). */
export const getTenantCurrencyCode = cache(async (): Promise<string> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return normalizeCurrencyCode(null);

  const { data: profile } = await supabase
    .from("users")
    .select("tenant_id")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile?.tenant_id) return normalizeCurrencyCode(null);

  const { data: tenant } = await supabase
    .from("tenants")
    .select("currency")
    .eq("id", profile.tenant_id)
    .maybeSingle();

  return normalizeCurrencyCode(tenant?.currency);
});

/** Per-request cached `tenants.default_payment_terms_days` (null when unset). */
export const getTenantDefaultPaymentTermsDays = cache(
  async (): Promise<number | null> => {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;

    const { data: profile } = await supabase
      .from("users")
      .select("tenant_id")
      .eq("id", user.id)
      .maybeSingle();
    if (!profile?.tenant_id) return null;

    const { data: tenant } = await supabase
      .from("tenants")
      .select("default_payment_terms_days")
      .eq("id", profile.tenant_id)
      .maybeSingle();

    const raw = tenant?.default_payment_terms_days;
    if (raw == null || Number.isNaN(Number(raw))) return null;
    return Number(raw);
  },
);

/** Per-request cached tenant payment-terms options (falls back to presets). */
export const getPaymentTermsOptions = cache(async (): Promise<number[]> => {
  const fallback = [...PAYMENT_TERMS_PRESETS] as number[];
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fallback;

  const { data: profile } = await supabase
    .from("users")
    .select("tenant_id")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile?.tenant_id) return fallback;

  const { data } = await supabase
    .from("settings")
    .select("field_value")
    .eq("tenant_id", profile.tenant_id)
    .eq("field_key", PAYMENT_TERMS_OPTIONS_SETTING_KEY)
    .maybeSingle();

  const parsed = parsePaymentTermsOptions(data?.field_value);
  return parsed.length > 0 ? parsed : fallback;
});
