import { createReadStream, promises as fsp } from 'node:fs';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

export interface StorageService {
  salvar(buffer: Buffer, nomeInterno: string): Promise<void>;
  ler(nomeInterno: string): Promise<Readable>;
  remover(nomeInterno: string): Promise<void>;
}

export function criarLocalStorageService(pastaBase: string): StorageService {
  return {
    async salvar(buffer, nomeInterno) {
      await fsp.mkdir(pastaBase, { recursive: true });
      await fsp.writeFile(join(pastaBase, nomeInterno), buffer);
    },

    async ler(nomeInterno) {
      // Verifica existência antes para lançar erro claro (não ENOENT genérico)
      await fsp.access(join(pastaBase, nomeInterno));
      return createReadStream(join(pastaBase, nomeInterno));
    },

    async remover(nomeInterno) {
      await fsp.unlink(join(pastaBase, nomeInterno));
    },
  };
}
