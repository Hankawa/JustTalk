import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkGpus, nvidiaManifest } from '../../src/engine/native.ts';

const none = 'Available devices:\r\n  (none)\r\n';
const card = '  Vulkan2: NVIDIA GeForce RTX 4070 SUPER (12282 MiB, 11550 MiB free)';
const driver = async () => 'NVIDIA GeForce RTX 4070 SUPER, 12282, 5010';
test('a transiently empty Vulkan list recovers its own index and respects game usage', async () => {
  let tries = 0;
  const r = await checkGpus('', async () => (++tries === 1 ? none : card), driver);
  assert.equal(tries, 2);
  assert.equal(r.issue, undefined);
  assert.deepEqual(r.gpus, [
    { name: 'NVIDIA GeForce RTX 4070 SUPER', index: 2, integrated: false, totalMB: 12282, freeMB: 7272 },
  ]);
});
test('a driver alone cannot justify sending work to a Vulkan index', async () => {
  let n = 0;
  const r = await checkGpus(
    '',
    async () => {
      n++;
      return none;
    },
    driver,
    async () => undefined,
  );
  assert.equal(n, 2);
  assert.deepEqual(r, { gpus: [], issue: 'empty', nvidiaVisible: true });
  assert.deepEqual(
    await checkGpus(
      '',
      async () => none,
      async () => {
        throw Error();
      },
      async () => undefined,
    ),
    { gpus: [], issue: 'empty' },
  );
});
test('diagnostics distinguish timeout, unreadable results, and ordinary GPU detection', async () => {
  const e = await checkGpus(
    '',
    async () => {
      throw Object.assign(Error('private path'), { killed: true });
    },
    driver,
  );
  assert.deepEqual(e, { gpus: [], issue: 'timeout', nvidiaVisible: true });
  assert.equal((await checkGpus('', async () => 'Vulkan0: unexpected', driver)).issue, 'format');
  const r = await checkGpus(
    '',
    async () => card,
    async () => {
      throw Error();
    },
  );
  assert.equal(r.gpus[0].freeMB, 11550);
});

test('only one trusted Windows display manifest is eligible', () => {
  const root = 'C:\\Windows',
    file = root + '\\System32\\DriverStore\\FileRepository\\nv_dispi.inf_amd64_a5b6\\nv-vk64.json';
  const row = ' VulkanDriverName  REG_SZ  ' + file;
  assert.equal(nvidiaManifest(row + '\n' + row, root), file.toLowerCase());
  assert.equal(nvidiaManifest(row + '\n' + row.replace('a5b6', 'abdd'), root), undefined);
  assert.equal(nvidiaManifest(row.replace('System32', 'Temp'), root), undefined);
  assert.equal(nvidiaManifest(row + ';other.json', root), undefined);
});
test('persistent enumeration failure uses only an independently confirmed driver and index', async () => {
  const scan = async (_: string, f?: string) => (f === 'registered' ? card : none);
  const r = await checkGpus('', scan, driver, async () => 'registered');
  assert.equal(r.driverFile, 'registered');
  assert.equal(r.gpus[0].index, 2);
  assert.equal(r.gpus[0].freeMB, 7272);
  assert.deepEqual(
    await checkGpus(
      '',
      async () => none,
      driver,
      async () => 'registered',
    ),
    { gpus: [], issue: 'empty', nvidiaVisible: true },
  );
});
