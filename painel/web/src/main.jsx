import Validade from './validade.jsx';
import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { api, horaBr } from './api.js';
import { Agrupada, Caixas, ContasPagar, Devedores, Estoque, MaisVendidos, Fiscal, Fluxo, Operadores, Pedidos, Seguranca, Sincronizacao, VisaoGeral, Vendas } from './paginas.jsx';
import { useDados } from './ui.jsx';
import { CampoSenha, TrocarSenha, Usuarios } from './conta.jsx';
import { Balanca } from './balanca.jsx';
import { Precos } from './precos.jsx';
import { Metas } from './metas.jsx';
import { Orcamento } from './orcamento.jsx';
import { Revenda } from './revenda.jsx';
import { PedidosOnline, Pizzaria } from './pizzaria.jsx';
import Pedido from './pedido.jsx';

const MENU = [
  ['geral', 'Início'], ['vendas', 'Vendas'], ['caixas', 'Caixas'], ['pagar', 'Contas a pagar'], ['metas', 'Metas e despesas fixas'], ['receber', 'A receber'],
  ['estoque', 'Estoque'], ['maisvendidos', 'Mais vendidos'], ['orcamento', 'Orçamento'], ['revenda', 'Revenda'], ['pizzaria', 'Pizzaria online'], ['fiscal', 'Fiscal e segurança'], ['loja', 'Loja e pedidos'],
];


function Login({ onEntrou }) {
  const guardado = (() => { try { return localStorage.getItem('mp_email') ?? ''; } catch { return ''; } })();
  const [f, setF] = useState({ email: guardado, senha: '', codigo: '' });
  const [lembrar, setLembrar] = useState(true);
  const [lembrarEmail, setLembrarEmail] = useState(Boolean(guardado) || true);
  const [erro, setErro] = useState('');
  const [pedeCodigo, setPedeCodigo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const entrar = async (e) => {
    e.preventDefault();
    setEnviando(true); setErro('');
    try {
      await api.post('/api/painel/login', { email: f.email, senha: f.senha, codigo: f.codigo || undefined, lembrar });
      try { if (lembrarEmail) localStorage.setItem('mp_email', f.email); else localStorage.removeItem('mp_email'); } catch { /* sem armazenamento */ }
      onEntrou();
    } catch (x) {
      setErro(x.message);
      if (/c[óo]digo|duas etapas/i.test(x.message)) setPedeCodigo(true);
    } finally { setEnviando(false); }
  };
  const c = 'w-full rounded border border-slate-300 px-3 py-2';
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={entrar} className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-lg ring-1 ring-slate-200">
        <img src="/logo.png" alt="MercadoPro" className="mb-1 h-12 w-auto" />
        <p className="mb-5 text-sm text-slate-500">Painel de gestão</p>
        <label className="mb-3 block text-sm">E-mail<input className={c} type="email" autoComplete="username" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></label>
        <CampoSenha rotulo={pedeCodigo ? 'Senha (não precisa se usar o código)' : 'Senha'} valor={f.senha} onChange={(v) => setF({ ...f, senha: v })} auto="current-password" opcional={pedeCodigo && f.codigo.trim().length > 0} />
        {pedeCodigo && <label className="mb-3 block text-sm">Código do aplicativo autenticador<input className={c} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={f.codigo} onChange={(e) => setF({ ...f, codigo: e.target.value })} /></label>}
        <label className="mb-1 flex items-center gap-2 text-sm"><input type="checkbox" checked={lembrar} onChange={(e) => setLembrar(e.target.checked)} />Manter conectado por 30 dias</label>
        <label className="mb-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={lembrarEmail} onChange={(e) => setLembrarEmail(e.target.checked)} />Lembrar meu e-mail neste aparelho</label>
        {erro && <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-800">{erro}</p>}
        <button disabled={enviando} className="w-full rounded bg-marca py-2 font-medium text-white hover:bg-marca-escuro disabled:opacity-50">Entrar</button>
        <button type="button" className="mt-3 w-full text-xs text-slate-500 underline" onClick={() => setPedeCodigo((v) => !v)}>{pedeCodigo ? 'Não uso código' : 'Tenho um código de verificação'}</button>
      </form>
    </div>
  );
}

function StatusLoja() {
  const r = useDados('/api/painel/loja', {});
  const { recarregar } = r;
  useEffect(() => { const t = setInterval(recarregar, 30000); return () => clearInterval(t); }, [recarregar]);
  const d = r.dados;
  if (!d) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
      <span className="flex items-center gap-1"><span className={`h-2 w-2 rounded-full ${d.online ? 'bg-emerald-500' : 'bg-slate-400'}`} />Loja {d.online ? 'online' : 'offline'}</span>
      <span>Dados de {d.atualizadoEm ? horaBr(d.atualizadoEm) : 'nunca'}</span>
      {d.pedidosPendentes > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">{d.pedidosPendentes} pedido(s) aguardando a loja</span>}
    </div>
  );
}

function App() {
  const [usuario, setUsuario] = useState(undefined);
  const [formas, setFormas] = useState([]);
  const [pagina, setPagina] = useState('geral');
  const [empresa, setEmpresa] = useState('');
  const [aviso, setAviso] = useState('');
  const [aberto, setAberto] = useState(false);
  const [empresas, setEmpresas] = useState([]);
  const [trocando, setTrocando] = useState(false);

  const carregarEu = useCallback(() => {
    api.get('/api/painel/eu').then((d) => { setUsuario(d.usuario); setFormas(d.formasPagamento); }).catch(() => setUsuario(null));
  }, []);
  useEffect(carregarEu, [carregarEu]);
  useEffect(() => { if (usuario) api.get('/api/painel/empresas').then((d) => setEmpresas(d.empresas)).catch(() => {}); }, [usuario]);
  useEffect(() => { if (aviso) { const t = setTimeout(() => setAviso(''), 6000); return () => clearTimeout(t); } return undefined; }, [aviso]);

  if (usuario === undefined) return null;
  if (!usuario) return <Login onEntrou={carregarEu} />;
  if (usuario.trocarSenha) return <TrocarSenha obrigatoria onTrocada={carregarEu} />;

  const podeAgir = ['gerente', 'admin'].includes(usuario.perfil);
  const menu = usuario.perfil === 'admin' ? [...MENU, ['usuarios', 'Usuários']] : MENU;
  const emp = empresa ? Number(empresa) : undefined;
  const ir = (p) => {
    setPagina(p); setAberto(false);
  };
  const telas = {
    geral: <VisaoGeral empresa={emp} ir={ir} />,
    vendas: <Agrupada abas={[['v', 'Vendas', <Vendas empresa={emp} />], ['o', 'Operadores', <Operadores empresa={emp} />]]} />,
    caixas: <Caixas />,
    pagar: <ContasPagar empresa={emp} empresas={empresas} formas={formas} podeAgir={podeAgir} avisar={setAviso} />,
    metas: <Metas podeAgir={podeAgir} />,
    receber: <Devedores empresa={emp} />,
    estoque: <Estoque />,
    maisvendidos: <MaisVendidos />,
    orcamento: <Orcamento />,
    revenda: <Revenda />,
    pizzaria: <Agrupada abas={[['p', 'Pedidos', <PedidosOnline podeAgir={podeAgir} />], ['c', 'Cardápio', <Pizzaria aba="cardapio" podeAgir={podeAgir} />], ['t', 'Tamanhos', <Pizzaria aba="tamanhos" podeAgir={podeAgir} />], ['b', 'Bairros', <Pizzaria aba="bairros" podeAgir={podeAgir} />], ['g', 'Configuração', <Pizzaria aba="config" podeAgir={podeAgir} />]]} />,
    fiscal: <Agrupada abas={[['f', 'Notas fiscais', <Fiscal />], ['s', 'Segurança', <Seguranca />]]} />,
    usuarios: <Usuarios eu={usuario} avisar={setAviso} />,
    loja: <Agrupada abas={[['p', 'Pedidos enviados', <Pedidos podeAgir={podeAgir} />], ['s', 'Sincronização', <Sincronizacao />]]} />,
  };
  const sair = async () => { await api.post('/api/painel/logout'); setUsuario(null); };

  return (
    <div className="min-h-screen lg:flex">
      <nav className={`${aberto ? 'block' : 'hidden'} fixed inset-0 z-40 overflow-y-auto bg-white p-4 lg:static lg:block lg:w-56 lg:shrink-0 lg:border-r lg:border-slate-200`}>
        <img src="/logo.png" alt="MercadoPro" className="mb-4 hidden h-10 w-auto lg:block" />
        <ul className="space-y-1">
          {menu.map(([id, nome]) => (
            <li key={id}><button onClick={() => ir(id)} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${pagina === id ? 'bg-marca-claro font-medium text-marca-escuro' : 'hover:bg-slate-100'}`}>{nome}</button></li>
          ))}
        </ul>
        <div className="mt-6 border-t border-slate-200 pt-4 text-xs text-slate-500">
          <div>{usuario.nome} · {usuario.perfil}</div>
          <button className="mt-1 underline" onClick={() => setTrocando(true)}>Alterar minha senha</button>
          <button className="ml-3 underline" onClick={sair}>Sair</button>
        </div>
      </nav>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
          <div className="flex items-center gap-3">
            <button className="rounded border border-slate-300 px-2 py-1 text-sm lg:hidden" onClick={() => setAberto((v) => !v)}>{aberto ? 'Fechar' : 'Menu'}</button>
            <h1 className="text-base font-semibold">{menu.find(([id]) => id === pagina)?.[1]}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {empresas.length > 1 && (
              <select className="rounded border border-slate-300 bg-white px-2 py-1 text-sm" value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
                <option value="">Todas as empresas</option>
                {empresas.map((x) => <option key={x.id} value={x.id}>{x.apelido}</option>)}
              </select>
            )}
            <StatusLoja />
          </div>
        </header>
        {aviso && <div className="mx-4 mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{aviso}</div>}
        {trocando && <TrocarSenha onFechar={() => setTrocando(false)} onTrocada={() => { setTrocando(false); setAviso('Senha alterada. Os outros aparelhos foram desconectados.'); }} />}
        <main className="mx-auto max-w-6xl p-4" key={`${pagina}-${empresa}`}>{telas[pagina]}</main>
      </div>
    </div>
  );
}

// /balanca é aberta (sem login): não passa pelo painel autenticado
const ehBalanca = () => window.location.pathname.replace(/[/]+$/, '') === '/balanca';
const ehPrecos = () => window.location.pathname.replace(/[/]+$/, '') === '/precos';
const ehValidade = () => window.location.pathname.replace(/[/]+$/, '') === '/validade';
const ehPizza = () => /^\/pizza(\/[a-z0-9-]+)?$/i.test(window.location.pathname.replace(/[/]+$/, ''));
function BalancaAberta() {
  return (
    <div className="mx-auto max-w-xl p-4">
      <img src="/logo.png" alt="MercadoPro" className="mb-4 h-10 w-auto" />
      <Balanca />
    </div>
  );
}

createRoot(document.getElementById('raiz')).render(ehBalanca() ? <BalancaAberta /> : ehPrecos() ? <Precos /> : ehValidade() ? <Validade /> : ehPizza() ? <Pedido /> : <App />);
