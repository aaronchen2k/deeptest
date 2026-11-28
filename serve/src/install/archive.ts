import { createWriteStream } from 'node:fs';
import { chmod, mkdir, symlink } from 'node:fs/promises';
import { dirname, posix } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import yauzl, { type Entry, type ZipFile } from 'yauzl';

export function isSafeArchivePath(value: string): boolean {
  const normalized = posix.normalize(value.replace(/\\/g, '/'));
  return (
    normalized !== '.' &&
    normalized !== '..' &&
    !normalized.startsWith('../') &&
    !normalized.startsWith('/') &&
    !/^[A-Za-z]:/.test(normalized) &&
    !normalized.split('/').includes('..') &&
    !normalized.includes('\0')
  );
}

export async function extractZip(
  archivePath: string,
  destination: string,
): Promise<void> {
  await mkdir(destination, { recursive: true });
  const zip = await openZip(archivePath);
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown): void => {
      if (settled) return;
      settled = true;
      zip.close();
      if (error) reject(error);
      else resolve();
    };
    zip.on('error', (error) => finish(error));
    zip.on('end', () => finish());
    zip.on('entry', (entry) => {
      void extractEntry(zip, entry, destination)
        .then(() => zip.readEntry())
        .catch((error: unknown) => finish(error));
    });
    zip.readEntry();
  });
}

function openZip(path: string): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(
      path,
      { lazyEntries: true, validateEntrySizes: true },
      (error, zip) => {
        if (error) reject(error);
        else if (!zip) reject(new Error('无法读取安装包'));
        else resolve(zip);
      },
    );
  });
}

async function extractEntry(
  zip: ZipFile,
  entry: Entry,
  destination: string,
): Promise<void> {
  if (!isSafeArchivePath(entry.fileName)) {
    throw new Error(`安装包包含非法路径：${entry.fileName}`);
  }
  const relative = posix.normalize(entry.fileName.replace(/\\/g, '/'));
  const target = `${destination}/${relative}`;
  if (entry.fileName.endsWith('/')) {
    await mkdir(target, { recursive: true });
    return;
  }
  await mkdir(dirname(target), { recursive: true });
  const mode = entryMode(entry);
  if (mode !== null && (mode & 0o170000) === 0o120000) {
    const linkTarget = (await readEntry(zip, entry)).toString('utf8');
    if (!isSafeArchivePath(linkTarget)) {
      throw new Error(`安装包包含非法链接：${entry.fileName}`);
    }
    await symlink(linkTarget, target);
    return;
  }
  await pipeline(await readStream(zip, entry), createWriteStream(target));
  if (mode !== null) {
    await chmod(target, mode & 0o777);
  } else if (process.platform !== 'win32') {
    await chmod(target, 0o644);
  }
}

function entryMode(entry: Entry): number | null {
  const mode = (entry.externalFileAttributes >>> 16) & 0xffff;
  return mode === 0 ? null : mode;
}

function readEntry(zip: ZipFile, entry: Entry): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error) {
        reject(error);
        return;
      }
      if (!stream) {
        reject(new Error(`无法读取安装包条目：${entry.fileName}`));
        return;
      }
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('error', reject);
      stream.on('end', () => resolve(Buffer.concat(chunks)));
    });
  });
}

function readStream(zip: ZipFile, entry: Entry): Promise<Readable> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error) reject(error);
      else if (!stream) {
        reject(new Error(`无法读取安装包条目：${entry.fileName}`));
      } else {
        resolve(stream);
      }
    });
  });
}
