// Pizzaria online (só no painel): pedidos recebidos, cardápio, tamanhos, bairros de entrega e configuração.
import { useEffect, useState } from 'react';
import { api, horaBr, moeda } from './api.js';
import { Secao, Selo } from './ui.jsx';

const campo = 'rounded border border-slate-300 px-3 py-2 text-sm';
const botao = 'rounded-lg bg-marca px-4 py-2 text-sm font-medium text-white disabled:opacity-50';
const secundario = 'rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50';
const num = (v) => Number(String(v ?? '').replace(',', '.')) || 0;

function useAdmin() {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState('');
  const recarregar = () => api.get('/api/painel/pizzaria').then(setD).catch((e) => setErro(e.message));
  useEffect(() => { recarregar(); }, []);
  return { d, erro, recarregar, setErro };
}
const Erro = ({ t }) => (t ? <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-800">{t}</p> : null);

// ---------------------------------------------------------------- pedidos
const PROXIMO = { NOVO: ['EM_PREPARO', 'Aceitar e preparar'], EM_PREPARO: ['SAIU', 'Saiu / pronto'], SAIU: ['ENTREGUE', 'Entregue'] };
const TOM = { NOVO: 'amarelo', EM_PREPARO: 'azul', SAIU: 'azul', ENTREGUE: 'verde', CANCELADO: 'vermelho' };
const NOME = { NOVO: 'Novo', EM_PREPARO: 'Em preparo', SAIU: 'Saiu', ENTREGUE: 'Entregue', CANCELADO: 'Cancelado' };

// Pedido de Pix/Mercado Pago só pode ser produzido depois de pago; dinheiro/cartão são pagos na entrega/retirada
const pagaDepois = (p) => ['DINHEIRO', 'CARTAO'].includes(p.pagamento);
const liberado = (p) => p.pago || pagaDepois(p);
const decorrido = (iso) => {
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};
const FORMA = (p) => (p.pagamento === 'MP' ? 'Mercado Pago' : p.pagamento === 'PIX' ? 'Pix' : p.pagamento === 'DINHEIRO' ? `Dinheiro${p.trocoPara ? ` (troco p/ ${moeda(p.trocoPara)})` : ''}` : 'Cartão na entrega');

function SeloPagamento({ p }) {
  if (p.status === 'CANCELADO' && !p.pago) return <span className="rounded bg-slate-200 px-2 py-1 text-xs font-bold text-slate-600">NÃO PAGO · CANCELADO</span>;
  if (p.pago) return <span className="rounded bg-emerald-600 px-2 py-1 text-xs font-bold text-white">PAGO · {FORMA(p)}</span>;
  if (pagaDepois(p)) return <span className="rounded bg-sky-600 px-2 py-1 text-xs font-bold text-white">COBRAR NA {p.tipo === 'ENTREGA' ? 'ENTREGA' : 'RETIRADA'} · {FORMA(p)}</span>;
  return <span className="rounded bg-amber-500 px-2 py-1 text-xs font-bold text-white">AGUARDANDO PAGAMENTO · {FORMA(p)}{p.mpStatus ? ` (${p.mpStatus})` : ''}</span>;
}

function CartaoPedido({ p, posicao, podeAgir, agir, aoDetalhar }) {
  const bloqueado = !liberado(p) && ['NOVO', 'EM_PREPARO'].includes(p.status);
  const borda = p.status === 'CANCELADO' ? 'border-slate-300 opacity-70' : bloqueado ? 'border-amber-500' : liberado(p) ? 'border-emerald-500' : 'border-slate-300';
  return (
    <div className={`rounded-xl border-l-8 bg-white p-4 shadow-sm ring-1 ring-slate-200 ${borda}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-semibold">
          {posicao && <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-slate-800 px-2 text-sm text-white">{posicao}º</span>}
          #{p.codigo} · {p.nome} · {p.telefone}
        </p>
        <span className="text-right text-xs text-slate-500">
          <Selo texto={NOME[p.status]} tom={TOM[p.status]} /> <br />
          chegou {horaBr(p.criadoEm)}{['NOVO', 'EM_PREPARO'].includes(p.status) && <b className="text-slate-700"> · há {decorrido(p.criadoEm)}</b>}
        </span>
      </div>
      <div className="mt-2"><SeloPagamento p={p} /> <span className={`ml-1 inline-block rounded px-2 py-1 text-xs font-bold text-white ${p.tipo === 'ENTREGA' ? 'bg-violet-700' : 'bg-slate-800'}`}>{p.tipo === 'ENTREGA' ? 'ENTREGAR NO ENDEREÇO' : 'CLIENTE RETIRA NA LOJA'}</span></div>
      <p className="mt-1 text-sm text-slate-600">{p.tipo === 'ENTREGA' ? `${p.endereco} — ${p.bairro}` : 'Cliente retira na loja'}</p>
      <ul className="mt-2 text-sm">
        {p.itens.map((i, k) => <li key={k}>{i.qtd}× {i.sabores?.length > 1 ? `Pizza ${i.tamanho}: ${i.sabores.map((sb) => `1/${i.sabores.length} ${sb}`).join(', ')}` : `${i.nome}${i.tamanho ? ` (${i.tamanho})` : ''}`}{i.obs ? ` — ${i.obs}` : ''}</li>)}
      </ul>
      {p.observacao && <p className="mt-1 text-sm italic">Obs.: {p.observacao}</p>}
      <p className="mt-2 text-sm">Total <b>{moeda(p.total)}</b> <span className="text-slate-500">(itens {moeda(p.subtotal)} + entrega {moeda(p.taxaEntrega)})</span></p>
      {bloqueado && <p className="mt-2 rounded bg-amber-50 p-2 text-sm font-semibold text-amber-800">Não produzir: o pagamento ainda não foi confirmado.</p>}
      {(
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={`${secundario} font-semibold`} onClick={() => aoDetalhar(p)}>Ver detalhes</button>
          {podeAgir && PROXIMO[p.status] && <button type="button" disabled={bloqueado} title={bloqueado ? 'Aguardando pagamento' : ''} className={botao} onClick={() => agir(`/api/painel/pizzaria/pedidos/${p.id}/status`, { status: PROXIMO[p.status][0] })}>{PROXIMO[p.status][1]}</button>}
          {podeAgir && !p.pago && p.status !== 'CANCELADO' && !['PIX', 'MP'].includes(p.pagamento) && <button type="button" className={secundario} onClick={() => agir(`/api/painel/pizzaria/pedidos/${p.id}/pago`)}>Marcar como pago</button>}
          {podeAgir && ['NOVO', 'EM_PREPARO'].includes(p.status) && <button type="button" className={secundario} onClick={() => { if (window.confirm('Cancelar este pedido?')) agir(`/api/painel/pizzaria/pedidos/${p.id}/status`, { status: 'CANCELADO' }); }}>Cancelar</button>}
        </div>
      )}
    </div>
  );
}

function Grupo({ titulo, dica, cor, lista, numerar, podeAgir, agir, aoDetalhar }) {
  if (!lista.length) return null;
  return (
    <section className="space-y-3">
      <div className={`rounded-lg px-3 py-2 ${cor}`}>
        <h3 className="font-bold">{titulo} ({lista.length})</h3>
        {dica && <p className="text-xs">{dica}</p>}
      </div>
      {lista.map((p, k) => <CartaoPedido key={p.id} p={p} posicao={numerar ? k + 1 : null} podeAgir={podeAgir} agir={agir} aoDetalhar={aoDetalhar} />)}
    </section>
  );
}

const telBonito = (t) => { const n = String(t).replace(/\D/g, ''); return n.length === 11 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : n.length === 10 ? `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}` : t; };
const dataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const MP_STATUS = { approved: 'Aprovado', pending: 'Pendente', in_process: 'Em análise', rejected: 'Recusado', cancelled: 'Cancelado', authorized: 'Autorizado', in_mediation: 'Em mediação', refunded: 'Devolvido' };

function Linha({ rotulo, children }) {
  return <div className="flex justify-between gap-4 border-b border-slate-100 py-2 text-sm last:border-0"><dt className="text-slate-500">{rotulo}</dt><dd className="text-right font-medium">{children}</dd></div>;
}

function DetalhePedido({ p, aoFechar }) {
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') aoFechar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [aoFechar]);
  const zap = `https://wa.me/55${String(p.telefone).replace(/\D/g, '')}`;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true" aria-label={`Detalhes do pedido ${p.codigo}`} onClick={aoFechar}>
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">Pedido #{p.codigo}</h2>
            <p className="text-sm text-slate-500">Recebido em {dataHora(p.criadoEm)}</p>
          </div>
          <button type="button" onClick={aoFechar} className={secundario} aria-label="Fechar">Fechar</button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Selo texto={NOME[p.status]} tom={TOM[p.status]} />
          <SeloPagamento p={p} />
          <span className={`rounded px-2 py-1 text-xs font-bold text-white ${p.tipo === 'ENTREGA' ? 'bg-violet-700' : 'bg-slate-800'}`}>{p.tipo === 'ENTREGA' ? 'ENTREGAR NO ENDEREÇO' : 'CLIENTE RETIRA NA LOJA'}</span>
        </div>

        <h3 className="mt-4 font-bold">Cliente</h3>
        <dl>
          <Linha rotulo="Nome">{p.nome}{p.comConta ? <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs">com conta</span> : null}</Linha>
          <Linha rotulo="WhatsApp"><a className="text-marca-escuro underline" href={zap} target="_blank" rel="noreferrer">{telBonito(p.telefone)}</a></Linha>
          {p.tipo === 'ENTREGA' && <Linha rotulo="Endereço">{p.endereco}</Linha>}
          {p.tipo === 'ENTREGA' && <Linha rotulo="Bairro">{p.bairro}</Linha>}
        </dl>

        <h3 className="mt-4 font-bold">Itens</h3>
        <ul className="divide-y divide-slate-100">
          {p.itens.map((i, k) => (
            <li key={k} className="flex justify-between gap-4 py-2 text-sm">
              <span>
                <b>{i.qtd}×</b> {i.sabores?.length > 1 ? `Pizza ${i.tamanho}` : `${i.nome}${i.tamanho ? ` (${i.tamanho})` : ''}`}
                {i.sabores?.length > 1 && <span className="block text-slate-600">{i.sabores.map((sb) => `1/${i.sabores.length} ${sb}`).join(' · ')}</span>}
                {i.obs && <span className="block italic text-slate-600">Obs.: {i.obs}</span>}
              </span>
              <span className="shrink-0 text-right">{moeda(i.preco * i.qtd)}<span className="block text-xs text-slate-400">{moeda(i.preco)} cada</span></span>
            </li>
          ))}
        </ul>
        {p.observacao && <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm"><b>Observação do pedido:</b> {p.observacao}</p>}

        <h3 className="mt-4 font-bold">Valores e pagamento</h3>
        <dl>
          <Linha rotulo="Itens">{moeda(p.subtotal)}</Linha>
          <Linha rotulo="Taxa de entrega">{moeda(p.taxaEntrega)}</Linha>
          <Linha rotulo="Total"><span className="text-base font-bold">{moeda(p.total)}</span></Linha>
          <Linha rotulo="Forma de pagamento">{FORMA(p)}</Linha>
          <Linha rotulo="Situação"><b className={p.pago ? 'text-emerald-700' : 'text-amber-700'}>{p.pago ? 'Pago' : 'Não pago'}</b></Linha>
          {p.pagamento === 'DINHEIRO' && p.trocoPara ? <Linha rotulo="Troco para">{moeda(p.trocoPara)} (troco de {moeda(Math.max(0, p.trocoPara - p.total))})</Linha> : null}
          {['MP', 'PIX'].includes(p.pagamento) && <Linha rotulo="Status no Mercado Pago">{p.mpStatus ? (MP_STATUS[p.mpStatus] ?? p.mpStatus) : 'Aguardando pagamento'}</Linha>}
          {p.mpPagamentoId && <Linha rotulo="Nº do pagamento (Mercado Pago)">{p.mpPagamentoId}</Linha>}
        </dl>
      </div>
    </div>
  );
}

export function PedidosOnline({ podeAgir }) {
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState('');
  const [, tic] = useState(0);
  const [detalhe, setDetalhe] = useState(null);
  const carregar = () => api.get('/api/painel/pizzaria/pedidos').then((r) => setLista(r.pedidos)).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); const t = setInterval(() => { carregar(); tic((n) => n + 1); }, 15000); return () => clearInterval(t); }, []);
  const agir = async (url, corpo = {}) => { setErro(''); try { await api.post(url, corpo); carregar(); } catch (e) { setErro(e.message); } };
  if (!lista) return <Erro t={erro} />;
  const atual = detalhe ? lista.find((x) => x.id === detalhe) : null;
  const maisAntigo = (a, b) => new Date(a.criadoEm) - new Date(b.criadoEm);
  const fila = lista.filter((p) => ['NOVO', 'EM_PREPARO'].includes(p.status) && liberado(p)).sort(maisAntigo);
  const aguardando = lista.filter((p) => p.status === 'NOVO' && !liberado(p)).sort(maisAntigo);
  const saiu = lista.filter((p) => p.status === 'SAIU').sort(maisAntigo);
  const encerrados = lista.filter((p) => ['ENTREGUE', 'CANCELADO'].includes(p.status));
  return (
    <div className="space-y-5">
      <Erro t={erro} />
      <div className="grid grid-cols-3 gap-2 text-center text-sm">
        <div className="rounded-lg bg-emerald-100 p-2 text-emerald-900"><b className="block text-2xl">{fila.length}</b>para produzir</div>
        <div className="rounded-lg bg-amber-100 p-2 text-amber-900"><b className="block text-2xl">{aguardando.length}</b>aguardando pagamento</div>
        <div className="rounded-lg bg-sky-100 p-2 text-sky-900"><b className="block text-2xl">{saiu.length}</b>saíram / prontos</div>
      </div>
      {lista.length === 0 && <p className="text-sm text-slate-500">Nenhum pedido ainda. A atualização é automática.</p>}
      <Grupo titulo="Produzir agora" dica="Pagos, ou a cobrar na entrega/retirada. Na ordem de chegada: o 1º é o mais antigo." cor="bg-emerald-600 text-white" lista={fila} numerar podeAgir={podeAgir} agir={agir} aoDetalhar={(p) => setDetalhe(p.id)} />
      <Grupo titulo="Aguardando pagamento — NÃO PRODUZIR" dica="Só entram na fila de produção depois que o Mercado Pago confirmar o pagamento." cor="bg-amber-500 text-white" lista={aguardando} podeAgir={podeAgir} agir={agir} aoDetalhar={(p) => setDetalhe(p.id)} />
      <Grupo titulo="Saíram / prontos" cor="bg-sky-600 text-white" lista={saiu} podeAgir={podeAgir} agir={agir} aoDetalhar={(p) => setDetalhe(p.id)} />
      <Grupo titulo="Encerrados (últimas 24 h)" cor="bg-slate-300 text-slate-800" lista={encerrados} podeAgir={false} agir={agir} aoDetalhar={(p) => setDetalhe(p.id)} />
      {atual && <DetalhePedido p={atual} aoFechar={() => setDetalhe(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- cardápio
function FormItem({ item, tamanhos, aoSalvar, aoCancelar }) {
  const inicial = item ?? { tipo: 'pizza', nome: '', descricao: '', ordem: 0, ativo: true, precos: [] };
  const [f, setF] = useState({ ...inicial, precos: Object.fromEntries((inicial.precos ?? []).map((p) => [p.tamanhoId ?? 'u', String(p.preco).replace('.', ',')])) });
  const [erro, setErro] = useState('');
  const salvar = async () => {
    setErro('');
    const precos = f.tipo === 'pizza'
      ? tamanhos.filter((t) => t.ativo).map((t) => ({ tamanhoId: t.id, preco: num(f.precos[t.id]) })).filter((p) => p.preco > 0)
      : [{ tamanhoId: null, preco: num(f.precos.u) }];
    try {
      await api.post('/api/painel/pizzaria/itens', { id: item?.id, tipo: f.tipo, nome: f.nome, descricao: f.descricao, ordem: Number(f.ordem) || 0, ativo: f.ativo, precos });
      aoSalvar();
    } catch (e) { setErro(e.message); }
  };
  const setPreco = (k, v) => setF({ ...f, precos: { ...f.precos, [k]: v } });
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
      <Erro t={erro} />
      <div className="grid gap-2 sm:grid-cols-3">
        <select className={campo} value={f.tipo} disabled={Boolean(item)} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
          <option value="pizza">Pizza</option><option value="bebida">Bebida</option><option value="outro">Outro</option>
        </select>
        <input className={`${campo} sm:col-span-2`} placeholder="Nome (ex.: Calabresa)" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} />
      </div>
      <input className={`${campo} w-full`} placeholder="Descrição / ingredientes" value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} />
      {f.tipo === 'pizza' ? (
        <div className="grid gap-2 sm:grid-cols-3">
          {tamanhos.filter((t) => t.ativo).map((t) => (
            <label key={t.id} className="text-xs text-slate-600">{t.nome} (R$)
              <input className={`${campo} w-full`} inputMode="decimal" value={f.precos[t.id] ?? ''} onChange={(e) => setPreco(t.id, e.target.value)} /></label>
          ))}
          {tamanhos.filter((t) => t.ativo).length === 0 && <p className="text-sm text-amber-700">Cadastre os tamanhos primeiro (aba Tamanhos).</p>}
        </div>
      ) : (
        <label className="block text-xs text-slate-600">Preço (R$)<input className={`${campo} block w-40`} inputMode="decimal" value={f.precos.u ?? ''} onChange={(e) => setPreco('u', e.target.value)} /></label>
      )}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} />Disponível no cardápio</label>
      <div className="flex gap-2"><button type="button" className={botao} onClick={salvar}>Salvar</button><button type="button" className={secundario} onClick={aoCancelar}>Cancelar</button></div>
    </div>
  );
}

function Cardapio({ d, recarregar, podeAgir }) {
  const [editando, setEditando] = useState(null);   // null | 'novo' | id
  const remover = async (i) => { if (window.confirm(`Apagar "${i.nome}"?`)) { await api.post(`/api/painel/pizzaria/itens/${i.id}/remover`); recarregar(); } };
  const fechar = () => { setEditando(null); recarregar(); };
  const nomeTam = (id) => d.tamanhos.find((t) => t.id === id)?.nome ?? '';
  return (
    <Secao titulo="Cardápio" acao={podeAgir && editando === null ? <button type="button" className={botao} onClick={() => setEditando('novo')}>Novo item</button> : null}>
      {editando === 'novo' && <div className="mb-3"><FormItem tamanhos={d.tamanhos} aoSalvar={fechar} aoCancelar={() => setEditando(null)} /></div>}
      <ul className="space-y-2">
        {d.itens.map((i) => (editando === i.id
          ? <li key={i.id}><FormItem item={i} tamanhos={d.tamanhos} aoSalvar={fechar} aoCancelar={() => setEditando(null)} /></li>
          : (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm">
              <span>
                <b>{i.nome}</b> <span className="text-slate-500">({i.tipo})</span> {!i.ativo && <Selo texto="indisponível" />}
                <br /><span className="text-slate-500">{i.descricao}</span>
                <br />{i.precos.map((p) => `${p.tamanhoId ? `${nomeTam(p.tamanhoId)}: ` : ''}${moeda(p.preco)}`).join(' · ') || 'sem preço'}
              </span>
              {podeAgir && <span className="flex gap-2"><button type="button" className={secundario} onClick={() => setEditando(i.id)}>Editar</button><button type="button" className={secundario} onClick={() => remover(i)}>Apagar</button></span>}
            </li>
          )))}
        {d.itens.length === 0 && <li className="text-sm text-slate-500">Nenhum item ainda.</li>}
      </ul>
    </Secao>
  );
}

// ---------------------------------------------------------------- tamanhos e bairros (mesma tela de lista simples)
function ListaSimples({ titulo, itens, url, podeAgir, recarregar, comTaxa, comSabores, dica }) {
  const [novo, setNovo] = useState({ nome: '', valor: '', sabores: '1' });
  const [erro, setErro] = useState('');
  const campoValor = comTaxa ? 'taxa' : 'ordem';
  const salvar = async (x, extra = {}) => {
    setErro('');
    try { await api.post(url, { id: x?.id, nome: x ? x.nome : novo.nome, [campoValor]: x ? x[campoValor] : num(novo.valor), ativo: x ? x.ativo : true, ...(comSabores ? { maxSabores: x ? x.maxSabores : Number(novo.sabores) || 1 } : {}), ...extra }); if (!x) setNovo({ nome: '', valor: '', sabores: '1' }); recarregar(); } catch (e) { setErro(e.message); }
  };
  const remover = async (x) => { if (window.confirm(`Apagar "${x.nome}"?`)) { await api.post(`${url}/${x.id}/remover`); recarregar(); } };
  return (
    <Secao titulo={titulo}>
      {dica && <p className="mb-3 text-sm text-slate-500">{dica}</p>}
      <Erro t={erro} />
      <ul className="space-y-2">
        {itens.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm">
            <span><b>{x.nome}</b> {comTaxa ? `· entrega ${moeda(x.taxa)}` : `· ordem ${x.ordem}`} {!x.ativo && <Selo texto="desativado" />}</span>
            {podeAgir && <span className="flex flex-wrap items-center gap-2">
              {comSabores && (
                <label className="flex items-center gap-1 text-xs text-slate-600">Sabores até
                  <select className={campo} value={x.maxSabores} onChange={(e) => salvar({ ...x }, { maxSabores: Number(e.target.value) })}>
                    {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              )}
              <button type="button" className={secundario} onClick={() => salvar({ ...x }, { ativo: !x.ativo })}>{x.ativo ? 'Desativar' : 'Ativar'}</button>
              <button type="button" className={secundario} onClick={() => remover(x)}>Apagar</button>
            </span>}
          </li>
        ))}
      </ul>
      {podeAgir && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input className={campo} placeholder="Nome" value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} />
          <input className={`${campo} w-32`} placeholder={comTaxa ? 'Taxa (R$)' : 'Ordem'} inputMode="decimal" value={novo.valor} onChange={(e) => setNovo({ ...novo, valor: e.target.value })} />
          {comSabores && (
            <label className="flex items-center gap-1 text-sm text-slate-600">Sabores até
              <select className={campo} value={novo.sabores} onChange={(e) => setNovo({ ...novo, sabores: e.target.value })}>
                {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          )}
          <button type="button" className={botao} onClick={() => salvar(null)}>Adicionar</button>
        </div>
      )}
    </Secao>
  );
}

// ---------------------------------------------------------------- configuração
function Config({ d, recarregar, podeAgir }) {
  const [c, setC] = useState({ ...d.config, pedidoMinimo: String(d.config.pedidoMinimo).replace('.', ',') });
  const [msg, setMsg] = useState('');
  const [erro, setErro] = useState('');
  const salvar = async () => {
    setErro(''); setMsg('');
    try { await api.post('/api/painel/pizzaria/config', { ...c, pedidoMinimo: num(c.pedidoMinimo) }); setMsg('Salvo.'); recarregar(); } catch (e) { setErro(e.message); }
  };
  const marca = (k, rotulo) => <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={!podeAgir} checked={c[k]} onChange={(e) => setC({ ...c, [k]: e.target.checked })} />{rotulo}</label>;
  return (
    <Secao titulo="Configuração">
      <Erro t={erro} />
      {msg && <p className="mb-3 rounded bg-emerald-50 p-2 text-sm text-emerald-900">{msg}</p>}
      <div className="space-y-3">
        <label className="flex items-center gap-2 text-base font-medium"><input type="checkbox" disabled={!podeAgir} checked={c.aberta} onChange={(e) => setC({ ...c, aberta: e.target.checked })} />Loja aberta para receber pedidos</label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-slate-600 sm:col-span-2">Endereço da página dos clientes
            <span className="mt-1 flex items-center overflow-hidden rounded border border-slate-300 text-sm"><span className="bg-slate-100 px-3 py-2 text-slate-500">{window.location.origin}/pizza/</span><input className="w-full px-3 py-2" disabled={!podeAgir} value={c.slug ?? ''} onChange={(e) => setC({ ...c, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} placeholder="nome-da-sua-loja" /></span>
            <span className="text-slate-500">Cada loja tem o seu endereço. Use letras, números e hífen. Se mudar, o link antigo deixa de funcionar.</span></label>
          <label className="block text-xs text-slate-600">Nome na página<input className={`${campo} w-full`} value={c.nome} onChange={(e) => setC({ ...c, nome: e.target.value })} /></label>
          <label className="block text-xs text-slate-600">Tempo estimado (ex.: 40 a 60 min)<input className={`${campo} w-full`} value={c.tempoEstimado} onChange={(e) => setC({ ...c, tempoEstimado: e.target.value })} /></label>
          <label className="block text-xs text-slate-600">Aviso no topo<input className={`${campo} w-full`} value={c.aviso} onChange={(e) => setC({ ...c, aviso: e.target.value })} /></label>
          <label className="block text-xs text-slate-600">Preço da pizza com vários sabores
            <select className={`${campo} w-full`} disabled={!podeAgir} value={c.precoSabores} onChange={(e) => setC({ ...c, precoSabores: e.target.value })}>
              <option value="MAIOR">Cobrar o sabor mais caro</option>
              <option value="MEDIA">Cobrar a média dos sabores</option>
            </select></label>
          <label className="block text-xs text-slate-600">Pedido mínimo (R$)<input className={`${campo} w-full`} inputMode="decimal" value={c.pedidoMinimo} onChange={(e) => setC({ ...c, pedidoMinimo: e.target.value })} /></label>
        </div>
        <div className="grid gap-1 sm:grid-cols-2">
          {marca('entrega', 'Aceitar entrega')}{marca('retirada', 'Aceitar retirada na loja')}
          {marca('pagMp', 'Pagamento online (cartão, Pix e saldo, via Mercado Pago)')}{marca('pagPix', 'Pix direto (QR na própria página)')}{marca('pagDinheiro', 'Dinheiro')}{marca('pagCartao', 'Cartão na entrega/retirada')}
        </div>
        <p className="text-xs text-slate-500">As opções do Mercado Pago só aparecem para o cliente quando a chave do Mercado Pago está configurada no servidor.</p>
        <ModoMp mp={d.mp} podeAgir={podeAgir} recarregar={recarregar} />
        {podeAgir && <button type="button" className={botao} onClick={salvar}>Salvar</button>}
        <p className="text-sm">Página dos clientes: <a className="text-marca-escuro underline" href={`/pizza/${d.config.slug}`} target="_blank" rel="noreferrer">{window.location.origin}/pizza/{d.config.slug}</a></p>
      </div>
    </Secao>
  );
}

function ModoMp({ mp, podeAgir, recarregar }) {
  const [erro, setErro] = useState('');
  const trocar = async (modo) => {
    if (modo === mp.modo) return;
    if (modo === 'producao' && !window.confirm('Passar para PRODUÇÃO? Os próximos pagamentos serão cobranças reais.')) return;
    setErro('');
    try { await api.post('/api/painel/pizzaria/mp-modo', { modo }); recarregar(); } catch (e) { setErro(e.message); }
  };
  const botaoModo = (modo, rotulo, ok) => (
    <button type="button" disabled={!podeAgir || !ok} onClick={() => trocar(modo)}
      className={`rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-40 ${mp.modo === modo ? (modo === 'producao' ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white') : 'border border-slate-300 bg-white'}`}>{rotulo}</button>
  );
  return (
    <div className={`rounded-xl border-2 p-3 ${mp.modo === 'producao' ? 'border-emerald-500 bg-emerald-50' : 'border-amber-400 bg-amber-50'}`}>
      <p className="font-semibold">Mercado Pago: {mp.modo === 'producao' ? 'PRODUÇÃO (cobranças reais)' : 'MODO TESTE (ninguém é cobrado de verdade)'}</p>
      <div className="mt-2 flex flex-wrap gap-2">{botaoModo('teste', 'Teste', mp.teste)}{botaoModo('producao', 'Produção', mp.producao)}</div>
      {(!mp.teste || !mp.producao) && <p className="mt-2 text-xs text-slate-600">Falta a variável <b>{!mp.teste ? 'MP_ACCESS_TOKEN_TESTE' : 'MP_ACCESS_TOKEN_PROD'}</b> no servidor (arquivo .env) para liberar essa opção.</p>}
      <Erro t={erro} />
    </div>
  );
}

export function Pizzaria({ podeAgir, aba }) {
  const { d, erro, recarregar } = useAdmin();
  if (erro) return <Erro t={erro} />;
  if (!d) return null;
  if (aba === 'cardapio') return <Cardapio d={d} recarregar={recarregar} podeAgir={podeAgir} />;
  if (aba === 'tamanhos') return <ListaSimples titulo="Tamanhos das pizzas" itens={d.tamanhos} url="/api/painel/pizzaria/tamanhos" podeAgir={podeAgir} recarregar={recarregar} comSabores dica="Ex.: Pequena (1 sabor), Média (até 2), Grande (até 4). Cada pizza tem um preço por tamanho. A ordem define como aparecem." />;
  if (aba === 'bairros') return <ListaSimples titulo="Bairros de entrega" itens={d.bairros} url="/api/painel/pizzaria/bairros" podeAgir={podeAgir} recarregar={recarregar} comTaxa dica="Cada bairro tem a sua taxa de entrega." />;
  return <Config d={d} recarregar={recarregar} podeAgir={podeAgir} />;
}
