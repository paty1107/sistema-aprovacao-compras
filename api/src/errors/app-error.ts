/**
 * Erro de negócio com status HTTP. Lançado pelos services e convertido em
 * resposta JSON pelo middleware de erros.
 */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly codigo: string = 'ERRO',
    public readonly detalhes?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
