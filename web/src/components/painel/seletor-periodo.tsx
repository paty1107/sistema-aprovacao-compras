import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ATALHOS, formatarDataCurta, hrefPainel, hojeEmSaoPaulo, somarDias, type PeriodoPainel } from '@/lib/painel';
import { cn } from '@/lib/utils';

/**
 * Filtro de período guardado na URL (como na lista). Os atalhos são links e o período personalizado é um formulário
 * GET: funciona sem JavaScript, o botão "Voltar" do navegador desfaz o filtro e o link pode ser compartilhado.
 */
export function SeletorPeriodo({ periodo, agora }: { periodo: PeriodoPainel; agora: Date }) {
  const hoje = hojeEmSaoPaulo(agora);
  const custom = periodo.atalho === 'custom';
  return (
    <section aria-labelledby="titulo-periodo" className="space-y-3">
      <h2 id="titulo-periodo" className="sr-only">
        Período
      </h2>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Atalhos de período">
        {ATALHOS.map((a) => {
          const ativo = periodo.atalho === a.id;
          return (
            <Link
              key={a.id}
              href={hrefPainel({ atalho: a.id, de: '', ate: '' })}
              aria-current={ativo ? 'true' : undefined}
              className={cn(
                'inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium transition-colors',
                ativo ? 'border-destaque bg-destaque text-destaque-foreground' : 'bg-card hover:bg-accent',
              )}
            >
              {a.rotulo}
            </Link>
          );
        })}
      </div>

      <form method="get" action="/painel" className="flex flex-wrap items-end gap-3" aria-label="Período personalizado">
        <input type="hidden" name="periodo" value="custom" />
        <div className="space-y-1.5">
          <Label htmlFor="painel-de">Criadas de</Label>
          <Input id="painel-de" name="de" type="date" required defaultValue={custom ? periodo.de : ''} max={hoje} className="h-11 w-full min-w-0 sm:w-44" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="painel-ate">até</Label>
          <Input id="painel-ate" name="ate" type="date" required defaultValue={custom ? periodo.ate : ''} max={somarDias(hoje, 0)} className="h-11 w-full min-w-0 sm:w-44" />
        </div>
        <Button type="submit" variant={custom ? 'default' : 'outline'} className="min-h-11">
          Aplicar período
        </Button>
      </form>

      <p className="text-sm text-muted-foreground">
        Período: <strong className="text-foreground">{formatarDataCurta(periodo.de)} a {formatarDataCurta(periodo.ate)}</strong>, pela data de criação da
        solicitação (horário de Brasília). O gráfico mensal mostra sempre os últimos 6 meses.
      </p>
    </section>
  );
}
