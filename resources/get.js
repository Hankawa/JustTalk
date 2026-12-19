// The installer, fetched from R2 in several parts at once: one connection into mainland China often gets 0.2 MB/s, several together use what the line
// can carry (docs/research/22-china-downloads.md). Every part is tried again when it breaks off, the whole is checked against latest.yml's SHA-512,
// then saved. Anything that does not work leads to the plain links. Lies beside the installer on R2, so it needs no permission from elsewhere.
const T = {
  zh: ['正在下载 JustChat', '已完成，浏览器正在保存文件。', '下载没有成功。可以直接下载：', '从另一个地址下载', '校验没有通过，请重新下载。'],
  en: ['Downloading JustChat', 'Done. Your browser is saving the file.', "The download didn't finish. Download it directly:", 'Download from another address', "The file didn't pass the check. Please download it again."],
  ja: ['JustChat をダウンロードしています', '完了しました。ブラウザーがファイルを保存しています。', 'ダウンロードできませんでした。直接ダウンロード：', '別のアドレスからダウンロード', 'ファイルの確認に失敗しました。もう一度ダウンロードしてください。'],
  ko: ['JustChat 다운로드 중', '완료되었습니다. 브라우저가 파일을 저장하고 있습니다.', '다운로드하지 못했습니다. 직접 받기:', '다른 주소에서 받기', '파일 확인에 실패했습니다. 다시 받아 주세요.'],
  ru: ['Скачиваем JustChat', 'Готово. Браузер сохраняет файл.', 'Скачать не получилось. Скачайте напрямую:', 'Скачать с другого адреса', 'Файл не прошёл проверку. Скачайте ещё раз.'],
  th: ['กำลังดาวน์โหลด JustChat', 'เสร็จแล้ว เบราว์เซอร์กำลังบันทึกไฟล์', 'ดาวน์โหลดไม่สำเร็จ ดาวน์โหลดโดยตรง:', 'ดาวน์โหลดจากที่อยู่อื่น', 'ไฟล์ไม่ผ่านการตรวจสอบ โปรดดาวน์โหลดใหม่'],
  vi: ['Đang tải JustChat', 'Xong. Trình duyệt đang lưu tệp.', 'Tải không thành công. Tải trực tiếp:', 'Tải từ địa chỉ khác', 'Tệp không qua được bước kiểm tra. Hãy tải lại.'],
  id: ['Mengunduh JustChat', 'Selesai. Browser sedang menyimpan berkas.', 'Unduhan gagal. Unduh langsung:', 'Unduh dari alamat lain', 'Berkas tidak lolos pemeriksaan. Silakan unduh lagi.'],
};
const L = T[(navigator.language || 'en').slice(0, 2)] || T.en,
  $ = id => document.getElementById(id),
  // `<installer>` or `latest`, then `~<code>` when a browser moves its account to the program (0.6.6): the file is saved under a name that carries
  // the code, where the newly installed program finds it (src/main/main.ts)
  [asked, code] = decodeURIComponent(location.hash.slice(1)).split('~'),
  move = /^[a-z2-9]{16}$/.test(code || '') ? code : '',
  PARTS = 6,
  PIECE = 4 << 20;
$('t').textContent = L[0];
const fallback = why => {
  const a = document.createElement('a'),
    b = document.createElement('a');
  a.href = file;
  a.textContent = file;
  b.href = 'https://justchat.party/download/direct/' + encodeURIComponent(file);
  b.textContent = L[3];
  $('m').replaceChildren(why + ' ', a, document.createElement('br'), b);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
let file = asked;
async function main() {
  // the size and the checksum, from the feed that installed programs read
  const y = await (await fetch('latest.yml', { cache: 'no-store' })).text();
  if (file === 'latest') file = (/^path:\s*(\S+)/m.exec(y) || [])[1] || '';
  if (!/^JustChat-Setup-[\d.]+\.exe$/.test(file)) return fallback(L[2]);
  const
    size = +/^\s*size:\s*(\d+)/m.exec(y)[1],
    want = /^\s*sha512:\s*(\S+)/m.exec(y)[1];
  if (!y.includes(file)) return fallback(L[2]);
  const n = Math.ceil(size / PIECE),
    got = new Array(n),
    t0 = performance.now();
  let done = 0,
    next = 0;
  const show = () => {
    const sec = (performance.now() - t0) / 1000;
    $('bar').style.width = ((100 * done) / size).toFixed(1) + '%';
    $('s').textContent = `${(done / 1048576).toFixed(0)} / ${(size / 1048576).toFixed(0)} MB · ${(done / 1048576 / Math.max(sec, 0.1)).toFixed(1)} MB/s`;
  };
  const piece = async i => {
    const a = i * PIECE,
      z = Math.min(size, a + PIECE) - 1;
    for (let tries = 0; ; tries++) {
      try {
        const r = await fetch(file, { headers: { range: `bytes=${a}-${z}` }, cache: 'no-store' });
        if (r.status !== 206) throw new Error('range ' + r.status);
        const b = new Uint8Array(await r.arrayBuffer());
        if (b.length !== z - a + 1) throw new Error('short');
        got[i] = b;
        done += b.length;
        show();
        return;
      } catch (e) {
        if (tries >= 6) throw e;
        await sleep(800 * (tries + 1));
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(PARTS, n) }, async () => {
      while (next < n) await piece(next++);
    }),
  );
  const blob = new Blob(got, { type: 'application/octet-stream' }),
    sum = new Uint8Array(await crypto.subtle.digest('SHA-512', await blob.arrayBuffer())),
    b64 = btoa(String.fromCharCode(...sum));
  if (b64 !== want) return fallback(L[4]);
  // ?dry: everything but saving, for test/e2e (nothing lands in the tester's downloads)
  if (new URLSearchParams(location.search).has('dry')) return void ($('m').textContent = L[1] + ' (dry)');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = move ? file.replace(/\.exe$/, `-${move}.exe`) : file;
  document.body.append(a);
  a.click();
  $('m').textContent = L[1];
}
main().catch(() => fallback(L[2]));
