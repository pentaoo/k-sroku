import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import sharp from 'sharp'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const read = (p) => fs.readFileSync(p, 'utf8')
const dest = 'docs/'
const version = JSON.parse(read('package.json')).version
const write = (p, x) => fs.writeFileSync(dest + p, x)
const raw = process.argv.includes('--raw')
fs.mkdirSync(dest, { recursive: true })
const names = `menu chevron-down sun calendar-days layers notebook history search download settings circle-x plus chevron-right chevron-left sparkles check ellipsis calendar-clock calendar-plus zap play lightbulb arrow-up-right calendar-arrow-down notebook-pen mic arrow-up list-filter check-check inbox x refresh-cw pencil trash-2 hard-drive database clock upload messages-square smartphone timer circle-check mail square file-text chevrons-up-down`
const icons = {}
for (const name of names.split(' ')) {
  const svg = read('node_modules/lucide-static/icons/' + name + '.svg')
  icons[name] = svg
    .slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.indexOf('</svg>'))
    .replace(/\s{2,}/g, ' ')
    .trim()
}
const config = {
  charset: 'utf8',
  minify: !raw,
  write: false,
  bundle: true,
  legalComments: 'none',
  target: ['chrome100', 'safari16', 'firefox110'],
}
const js = (
  await build({
    ...config,
    entryPoints: ['web/app.js'],
    define: { VERSION: JSON.stringify(version) },
    plugins: [
      {
        name: 'symbols',
        setup(ctx) {
          ctx.onResolve({ filter: /^icon-map$/ }, () => ({ namespace: 'symbols', path: 'lucide' }))
          ctx.onLoad({ filter: /.*/, namespace: 'symbols' }, () => ({
            contents: JSON.stringify(icons),
            loader: 'json',
          }))
        },
      },
    ],
  })
).outputFiles[0].text
const css = (await build({ ...config, entryPoints: ['web/style.css'], external: ['*.woff2', '*.svg'] }))
  .outputFiles[0].text
write('app.js', js)
write('style.css', css)
for (const [name, alphabet] of [
  ['ru', 'cyrillic'],
  ['latin', 'latin'],
]) {
  write(
    name + '.woff2',
    fs.readFileSync(
      'node_modules/@fontsource-variable/onest/files/onest-' + alphabet + '-wght-normal.woff2',
    ),
  )
}
for (const file of ['index.html', 'logo.svg', 'flight.svg', 'mobile.svg', 'app.webmanifest'])
  write(file, read('web/' + file))
const logo = read('web/logo.svg').split('none">')[1].split('</svg>')[0]
for (const size of [192, 512, 0]) {
  const n = size || 512,
    scale = size ? 6.1 : 5
  const svg =
    '<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><rect width="512" height="512" fill="#f0f6ff"/><g transform="translate(' +
    (256 - scale * 32) +
    ' ' +
    (256 - scale * 32) +
    ') scale(' +
    scale +
    ')" fill="none">' +
    logo +
    '</g></svg>'
  write(
    size ? 'icon-' + size + '.png' : 'maskable.png',
    await sharp(Buffer.from(svg)).resize(n).png({ palette: true }).toBuffer(),
  )
}
write(
  'licenses.txt',
  read('node_modules/lucide-static/LICENSE') +
    '\n\n' +
    read('node_modules/@fontsource-variable/onest/LICENSE'),
)
write('.nojekyll', '')
const files = [
  'index.html',
  'app.js',
  'style.css',
  'ru.woff2',
  'latin.woff2',
  'logo.svg',
  'flight.svg',
  'mobile.svg',
  'app.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'maskable.png',
]
const hash = createHash('sha256')
for (const f of files) hash.update(fs.readFileSync(dest + f))
write(
  'sw.js',
  'const CACHE="ks-v1-' +
    hash.digest('hex').slice(0, 16) +
    '",FILES=' +
    JSON.stringify(files) +
    ';\n' +
    read('web/sw.js'),
)
// The download opens with no server, no external assets and no network calls.
const data = (file, mime) =>
  'data:' + mime + ';base64,' + fs.readFileSync(dest + file).toString('base64')
const style = css.replace(
  /url\(["']?(?:\.\/)?([\w.-]+)["']?\)/g,
  (_, f) => 'url("' + data(f, f.endsWith('svg') ? 'image/svg+xml' : 'font/woff2') + '")',
)
let offline = read('web/index.html')
  .replace(/  <link [^>]+>\n/g, '')
  .replace(/  <script [^>]+><\/script>/, '<style>' + style + '</style>')
  .replace('</body>', () => '<script>' + js.replaceAll('</script', '<\\/script') + '</script></body>')
fs.mkdirSync('dist', { recursive: true })
fs.writeFileSync(
  'dist/K-sroku.html',
  offline.replace(
    '</html>',
    () => '<!--\n' + read(dest + 'licenses.txt').replaceAll('--', '—') + '\n-->\n</html>',
  ),
)
console.log(
  'К сроку ' +
    version +
    ' · JS ' +
    js.length +
    ' · CSS ' +
    css.length +
    ' · ' +
    files.length +
    ' файлов в кэше',
)
