import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
type Phone = {
  identifier: string
  hardwareProperties: { deviceType: string; reality: string; udid: string; marketingName: string }
  connectionProperties: { pairingState: string }
  deviceProperties: { name: string; developerModeStatus: string }
}
async function devices() {
  const dir = await mkdtemp(join(tmpdir(), 'roam-devices-'))
  try {
    const file = join(dir, 'list.json')
    await run('/usr/bin/xcrun', ['devicectl', 'list', 'devices', '--json-output', file], {
      timeout: 20000,
    })
    const all: Phone[] = JSON.parse(await readFile(file, 'utf8')).result.devices
    return all.filter(
      (d) =>
        d.hardwareProperties.reality === 'physical' &&
        d.hardwareProperties.deviceType === 'iPhone' &&
        d.connectionProperties.pairingState === 'paired',
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
export async function installTargets() {
  return (await devices()).map((d) => ({
    id: d.identifier,
    name: d.deviceProperties.name + ' · ' + d.hardwareProperties.marketingName,
    enabled: d.deviceProperties.developerModeStatus === 'enabled',
  }))
}

async function signingTeam() {
  const override = process.env.PASCAL_IOS_TEAM
  if (override && /^[A-Z0-9]{10}$/.test(override)) return override
  const dir = join(homedir(), 'Library/Developer/Xcode/UserData/Provisioning Profiles')
  const teams = new Set<string>()
  for (const name of await readdir(dir).catch(() => [])) {
    if (!name.endsWith('.mobileprovision')) continue
    const { stdout } = await run('/usr/bin/security', ['cms', '-D', '-i', join(dir, name)]).catch(
      () => ({ stdout: '' }),
    )
    const team = stdout.match(
      /<key>TeamIdentifier<\/key>\s*<array>\s*<string>([A-Z0-9]{10})<\/string>/,
    )?.[1]
    if (team) teams.add(team)
  }
  return teams.size === 1 ? [...teams][0] : undefined
}

let busy = false
export async function installRoam(id: string) {
  if (busy) return '正在安装，请稍候'
  busy = true
  try {
    const phone = (await devices()).find((d) => d.identifier === id)
    if (phone?.deviceProperties.developerModeStatus !== 'enabled')
      return '请连接并信任 Mac，在 iPhone 上启用开发者模式'
    const team = await signingTeam()
    if (!team) return '请在 Xcode 中设置签名团队，或在启动时指定 PASCAL_IOS_TEAM'
    const cwd = [
      resolve(process.cwd(), '../roam-ios'),
      resolve(process.cwd(), 'apps/roam-ios'),
    ].find((p) => existsSync(join(p, 'Roam.xcodeproj')))
    if (!cwd) return '未找到栎庭漫游 Xcode 工程'
    const build = join(homedir(), 'Library/Caches/OakRoam', team)
    try {
      await run(
        '/usr/bin/xcodebuild',
        [
          '-quiet',
          '-project',
          'Roam.xcodeproj',
          '-scheme',
          'Roam',
          '-configuration',
          'Release',
          '-destination',
          'id=' + phone.hardwareProperties.udid,
          '-derivedDataPath',
          build,
          '-allowProvisioningUpdates',
          '-allowProvisioningDeviceRegistration',
          'DEVELOPMENT_TEAM=' + team,
          'build',
        ],
        { cwd, timeout: 300000, maxBuffer: 8 * 1024 * 1024 },
      )
    } catch {
      return '签名或构建失败，请在 Xcode 检查开发账号、设备配对及签名名额'
    }
    await run(
      '/usr/bin/xcrun',
      [
        'devicectl',
        'device',
        'install',
        'app',
        '--device',
        phone.identifier,
        join(build, 'Build/Products/Release-iphoneos/Roam.app'),
      ],
      { timeout: 90000 },
    )
    return '已安装，请在手机点「打开 App」'
  } catch {
    return '请解锁 iPhone，检查 Mac 上的 Xcode 和配对后重试'
  } finally {
    busy = false
  }
}
