// Revenda: lista de pães e lanches com os preços de revenda (a mesma tabela da entrega), em texto pronto para o WhatsApp.
import { useEffect, useMemo, useState } from 'react';
import { api, moeda } from './api.js';
import { Secao } from './ui.jsx';

const ehKg = (u) => /^(kg|kgs|quilo|quilos)$/i.test(String(u ?? '').trim());
const bonito = (t) => String(t).toLowerCase().replace(/(^|[\s(-])(\S)/g, (_, a, b) => a + b.toUpperCase()).replace(/\b(De|Do|Da|Com|Sem|Un)\b/g, (x) => x.toLowerCase());
const cada = (c) => (ehKg(c.unidade) ? 'o kg' : c.unidade === 'bandeja' ? 'a bandeja' : c.unidade === 'prato' ? 'o prato' : 'cada');

// "MINI ESFIRRA - PRATO 3 UN" -> "Mini esfirra (prato com 3 un)"
function nomeLanche(c) {
  const m = c.descricao.match(/^(.*?)\s*-\s*(PRATO|BANDEJA)\s*(\d+)\s*UN$/i);
  if (m) return `${bonito(m[1])} (${m[2].toLowerCase()} com ${m[3]} un)`;
  return bonito(c.descricao.replace(/\s*-\s*PACOTE\s*\(KG\)\s*$/i, '').replace(/\s*-\s*PRATO\s*$/i, ' (prato)'));
}

export function Revenda() {
  const [tabela, setTabela] = useState(null);
  const [erro, setErro] = useState('');
  const [titulo, setTitulo] = useState('Tabela de revenda');
  const [rodape, setRodape] = useState('');
  const [desconto, setDesconto] = useState('0');
  // o que o usuário desmarcou fica lembrado neste navegador
  const [excluidos, setExcluidos] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('revenda_excluidos') ?? '[]')); } catch { return new Set(); } });
  const [copiado, setCopiado] = useState(false);
  const [editado, setEditado] = useState(null);

  const [atualizando, setAtualizando] = useState(false);
  const carregar = async () => {
    setAtualizando(true); setErro('');
    try { setTabela(await api.get('/api/painel/revenda/tabela')); setEditado(null); } catch (x) { setErro(x.message); } finally { setAtualizando(false); }
  };
  useEffect(() => { carregar(); }, []);

  const texto = useMemo(() => {
    if (!tabela) return '';
    const itens = tabela.itens;
    const caseiro = itens.find((c) => c.id === 'e1');
    const especial = itens.find((c) => c.id === 'e9');
    const outros = itens.filter((c) => c.id !== 'e1' && c.id !== 'e9');
    const linhas = [`*${titulo.trim() || 'Tabela de revenda'}*`, '', '*Pães*'];
    if (caseiro) {
      linhas.push(`• Pão caseiro (sal, milho, leite e outros): ${moeda(caseiro.preco)} cada`);
      if (caseiro.qtdFaixa) linhas.push(`   A partir de ${caseiro.qtdFaixa} pães: ${moeda(caseiro.precoFaixa)} cada (vale para a soma dos pães caseiros do pedido)`);
    }
    if (especial) linhas.push(`• Pães especiais (${tabela.especiais.join(', ')}): ${moeda(especial.preco)} cada`);
    linhas.push('', '*Lanches*');
    for (const c of outros) linhas.push(`• ${nomeLanche(c)}: ${moeda(c.preco)} ${cada(c)}`);
    const pct = Math.min(100, Math.max(0, Number(String(desconto).replace(',', '.')) || 0));
    const doCadastro = (tabela.cadastro ?? []).filter((c) => !excluidos.has(c.descricao));
    if (doCadastro.length) {
      linhas.push('', '*Outros produtos*');
      for (const c of doCadastro) {
        const preco = Math.round(Number(c.preco) * (1 - pct / 100) * 100) / 100;
        linhas.push(`• ${bonito(c.descricao)}: ${moeda(preco)} ${ehKg(c.unidade) ? 'o kg' : 'cada'}`);
      }
    }
    if (rodape.trim()) linhas.push('', rodape.trim());
    return linhas.join('\n');
  }, [tabela, titulo, rodape, desconto, excluidos]);

  const mostrado = editado ?? texto;
  const copiar = async () => {
    try { await navigator.clipboard.writeText(mostrado); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { setErro('Não consegui copiar sozinho: selecione o texto e copie.'); }
  };

  return (
    <div className="space-y-4">
      <Secao titulo="Lista de revenda">
        <p className="mb-3 text-sm text-slate-500">Pães e lanches com os preços de revenda (a mesma tabela da entrega), prontos para colar no WhatsApp.</p>
        <button type="button" disabled={atualizando} onClick={carregar} className="mb-3 rounded border border-slate-300 bg-white px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-50">{atualizando ? 'Atualizando…' : 'Atualizar'}</button>
        {erro && <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-800">{erro}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="text-xs text-slate-500">Título</span>
            <input className="w-full rounded border border-slate-300 px-3 py-2 text-sm" value={titulo} onChange={(e) => { setTitulo(e.target.value); setEditado(null); }} /></label>
          <label className="block"><span className="text-xs text-slate-500">Frase no final (opcional)</span>
            <input className="w-full rounded border border-slate-300 px-3 py-2 text-sm" placeholder="Ex.: Pedidos com 1 dia de antecedência" value={rodape} onChange={(e) => { setRodape(e.target.value); setEditado(null); }} /></label>
        </div>
        <label className="mt-3 block max-w-xs"><span className="text-xs text-slate-500">Desconto de revenda nos outros produtos (%)</span>
          <input className="w-full rounded border border-slate-300 px-3 py-2 text-sm" inputMode="decimal" value={desconto} onChange={(e) => { setDesconto(e.target.value); setEditado(null); }} /></label>
        {(tabela?.cadastro?.length ?? 0) > 0 && (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-slate-600">Outros produtos do cadastro na lista ({tabela.cadastro.length - excluidos.size} de {tabela.cadastro.length})</summary>
            <div className="mt-2 grid max-h-64 gap-1 overflow-auto sm:grid-cols-2">
              {tabela.cadastro.map((c) => (
                <label key={c.descricao} className="flex items-center gap-2">
                  <input type="checkbox" checked={!excluidos.has(c.descricao)} onChange={() => { setExcluidos((s) => { const n = new Set(s); if (n.has(c.descricao)) n.delete(c.descricao); else n.add(c.descricao); try { localStorage.setItem('revenda_excluidos', JSON.stringify([...n])); } catch { /* sem armazenamento */ } return n; }); setEditado(null); }} />
                  <span>{bonito(c.descricao)} · {moeda(c.preco)}</span>
                </label>
              ))}
            </div>
          </details>
        )}
      </Secao>
      <Secao titulo="Texto para enviar">
        <textarea className="h-80 w-full rounded border border-slate-300 p-3 font-mono text-sm" value={mostrado} onChange={(e) => setEditado(e.target.value)} />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={copiar} className="rounded-lg bg-marca px-4 py-2 text-sm font-medium text-white">{copiado ? 'Copiado!' : 'Copiar'}</button>
          {editado != null && <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => setEditado(null)}>Refazer o texto</button>}
        </div>
      </Secao>
    </div>
  );
}
