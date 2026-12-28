import { mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export type StorageOwner = { token: string; pid: number; createdAt: number };
export type StorageOwnership = { token: string; root: string; lockPath: string };
export const STORAGE_LOCK_FILE = '.propietario.json';
export const LOCKED_MESSAGE = 'Carpeta en uso por otro servidor';

export function processIsAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM'; }
}

function parseOwner(text: string): StorageOwner | undefined {
  try {
    const value = JSON.parse(text);
    if (!value || typeof value.token !== 'string' || !value.token || !Number.isInteger(value.pid) || value.pid <= 0) return undefined;
    return { token: value.token, pid: value.pid, createdAt: Number.isFinite(value.createdAt) ? value.createdAt : 0 };
  } catch { return undefined; }
}

// Propietario exclusivo por raíz de reportes. Se crea con O_EXCL (flag "wx").
// Un bloqueo solo se recupera si el proceso propietario ya no existe; nunca por antigüedad.
export async function acquireStorageOwnership(workspaceRoot: string): Promise<StorageOwnership | undefined> {
  const root = path.resolve(workspaceRoot, 'reportes_historicos');
  const lockPath = path.join(root, STORAGE_LOCK_FILE);
  await mkdir(root, { recursive: true });
  const desired: StorageOwner = { token: randomUUID(), pid: process.pid, createdAt: Date.now() };
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await writeFile(lockPath, JSON.stringify(desired), { encoding: 'utf8', flag: 'wx' });
      return { token: desired.token, root, lockPath };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    let inspected: StorageOwner | undefined;
    try { inspected = parseOwner(await readFile(lockPath, 'utf8')); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; return undefined; }
    if (!inspected) return undefined; // Bloqueo ilegible o ambiguo: no se toca.
    if (inspected.pid === process.pid || processIsAlive(inspected.pid)) return undefined;
    // Propietario caído: apartar el archivo de forma atómica y verificar que sea el mismo inspeccionado.
    const aside = path.join(root, `.bloqueo-obsoleto-${randomUUID()}`);
    try { await rename(lockPath, aside); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error; }
    let moved: StorageOwner | undefined;
    try { moved = parseOwner(await readFile(aside, 'utf8')); } catch { moved = undefined; }
    if (!moved || moved.token !== inspected.token) {
      try { await rename(aside, lockPath); } catch { /* Se conserva aparte como evidencia; no se pisa a otro dueño. */ }
      return undefined;
    }
    await rm(aside, { force: true });
  }
  return undefined;
}

// Solo libera el bloqueo si el archivo sigue teniendo nuestro token.
export async function releaseStorageOwnership(ownership: StorageOwnership): Promise<boolean> {
  try {
    const current = parseOwner(await readFile(ownership.lockPath, 'utf8'));
    if (!current || current.token !== ownership.token) return false;
    await unlink(ownership.lockPath);
    return true;
  } catch { return false; }
}
