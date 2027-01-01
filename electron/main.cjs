const { app, BrowserWindow, ipcMain, net, protocol, session, shell } = require('electron')
const { execFile } = require('node:child_process')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const DIST = path.join(__dirname, '..', 'dist')
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

// Ouvre la fenêtre du scanner Windows (WIA) et rend l'image en JPEG.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
$jpeg = '{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}'
$image = (New-Object -ComObject WIA.CommonDialog).ShowAcquireImage(1, 0, 131072, $jpeg)
if ($null -eq $image) { exit 0 }
$p = New-Object -ComObject WIA.ImageProcess
$p.Filters.Add($p.FilterInfos.Item('Convert').FilterID)
$p.Filters.Item(1).Properties.Item('FormatID').Value = $jpeg
$p.Apply($image).SaveFile($env:CABINET_SCAN)
`
ipcMain.handle('scanner', async () => {
  if (process.platform !== 'win32') throw new Error('Le scanner n’est disponible que sous Windows')
  const dossier = await fs.mkdtemp(path.join(os.tmpdir(), 'cabinet-'))
  const fichier = path.join(dossier, 'scan.jpg')
  try {
    await new Promise((ok, ko) => execFile('powershell.exe',
      ['-NoProfile', '-STA', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
      { env: { ...process.env, CABINET_SCAN: fichier }, windowsHide: true },
      (e) => (e ? ko(new Error('Scanner introuvable ou occupé. Vérifiez qu’il est allumé et branché.')) : ok())))
    return await fs.readFile(fichier).catch((e) => { if (e.code === 'ENOENT') return null; throw e })
  } finally {
    await fs.rm(dossier, { recursive: true, force: true })
  }
})

// Seuls le code livré et Supabase sont autorisés : rien ne peut partir ailleurs.
const CSP = ["default-src 'none'", "script-src 'self' blob: 'wasm-unsafe-eval'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:", "media-src 'self' blob:", "font-src 'self'", "frame-src blob:", "connect-src 'self' blob: data: https://*.supabase.co", "base-uri 'none'", "form-action 'none'"].join('; ')

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_, p, ok) => ok(['media', 'notifications', 'fullscreen', 'screen-wake-lock'].includes(p)))
  protocol.handle('app', async (req) => {
    const f = path.join(DIST, decodeURIComponent(new URL(req.url).pathname))
    if (!f.startsWith(DIST + path.sep)) return new Response('Interdit', { status: 403 })
    const r = await net.fetch(pathToFileURL(f).toString())
    const headers = new Headers(r.headers)
    headers.set('Content-Security-Policy', CSP)
    return new Response(r.body, { status: r.status, headers })
  })
  const w = new BrowserWindow({
    width: 1280, height: 820, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, plugins: true },
  })
  w.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' } })
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.loadURL('app://cabinet/index.html')
})
app.on('window-all-closed', () => app.quit())
