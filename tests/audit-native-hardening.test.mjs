import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (relative) => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8')

const mainBlood = read('desktop/main.blood')
const desktopReadme = read('desktop/README.md')
const buildDesktop = read('scripts/build-desktop.mjs')
const mainActivity = read('android/src/com/xiaohuangbo/deepseekunrestricted/MainActivity.java')
const localServer = read('android/src/com/xiaohuangbo/deepseekunrestricted/LocalServer.java')
const netProxy = read('src/services/nanovm/netProxy.ts')
const rootBuild = read('构建APK.sh')
const androidBuild = read('android/build-apk.sh')
const releaseWorkflow = read('.github/workflows/release-apk.yml')

/** 2.7.83 统一的 versionCode 公式：主*1000000 + 次*1000 + 修订 */
const versionCode = (version) => {
  const [major, minor, patch] = version.split('.').map((part) => Number.parseInt(part, 10))
  return major * 1_000_000 + minor * 1_000 + patch
}

const bashCode = (version) =>
  Number(
    execFileSync(
      'bash',
      [
        '-c',
        'IFS=. read -r MAJOR MINOR PATCH <<< "$V"; echo $((10#$MAJOR * 1000000 + 10#$MINOR * 1000 + 10#$PATCH))',
      ],
      { env: { ...process.env, V: version }, encoding: 'utf8' }
    ).trim()
  )

const awkCode = (version) =>
  Number(
    execFileSync(
      'awk',
      ['-F.', '{ printf "%d", ($1 + 0) * 1000000 + ($2 + 0) * 1000 + ($3 + 0) }'],
      { input: version, encoding: 'utf8' }
    ).trim()
  )

test('versionCode 公式单调递增且不再撞号', () => {
  assert.equal(versionCode('2.7.82'), 2_007_082)
  assert.equal(versionCode('2.7.83'), 2_007_083)
  assert.equal(versionCode('2.8.0'), 2_008_000)
  assert.equal(versionCode('2.10.0'), 2_010_000)
  assert.notEqual(versionCode('2.9.10'), versionCode('2.10.0'))

  const ladder = ['2.7.82', '2.7.83', '2.8.0', '2.9.10', '2.10.0'].map(versionCode)
  for (let index = 1; index < ladder.length; index += 1) {
    assert.ok(ladder[index] > ladder[index - 1], '版本升级必须让 versionCode 变大')
  }
  // 旧公式（主*100+次*10+修订）在 2.8.0 会倒退：这里锁死「不能退回旧公式」
  assert.ok(versionCode('2.8.0') > versionCode('2.7.82'))
  // Android versionCode 上限 2100000000
  assert.ok(versionCode('2.10.0') < 2_100_000_000)
})

test('三处 versionCode 公式一致：脚本与 CI 校验用同一条', () => {
  assert.match(rootBuild, /10#\$MAJOR \* 1000000 \+ 10#\$MINOR \* 1000 \+ 10#\$PATCH/)
  assert.match(releaseWorkflow, /10#\$MAJOR \* 1000000 \+ 10#\$MINOR \* 1000 \+ 10#\$PATCH/)
  assert.match(
    androidBuild,
    /\(\$1 \+ 0\) \* 1000000 \+ \(\$2 \+ 0\) \* 1000 \+ \(\$3 \+ 0\)/
  )
  for (const source of [rootBuild, androidBuild, releaseWorkflow]) {
    assert.doesNotMatch(source, /\* 100 \+ (10#)?\$?M?INOR \* 10/, '旧公式必须彻底移除')
  }
  for (const version of ['2.7.82', '2.8.0', '2.9.10', '2.10.0']) {
    assert.equal(bashCode(version), versionCode(version), `bash 公式 ${version}`)
    assert.equal(awkCode(version), versionCode(version), `awk 公式 ${version}`)
  }
})

test('桌面端默认端口固定，被占用时报错并提示 --port（不静默换端口）', () => {
  assert.match(mainBlood, /pub const DEFAULT_PORT: u16 = 18766u16/)
  assert.match(mainBlood, /@cli\.Command\(default: "18766"/)
  assert.doesNotMatch(mainBlood, /@cli\.Command\(default: "0"/)
  assert.match(mainBlood, /listen_failed_message\(port\)/)
  assert.match(mainBlood, /--port <PORT>/)
  assert.match(mainBlood, /不会自动换端口/)
  assert.match(desktopReadme, /\| `--port <PORT>` \| `18766` \|/)
  assert.match(buildDesktop, /--port <PORT>[^\n]*18766/)
})

test('Android 端口接管必须走私有密钥握手，响应体里的 nanovm-app 不再算数', () => {
  assert.match(localServer, /HANDSHAKE_PATH = "\/__nanovm\/handshake"/)
  assert.match(localServer, /MessageDigest\.getInstance\("SHA-256"\)/)
  assert.match(localServer, /constantTimeEquals\(expected, answer\)/)
  assert.match(localServer, /getFilesDir\(\), HANDSHAKE_FILE/)
  // 探针只认握手应答：不能再靠「响应体含 nanovm-app」判定
  assert.doesNotMatch(localServer, /\.contains\("nanovm-app"\)/)
  assert.doesNotMatch(localServer, /\/index\.html"\)\.openConnection/)
})

test('代理 token 不再写进被服务的 HTML，改为宿主注入 JS 上下文', () => {
  assert.doesNotMatch(localServer, /nanovm-proxy/)
  // 非机密的 nanovm-app 标记必须保留（opfs.ts / update.ts 依赖）
  assert.match(localServer, /nanovm-app/)
  assert.match(mainActivity, /window\.__nanovmToken=/)
  const started = mainActivity.match(/public void onPageStarted\([\s\S]*?\n {12}\}/)
  const finished = mainActivity.match(/public void onPageFinished\([\s\S]*?\n {12}\}/)
  assert.ok(started && finished, 'onPageStarted / onPageFinished 必须存在')
  assert.match(started[0], /injectProxyToken\(view\)/)
  assert.match(finished[0], /injectProxyToken\(view\)/)
  // 前端只读 window.__nanovmToken，读不到就降级（不再读 meta）
  assert.match(netProxy, /window\.__nanovmToken/)
  assert.doesNotMatch(netProxy, /nanovm-proxy/)
})

test('AndroidDownload 桥：危险扩展名 / MIME 硬拦截 + 落盘前系统确认', () => {
  for (const extension of ['apk', 'exe', 'msi', 'bat', 'cmd', 'sh', 'jar', 'dex', 'so', 'scr']) {
    assert.match(mainActivity, new RegExp(`"${extension}"`), `必须拦截 .${extension}`)
  }
  assert.match(mainActivity, /application\/vnd\.android\.package-archive/)
  assert.match(mainActivity, /application\/x-msdownload/)
  assert.match(mainActivity, /isBlockedDownload\(safeName, safeMime\)/)
  assert.match(mainActivity, /confirmAndSave\(safeName, safeMime, bytes\)/)
  assert.match(mainActivity, /new AlertDialog\.Builder\(MainActivity\.this\)/)
  assert.match(mainActivity, /setMessage\("文件名：" \+ name \+ "\\n大小：" \+ humanSize\(bytes\.length\)\)/)
  // 保存必须发生在用户点「保存」之后
  const bridge = mainActivity.slice(
    mainActivity.indexOf('public void saveBase64'),
    mainActivity.indexOf('private static String sanitizeDownloadName')
  )
  assert.doesNotMatch(bridge, /saveToMediaStore\(/)
  assert.doesNotMatch(bridge, /new FileOutputStream/)
})
