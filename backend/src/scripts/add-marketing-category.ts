#!/usr/bin/env ts-node

/**
 * One-shot: add the reserved Marketing category (BIZ_OVERHEAD_MARKETING, a child
 * of Overhead) to an existing business workspace. New workspaces get it from
 * BUSINESS_CATEGORY_SEED; workspaces seeded before it existed need this once.
 * BUSINESS-WORKSPACE-BRD REQ-032 (partial) / REQ-045.
 *
 * Audit-first: prints the plan and the month's likely marketing transactions
 * with their current categories, and writes nothing without --apply. It never
 * writes transactions. Move the charges into Marketing in the app (and add an
 * auto-categorize rule) so the live sync never races a script write.
 *
 * Usage (from backend/):
 *   npx ts-node src/scripts/add-marketing-category.ts --family <id> [--prod] [--month YYYY-MM] [--apply]
 */

import * as dotenv from 'dotenv';
import { FilesystemAdapter } from '../services/storage/filesystemAdapter';
import type { StorageAdapter } from '../services/storage/types';
import type { Category, Family } from '../shared/types';
import { MARKETING_CATEGORY, MARKETING_CATEGORY_ID, STATEMENT_ROLES } from '../constants/categoryTemplates';
import { fail, parseArgs, prodStore, requireArg } from './storeCli';

dotenv.config();

/** Descriptors that look like marketing spend; only used to suggest what to recategorize. */
const MARKETING_HINT = /media group|amazon ads|advertis|amzn ads/i;

interface ScriptTxn {
  id: string;
  date: string;
  amount: number;
  name?: string;
  merchantName?: string | null;
  userDescription?: string | null;
  categoryId: string | null;
  status?: string;
}

async function main(): Promise<void> {
  const { args } = parseArgs(['run', ...process.argv.slice(2)]);
  const familyId = requireArg(args, 'family');
  const month = typeof args.month === 'string' ? args.month : undefined;
  if (month !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail(`--month must be YYYY-MM (got "${month}")`);
  const apply = args.apply === true;
  const store: StorageAdapter = args.prod === true ? prodStore() : new FilesystemAdapter();
  const where = args.prod === true ? 'PRODUCTION' : 'local';

  const families = await store.read<{ families?: Family[] }>('families');
  const family = families?.families?.find((f) => f.id === familyId);
  if (!family) fail(`family ${familyId} not found (${where})`);
  if (family.workspaceType !== 'business') fail(`family ${familyId} is not a business workspace`);

  const catKey = `categories_${familyId}`;
  const catBlob = await store.read<{ categories?: Category[] }>(catKey);
  const categories = catBlob?.categories;
  if (!Array.isArray(categories) || categories.length === 0) fail(`no categories stored for ${familyId}`);
  if (!categories.some((c) => c.id === STATEMENT_ROLES.overhead)) {
    fail(`${STATEMENT_ROLES.overhead} is missing; refusing to add an orphaned Marketing category`);
  }

  console.log(`Workspace: ${family.name} (${familyId}) — ${where}`);

  // --- Audit: likely marketing transactions and where they are filed today ---
  const txBlob = await store.read<{ transactions?: ScriptTxn[] } | ScriptTxn[]>(`transactions_${familyId}`);
  const txns = (Array.isArray(txBlob) ? txBlob : txBlob?.transactions ?? []).filter(
    (t) => t.status !== 'removed' && (!month || t.date.startsWith(month)),
  );
  const nameOf = new Map(categories.map((c) => [c.id, c.name]));
  const hits = txns.filter((t) =>
    MARKETING_HINT.test(`${t.name ?? ''} ${t.merchantName ?? ''} ${t.userDescription ?? ''}`),
  );
  console.log(`\nLikely marketing transactions${month ? ` in ${month}` : ''}: ${hits.length}`);
  for (const t of hits.sort((a, b) => a.date.localeCompare(b.date))) {
    const cat = t.categoryId ? nameOf.get(t.categoryId) ?? `unknown (${t.categoryId})` : 'uncategorized';
    console.log(`  ${t.date}  ${t.amount.toFixed(2).padStart(10)}  ${(t.name ?? '').slice(0, 40).padEnd(40)}  → ${cat}`);
  }

  // --- Plan ---
  if (categories.some((c) => c.id === MARKETING_CATEGORY_ID)) {
    console.log(`\n✓ ${MARKETING_CATEGORY_ID} already present — nothing to write.`);
    return;
  }
  console.log(`\nPlan: add "${MARKETING_CATEGORY.name}" (${MARKETING_CATEGORY_ID}) under Overhead.`);
  if (!apply) {
    console.log('Dry run — re-run with --apply to write.');
    return;
  }

  await store.write(catKey, { ...catBlob, categories: [...categories, { ...MARKETING_CATEGORY }] });
  const after = await store.read<{ categories?: Category[] }>(catKey);
  if (!after?.categories?.some((c) => c.id === MARKETING_CATEGORY_ID)) fail('write did not verify');
  console.log(`✓ Added. ${after.categories.length} categories now stored.`);
}

main().catch((err: unknown) => {
  fail(err instanceof Error ? err.message : String(err));
});
