'use client';

import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { DemoUsuarios } from '@/components/demo-usuarios';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { loginSchema } from '@/lib/validacao';

interface Props {
  /** Mostra o aviso "sua sessão expirou" (vem de ?aviso=sessao-expirada). */
  sessaoExpirada?: boolean;
  /** Exibe o quadro de usuários de demonstração (NEXT_PUBLIC_MODO_DEMO=true). */
  modoDemo?: boolean;
}

type Erros = { email?: string; senha?: string };

export function LoginForm({ sessaoExpirada = false, modoDemo = false }: Props) {
  const router = useRouter();
  const idBase = useId();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erros, setErros] = useState<Erros>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function aoEnviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    setErroGeral(null);

    const validacao = loginSchema.safeParse({ email, senha });
    if (!validacao.success) {
      const campos = validacao.error.flatten().fieldErrors;
      setErros({ email: campos.email?.[0], senha: campos.senha?.[0] });
      return;
    }
    setErros({});
    setEnviando(true);

    try {
      const resposta = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validacao.data),
      });
      if (resposta.ok) {
        router.replace('/solicitacoes');
        router.refresh();
        return;
      }
      const corpo = (await resposta.json().catch(() => null)) as { mensagem?: string } | null;
      setErroGeral(corpo?.mensagem ?? 'Não foi possível entrar. Tente novamente.');
    } catch {
      setErroGeral('Sem conexão com o servidor. Verifique sua internet e tente novamente.');
    } finally {
      setEnviando(false);
    }
  }

  const idEmail = `${idBase}-email`;
  const idSenha = `${idBase}-senha`;

  return (
    <div className="space-y-5">
      {sessaoExpirada && (
        <Alert role="status">
          <AlertDescription>Sua sessão expirou. Entre novamente para continuar.</AlertDescription>
        </Alert>
      )}

      <form onSubmit={aoEnviar} noValidate className="space-y-4" aria-busy={enviando}>
        {erroGeral && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{erroGeral}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor={idEmail}>E-mail</Label>
          <Input
            id={idEmail}
            type="email"
            autoComplete="username"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={erros.email ? true : undefined}
            aria-describedby={erros.email ? `${idEmail}-erro` : undefined}
            className="h-11"
          />
          {erros.email && (
            <p id={`${idEmail}-erro`} className="text-sm text-destructive">
              {erros.email}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor={idSenha}>Senha</Label>
          <Input
            id={idSenha}
            type="password"
            autoComplete="current-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            aria-invalid={erros.senha ? true : undefined}
            aria-describedby={erros.senha ? `${idSenha}-erro` : undefined}
            className="h-11"
          />
          {erros.senha && (
            <p id={`${idSenha}-erro`} className="text-sm text-destructive">
              {erros.senha}
            </p>
          )}
        </div>

        <Button type="submit" className="h-11 w-full" disabled={enviando}>
          {enviando && <Loader2 className="animate-spin" aria-hidden="true" />}
          {enviando ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>

      {modoDemo && (
        <DemoUsuarios
          onSelecionar={(e, s) => {
            setEmail(e);
            setSenha(s);
            setErros({});
            setErroGeral(null);
          }}
        />
      )}
    </div>
  );
}
