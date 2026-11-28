import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type PackageMetadata = {
  name?: string;
  version?: string;
};

export const serveRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function readPackageMetadata(): PackageMetadata {
  return JSON.parse(
    readFileSync(join(serveRoot, 'package.json'), 'utf8'),
  ) as PackageMetadata;
}

const packageMetadata = readPackageMetadata();
export const serveVersion = packageMetadata.version?.trim() || '0.0.0';
