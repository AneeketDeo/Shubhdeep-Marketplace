import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(process.cwd(), '.env'));
loadEnvFile(path.join(process.cwd(), '.env.local'));

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

if (!supabaseUrl || !serviceRoleKey) {
  console.error(
    'Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment (.env / .env.local).'
  );
  process.exit(1);
}

const applyMode = process.argv.includes('--apply');
const sumStockMode = process.argv.includes('--sum-stock');

function normalizeTitleKey(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeIdentifierKey(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function scoreCandidate(product, orderRefCounts) {
  const refs = orderRefCounts.get(product.id) || 0;
  const hasImages = Array.isArray(product.images) && product.images.length > 0 ? 1 : 0;
  const metaFields = [
    product.sku,
    product.mrp,
    product.subcategory,
    product.brand,
    product.publication,
    product.author,
    product.isbn,
    product.description,
  ].filter(Boolean).length;

  return { refs, hasImages, metaFields };
}

async function reassignSimpleFkTable(supabase, table, keeperId, dupIds) {
  const { data, error } = await supabase
    .from(table)
    .update({ product_id: keeperId })
    .in('product_id', dupIds)
    .select('id');

  if (error) {
    // Table may not exist in all environments
    if (/relation .* does not exist|schema cache/i.test(error.message)) {
      return { count: 0, error: null };
    }
    return { count: 0, error: error.message };
  }
  return { count: Array.isArray(data) ? data.length : 0, error: null };
}

async function reassignStockTakeItems(supabase, keeperId, dupIds) {
  const { data: dupRows, error: fetchErr } = await supabase
    .from('stock_take_items')
    .select('id, stock_take_id, product_id')
    .in('product_id', dupIds);

  if (fetchErr) {
    if (/relation .* does not exist|schema cache/i.test(fetchErr.message)) {
      return { reassigned: 0, pruned: 0, error: null };
    }
    return { reassigned: 0, pruned: 0, error: fetchErr.message };
  }

  if (!dupRows || dupRows.length === 0) {
    return { reassigned: 0, pruned: 0, error: null };
  }

  const { data: keeperRows } = await supabase
    .from('stock_take_items')
    .select('stock_take_id')
    .eq('product_id', keeperId);

  const keeperTakeIds = new Set((keeperRows || []).map((r) => r.stock_take_id));

  let reassigned = 0;
  let pruned = 0;

  for (const row of dupRows) {
    if (keeperTakeIds.has(row.stock_take_id)) {
      const { error: delErr } = await supabase
        .from('stock_take_items')
        .delete()
        .eq('id', row.id);
      if (delErr) return { reassigned, pruned, error: delErr.message };
      pruned += 1;
    } else {
      const { error: updErr } = await supabase
        .from('stock_take_items')
        .update({ product_id: keeperId })
        .eq('id', row.id);
      if (updErr) return { reassigned, pruned, error: updErr.message };
      keeperTakeIds.add(row.stock_take_id);
      reassigned += 1;
    }
  }

  return { reassigned, pruned, error: null };
}

async function main() {
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: products, error } = await supabase
    .from('products')
    .select('*')
    .order('created_at', { ascending: true });

  if (error) {
    console.error('Failed to read products table:', error.message);
    process.exit(1);
  }

  const allProducts = products || [];
  console.log(`Loaded ${allProducts.length} total product rows from database.`);

  const { data: orderItems } = await supabase
    .from('order_items')
    .select('id, product_id');

  const orderRefCounts = new Map();
  for (const row of orderItems || []) {
    if (!row.product_id) continue;
    orderRefCounts.set(row.product_id, (orderRefCounts.get(row.product_id) || 0) + 1);
  }

  const titleGroups = new Map();
  for (const prod of allProducts) {
    const key = normalizeTitleKey(prod.title);
    if (!key) continue;
    if (!titleGroups.has(key)) titleGroups.set(key, []);
    titleGroups.get(key).push(prod);
  }

  const duplicateGroups = Array.from(titleGroups.entries()).filter(
    ([, group]) => group.length > 1
  );

  const skuGroups = new Map();
  const isbnGroups = new Map();
  for (const prod of allProducts) {
    const sKey = normalizeIdentifierKey(prod.sku);
    if (sKey) {
      if (!skuGroups.has(sKey)) skuGroups.set(sKey, []);
      skuGroups.get(sKey).push(prod);
    }
    const iKey = normalizeIdentifierKey(prod.isbn);
    if (iKey) {
      if (!isbnGroups.has(iKey)) isbnGroups.set(iKey, []);
      isbnGroups.get(iKey).push(prod);
    }
  }

  console.log(`Found ${duplicateGroups.length} duplicate title group(s).`);

  if (duplicateGroups.length === 0) {
    const dupSkus = Array.from(skuGroups.entries()).filter(([, g]) => g.length > 1);
    const dupIsbns = Array.from(isbnGroups.entries()).filter(([, g]) => g.length > 1);
    console.log(
      `Distinct-title duplicate SKUs: ${dupSkus.length}, duplicate ISBNs: ${dupIsbns.length}`
    );
    return;
  }

  let totalDeleted = 0;
  let totalFkUpdated = 0;
  let totalStockTakePruned = 0;

  for (const [normKey, group] of duplicateGroups) {
    const sorted = [...group].sort((a, b) => {
      const sa = scoreCandidate(a, orderRefCounts);
      const sb = scoreCandidate(b, orderRefCounts);
      if (sb.refs !== sa.refs) return sb.refs - sa.refs;
      if (sb.hasImages !== sa.hasImages) return sb.hasImages - sa.hasImages;
      if (sb.metaFields !== sa.metaFields) return sb.metaFields - sa.metaFields;
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });

    const keeper = sorted[0];
    const duplicates = sorted.slice(1);
    const dupIds = duplicates.map((d) => d.id);

    console.log(
      `[${normKey}] keep=${keeper.id} (${keeper.created_at}) | remove=${dupIds.join(', ')}`
    );

    if (!applyMode) continue;

    // 1. Reassign FK references across all referencing tables before deleting duplicates
    for (const table of [
      'order_items',
      'product_reviews',
      'stock_movements',
      'purchase_receipt_items',
    ]) {
      const res = await reassignSimpleFkTable(supabase, table, keeper.id, dupIds);
      if (res.error) {
        console.error(`  Failed updating ${table} for "${normKey}": ${res.error}`);
        continue;
      }
      totalFkUpdated += res.count;
    }

    const stockTakeRes = await reassignStockTakeItems(supabase, keeper.id, dupIds);
    if (stockTakeRes.error) {
      console.error(`  Failed updating stock_take_items for "${normKey}": ${stockTakeRes.error}`);
      continue;
    }
    totalFkUpdated += stockTakeRes.reassigned;
    totalStockTakePruned += stockTakeRes.pruned;

    if (sumStockMode) {
      const mergedStock =
        Number(keeper.stock || 0) +
        duplicates.reduce((acc, d) => acc + Math.max(0, Number(d.stock || 0)), 0);
      await supabase.from('products').update({ stock: mergedStock }).eq('id', keeper.id);
    }

    // 2. Delete duplicate product rows
    const { error: delErr } = await supabase.from('products').delete().in('id', dupIds);
    if (delErr) {
      console.error(`  Failed deleting duplicates for "${normKey}": ${delErr.message}`);
      continue;
    }
    totalDeleted += dupIds.length;
  }

  console.log('\n--- Summary ---');
  if (!applyMode) {
    console.log('Dry-run complete. Re-run with --apply to clean duplicates from Supabase.');
  } else {
    console.log(
      `Cleanup complete: removed ${totalDeleted} duplicate product(s), reassigned ${totalFkUpdated} FK reference(s), pruned ${totalStockTakePruned} duplicate stock_take row(s).`
    );
  }
}

main().catch((err) => {
  console.error('Unexpected error:', err);
  process.exit(1);
});
