'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Avisa antes de perder alterações não salvas.
 *  - Fechar/recarregar a aba: o evento `beforeunload` (o navegador mostra o próprio aviso; o texto não é personalizável).
 *  - Clicar em um link interno (menu, "voltar"...): o App Router não tem "bloqueio de navegação", então um listener de
 *    clique em fase de captura intercepta o link, e a tela mostra um diálogo para confirmar.
 * Limite conhecido: o botão "voltar" do navegador só é coberto pelo aviso de fechar a página, não pelo diálogo.
 */
export function useAvisoSaida(temAlteracoes: boolean) {
  const [destinoPendente, setDestinoPendente] = useState<string | null>(null);
  const liberado = useRef(false);
  const ativo = useRef(temAlteracoes);
  useEffect(() => {
    ativo.current = temAlteracoes; // os listeners (registrados uma vez) leem sempre o valor mais recente
  }, [temAlteracoes]);

  useEffect(() => {
    function aoFechar(e: BeforeUnloadEvent) {
      if (!ativo.current || liberado.current) return;
      e.preventDefault();
      e.returnValue = ''; // exigido por navegadores mais antigos
    }
    function aoClicar(e: MouseEvent) {
      if (!ativo.current || liberado.current || e.defaultPrevented) return;
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // abrir em nova aba etc.
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return; // âncora na mesma página
      e.preventDefault();
      e.stopPropagation(); // o Link do Next não chega a navegar
      setDestinoPendente(url.pathname + url.search + url.hash);
    }
    window.addEventListener('beforeunload', aoFechar);
    document.addEventListener('click', aoClicar, true);
    return () => {
      window.removeEventListener('beforeunload', aoFechar);
      document.removeEventListener('click', aoClicar, true);
    };
  }, []);

  /** Chame antes de navegar de propósito (ex.: depois de salvar) para não disparar o aviso. */
  const liberar = useCallback(() => {
    liberado.current = true;
  }, []);
  const cancelar = useCallback(() => setDestinoPendente(null), []);

  return { destinoPendente, liberar, cancelar };
}
