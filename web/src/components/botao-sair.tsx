'use client';

import { LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

export function BotaoSair() {
  const router = useRouter();
  const [saindo, setSaindo] = useState(false);

  async function sair() {
    setSaindo(true);
    try {
      // O servidor apaga o cookie httpOnly (o JavaScript do navegador não consegue).
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.replace('/login');
      router.refresh();
    }
  }

  return (
    <Button type="button" variant="outline" size="sm" onClick={sair} disabled={saindo} className="min-h-10">
      <LogOut aria-hidden="true" />
      <span>Sair</span>
    </Button>
  );
}
