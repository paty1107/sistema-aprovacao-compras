import { redirect } from 'next/navigation';

// O proxy já manda quem não está logado para /login; aqui só definimos a página inicial.
export default function Inicio() {
  redirect('/solicitacoes');
}
