// Puts the browser version on a Linux machine reached over ssh. Everything lives in one folder of one user and runs as that user's own services: no root,
// no changes to a web server or to anything else on the machine.
//   node scripts/deploy.mjs <ssh host>              build, upload, switch over, check; goes back by itself if the new version does not answer
//   node scripts/deploy.mjs <ssh host> --rollback   the version before
//   node scripts/deploy.mjs <ssh host> --tunnel     also a temporary public https address (Cloudflare quick tunnel), until there is a domain
//   node scripts/deploy.mjs <ssh host> --status
//   node scripts/deploy.mjs <ssh host> --installer  the desktop program from release/ (npm run dist): https://<site>/download/, also the update feed of
//                                                   installed programs. Publishing it is releasing it: every installed program is offered it.
//                                                   With JustChat-R2.env.r2.local the installer goes to R2 first (scripts/r2.mjs) and is
//                                                   downloaded from there; this server keeps it too, as /download/direct/.
//                                                   Then the GitHub release of the same files (scripts/github-release.mjs), created or
//                                                   completed; if that fails, the installer stays published and it says what is left.
import { mustBeClean } from './clean.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkLocal, githubRelease, manual, plan } from './github-release.mjs';
import { del, list, put, r2Config } from './r2.mjs';

const [host, ...flags] = process.argv.slice(2),
  on = f => flags.includes('--' + f);
if (!host || !/^[\w.@-]+$/.test(host)) {
  console.log('usage: node scripts/deploy.mjs <ssh host> [--tunnel] [--rollback] [--status] [--installer]');
  process.exit(2);
}
const DIR = 'justtalk-web',
  PORT = 8787,
  KEEP = 5,
  ssh = (script, input) =>
    execFileSync('ssh', ['-o', 'BatchMode=yes', host, 'bash -s'], {
      input: 'set -euo pipefail\ncd ~\n' + script,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'inherit'],
      ...(input ?? {}),
    }).trim(),
  // answers within ten seconds, and with the version that was just installed
  check = `for i in $(seq 20); do if curl -fsS -m 2 http://127.0.0.1:${PORT}/health >/dev/null 2>&1; then echo up; exit 0; fi; sleep .5; done; echo down`;

const TUNNEL = {
  url: 'https://github.com/cloudflare/cloudflared/releases/download/2026.12.1/cloudflared-linux-amd64',
  sha256: '0b11d07d65a43a66da5f9a883a8defe8aa5da0d69b4cfcf461601cd32cbf7657',
};
const address = () =>
  ssh(
    `journalctl --user -u justtalk-tunnel -n 400 --no-pager -o cat 2>/dev/null | grep -oE 'https://[a-z0-9-]+\\.trycloudflare\\.com' | tail -1 || true`,
  );
const status = () => {
  console.log(
    ssh(
      `echo "version  $(basename $(readlink ${DIR}/current))"; systemctl --user show justtalk-web -p ActiveState,NRestarts,MemoryCurrent,CPUUsageNSec | tr '\\n' ' '; echo; curl -fsS -m 3 http://127.0.0.1:${PORT}/health; echo; journalctl --user -u justtalk-web -n 8 --no-pager -o cat`,
    ),
  );
  const a = address();
  if (a) console.log('address  ' + a);
};

if (on('status')) {
  status();
  process.exit(0);
}
if (on('installer')) {
  mustBeClean('What is published');
  // latest.yml goes last: until it is there, nobody is offered a file that is still on its way. The two newest versions stay, and the blockmaps of
  // three, which updates use to download only what changed.
  const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version,
    exe = `JustChat-Setup-${version}.exe`,
    files = [exe, exe + '.blockmap', 'latest.yml'].map(f => path.join('release', f));
  for (const f of files) if (!fs.existsSync(f)) throw new Error(`${f} is missing: npm run dist`);
  if (!fs.readFileSync(files[2], 'utf8').includes(`version: ${version}`))
    throw new Error('release/latest.yml is from another version');
  // what would make the GitHub release fail is found before anything is published: the tag on origin, the notes, latest.yml against the
  // installer, and files on GitHub that differ from these. GitHub not answering does not hold up the release; it is done afterwards.
  const local = checkLocal();
  try {
    const p = plan(local);
    if (p.problems.length) throw Object.assign(new Error(p.problems.join('\n  - ')), { conflict: true });
  } catch (e) {
    if (e.conflict)
      throw new Error(`nothing was published; the GitHub release ${local.tag} has other files:\n  - ${e.message}`);
    console.log(`GitHub: ${e.message}\nthe installer goes up anyway; afterwards: node scripts/github-release.mjs`);
  }
  const sum = (b => createHash('sha256').update(b).digest('hex'))(fs.readFileSync(files[0]));
  const feed = fs.readFileSync(files[2], 'utf8'),
    c = r2Config();
  // this server's latest.yml names the installer on R2; latest-direct.yml is the same feed with everything from here (server/downloads.ts)
  fs.writeFileSync(path.join('release', 'latest-direct.yml'), feed);
  if (c) {
    await toR2(c, version, exe, files);
    fs.writeFileSync(
      files[2],
      feed.replace(/^(\s*-?\s*url:\s*)(JustChat-Setup-\S+\.exe)\s*$/m, `$1${c.public}/download/$2`),
    );
  }
  ssh(`mkdir -p ${DIR}/download/.new`);
  execFileSync(
    'scp',
    [
      '-q',
      '-o',
      'BatchMode=yes',
      ...[...files, path.join('release', 'latest-direct.yml')].map(f => f.replaceAll('\\', '/')),
      `${host}:${DIR}/download/.new/`,
    ],
    {
      stdio: 'inherit',
    },
  );
  fs.writeFileSync(files[2], feed); // release/ keeps what electron-builder wrote
  console.log(
    ssh(`cd ${DIR}/download
[ "$(sha256sum .new/${exe} | cut -c1-64)" = "${sum}" ] || { echo "the upload is damaged" >&2; rm -rf .new; exit 1; }
mv .new/${exe} .new/${exe}.blockmap .new/latest-direct.yml . && mv .new/latest.yml latest.yml.new && mv latest.yml.new latest.yml && rmdir .new
ls -1t JustChat-Setup-*.exe | tail -n +3 | xargs -r rm --
ls -1t JustChat-Setup-*.blockmap | tail -n +4 | xargs -r rm --
ls -l; curl -fsS -m 3 -o /dev/null -w "page %{http_code}\n" http://127.0.0.1:${PORT}/download/`),
  );
  console.log(`installer ${version} published on ${host}: installed programs are offered it`);
  // a failure here does not take anything back: the installer is out, and what is left is said with the command for it
  try {
    githubRelease();
  } catch (e) {
    console.error(
      `\nDone: the installer ${version} on ${host}${c ? ' and R2' : ''}.\nNot done: the GitHub release: ${e.message}\n\nWhen that is solved, here:\n  ${manual(version)}`,
    );
    process.exit(1);
  }
  process.exit(0);
}
if (on('rollback')) {
  console.log(
    ssh(`cd ${DIR}; now=$(basename $(readlink current)); before=$(ls -1 releases | sort | grep -B1 -x "$now" | head -1)
[ "$before" != "$now" ] || { echo "nothing older"; exit 1; }
ln -sfn releases/$before current; systemctl --user restart justtalk-web; echo "$now -> $before"; ${check}`),
  );
  process.exit(0);
}

mustBeClean('The browser version on a public server');
execFileSync(process.execPath, ['scripts/build-web.mjs'], { stdio: 'inherit' });
const id = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, ''),
  pack = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-deploy-')),
  tar = path.join(pack, 'release.tgz');
fs.mkdirSync(path.join(pack, id));
fs.cpSync('dist-web', path.join(pack, id, 'web'), { recursive: true });
fs.copyFileSync('dist-server/server.mjs', path.join(pack, id, 'server.mjs'));
fs.copyFileSync('server/root-setup.sh', path.join(pack, id, 'root-setup.sh'));
fs.copyFileSync('server/turn-setup.sh', path.join(pack, id, 'turn-setup.sh'));
fs.copyFileSync('server/backup.sh', path.join(pack, id, 'backup.sh'));
fs.copyFileSync('dist-server/lexicon.mjs', path.join(pack, id, 'lexicon.mjs'));
execFileSync('tar', ['-czf', 'release.tgz', id], { cwd: pack });

const unit = `[Unit]
Description=JustChat in the browser
After=network.target

[Service]
WorkingDirectory=%h/${DIR}
EnvironmentFile=-%h/${DIR}/env
Environment=JT_SERVER=1 NODE_ENV=production HOST=127.0.0.1 PORT=${PORT} WEB_ROOT=%h/${DIR}/current/web DATA_DIR=%h/${DIR}/data DOWNLOAD_DIR=%h/${DIR}/download
ExecStart=/usr/bin/env node --disable-warning=ExperimentalWarning %h/${DIR}/current/server.mjs
Restart=always
RestartSec=2
MemoryMax=512M
CPUQuota=200%
Nice=5
NoNewPrivileges=true
UMask=0077

[Install]
WantedBy=default.target
`,
  backupUnit = `[Unit]
Description=JustChat: daily copy of what the server keeps

[Service]
Type=oneshot
ExecStart=/bin/bash %h/${DIR}/backup.sh
Nice=10
`,
  // public language knowledge, collected once a day (server/lexicon); a slow, polite job that may take an hour on its first run
  lexiconUnit = `[Unit]
Description=JustChat: collect public language knowledge
After=network-online.target

[Service]
Type=oneshot
# DEEPSEEK_API_KEY for the second layer (server/lexicon/curate.ts); only this job reads it, the web server does not
EnvironmentFile=-%h/${DIR}/lexicon.env
ExecStart=/usr/bin/env node --disable-warning=ExperimentalWarning %h/${DIR}/current/lexicon.mjs %h/${DIR}/data/lexicon
TimeoutStartSec=4h
Nice=15
MemoryMax=768M
NoNewPrivileges=true
`,
  lexiconTimer = `[Unit]
Description=JustChat: collect public language knowledge

[Timer]
OnCalendar=*-*-* 05:40
Persistent=true
RandomizedDelaySec=1200

[Install]
WantedBy=timers.target
`,
  backupTimer = `[Unit]
Description=JustChat: daily copy of what the server keeps

[Timer]
OnCalendar=*-*-* 04:20
Persistent=true
RandomizedDelaySec=600

[Install]
WantedBy=timers.target
`,
  tunnelUnit = `[Unit]
Description=JustChat: temporary public address
After=justtalk-web.service

[Service]
ExecStart=%h/${DIR}/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:${PORT}
Restart=always
RestartSec=10
MemoryMax=256M
NoNewPrivileges=true

[Install]
WantedBy=default.target
`;
console.log('uploading', Math.round(fs.statSync(tar).size / 1024), 'KB');
ssh(`mkdir -p ${DIR}/releases ${DIR}/data ${DIR}/download .config/systemd/user; chmod 700 ${DIR}; touch ${DIR}/env ${DIR}/lexicon.env; chmod 600 ${DIR}/env ${DIR}/lexicon.env
if ss -tlnH | awk '{print $4}' | grep -q ':${PORT}$' && ! systemctl --user is-active -q justtalk-web; then echo "port ${PORT} is taken" >&2; exit 1; fi`);
execFileSync('scp', ['-q', '-o', 'BatchMode=yes', tar.replaceAll('\\', '/'), `${host}:${DIR}/release.tgz`], {
  stdio: 'inherit',
});
fs.rmSync(pack, { recursive: true });
const result = ssh(`cat > .config/systemd/user/justtalk-web.service <<'UNIT'
${unit}UNIT
cd ${DIR}
before=$(readlink current || true)
tar -xzf release.tgz -C releases && rm release.tgz
ln -sfn releases/${id} current
cp current/root-setup.sh current/turn-setup.sh current/backup.sh .
cat > ~/.config/systemd/user/justtalk-backup.service <<'UNIT'
${backupUnit}UNIT
cat > ~/.config/systemd/user/justtalk-backup.timer <<'UNIT'
${backupTimer}UNIT
cat > ~/.config/systemd/user/justtalk-lexicon.service <<'UNIT'
${lexiconUnit}UNIT
cat > ~/.config/systemd/user/justtalk-lexicon.timer <<'UNIT'
${lexiconTimer}UNIT
systemctl --user daemon-reload
systemctl --user enable -q --now justtalk-lexicon.timer
[ -f data/lexicon/index.json ] || systemctl --user start --no-block justtalk-lexicon.service
systemctl --user enable -q justtalk-web
systemctl --user enable -q --now justtalk-backup.timer
systemctl --user restart justtalk-web
ok=$(${check.replace(/exit 0/, 'break').replace('; echo down', '')})
if [ "$ok" != up ]; then
  journalctl --user -u justtalk-web -n 15 --no-pager -o cat >&2
  if [ -n "$before" ]; then ln -sfn "$before" current; systemctl --user restart justtalk-web; echo "failed, back to $before"; else echo failed; fi
  exit 0
fi
ls -1 releases | sort -r | tail -n +${KEEP + 1} | while read r; do rm -rf "releases/$r"; done
echo "running ${id}"`);
console.log(result);
if (/failed/.test(result)) process.exit(1);

if (on('tunnel')) {
  ssh(`cd ${DIR}
if ! echo "${TUNNEL.sha256}  cloudflared" | sha256sum -c --status 2>/dev/null; then
  curl -fsSL -m 300 -o cloudflared.new '${TUNNEL.url}'
  echo "${TUNNEL.sha256}  cloudflared.new" | sha256sum -c --status || { echo "cloudflared: wrong checksum" >&2; rm cloudflared.new; exit 1; }
  chmod 700 cloudflared.new; mv cloudflared.new cloudflared
fi
grep -q ^IP_HEADER= env || echo IP_HEADER=cf-connecting-ip >> env
cat > ~/.config/systemd/user/justtalk-tunnel.service <<'UNIT'
${tunnelUnit}UNIT
systemctl --user daemon-reload
systemctl --user enable -q justtalk-tunnel
systemctl --user is-active -q justtalk-tunnel || systemctl --user start justtalk-tunnel
systemctl --user restart justtalk-web`);
  for (let i = 0; i < 20 && !address(); i++) execFileSync(process.execPath, ['-e', 'setTimeout(()=>{},1500)']);
}
status();

/** The installer on R2: earlier blockmaps that are still missing there (updates from those versions need them), the new files and the fast download
 *  page, checked; then the feed; then old versions go, within the free storage (three installers, eight blockmaps). */
async function toR2(c, version, exe, files) {
  const md5 = f => createHash('md5').update(fs.readFileSync(f)).digest('hex'),
    have = new Set((await list(c, 'download/')).map(o => o.key)),
    forever = 'public, max-age=31536000, immutable';
  const tags = execFileSync('git', ['tag', '--list', 'v*', '--sort=-v:refname'], { encoding: 'utf8' })
    .split('\n')
    .map(t => t.trim().slice(1))
    .filter(v => /^\d+\.\d+\.\d+$/.test(v) && v !== version)
    .slice(0, 6);
  for (const v of tags) {
    const name = `JustChat-Setup-${v}.exe.blockmap`;
    if (have.has('download/' + name)) continue;
    const r = await fetch(`https://justchat.party/download/${name}`);
    if (!r.ok) continue;
    const tmp = path.join(os.tmpdir(), name);
    fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
    await put(c, 'download/' + name, tmp, 'application/octet-stream', forever);
    fs.rmSync(tmp);
    console.log('R2: earlier', name);
  }
  for (const [f, type, cache] of [
    [files[0], 'application/vnd.microsoft.portable-executable', forever],
    [files[1], 'application/octet-stream', forever],
    ['resources/get.html', 'text/html; charset=utf-8', 'public, max-age=300'],
    ['resources/get.js', 'text/javascript; charset=utf-8', 'public, max-age=300'],
  ]) {
    const n = await put(c, 'download/' + path.basename(f), f, type, cache);
    console.log('R2:', path.basename(f), Math.round(n / 1048576), 'MB');
  }
  const h = await fetch(`${c.public}/download/${exe}`, { method: 'HEAD' });
  const tag = (h.headers.get('etag') ?? '').replace(/"/g, '');
  if (!h.ok || +(h.headers.get('content-length') ?? 0) !== fs.statSync(files[0]).size || (tag && tag !== md5(files[0])))
    throw new Error(
      `R2 does not give back the installer that went up (${h.status}, ${h.headers.get('content-length')}, ${tag})`,
    );
  await put(c, 'download/latest.yml', files[2], 'text/yaml; charset=utf-8', 'no-cache');
  console.log('R2: latest.yml', version);
  const all = await list(c, 'download/JustChat-Setup-'),
    old = (ext, keep) =>
      all
        .filter(o => o.key.endsWith(ext))
        .sort((a, b) => b.at - a.at)
        .slice(keep);
  for (const o of [...old('.exe', 3), ...old('.blockmap', 8)]) {
    await del(c, o.key);
    console.log('R2: removed', o.key);
  }
}
