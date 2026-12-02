import { spawn } from 'node:child_process';
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
export interface TarResult {
    code: number;
    stdout: string;
    stderr: string;
}
export class TarError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'TarError';
    }
}
let available: boolean | null = null;
export function tarAvailable(): boolean {
    if (available !== null)
        return available;
    try {
        const probe = spawnSync('tar', ['--version'], { encoding: 'utf8', timeout: 5000 });
        available = !probe.error && probe.status === 0;
    }
    catch {
        available = false;
    }
    return available;
}
function assertTar(): void {
    if (!tarAvailable()) {
        throw new TarError('系统未提供 tar 命令（Windows 需 10+ 自带 tar.exe，Linux 需 tar 包），无法打包 / 解包备份');
    }
}
export function runTar(args: string[], cwd: string, maxBuffer = 8 * 1024 * 1024): Promise<TarResult> {
    assertTar();
    return new Promise<TarResult>((resolve, reject) => {
        const child = spawn('tar', args, { cwd, windowsHide: true });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk: Buffer) => {
            if (stdout.length < maxBuffer)
                stdout += chunk.toString('utf8');
        });
        child.stderr.on('data', (chunk: Buffer) => {
            if (stderr.length < maxBuffer)
                stderr += chunk.toString('utf8');
        });
        child.on('error', (error) => reject(new TarError(`无法运行 tar：${error.message}`)));
        child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
    });
}
export async function listArchive(archivePath: string, cwd: string): Promise<string[]> {
    const result = await runTar(['-tzf', archivePath], cwd);
    if (result.code !== 0) {
        throw new TarError(`备份包无法读取：${result.stderr.trim() || `tar 退出码 ${result.code}`}`);
    }
    return result.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
}
export async function createArchive(archivePath: string, dir: string): Promise<void> {
    const result = await runTar(['-czf', archivePath, '.'], dir);
    if (result.code !== 0) {
        throw new TarError(`打包失败：${result.stderr.trim() || `tar 退出码 ${result.code}`}`);
    }
}
export async function extractArchive(archivePath: string, destDir: string): Promise<void> {
    const result = await runTar(['-xzf', archivePath], destDir);
    if (result.code !== 0) {
        throw new TarError(`解包失败：${result.stderr.trim() || `tar 退出码 ${result.code}`}`);
    }
}
export function assertSafeEntries(entries: string[]): void {
    for (const entry of entries) {
        const normalized = entry.replace(/\\/g, '/');
        const segments = normalized.split('/');
        const unsafe = normalized.startsWith('/') ||
            /^[A-Za-z]:/.test(normalized) ||
            segments.some((segment) => segment === '..');
        if (unsafe) {
            throw new TarError(`备份包包含非法路径，已拒绝导入：${entry}`);
        }
    }
}
export function measureDir(dir: string): {
    bytes: number;
    files: number;
} {
    let bytes = 0;
    let files = 0;
    let entries: Array<{
        name: string;
        isDirectory(): boolean;
    }> = [];
    try {
        entries = readdirSync(dir, { withFileTypes: true }) as unknown as typeof entries;
    }
    catch {
        return { bytes, files };
    }
    for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            const nested = measureDir(full);
            bytes += nested.bytes;
            files += nested.files;
        }
        else {
            try {
                bytes += statSync(full).size;
                files += 1;
            }
            catch {
            }
        }
    }
    return { bytes, files };
}
