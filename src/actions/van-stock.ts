"use server";

import { createClient } from "@/lib/supabase/server";
import { FIELD_ROLES, getTenantContext, requireTenantRole } from "@/lib/tenant";
import { revalidatePath } from "next/cache";
import type { StockItem, VanStock } from "@/types/database";

export type VanStockRow = VanStock & { stock_item: StockItem | null };

export async function getVanStock(vehicleId: string) {
  const ctx = await getTenantContext();
  if (!ctx.success) return { data: null, error: ctx.error };
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("van_stock")
    .select("*, stock_item:stock_items(*)")
    .eq("tenant_id", ctx.tenantId)
    .eq("vehicle_id", vehicleId)
    .order("created_at", { ascending: true });

  if (error) return { data: null, error: error.message };
  return { data: data as unknown as VanStockRow[], error: null };
}

/**
 * Allocate stock from the store room to a van: decrements the store-room
 * item (via a `stock_movements` "out" row, vehicle-tagged) and upserts the
 * van's running quantity for that item.
 */
export async function allocateStockToVan(args: {
  vehicleId: string;
  stockItemId: string;
  quantity: number;
}) {
  const ctx = await requireTenantRole(FIELD_ROLES);
  if (!ctx.success) return { data: null, error: ctx.error };
  if (args.quantity <= 0) {
    return { data: null, error: "Quantity must be greater than zero." };
  }
  const supabase = await createClient();

  const { error: rpcErr } = await supabase.rpc("book_stock_movement", {
    p_tenant_id: ctx.tenantId,
    p_membership_id: ctx.membershipId,
    p_stock_item_id: args.stockItemId,
    p_scope: "van_load",
    p_direction: "out",
    p_quantity: args.quantity,
    p_job_id: null,
    p_vehicle_id: args.vehicleId,
    p_notes: "Allocated to van",
  });
  if (rpcErr) return { data: null, error: rpcErr.message };

  const { data: row, error } = await supabase
    .from("van_stock")
    .select("*")
    .eq("tenant_id", ctx.tenantId)
    .eq("vehicle_id", args.vehicleId)
    .eq("stock_item_id", args.stockItemId)
    .single();
  if (error) return { data: null, error: error.message };
  revalidatePath(`/van-stock/${args.vehicleId}`);
  revalidatePath("/store-room");
  return { data: row as VanStock, error: null };
}

/**
 * Use stock from the van on a job: decrements the van's running quantity and
 * records an "out" movement tagged with both job_id and vehicle_id. Does NOT
 * touch stock_items.current_qty — van stock is separate from the store room.
 */
export async function useStockOnVanStock(args: {
  vehicleId: string;
  stockItemId: string;
  quantity: number;
  jobId: string;
}) {
  const ctx = await requireTenantRole(FIELD_ROLES);
  if (!ctx.success) return { data: null, error: ctx.error };
  if (args.quantity <= 0) {
    return { data: null, error: "Quantity must be greater than zero." };
  }
  const supabase = await createClient();

  const { error: rpcErr } = await supabase.rpc("book_stock_movement", {
    p_tenant_id: ctx.tenantId,
    p_membership_id: ctx.membershipId,
    p_stock_item_id: args.stockItemId,
    p_scope: "van_use",
    p_direction: "out",
    p_quantity: args.quantity,
    p_job_id: args.jobId,
    p_vehicle_id: args.vehicleId,
    p_notes: "Used from van on job",
  });
  if (rpcErr) return { data: null, error: rpcErr.message };

  const { data: updated, error: readErr } = await supabase
    .from("van_stock")
    .select("*")
    .eq("tenant_id", ctx.tenantId)
    .eq("vehicle_id", args.vehicleId)
    .eq("stock_item_id", args.stockItemId)
    .single();
  if (readErr) return { data: null, error: readErr.message };

  revalidatePath(`/van-stock/${args.vehicleId}`);
  return { data: updated as VanStock, error: null };
}

/** Engineer confirms/corrects the counted quantity for a stock check. */
export async function recordVanStockCheck(args: {
  vanStockId: string;
  countedQuantity: number;
}) {
  const ctx = await requireTenantRole(FIELD_ROLES);
  if (!ctx.success) return { data: null, error: ctx.error };
  if (args.countedQuantity < 0) {
    return { data: null, error: "Quantity cannot be negative." };
  }
  const supabase = await createClient();

  const { data: row, error } = await supabase
    .from("van_stock")
    .update({
      quantity: args.countedQuantity,
      last_checked_at: new Date().toISOString(),
      last_checked_by_id: ctx.userId,
      last_checked_by_membership_id: ctx.membershipId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", args.vanStockId)
    .eq("tenant_id", ctx.tenantId)
    .select("vehicle_id")
    .single();

  if (error) return { data: null, error: error.message };
  revalidatePath(`/van-stock/${row.vehicle_id}`);
  return { data: row, error: null };
}
