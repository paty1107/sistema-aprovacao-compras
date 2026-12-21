import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import type { Readable } from 'node:stream';
import { ANEXO_QUANTIDADE_MAXIMA, ANEXO_TAMANHO_MAXIMO, MENSAGENS_ANEXO } from '@flowdesk/contrato';
import { AppError } from '../errors/app-error.js';
import type { AnexoRepository } from '../repositories/anexo.repository.js';
import type { StorageService } from './storage.service.js';
import type { SolicitacaoService, UsuarioReq } from './solicitacao.service.js';


/** MIME detectado pelo conteúdo → extensão canônica de armazenamento */
const MIMES_PERMITIDOS = new Map<string, string>([
  ['application/pdf', 'pdf'],
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
]);

function sanitizarNome(nome: string): string {
  return basename(nome)
    .replace(/[^a-zA-Z0-9._\-\s()[\]]/g, '_')
    .replace(/\.{2,}/g, '.')
    .slice(0, 255) || 'arquivo';
}

export interface AnexoDownload {
  stream: Readable;
  nomeOriginal: string;
  mimeType: string;
  tamanhoBytes: number;
}

export interface AnexoService {
  upload(
    solicitacaoId: string,
    arquivo: { buffer: Buffer; originalname: string; size: number },
    usuario: UsuarioReq,
  ): Promise<unknown>;
  remover(solicitacaoId: string, anexoId: string, usuario: UsuarioReq): Promise<void>;
  download(solicitacaoId: string, anexoId: string, usuario: UsuarioReq): Promise<AnexoDownload>;
}

export function criarAnexoService(
  anexoRepo: AnexoRepository,
  solicitacaoService: SolicitacaoService,
  storage: StorageService,
): AnexoService {
  /** Verifica visibilidade e retorna a solicitação — lança 404 se invisível. */
  async function buscarComVisibilidade(solicitacaoId: string, usuario: UsuarioReq) {
    return (await solicitacaoService.buscarPorId(solicitacaoId, usuario)) as {
      etapaAtual: string;
      solicitanteId: string;
    };
  }

  return {
    async upload(solicitacaoId, arquivo, usuario) {
      // Visibilidade PRIMEIRO: quem não vê a solicitação recebe 404 antes de qualquer validação do arquivo.
      const sol = await buscarComVisibilidade(solicitacaoId, usuario);

      if (arquivo.size > ANEXO_TAMANHO_MAXIMO) {
        throw new AppError(422, MENSAGENS_ANEXO.tamanhoExcedido, 'TAMANHO_MAXIMO_EXCEDIDO');
      }

      // Detecta tipo pelo conteúdo (magic bytes) — extensão e Content-Type do cliente são ignorados
      const tipo = await fileTypeFromBuffer(arquivo.buffer);
      const ext = tipo ? MIMES_PERMITIDOS.get(tipo.mime) : undefined;
      if (!ext) {
        throw new AppError(422, MENSAGENS_ANEXO.tipoNaoPermitido, 'TIPO_ARQUIVO_NAO_PERMITIDO');
      }

      // Regras por perfil
      if (usuario.perfil === 'SOLICITANTE') {
        if (sol.solicitanteId !== usuario.id) throw new AppError(403, 'Sem permissão.', 'ACESSO_NEGADO');
        if (sol.etapaAtual !== 'RASCUNHO') throw new AppError(409, 'Solicitante só pode anexar em RASCUNHO.', 'ETAPA_INVALIDA_PARA_ANEXO');
      } else if (usuario.perfil === 'COMPRAS') {
        if (sol.etapaAtual !== 'COTACAO') throw new AppError(409, 'COMPRAS só pode anexar em COTACAO.', 'ETAPA_INVALIDA_PARA_ANEXO');
      } else if (!['ADMIN'].includes(usuario.perfil)) {
        throw new AppError(403, 'Perfil sem permissão para anexar arquivos.', 'ACESSO_NEGADO');
      }

      const contagem = await anexoRepo.contarPorSolicitacao(solicitacaoId);
      if (contagem >= ANEXO_QUANTIDADE_MAXIMA) {
        throw new AppError(422, MENSAGENS_ANEXO.limiteAtingido, 'QUANTIDADE_MAXIMA_ANEXOS');
      }

      const nomeOriginal = sanitizarNome(arquivo.originalname);
      const nomeArquivo = `${randomUUID()}.${ext}`;

      await storage.salvar(arquivo.buffer, nomeArquivo);

      try {
        return await anexoRepo.criar({
          solicitacaoId,
          nomeOriginal,
          nomeArquivo,
          mimeType: tipo!.mime,
          tamanhoBytes: arquivo.size,
          enviadoPorId: usuario.id,
        });
      } catch (err) {
        // Reverte o arquivo se o registro falhar
        await storage.remover(nomeArquivo).catch(() => undefined);
        throw err;
      }
    },

    async remover(solicitacaoId, anexoId, usuario) {
      const sol = await buscarComVisibilidade(solicitacaoId, usuario);

      if (usuario.perfil !== 'SOLICITANTE' || sol.solicitanteId !== usuario.id) {
        throw new AppError(403, 'Apenas o solicitante dono pode remover anexos.', 'ACESSO_NEGADO');
      }
      if (sol.etapaAtual !== 'RASCUNHO') {
        throw new AppError(409, 'Só é possível remover anexos em RASCUNHO.', 'ETAPA_INVALIDA_PARA_ANEXO');
      }

      const anexo = await anexoRepo.buscarPorId(anexoId);
      if (!anexo || anexo.solicitacaoId !== solicitacaoId) {
        throw new AppError(404, 'Anexo não encontrado.', 'ANEXO_NAO_ENCONTRADO');
      }

      await anexoRepo.remover(anexoId);
      await storage.remover(anexo.nomeArquivo).catch(() => undefined);
    },

    async download(solicitacaoId, anexoId, usuario) {
      // buscarComVisibilidade lança 404 se o usuário não pode ver a solicitação
      await buscarComVisibilidade(solicitacaoId, usuario);

      const anexo = await anexoRepo.buscarPorId(anexoId);
      if (!anexo || anexo.solicitacaoId !== solicitacaoId) {
        throw new AppError(404, 'Anexo não encontrado.', 'ANEXO_NAO_ENCONTRADO');
      }

      const stream = await storage.ler(anexo.nomeArquivo);
      return {
        stream,
        nomeOriginal: anexo.nomeOriginal,
        mimeType: anexo.mimeType,
        tamanhoBytes: anexo.tamanhoBytes,
      };
    },
  };
}
