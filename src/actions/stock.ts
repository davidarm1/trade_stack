"use server";

import { createClient } from "@/lib/supabase/server";
import { FIELD_ROLES, getTenantContext, requireTenantRole } from "@/lib/tenant";
import { revalidatePath } from "next/cache";
import type { StockItem, StockMovement } from "@/types/database";

type StockItemInsert = Partial<Omit<StockItem, "id" | "tenant_id" | "created_at" | "updated_at">>;

export async function getStockItems() {
  const ctx = await getTenantContext();
  if (!ctx.success) return { data: null, error: ctx.error };
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("stock_items")
    .select("*")
    .eq("tenant_id", ctx.tenantId)
    .eq("is_active", true)
    .order("name", { ascending: true });

  if (error) return { data: null, error: error.message };
  return { data: data as StockItem[], error: null };
}

export async function getStockItem(id: string) {
  const ctx = await getTenantContext();
  if (!ctx.success) return { data: null, error: ctx.error };
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("stock_items")
    .select("*")
    .eq("tenant_id", ctx.tenantId)
    .eq("id", id)
    .maybeSingle();

  if (error) return { data: null, error: error.message };
  return { data: data as StockItem | null, error: null };
}

export async function getStockMovements(stockItemId: string) {
  const ctx = await getTenantContext();
  if (!ctx.success) return { data: null, error: ctx.error };
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("stock_movements")
    .select("*")
    .eq("tenant_id", ctx.tenantId)
    .eq("stock_item_id", stockItemId)
    .order("moved_at", { ascending: false })
    .limit(50);

  if (error) return { data: null, error: error.message };
  return { data: data as StockMovement[], error: null };
}

/** Stock movements attached to a job (item name joined in) for job pages/sheets. */
export async function getJobStockMovements(jobId: string) {
  const ctx = await getTenantContext();
  if (!ctx.success) return { data: null, error: ctx.error };
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("stock_movements")
    .select("*, stock_item:stock_items(name, unit)")
    .eq("tenant_id", ctx.tenantId)
    .eq("job_id", jobId)
    .order("moved_at", { ascending: true })
    .limit(100);

  if (error) return { data: null, error: error.message };
  return { data: data as unknown as Array<StockMovement & { stock_item: { name: string; unit: string | null } | null }>, error: null };
}

export async function createStockItem(data: StockItemInsert) {
  const ctx = await requireTenantRole();
  if (!ctx.success) return { data: null, error: ctx.error };
  const supabase = await createClient();

  const { data: row, error } = await supabase
    .from("stock_items")
    .insert({ ...data, tenant_id: ctx.tenantId, current_qty: data.current_qty ?? 0 })
    .select()
    .single();

  if (error) return { data: null, error: error.message };
  revalidatePath("/store-room");
  return { data: row as StockItem, error: null };
}

export async function updateStockItem(id: string, data: StockItemInsert) {
  const ctx = await requireTenantRole();
  if (!ctx.success) return { data: null, error: ctx.error };
  const supabase = await createClient();

  const { data: row, error } = await supabase
    .from("stock_items")
    .update({ ...data, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("tenant_id", ctx.tenantId)
    .select()
    .single();

  if (error) return { data: null, error: error.message };
  revalidatePath("/store-room");
  revalidatePath(`/store-room/${id}`);
  return { data: row as StockItem, error: null };
}

/**
 * Book stock in or out atomically via the `book_stock_movement` Postgres
 * function (row lock + sufficiency check + ledger insert + quantity update in
 * one transaction).
 */
async function moveStock(args: {
  stockItemId: string;
  direction: "out" | "in";
  quantity: number;
  jobId?: string | null;
  vehicleId?: string | null;
  notes?: string | null;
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
    p_scope: "store",
    p_direction: args.direction,
    p_quantity: args.quantity,
    p_job_id: args.jobId ?? null,
    p_vehicle_id: args.vehicleId ?? null,
    p_notes: args.notes ?? null,
  });
  if (rpcErr) return { data: null, error: rpcErr.message };

  const { data: updated, error: readErr } = await supabase
    .from("stock_items")
    .select("*")
    .eq("id", args.stockItemId)
    .eq("tenant_id", ctx.tenantId)
    .single();
  if (readErr) return { data: null, error: readErr.message };
  revalidatePath("/store-room");
  revalidatePath(`/store-room/${args.stockItemId}`);
  return { data: updated as StockItem, error: null };
}

export async function bookStockOut(args: {
  stockItemId: string;
  quantity: number;
  jobId?: string | null;
  vehicleId?: string | null;
  notes?: string | null;
}) {
  return moveStock({ ...args, direction: "out" });
}

export async function bookStockIn(args: {
  stockItemId: string;
  quantity: number;
  jobId?: string | null;
  notes?: string | null;
}) {
  return moveStock({ ...args, direction: "in" });
}
