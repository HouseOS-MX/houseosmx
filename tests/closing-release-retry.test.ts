import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { expect, it, vi } from 'vitest';

// Only the upstream accounting source is synthetic. Use the actual document,
// evidence, and operational-event stores to distinguish one save from two.
vi.mock('@/server/preview-frontdesk-source', () => ({
  readPreviewFrontDeskSource: async () => ({ closing: {
    date: '2099-12-01', currency: 'MXN', status: 'LIVE',
    expectedCard: 200, expectedCash: 100, message: 'Synthetic accounting',
    fetchedAt: '2099-12-01T22:00:00Z',
  } }),
}));

it('retains a single closing submission and photo if the first save succeeds but its reply is lost', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'houseos-closing-retry-'));
  try {
    for (const name of ['VERCEL', 'VERCEL_ENV', 'SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'HOUSEOS_REQUIRE_MANAGED_DB']) {
      vi.stubEnv(name, '');
    }
    vi.stubEnv('HOUSEOS_DB_PATH', join(dir, 'house.sqlite'));
    vi.stubEnv('HOUSEOS_EVIDENCE_PATH', join(dir, 'evidence'));
    vi.stubGlobal('fetch', () => { throw Error('External requests are disabled'); });
    const store = await import('@/server/house-store');
    const { submitFrontDeskClosing, getFrontDeskClosingState } = await import('@/server/front-desk-closing');
    const { listOperationalEvents } = await import('@/server/binding-store');
    expect((await store.saveSharedDocument('house', {tasks: []}, 0, 'Synthetic')).ok).toBe(true);

    const input = {
      terminalTotal: '200', countedCash: '100', actor: 'Synthetic Reception',
      file: new File([Uint8Array.of(1,2,3)], 'synthetic.png', {type: 'image/png'}),
    };
    // Load the real rollover module once before Vitest starts both saves.
    // The undated House fixture still exercises the operating-day read barrier.
    await import('@/server/operating-day-store');
    const [first, concurrent] = await Promise.all([submitFrontDeskClosing(input),submitFrontDeskClosing(input)]);
    expect(concurrent.record.submissionId).toBe(first.record.submissionId);
    // Drop the reply at the client boundary. Replay the exact same user input.
    await submitFrontDeskClosing(input);
    const readback = await getFrontDeskClosingState();
    const history = await listOperationalEvents({entityId: 'closing:2099-12-01'});
    const house = await store.getSharedDocumentRaw('house');
    const task = (house?.state as {tasks: {id:string; evidence:string[]}[]}).tasks.find(row => row.id === 'frontdesk-closing-2099-12-01');
    expect.soft(readback.record?.submissionId, 'the original saved closing').toBe(first.record.submissionId);
    expect.soft(history, 'one closing event').toHaveLength(1);
    expect.soft(task?.evidence, 'one closing photo').toHaveLength(1);
    const changed={...input,requestId:crypto.randomUUID(),countedCash:'120'};
    const correction=await submitFrontDeskClosing(changed);
    await submitFrontDeskClosing(input);
    expect((await getFrontDeskClosingState()).record?.submissionId).toBe(correction.record.submissionId);
    await expect(submitFrontDeskClosing({...changed,countedCash:'121'})).rejects.toThrow('already used');
    expect(await listOperationalEvents({entityId:'closing:2099-12-01'})).toHaveLength(2);
  } finally {
    const dbs = globalThis as typeof globalThis & {__houseOsDb?: DatabaseSync; __houseOsBindingDb?: DatabaseSync};
    dbs.__houseOsDb?.close();
    dbs.__houseOsBindingDb?.close();
    delete dbs.__houseOsDb;
    delete dbs.__houseOsBindingDb;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rmSync(dir, {recursive: true, force: true});
  }
});
