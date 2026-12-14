/**
 * 统一测试入口：准备测试数据后依次运行八组断言测试。
 *
 * 订阅 / 迁移 / 异常路径三组测试读取 smoke/test.ics，该目录已被 .gitignore 忽略，
 * 所以每次运行前从 scripts/fixtures/test.ics 复制一份。
 *
 * 用法：npm test（会自动先构建，见 package.json 的 pretest）
 * 也可单独执行：node scripts/test-all.mjs
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SMOKE = join(ROOT, 'smoke')

if (!existsSync(join(ROOT, 'out', 'main', 'index.js'))) {
  console.error('✗ 未找到构建产物 out/main/index.js，请先运行 npm run build')
  process.exit(1)
}

mkdirSync(SMOKE, { recursive: true })
copyFileSync(join(ROOT, 'scripts', 'fixtures', 'test.ics'), join(SMOKE, 'test.ics'))

const suites = [
  ['订阅', 'scripts/test-subscribe.mjs'],
  ['迁移', 'scripts/test-migrate.mjs'],
  ['异常路径', 'scripts/test-edge.mjs'],
  ['双设备同步', 'scripts/test-sync.mjs'],
  ['全局搜索', 'scripts/test-search.mjs'],
  ['搜索筛选', 'scripts/test-search-filters.mjs'],
  ['多日历分类', 'scripts/test-categories.mjs'],
  ['稍后提醒', 'scripts/test-snooze.mjs']
]

const failed = []
for (const [name, script] of suites) {
  console.log(`\n=== ${name}测试（${script}）===`)
  const r = spawnSync(process.execPath, [script], {
    cwd: ROOT,
    stdio: 'inherit',
    // 单个套件卡住时不要让整个 CI 一直挂到作业超时
    timeout: 300000,
    killSignal: 'SIGKILL'
  })
  if (r.error) {
    console.error(
      r.error.code === 'ETIMEDOUT'
        ? `✗ ${name}测试超时（超过 5 分钟）`
        : `✗ ${name}测试未能启动：${r.error.message}`
    )
    failed.push(name)
  } else if (r.status !== 0) {
    failed.push(name)
  }
}

console.log('\n=== 汇总 ===')
if (failed.length === 0) {
  console.log('✓ 八组测试全部通过')
  process.exit(0)
}
console.log(`✗ 失败 ${failed.length} 组：${failed.join('、')}`)
process.exit(1)
