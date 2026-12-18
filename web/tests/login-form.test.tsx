import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginForm } from '@/components/login-form';

const replace = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh }) }));

const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
});

function resposta(status: number, corpo: unknown) {
  return Promise.resolve(new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } }));
}

async function preencher(email: string, senha: string) {
  const user = userEvent.setup();
  if (email) await user.type(screen.getByLabelText('E-mail'), email);
  if (senha) await user.type(screen.getByLabelText('Senha'), senha);
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
  return user;
}

describe('LoginForm — validação', () => {
  it('campos vazios mostram mensagens claras e não chamam a API', async () => {
    render(<LoginForm />);
    await preencher('', '');
    expect(await screen.findByText('Informe o e-mail.')).toBeInTheDocument();
    expect(screen.getByText('Informe a senha.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('e-mail inválido é recusado antes de enviar e o campo fica marcado como inválido', async () => {
    render(<LoginForm />);
    await preencher('isto-nao-e-email', 'Seed@123');
    expect(await screen.findByText('Informe um e-mail válido.')).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('E-mail')).toHaveAccessibleDescription('Informe um e-mail válido.');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('LoginForm — credenciais', () => {
  it('credenciais incorretas mostram o erro devolvido pelo servidor e não navegam', async () => {
    fetchMock.mockReturnValue(resposta(401, { mensagem: 'E-mail ou senha incorretos.' }));
    render(<LoginForm />);
    await preencher('alice@flowdesk.local', 'errada');
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos.');
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
  });

  it('login com sucesso envia JSON ao route handler e vai para /solicitacoes', async () => {
    fetchMock.mockReturnValue(resposta(200, { usuario: { nome: 'Alice' } }));
    render(<LoginForm />);
    await preencher('  alice@flowdesk.local ', 'Seed@123');

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/solicitacoes'));
    expect(refresh).toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/auth/login');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ email: 'alice@flowdesk.local', senha: 'Seed@123' });
  });

  it('falha de rede mostra mensagem amigável', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<LoginForm />);
    await preencher('alice@flowdesk.local', 'Seed@123');
    expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o servidor');
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('LoginForm — avisos e demonstração', () => {
  it('mostra o aviso quando a sessão expirou', () => {
    render(<LoginForm sessaoExpirada />);
    expect(screen.getByRole('status')).toHaveTextContent('Sua sessão expirou');
  });

  it('não mostra o aviso nem o quadro de demonstração por padrão', () => {
    render(<LoginForm />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText('Usuários de demonstração')).not.toBeInTheDocument();
  });

  it('modo demo: clicar em um perfil preenche e-mail e senha', async () => {
    render(<LoginForm modoDemo />);
    expect(screen.getByText('Usuários de demonstração')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: /^Compras.*carol@flowdesk\.local$/ }));
    expect(screen.getByLabelText('E-mail')).toHaveValue('carol@flowdesk.local');
    expect(screen.getByLabelText('Senha')).toHaveValue('Seed@123');
  });

  it('modo demo lista um usuário de cada perfil', () => {
    render(<LoginForm modoDemo />);
    for (const perfil of ['Solicitante', 'Gestor', 'Compras', 'Financeiro', 'Administrador']) {
      expect(screen.getByRole('button', { name: new RegExp(`^${perfil}`) })).toBeInTheDocument();
    }
  });
});
