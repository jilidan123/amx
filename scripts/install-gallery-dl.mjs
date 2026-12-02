#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const PY_VERSION = process.env.AMBER_PY_VERSION ?? '3.12.8';
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pyRoot = join(repoRoot, '.tools', 'python');
const dlDir = join(repoRoot, '.tools', 'dl');
const pyExe = join(pyRoot, 'python.exe');
const galleryExe = join(pyRoot, 'Scripts', 'gallery-dl.exe');
const force = process.argv.includes('--force');
const isWindows = process.platform === 'win32';
const log = (msg) => console.log(`[gallery-dl] ${msg}`);
function run(cmd, args, label) {
    const result = spawnSync(cmd, args, { stdio: 'inherit', cwd: repoRoot });
    if (result.error)
        throw Object.assign(new Error(`${label} 失败: ${result.error.message}`), { cause: result.error });
    if (result.status !== 0)
        throw new Error(`${label} 失败，退出码 ${result.status}`);
}
async function download(url, dest) {
    if (existsSync(dest)) {
        log(`已存在，跳过下载: ${dest}`);
        return;
    }
    log(`下载 ${url}`);
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok)
        throw new Error(`下载失败 HTTP ${res.status}: ${url}`);
    await mkdir(dirname(dest), { recursive: true });
    const file = createWriteStream(dest);
    const body = res.body;
    if (!body)
        throw new Error(`响应体为空: ${url}`);
    for await (const chunk of body)
        file.write(chunk);
    await new Promise((ok, fail) => file.end((err) => (err ? fail(err) : ok())));
    log(`已保存 ${dest} (${(res.headers.get('content-length') ?? '?')} bytes)`);
}
function extractZip(zipPath, destDir) {
    log(`解压到 ${destDir}`);
    const tar = spawnSync('tar', ['-xf', zipPath, '-C', destDir], { stdio: 'inherit' });
    if (!tar.error && tar.status === 0)
        return;
    const ps = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${destDir}' -Force`], { stdio: 'inherit' });
    if (ps.status !== 0)
        throw new Error('解压失败：tar 与 Expand-Archive 都不可用');
}
async function main() {
    if (!isWindows) {
        log('非 Windows 平台，请直接用系统 pipx / pip 安装：pipx install gallery-dl');
        return;
    }
    if (existsSync(galleryExe) && !force) {
        log(`已安装: ${galleryExe}（加 --force 可升级）`);
        return;
    }
    await mkdir(dlDir, { recursive: true });
    const zipPath = join(dlDir, `python-${PY_VERSION}-embed-amd64.zip`);
    await download(`https://www.python.org/ftp/python/${PY_VERSION}/python-${PY_VERSION}-embed-amd64.zip`, zipPath);
    await mkdir(pyRoot, { recursive: true });
    if (!existsSync(pyExe))
        extractZip(zipPath, pyRoot);
    const pth = join(pyRoot, `python${PY_VERSION.split('.').slice(0, 2).join('')}._pth`);
    await writeFile(pth, 'python312.zip\n.\nLib\\site-packages\n\nimport site\n', 'utf8');
    log(`已启用 site-packages: ${pth}`);
    const getPip = join(dlDir, 'get-pip.py');
    await download('https://bootstrap.pypa.io/get-pip.py', getPip);
    run(pyExe, [getPip, '--no-warn-script-location'], '安装 pip');
    run(pyExe, ['-m', 'pip', 'install', '--no-warn-script-location', '--disable-pip-version-check', '--upgrade', 'gallery-dl'], '安装 gallery-dl');
    const version = spawnSync(galleryExe, ['--version'], { encoding: 'utf8' });
    log(`完成: ${galleryExe} → ${(version.stdout ?? '').trim() || '版本未知'}`);
    log('服务端下次启动会自动使用这个可执行文件（无需设置 GALLERY_DL_BIN）。');
}
main().catch((error) => {
    console.error(`[gallery-dl] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
});
