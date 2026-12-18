'use client';

import { Download, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

/** Baixa o .xlsx com os filtros atuais (o servidor do Next repassa o token do cookie à API). */
export function BotaoExportar({ query }: { query: string }) {
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function exportar() {
    setBaixando(true);
    setErro(null);
    try {
      const resposta = await fetch(`/api/solicitacoes/exportar${query ? `?${query}` : ''}`);
      if (!resposta.ok) {
        const corpo = (await resposta.json().catch(() => null)) as { mensagem?: string } | null;
        setErro(corpo?.mensagem ?? 'Não foi possível exportar agora. Tente novamente.');
        return;
      }
      const nome = /filename="?([^";]+)"?/.exec(resposta.headers.get('content-disposition') ?? '')?.[1] ?? 'solicitacoes.xlsx';
      const url = URL.createObjectURL(await resposta.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = nome;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setErro('Sem conexão com o servidor. Verifique sua internet e tente novamente.');
    } finally {
      setBaixando(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" onClick={exportar} disabled={baixando} className="min-h-11">
        {baixando ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
        {baixando ? 'Gerando…' : 'Exportar Excel'}
      </Button>
      {erro && (
        <Alert variant="destructive" role="alert" className="max-w-md">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
