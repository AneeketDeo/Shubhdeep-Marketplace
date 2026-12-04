import { createAdminClient } from '@/lib/supabase/admin';
import { Order } from '@/lib/types/database';
import { OrderManagementMeta, sanitizeOrderMeta } from '@/lib/utils/orderManagement';

const ORDER_META_SETTINGS_KEY = 'order_management_meta_map';

function hasAdminEnv(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export async function getOrderMetaMap(): Promise<
  Record<string, OrderManagementMeta>
> {
  if (!hasAdminEnv()) return {};
  try {
    const adminSupabase = createAdminClient();
    const table = adminSupabase.from('settings');
    if (!table || typeof table.select !== 'function') return {};
    const { data, error } = await table
      .select('value')
      .eq('key', ORDER_META_SETTINGS_KEY)
      .single();

    if (error || !data || !data.value || typeof data.value !== 'object') {
      return {};
    }
    return data.value as Record<string, OrderManagementMeta>;
  } catch {
    return {};
  }
}

export async function upsertOrderMeta(
  orderId: string,
  patch: Partial<OrderManagementMeta>
): Promise<OrderManagementMeta | null> {
  if (!hasAdminEnv() || !orderId) return null;
  try {
    const currentMap = await getOrderMetaMap();
    const existing = currentMap[orderId] || {};
    const merged = sanitizeOrderMeta({
      ...existing,
      ...patch,
    });
    const nextMap = { ...currentMap };
    if (merged) {
      nextMap[orderId] = merged;
    } else {
      delete nextMap[orderId];
    }

    const adminSupabase = createAdminClient();
    const table = adminSupabase.from('settings');
    if (table && typeof table.upsert === 'function') {
      await table.upsert(
        { key: ORDER_META_SETTINGS_KEY, value: nextMap },
        { onConflict: 'key' }
      );
    }
    return merged;
  } catch {
    return null;
  }
}

export function attachOrderMeta<T extends Order>(
  orders: T[],
  metaMap: Record<string, OrderManagementMeta>
): T[] {
  return orders.map((order) => {
    const meta = sanitizeOrderMeta(metaMap[order.id]);
    if (!meta) return order;
    return {
      ...order,
      ...meta,
    };
  });
}
