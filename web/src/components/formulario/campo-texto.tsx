import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

interface Props {
  id: string;
  rotulo: string;
  valor: string;
  aoMudar: (valor: string) => void;
  erro?: string;
  /** Texto de ajuda sob o campo. */
  dica?: string;
  /** Limite de caracteres: mostra o contador "n/max". */
  max?: number;
  multilinha?: boolean;
  linhas?: number;
  autoComplete?: string;
  /** Campo não obrigatório: sem asterisco nem aria-required. */
  opcional?: boolean;
}

/**
 * Campo de texto com rótulo, ajuda, contador e erro. A ajuda, o contador e o erro ficam ligados ao campo por
 * `aria-describedby`, então o leitor de tela os lê junto quando o foco chega nele.
 */
export function CampoTexto({ id, rotulo, valor, aoMudar, erro, dica, max, multilinha, linhas = 5, autoComplete, opcional }: Props) {
  const idDica = `${id}-dica`;
  const idContador = `${id}-contador`;
  const idErro = `${id}-erro`;
  const descritoPor = [dica ? idDica : null, max ? idContador : null, erro ? idErro : null].filter(Boolean).join(' ') || undefined;
  const propsComuns = {
    id,
    value: valor,
    onChange: (e: { target: { value: string } }) => aoMudar(e.target.value),
    'aria-invalid': erro ? true : undefined,
    'aria-describedby': descritoPor,
    'aria-required': opcional ? undefined : true,
    className: cn(erro && 'border-destructive'),
  } as const;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {rotulo} {!opcional && <span aria-hidden="true" className="text-destructive">*</span>}
      </Label>
      {multilinha ? <Textarea {...propsComuns} rows={linhas} /> : <Input {...propsComuns} autoComplete={autoComplete} />}
      <div className="flex items-start justify-between gap-3 text-xs">
        <div className="space-y-1">
          {dica && (
            <p id={idDica} className="text-muted-foreground">
              {dica}
            </p>
          )}
          {erro && (
            <p id={idErro} className="font-medium text-destructive">
              {erro}
            </p>
          )}
        </div>
        {max && (
          <p id={idContador} className={cn('shrink-0 tabular-nums text-muted-foreground', valor.length > max && 'font-medium text-destructive')}>
            {valor.length}/{max}
            <span className="sr-only"> caracteres</span>
          </p>
        )}
      </div>
    </div>
  );
}
