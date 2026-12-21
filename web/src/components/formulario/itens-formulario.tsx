'use client';

import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  ID_ADICIONAR_ITEM,
  type CampoItem,
  type DadosForm,
  type ErrosForm,
  type ItemForm,
  formatarCentavos,
  idCampoItem,
  normalizarValorDigitado,
  subtotalDoItem,
  totalEstimado,
} from '@/lib/formulario';
import { cn } from '@/lib/utils';

interface Props {
  dados: DadosForm;
  erros: ErrosForm;
  aoMudarItem: (chave: string, campo: CampoItem, valor: string) => void;
  aoAdicionar: () => void;
  aoRemover: (chave: string) => void;
}

function CampoDoItem({
  item,
  campo,
  rotulo,
  erro,
  aoMudar,
  children,
  className,
}: {
  item: ItemForm;
  campo: CampoItem;
  rotulo: string;
  erro?: string;
  aoMudar: (valor: string) => void;
  children?: (id: string) => React.ReactNode;
  className?: string;
}) {
  const id = idCampoItem(item.chave, campo);
  return (
    <div className={cn('space-y-1', className)}>
      <Label htmlFor={id} className="text-xs">
        {rotulo}
      </Label>
      {children ? (
        children(id)
      ) : (
        <Input
          id={id}
          value={item[campo]}
          onChange={(e) => aoMudar(e.target.value)}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${id}-erro` : undefined}
          className={cn(erro && 'border-destructive')}
        />
      )}
      {erro && (
        <p id={`${id}-erro`} className="text-xs font-medium text-destructive">
          {erro}
        </p>
      )}
    </div>
  );
}

/**
 * Lista dinâmica de itens. Cada item é um bloco (descrição em cima; quantidade, valor e subtotal embaixo), que
 * empilha no celular e vira uma linha em telas largas. O subtotal e o total são calculados na hora, em centavos.
 */
export function ItensFormulario({ dados, erros, aoMudarItem, aoAdicionar, aoRemover }: Props) {
  const total = totalEstimado(dados);
  return (
    <fieldset className="space-y-3">
      <legend className="text-base font-semibold">Itens</legend>

      {dados.itens.length === 0 && <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Nenhum item adicionado.</p>}

      <ul className="space-y-3" aria-label="Itens da solicitação">
        {dados.itens.map((item, indice) => {
          const e = erros.itensCampos[item.chave] ?? {};
          const subtotal = subtotalDoItem(item);
          return (
            <li key={item.chave} className="space-y-3 rounded-lg border p-3 sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">Item {indice + 1}</p>
                <Button type="button" variant="ghost" size="sm" onClick={() => aoRemover(item.chave)} className="min-h-10 text-destructive hover:text-destructive">
                  <Trash2 className="size-4" aria-hidden="true" />
                  Remover{' '}<span className="sr-only">item {indice + 1}</span>
                </Button>
              </div>
              <CampoDoItem item={item} campo="descricao" rotulo="Descrição" erro={e.descricao} aoMudar={(v) => aoMudarItem(item.chave, 'descricao', v)} />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-[8rem_1fr_1fr]">
                <CampoDoItem item={item} campo="quantidade" rotulo="Quantidade" erro={e.quantidade} aoMudar={(v) => aoMudarItem(item.chave, 'quantidade', v)}>
                  {(id) => (
                    <Input
                      id={id}
                      value={item.quantidade}
                      inputMode="numeric"
                      onChange={(ev) => aoMudarItem(item.chave, 'quantidade', ev.target.value)}
                      aria-invalid={e.quantidade ? true : undefined}
                      aria-describedby={e.quantidade ? `${id}-erro` : undefined}
                      className={cn(e.quantidade && 'border-destructive')}
                    />
                  )}
                </CampoDoItem>
                <CampoDoItem item={item} campo="valor" rotulo="Valor unitário (R$)" erro={e.valor} aoMudar={(v) => aoMudarItem(item.chave, 'valor', v)}>
                  {(id) => (
                    <Input
                      id={id}
                      value={item.valor}
                      inputMode="decimal"
                      placeholder="0,00"
                      onChange={(ev) => aoMudarItem(item.chave, 'valor', ev.target.value)}
                      onBlur={(ev) => aoMudarItem(item.chave, 'valor', normalizarValorDigitado(ev.target.value))}
                      aria-invalid={e.valor ? true : undefined}
                      aria-describedby={e.valor ? `${id}-erro` : undefined}
                      className={cn(e.valor && 'border-destructive')}
                    />
                  )}
                </CampoDoItem>
                <div className="col-span-2 space-y-1 sm:col-span-1">
                  <p className="text-xs font-medium">Subtotal</p>
                  <p className="flex min-h-9 items-center text-sm font-semibold tabular-nums" data-testid={`subtotal-${indice}`}>
                    {subtotal === null ? '—' : formatarCentavos(subtotal)}
                  </p>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {erros.itens && (
        <p id="itens-erro" className="text-sm font-medium text-destructive">
          {erros.itens}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" id={ID_ADICIONAR_ITEM} onClick={aoAdicionar} aria-describedby={erros.itens ? 'itens-erro' : undefined} className="min-h-11">
          <Plus className="size-4" aria-hidden="true" />
          Adicionar item
        </Button>
        <p className="text-sm">
          <span className="text-muted-foreground">Total estimado: </span>
          <strong className="text-base tabular-nums" data-testid="total-estimado">
            {formatarCentavos(total)}
          </strong>
        </p>
      </div>
    </fieldset>
  );
}
