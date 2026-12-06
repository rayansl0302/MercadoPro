// Página pública de pedidos da pizzaria (/pizza): sem login. O preço mostrado aqui é só informativo: o servidor recalcula tudo.
import { useEffect, useMemo, useState } from 'react';
import { api, moeda } from './api.js';

const ROTULO_STATUS = { NOVO: 'Pedido recebido', EM_PREPARO: 'Em preparo', SAIU: 'Saiu para entrega', ENTREGUE: 'Entregue', CANCELADO: 'Cancelado' };
const campo = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';

function Acompanhar({ resposta, tipo }) {
  const [st, setSt] = useState(null);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    const buscar = () => api.get(`/api/publico/pizza/pedido/${resposta.codigo}`).then(setSt).catch(() => {});
    buscar();
    const t = setInterval(buscar, 10000);
    return () => clearInterval(t);
  }, [resposta.codigo]);
  const pagoPix = resposta.pagamento === 'PIX' && st?.pago;
  return (
    <div className="mx-auto max-w-md space-y-4 p-4">
      <div className="rounded-2xl bg-white p-5 text-center shadow ring-1 ring-slate-200">
        <p className="text-sm text-slate-500">Seu pedido</p>
        <p className="text-3xl font-bold tracking-widest">{resposta.codigo}</p>
        <p className="mt-2 text-lg font-medium">{ROTULO_STATUS[st?.status ?? 'NOVO']}</p>
        <p className="text-sm text-slate-500">Total {moeda(resposta.total)} · {tipo === 'ENTREGA' ? 'entrega' : 'retirada'}</p>
        <p className="mt-2 text-xs text-slate-500">Guarde o código: ele acompanha o pedido. Esta tela atualiza sozinha.</p>
      </div>
      {resposta.pagamento === 'PIX' && (
        <div className="rounded-2xl bg-white p-5 text-center shadow ring-1 ring-slate-200">
          {pagoPix ? <p className="font-medium text-emerald-700">Pix recebido. Obrigado!</p> : (
            <>
              <p className="mb-2 font-medium">Pague com Pix para confirmar</p>
              {resposta.pix?.qrBase64 && <img alt="QR Code Pix" className="mx-auto h-48 w-48" src={`data:image/png;base64,${resposta.pix.qrBase64}`} />}
              <textarea readOnly className="mt-2 h-20 w-full rounded border border-slate-300 p-2 text-xs" value={resposta.pix?.copiaECola ?? ''} />
              <button type="button" className="mt-2 w-full rounded-lg bg-marca py-2 text-sm font-medium text-white"
                onClick={async () => { try { await navigator.clipboard.writeText(resposta.pix.copiaECola); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* copie manualmente */ } }}>
                {copiado ? 'Copiado!' : 'Copiar código Pix'}
              </button>
              <p className="mt-2 text-xs text-slate-500">O Pix vale por 30 minutos.</p>
            </>
          )}
        </div>
      )}
      {resposta.pagamento !== 'PIX' && <p className="text-center text-sm text-slate-600">Pagamento {resposta.pagamento === 'DINHEIRO' ? 'em dinheiro' : 'no cartão'} {tipo === 'ENTREGA' ? 'na entrega' : 'na retirada'}.</p>}
    </div>
  );
}

export default function Pedido() {
  const [c, setC] = useState(null);
  const [erro, setErro] = useState('');
  const [carrinho, setCarrinho] = useState([]);   // { itemId, tamanhoId, nome, tamanho, preco, qtd }
  const [passo, setPasso] = useState('cardapio');
  const [f, setF] = useState({ nome: '', telefone: '', tipo: 'ENTREGA', endereco: '', bairroId: '', pagamento: '', trocoPara: '', observacao: '' });
  const [enviando, setEnviando] = useState(false);
  const [resposta, setResposta] = useState(null);

  useEffect(() => { api.get('/api/publico/pizza/cardapio').then(setC).catch((e) => setErro(e.message)); }, []);
  useEffect(() => {
    if (!c) return;
    setF((x) => ({
      ...x,
      tipo: x.tipo === 'ENTREGA' && !c.entrega ? 'RETIRADA' : x.tipo === 'RETIRADA' && !c.retirada ? 'ENTREGA' : x.tipo,
      pagamento: x.pagamento || (c.pagamentos.pix ? 'PIX' : c.pagamentos.dinheiro ? 'DINHEIRO' : 'CARTAO'),
    }));
  }, [c]);

  const subtotal = useMemo(() => carrinho.reduce((s, i) => s + i.preco * i.qtd, 0), [carrinho]);
  const bairro = c?.bairros.find((b) => String(b.id) === String(f.bairroId));
  const taxa = f.tipo === 'ENTREGA' && bairro ? bairro.taxa : 0;
  const total = subtotal + taxa;
  const qtdTotal = carrinho.reduce((s, i) => s + i.qtd, 0);

  const adicionar = (item, tamanhoId, preco) => {
    const tam = c.tamanhos.find((t) => t.id === tamanhoId)?.nome ?? '';
    setCarrinho((cs) => {
      const i = cs.findIndex((x) => x.itemId === item.id && x.tamanhoId === tamanhoId);
      if (i >= 0) return cs.map((x, k) => (k === i ? { ...x, qtd: Math.min(20, x.qtd + 1) } : x));
      return [...cs, { itemId: item.id, tamanhoId, nome: item.nome, tamanho: tam, preco, qtd: 1 }];
    });
  };
  const mudarQtd = (i, d) => setCarrinho((cs) => cs.map((x, k) => (k === i ? { ...x, qtd: x.qtd + d } : x)).filter((x) => x.qtd > 0));

  const enviar = async (e) => {
    e.preventDefault();
    setEnviando(true); setErro('');
    try {
      const r = await api.post('/api/publico/pizza/pedido', {
        nome: f.nome, telefone: f.telefone, tipo: f.tipo, endereco: f.endereco, bairroId: f.tipo === 'ENTREGA' ? Number(f.bairroId) || undefined : undefined,
        pagamento: f.pagamento, trocoPara: f.pagamento === 'DINHEIRO' && f.trocoPara ? Number(String(f.trocoPara).replace(',', '.')) : undefined, observacao: f.observacao,
        itens: carrinho.map((i) => ({ itemId: i.itemId, tamanhoId: i.tamanhoId, qtd: i.qtd })),
      });
      setResposta(r);
    } catch (x) { setErro(x.message); } finally { setEnviando(false); }
  };

  if (erro && !c) return <p className="p-6 text-center text-red-700">{erro}</p>;
  if (!c) return null;
  if (resposta) return <Acompanhar resposta={resposta} tipo={f.tipo} />;

  const grupos = [['pizza', 'Pizzas'], ['bebida', 'Bebidas'], ['outro', 'Outros']];
  return (
    <div className="mx-auto max-w-2xl pb-28">
      <header className="bg-marca px-4 py-5 text-white">
        <h1 className="text-xl font-bold">{c.nome}</h1>
        <p className="text-sm opacity-90">{c.aberta ? `Aberto agora${c.tempoEstimado ? ` · ${c.tempoEstimado}` : ''}` : 'Fechado no momento'}</p>
        {c.aviso && <p className="mt-1 text-sm">{c.aviso}</p>}
      </header>
      {!c.aberta && <p className="m-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Estamos fechados agora. Você pode ver o cardápio, mas ainda não dá para fazer o pedido.</p>}

      {passo === 'cardapio' && (
        <div className="space-y-5 p-4">
          {grupos.map(([tipo, titulo]) => {
            const itens = c.itens.filter((i) => i.tipo === tipo);
            if (!itens.length) return null;
            return (
              <section key={tipo}>
                <h2 className="mb-2 text-lg font-semibold">{titulo}</h2>
                <ul className="space-y-3">
                  {itens.map((i) => (
                    <li key={i.id} className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
                      <p className="font-medium">{i.nome}</p>
                      {i.descricao && <p className="text-sm text-slate-500">{i.descricao}</p>}
                      <div className="mt-2 flex flex-wrap gap-2">
                        {i.precos.map((p) => (
                          <button key={p.tamanhoId ?? 'u'} type="button" disabled={!c.aberta} onClick={() => adicionar(i, p.tamanhoId, p.preco)}
                            className="rounded-lg border border-marca px-3 py-1.5 text-sm text-marca-escuro hover:bg-marca-claro disabled:opacity-40">
                            {p.tamanhoId ? `${c.tamanhos.find((t) => t.id === p.tamanhoId)?.nome ?? ''} · ` : ''}{moeda(p.preco)} +
                          </button>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {c.itens.length === 0 && <p className="text-center text-slate-500">Cardápio em preparação.</p>}
        </div>
      )}

      {passo === 'finalizar' && (
        <form onSubmit={enviar} className="space-y-3 p-4">
          <h2 className="text-lg font-semibold">Seu pedido</h2>
          <ul className="divide-y divide-slate-200 rounded-xl bg-white ring-1 ring-slate-200">
            {carrinho.map((i, k) => (
              <li key={`${i.itemId}-${i.tamanhoId}`} className="flex items-center justify-between gap-2 p-3 text-sm">
                <span>{i.nome}{i.tamanho ? ` (${i.tamanho})` : ''}</span>
                <span className="flex items-center gap-2">
                  <button type="button" className="h-7 w-7 rounded border" onClick={() => mudarQtd(k, -1)}>−</button>{i.qtd}
                  <button type="button" className="h-7 w-7 rounded border" onClick={() => mudarQtd(k, 1)}>+</button>
                  <span className="w-20 text-right">{moeda(i.preco * i.qtd)}</span>
                </span>
              </li>
            ))}
          </ul>
          <input className={campo} placeholder="Seu nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required />
          <input className={campo} placeholder="WhatsApp com DDD" inputMode="tel" value={f.telefone} onChange={(e) => setF({ ...f, telefone: e.target.value })} required />
          <div className="flex gap-2">
            {c.entrega && <button type="button" onClick={() => setF({ ...f, tipo: 'ENTREGA' })} className={`flex-1 rounded-lg border py-2 text-sm ${f.tipo === 'ENTREGA' ? 'border-marca bg-marca-claro font-medium' : ''}`}>Entrega</button>}
            {c.retirada && <button type="button" onClick={() => setF({ ...f, tipo: 'RETIRADA' })} className={`flex-1 rounded-lg border py-2 text-sm ${f.tipo === 'RETIRADA' ? 'border-marca bg-marca-claro font-medium' : ''}`}>Retirar na loja</button>}
          </div>
          {f.tipo === 'ENTREGA' && (
            <>
              <select className={campo} value={f.bairroId} onChange={(e) => setF({ ...f, bairroId: e.target.value })} required>
                <option value="">Bairro</option>
                {c.bairros.map((b) => <option key={b.id} value={b.id}>{b.nome} · entrega {moeda(b.taxa)}</option>)}
              </select>
              <input className={campo} placeholder="Rua, número e complemento" value={f.endereco} onChange={(e) => setF({ ...f, endereco: e.target.value })} required />
            </>
          )}
          <select className={campo} value={f.pagamento} onChange={(e) => setF({ ...f, pagamento: e.target.value })}>
            {c.pagamentos.pix && <option value="PIX">Pix (pague agora)</option>}
            {c.pagamentos.dinheiro && <option value="DINHEIRO">Dinheiro {f.tipo === 'ENTREGA' ? 'na entrega' : 'na retirada'}</option>}
            {c.pagamentos.cartao && <option value="CARTAO">Cartão {f.tipo === 'ENTREGA' ? 'na entrega' : 'na retirada'}</option>}
          </select>
          {f.pagamento === 'DINHEIRO' && <input className={campo} placeholder="Troco para quanto? (opcional)" inputMode="decimal" value={f.trocoPara} onChange={(e) => setF({ ...f, trocoPara: e.target.value })} />}
          <textarea className={campo} placeholder="Observações (ex.: sem cebola)" value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} />
          <div className="rounded-xl bg-white p-3 text-sm ring-1 ring-slate-200">
            <div className="flex justify-between"><span>Itens</span><span>{moeda(subtotal)}</span></div>
            {f.tipo === 'ENTREGA' && <div className="flex justify-between"><span>Entrega</span><span>{bairro ? moeda(taxa) : 'escolha o bairro'}</span></div>}
            <div className="mt-1 flex justify-between text-base font-semibold"><span>Total</span><span>{moeda(total)}</span></div>
            {c.pedidoMinimo > 0 && subtotal < c.pedidoMinimo && <p className="mt-1 text-amber-700">Pedido mínimo: {moeda(c.pedidoMinimo)}</p>}
          </div>
          {erro && <p className="rounded bg-red-50 p-2 text-sm text-red-800">{erro}</p>}
          <button disabled={enviando || !c.aberta} className="w-full rounded-lg bg-marca py-3 font-medium text-white disabled:opacity-50">{enviando ? 'Enviando…' : f.pagamento === 'PIX' ? 'Confirmar e gerar Pix' : 'Confirmar pedido'}</button>
          <button type="button" className="w-full text-sm underline" onClick={() => setPasso('cardapio')}>Voltar ao cardápio</button>
        </form>
      )}

      {passo === 'cardapio' && qtdTotal > 0 && (
        <div className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white p-3">
          <button type="button" onClick={() => setPasso('finalizar')} className="mx-auto flex w-full max-w-2xl items-center justify-between rounded-lg bg-marca px-4 py-3 font-medium text-white">
            <span>Ver pedido ({qtdTotal})</span><span>{moeda(subtotal)}</span>
          </button>
        </div>
      )}
    </div>
  );
}
