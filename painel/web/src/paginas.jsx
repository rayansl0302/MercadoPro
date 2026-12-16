import { useEffect, useState } from 'react';
import { baixarListaBalanca } from './pdfbalanca.js';
import { unidadeEhQuilo } from './balanca.js';
import { api, dataBr, dataHoraLoja, horaBr, lerDinheiro, moeda } from './api.js';
import { Grade } from './grade.jsx';
import { Barras, Cartao, Estado, Periodo, periodoInicial, Secao, Selo, Tabela, useDados } from './ui.jsx';

const dinheiroCol = (titulo, f) => ({ titulo, direita: true, render: (l) => moeda(f(l)) });

// ------------------------------------------------------------------ visão geral
export function VisaoGeral({ empresa, ir }) {
  const r = useDados('/api/painel/resumo', { empresa });
  return (
    <Estado r={r}>
      {(d) => (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Cartao titulo="Vendas hoje" valor={moeda(d.vendasHoje.total)} detalhe={`${d.vendasHoje.qtd} vendas`} onClick={() => ir('vendas')} />
            <Cartao titulo="Vendas no mês" valor={moeda(d.vendasMes.total)} detalhe={`${d.vendasMes.qtd} vendas`} onClick={() => ir('vendas')} />
            <Cartao titulo="Recebido hoje" valor={moeda(d.recebidoHoje)} detalhe="à vista + fiado recebido" tom="bom" />
            <Cartao titulo="Lucro líquido (mês)" valor={moeda(d.lucroMes.lucroLiquido)} detalhe="depois de custos e despesas" tom={d.lucroMes.lucroLiquido < 0 ? 'ruim' : 'bom'} />
            <Cartao titulo="Contas vencidas" valor={moeda(d.aPagar.vencidas.valor)} detalhe={`${d.aPagar.vencidas.qtd} contas`} tom={d.aPagar.vencidas.qtd ? 'ruim' : 'normal'} onClick={() => ir('pagar')} />
            <Cartao titulo="Vencem hoje" valor={moeda(d.aPagar.hoje.valor)} detalhe={`${d.aPagar.hoje.qtd} contas`} tom={d.aPagar.hoje.qtd ? 'alerta' : 'normal'} onClick={() => ir('pagar')} />
            <Cartao titulo="Próximos 7 dias" valor={moeda(d.aPagar.proximos7Dias.valor)} detalhe={`${d.aPagar.proximos7Dias.qtd} contas`} onClick={() => ir('pagar')} />
            <Cartao titulo={d.diferencaCaixaMes > 0.004 ? 'Sobra de caixa (mês)' : d.diferencaCaixaMes < -0.004 ? 'Falta de caixa (mês)' : 'Diferença de caixa (mês)'}
              valor={`${d.diferencaCaixaMes > 0.004 ? '+' : ''}${moeda(d.diferencaCaixaMes)}`}
              detalhe={`${d.diferencaCaixaMes > 0.004 ? 'sobrou dinheiro no caixa' : d.diferencaCaixaMes < -0.004 ? 'faltou dinheiro no caixa' : 'caixa batendo'} · ${d.diferencaCaixaMesCaixas} caixas fechados`}
              tom={d.diferencaCaixaMes < -0.004 ? 'ruim' : d.diferencaCaixaMes > 0.004 ? 'alerta' : 'normal'} onClick={() => ir('vendas')} />
          </div>
          <Secao titulo="Lucro líquido do mês · como foi calculado">
            <Tabela linhas={[
              { n: 'Vendas do mês', v: d.lucroMes.receita },
              { n: '− Custo das mercadorias vendidas', v: -d.lucroMes.custoMercadoria },
              { n: '− Taxas da maquininha (crédito/débito)', v: -d.lucroMes.taxasMaquininha },
              { n: '− Saídas para uso da loja (a custo)', v: -d.lucroMes.usoDaLoja },
              { n: '− Despesas fixas do mês (aba Metas)', v: -d.lucroMes.despesasFixas },
              { n: '− Contas pagas no mês (aluguel, energia, salários... sem fornecedor)', v: -d.lucroMes.contasPagas },
              { n: '− Sangrias do mês (retiradas do caixa)', v: -d.lucroMes.sangrias },
              { n: `− Transporte público (${moeda(d.lucroMes.despesaDiaria)} por dia × ${d.lucroMes.despesaDiariaDias} dias)`, v: -d.lucroMes.despesaDiariaTotal },
              { n: `− Diária de domingo (${moeda(d.lucroMes.diariaDomingo)} × ${d.lucroMes.domingos} domingos)`, v: -d.lucroMes.diariaDomingoTotal },
              { n: d.lucroMes.diferencaCaixa < -0.004 ? '− Falta de caixa (faltou dinheiro)' : d.lucroMes.diferencaCaixa > 0.004 ? '+ Sobra de caixa (sobrou dinheiro)' : '± Diferença de caixa', v: d.lucroMes.diferencaCaixa },
              { n: '= Lucro líquido', v: d.lucroMes.lucroLiquido, forte: true },
            ]} colunas={[
              { titulo: 'Item', render: (l) => (l.forte ? <b>{l.n}</b> : l.n) },
              { titulo: 'Valor', direita: true, render: (l) => (l.forte ? <b>{moeda(l.v)}</b> : moeda(l.v)) },
            ]} />
            <p className="mt-2 text-xs text-slate-500">O custo usa o preço de custo cadastrado hoje em cada produto{d.lucroMes.produtosSemCusto > 0 ? <>; <b>{d.lucroMes.produtosSemCusto} produto(s) vendido(s) estão sem custo</b> e foram estimados pela margem de {d.lucroMes.margemEstimada}% (aba Metas)</> : null}. O uso da loja também é estimado assim quando não tem custo. O transporte é cobrado todos os dias; a diária só aos domingos. Os dois valores se mudam na aba Metas. As despesas fixas são as cadastradas em Metas, pelo mês inteiro. As contas pagas do mês entram, exceto as da categoria "Fornecedor / mercadoria"{d.lucroMes.pagasFornecedor > 0 ? <> ({moeda(d.lucroMes.pagasFornecedor)} pagos no mês)</> : null}, porque a mercadoria já entra pelo custo das vendidas. Todas as sangrias do mês também são descontadas; se uma sangria foi para pagar uma conta que também está nas contas pagas, ela conta duas vezes. Se uma despesa estiver nas despesas fixas e também nas contas pagas, tire de uma delas para não contar duas vezes.</p>
          </Secao>
          <Secao titulo="Caixas abertos agora">
            <Tabela vazio="Nenhum caixa aberto." linhas={d.caixasAbertos} colunas={[
              { titulo: 'Caixa', render: (l) => l.terminal || `#${l.id}` },
              { titulo: 'Operador', render: (l) => l.operador ?? '—' },
              { titulo: 'Aberto em', render: (l) => dataHoraLoja(l.aberto_em) },
            ]} />
          </Secao>
          {d.produtosSemEstoque > 0 && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              {d.produtosSemEstoque} produtos estão sem estoque. <button className="underline" onClick={() => ir('estoque')}>Ver estoque</button>
            </p>
          )}
        </div>
      )}
    </Estado>
  );
}

// ------------------------------------------------------------------ vendas
export function Vendas({ empresa }) {
  const [per, setPer] = useState(periodoInicial());
  const [detalhe, setDetalhe] = useState(null);
  const [agrupar, setAgrupar] = useState('dia');
  const serie = useDados('/api/painel/vendas', { ...per, agrupar, empresa });
  const lista = useDados('/api/painel/vendas/lista', { ...per, empresa });
  const grupos = [['dia', 'Por dia'], ['mes', 'Por mês'], ['hora', 'Por hora'], ['forma', 'Por forma'], ['operador', 'Por operador'], ['tipo', 'Por tipo (lanche × mercadoria)']];
  return (
    <div className="space-y-4">
      <Periodo valor={per} onChange={setPer} />
      <Secao titulo="Vendas" acao={
        <select className="rounded border border-slate-300 bg-white px-2 py-1 text-sm" value={agrupar} onChange={(e) => setAgrupar(e.target.value)}>
          {grupos.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>}>
        <Estado r={serie}>
          {(d) => {
            const total = d.serie.reduce((s, x) => s + x.total, 0);
            const qtd = d.serie.reduce((s, x) => s + x.qtd, 0);
            return (
              <>
                <p className="mb-3 text-sm text-slate-600">{qtd} vendas · <b>{moeda(total)}</b> · ticket médio {moeda(qtd ? total / qtd : 0)}</p>
                {d.serie.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">Sem vendas no período.</p> : (
                  <Barras itens={d.serie.map((x) => ({ rotulo: agrupar === 'dia' ? dataBr(x.chave) : agrupar === 'hora' ? `${x.chave}h` : x.chave, valor: x.total }))} formato={moeda} />
                )}
              </>
            );
          }}
        </Estado>
      </Secao>
      <Secao titulo="Últimas vendas do período">
        <Estado r={lista}>
          {(d) => (
            <Tabela linhas={d.vendas} vazio="Sem vendas no período." colunas={[
              { titulo: 'Nº', render: (l) => l.id },
              { titulo: 'Data', render: (l) => dataHoraLoja(l.data_hora) },
              { titulo: 'Operador', render: (l) => l.operador ?? '—' },
              { titulo: 'Forma', render: (l) => <>{l.forma_pagamento ?? '—'} {l.forma_pagamento === 'Prazo' && !l.esta_pago && <Selo texto="fiado" tom="amarelo" />}</> },
              dinheiroCol('Valor', (l) => l.valor_final),
              { titulo: '', direita: true, render: (l) => <button className="rounded border border-marca px-2 py-1 text-xs text-marca hover:bg-marca-claro" onClick={() => setDetalhe(l.id)}>Ver itens</button> },
            ]} />
          )}
        </Estado>
      </Secao>
      {detalhe && <DetalheVenda id={detalhe} onFechar={() => setDetalhe(null)} />}
    </div>
  );
}

// itens vendidos de uma venda (o que a loja tem agora: venda cancelada na loja some do painel no envio seguinte)
function DetalheVenda({ id, onFechar }) {
  const r = useDados(`/api/painel/vendas/${id}`, {});
  return (
    <Modal titulo={`Venda nº ${id}`} onFechar={onFechar}>
      <Estado r={r}>
        {({ venda: v, itens }) => (
          <div className="space-y-3 text-sm">
            <div className="text-slate-600">
              {dataHoraLoja(v.data_hora)} · {v.operador ?? 'sem operador'} · {v.forma_pagamento ?? '—'}
              {v.forma_pagamento === 'Prazo' && !v.esta_pago && <> <Selo texto="fiado" tom="amarelo" /></>}
            </div>
            <Tabela linhas={itens} vazio="Esta venda não tem itens registrados." colunas={[
              { titulo: 'Produto', render: (l) => <>{l.produto}{l.lanche && <> <Selo texto="lanche" tom="amarelo" /></>}</> },
              { titulo: 'Qtd', direita: true, render: (l) => l.quantidade },
              dinheiroCol('Unit.', (l) => l.precoVendido),
              dinheiroCol('Total', (l) => l.total),
            ]} />
            <div className="space-y-1 border-t border-slate-200 pt-2 text-right">
              {v.desconto > 0 && <div>Desconto: {moeda(v.desconto)}</div>}
              {v.taxa > 0 && <div>Taxa: {v.taxa}%</div>}
              {v.taxa_maquina > 0 && <div className="text-xs text-slate-500">Maquininha{v.maquina ? ` ${v.maquina}` : ''}: taxa {v.taxa_maquina}% · custo {moeda(v.custo_taxa)} (o cliente pagou o preço da gôndola)</div>}
              <div className="text-base font-semibold">Total: {moeda(v.valor_final)}</div>
              {v.forma_pagamento === 'Dinheiro' && <div className="text-xs text-slate-500">Recebido {moeda(v.valor_recebido)} · troco {moeda(v.troco)}</div>}
            </div>
            <div className="flex justify-end"><button className="rounded bg-marca px-4 py-2 text-sm font-medium text-white" onClick={onFechar}>Fechar</button></div>
          </div>
        )}
      </Estado>
    </Modal>
  );
}

// ------------------------------------------------------------------ operadores
export function Operadores({ empresa }) {
  const [per, setPer] = useState(periodoInicial());
  const r = useDados('/api/painel/operadores', { ...per, empresa });
  return (
    <div className="space-y-4">
      <Periodo valor={per} onChange={setPer} />
      <Secao titulo="Desempenho por operador">
        <Estado r={r}>
          {(d) => (
            <Tabela linhas={d.operadores} colunas={[
              { titulo: 'Operador', render: (l) => <>{l.nome} {l.gerente && <Selo texto="gerente" tom="azul" />} {!l.ativo && <Selo texto="inativo" />}</> },
              { titulo: 'Vendas', direita: true, render: (l) => l.vendas },
              dinheiroCol('Total', (l) => l.total),
              dinheiroCol('Ticket médio', (l) => l.ticketMedio),
              { titulo: 'Cancel.', direita: true, render: (l) => (l.cancelamentos ? <span className="text-red-700">{l.cancelamentos} · {moeda(l.valorCancelado)}</span> : '—') },
              { titulo: 'Horas logado', direita: true, render: (l) => `${l.horasLogado} h` },
              { titulo: 'Dif. de caixa', direita: true, render: (l) => (l.caixasFechados ? <span className={Math.abs(l.diferencaCaixas) > 0.004 ? 'text-amber-700' : ''}>{moeda(l.diferencaCaixas)}</span> : '—') },
            ]} />
          )}
        </Estado>
      </Secao>
    </div>
  );
}

// ------------------------------------------------------------------ caixas
function ModalCaixa({ caixa, onFechar }) {
  const r = useDados('/api/painel/caixa-detalhe', { id: caixa.id });
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onFechar}>
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold">Caixa {caixa.terminal || `#${caixa.id}`} · {caixa.operador ?? '—'}</h3>
            <p className="text-xs text-slate-500">{dataHoraLoja(caixa.aberto_em)} até {caixa.status === 'ABERTO' ? 'agora' : dataHoraLoja(caixa.fechado_em)}</p>
          </div>
          <button type="button" className="rounded border border-slate-300 px-3 py-1 text-sm" onClick={onFechar}>Fechar</button>
        </div>
        <Estado r={r}>
          {(d) => (
            <div className="space-y-4">
              <Secao titulo="Esperado x contado em cada forma de pagamento">
                <Tabela linhas={d.porForma} vazio="Sem dados." colunas={[
                  { titulo: 'Forma', render: (l) => l.forma },
                  { titulo: 'Vendas', direita: true, render: (l) => `${l.vendas} · ${moeda(l.totalVendido)}` },
                  { titulo: 'Esperado', direita: true, render: (l) => (l.esperado == null ? '—' : moeda(l.esperado)) },
                  { titulo: 'Contado', direita: true, render: (l) => (l.contado == null ? '—' : moeda(l.contado)) },
                  { titulo: 'Diferença', direita: true, render: (l) => (l.diferenca == null ? '—' : <span className={Math.abs(l.diferenca) > 0.004 ? 'font-medium text-amber-700' : ''}>{moeda(l.diferenca)}</span>) },
                ]} />
                <p className="mt-2 text-xs text-slate-500">Troco inicial: {moeda(d.caixa.troco_inicial)} (soma no esperado em Dinheiro). Diferença = contado − esperado: positivo é sobra, negativo é falta. Sangria em Pix/cartão não conta no esperado (regra do PDV novo, aplicada também aos caixas antigos).</p>
              </Secao>
              <Secao titulo="Sangrias, suprimentos e outras movimentações">
                <Tabela linhas={d.movimentos} vazio="Nenhuma movimentação." colunas={[
                  { titulo: 'Quando', render: (l) => (l.quando ? dataHoraLoja(l.quando) : '—') },
                  { titulo: 'Tipo', render: (l) => <Selo texto={l.tipo === 'SANGRIA' ? 'Sangria' : l.tipo === 'SUPRIMENTO' ? 'Suprimento' : l.tipo} tom={l.tipo === 'SANGRIA' ? 'amarelo' : 'verde'} /> },
                  { titulo: 'Forma', render: (l) => l.forma },
                  { titulo: 'Motivo', render: (l) => <>{l.motivo || '—'}{l.estornado ? <span className="text-xs text-red-700"> · estornada</span> : null}</> },
                  { titulo: 'Operador', render: (l) => l.operador || '—' },
                  dinheiroCol('Valor', (l) => l.valor),
                ]} />
              </Secao>
            </div>
          )}
        </Estado>
      </div>
    </div>
  );
}

export function Caixas() {
  const [per, setPer] = useState({ ...periodoInicial() });
  const [aberto, setAberto] = useState(null);
  const r = useDados('/api/painel/caixas', per);
  const duracao = (min) => (min == null ? '—' : `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`);
  return (
    <div className="space-y-4">
      <Periodo valor={per} onChange={setPer} />
      <Secao titulo="Abertura e fechamento de caixa">
        <Estado r={r}>
          {(d) => (
            <>
            <Tabela linhas={d.caixas} vazio="Nenhum caixa no período." colunas={[
              { titulo: 'Caixa', render: (l) => <button type="button" className="text-left font-medium text-marca underline decoration-dotted" title="Ver o detalhe por forma de pagamento" onClick={() => setAberto(l)}>{l.terminal || `#${l.id}`}</button> },
              { titulo: 'Operador', render: (l) => l.operador ?? '—' },
              { titulo: 'Abriu', render: (l) => dataHoraLoja(l.aberto_em) },
              { titulo: 'Fechou', render: (l) => (l.status === 'ABERTO' ? <Selo texto="aberto" tom="verde" /> : dataHoraLoja(l.fechado_em)) },
              { titulo: 'Duração', render: (l) => duracao(l.minutos) },
              dinheiroCol('Vendas', (l) => l.vendas),
              dinheiroCol('Sangrias', (l) => l.sangrias),
              dinheiroCol('Esperado', (l) => l.esperado),
              dinheiroCol('Contado', (l) => l.contado),
              { titulo: 'Diferença', direita: true, render: (l) => (l.status === 'ABERTO' ? '—' : <span className={Math.abs(l.diferenca) > 0.004 ? 'font-medium text-amber-700' : ''}>{moeda(l.diferenca)}</span>) },
              { titulo: 'Justificativa', render: (l) => (l.justificativa?.trim() ? <span className="block max-w-xs whitespace-normal text-xs text-slate-700">{l.justificativa}</span> : '—') },
            ]} />
            <p className="mt-3 text-sm text-slate-700">Total do período: <b>{d.caixas.filter((c) => c.status !== 'ABERTO').length} caixas fechados</b> · diferença somada <b>{moeda(d.caixas.reduce((s, c) => s + (c.status === 'ABERTO' ? 0 : Number(c.diferenca)), 0))}</b>. Escolha "Este mês" para comparar com o card da tela inicial. Sangrias em Pix/cartão não contam no esperado (não mexem no dinheiro da gaveta), inclusive nos caixas antigos.</p>
            </>
          )}
        </Estado>
      </Secao>
      {aberto && <ModalCaixa caixa={aberto} onFechar={() => setAberto(null)} />}
    </div>
  );
}

// ------------------------------------------------------------------ devedores
export function Devedores({ empresa }) {
  const r = useDados('/api/painel/devedores', { empresa });
  return (
    <Estado r={r}>
      {(d) => (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Cartao titulo="Total a receber" valor={moeda(d.total)} tom={d.total > 0 ? 'alerta' : 'normal'} />
            <Cartao titulo="Até 30 dias" valor={moeda(d.faixas.ate30)} />
            <Cartao titulo="31 a 60 dias" valor={moeda(d.faixas.de31a60)} />
            <Cartao titulo="61 a 90 dias" valor={moeda(d.faixas.de61a90)} />
            <Cartao titulo="Mais de 90 dias" valor={moeda(d.faixas.mais90)} tom={d.faixas.mais90 > 0 ? 'ruim' : 'normal'} />
          </div>
          <Secao titulo="Clientes devedores">
            <Tabela linhas={d.devedores} vazio="Ninguém está devendo." colunas={[
              { titulo: 'Cliente', render: (l) => l.nome },
              { titulo: 'Telefone', render: (l) => l.telefone ?? '—' },
              dinheiroCol('Deve', (l) => l.total),
              { titulo: 'Limite', direita: true, render: (l) => (l.limite == null ? '—' : <span className={l.acimaDoLimite ? 'font-medium text-red-700' : ''}>{moeda(l.limite)}</span>) },
              { titulo: 'Mais antiga', render: (l) => <>{dataBr(l.maisAntiga)} <span className="text-xs text-slate-500">({l.idadeDias} d)</span></> },
              { titulo: 'Última compra', render: (l) => dataBr(l.ultimaCompra) },
            ]} />
          </Secao>
        </div>
      )}
    </Estado>
  );
}

// ------------------------------------------------------------------ contas a pagar (com ações)
const STATUS_TOM = { ABERTA: 'amarelo', PAGA: 'verde', CANCELADA: 'cinza', VENCIDA: 'vermelho' };

export function ContasPagar(props) {
  return <Agrupada abas={[['c', 'Contas e boletos', <ListaContas {...props} />], ['f', 'Calendário e fluxo', <Fluxo empresa={props.empresa} />]]} />;
}

function ListaContas({ empresa, empresas, formas, podeAgir, avisar }) {
  const [status, setStatus] = useState('ABERTA');
  const hojeIso = new Date().toLocaleDateString('sv-SE');
  const limitesDoMes = (iso) => {
    const [ano, mm] = iso.split('-').map(Number);
    const p = String(mm).padStart(2, '0');
    return { de: `${ano}-${p}-01`, ate: `${ano}-${p}-${String(new Date(ano, mm, 0).getDate()).padStart(2, '0')}` };
  };
  const mesAtual = limitesDoMes(hojeIso);
  const [de, setDe] = useState(mesAtual.de);        // abre sempre no mês corrente
  const [ate, setAte] = useState(mesAtual.ate);
  const [categoria, setCategoria] = useState('');
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');
  useEffect(() => { const t = setTimeout(() => setBuscaAplicada(busca), 350); return () => clearTimeout(t); }, [busca]);
  const r = useDados('/api/painel/contas-pagar', { status, empresa, de: de || undefined, ate: ate || undefined, categoria: categoria || undefined, busca: buscaAplicada || undefined });
  const [baixando, setBaixando] = useState(null);
  const [lancando, setLancando] = useState(false);
  const [editando, setEditando] = useState(null);
  const [cancelando, setCancelando] = useState(null);
  const noMesAtual = de === mesAtual.de && ate === mesAtual.ate;
  const filtrando = !noMesAtual || categoria || busca;
  const limpar = () => { setDe(mesAtual.de); setAte(mesAtual.ate); setCategoria(''); setBusca(''); };
  const irParaMes = (delta) => {
    const [ano, mm] = (de || mesAtual.de).split('-').map(Number);
    const alvo = new Date(ano, mm - 1 + delta, 1);
    const lim = limitesDoMes(`${alvo.getFullYear()}-${String(alvo.getMonth() + 1).padStart(2, '0')}-01`);
    setDe(lim.de); setAte(lim.ate);
  };
  const umMesInteiro = de && ate && de.slice(0, 7) === ate.slice(0, 7) && de.endsWith('-01') && ate === limitesDoMes(de).ate;
  const rotuloPeriodo = !de && !ate ? 'Todo o período'
    : umMesInteiro ? new Date(Number(de.slice(0, 4)), Number(de.slice(5, 7)) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
    : 'Período personalizado';
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 text-sm">
          {[['ABERTA', 'Em aberto'], ['VENCIDA', 'Vencidas'], ['PAGA', 'Pagas'], ['TODAS', 'Todas']].map(([v, t]) => (
            <button key={v} onClick={() => setStatus(v)} className={`rounded-full px-3 py-1 ring-1 ${status === v ? 'bg-marca text-white ring-marca' : 'bg-white ring-slate-200'}`}>{t}</button>
          ))}
        </div>
        {podeAgir && <button onClick={() => setLancando(true)} className="rounded-lg bg-marca px-3 py-2 text-sm font-medium text-white hover:bg-marca-escuro">+ Lançar conta</button>}
      </div>
      <Estado r={r}>
        {(d) => (
          <>
            {status === 'ABERTA' && d.porCategoria.length > 0 && (
              <Secao titulo="Em aberto por categoria"><Barras itens={d.porCategoria.map((c) => ({ rotulo: `${c.categoria} (${c.qtd})`, valor: c.total }))} formato={moeda} /></Secao>
            )}
            <div className="flex flex-wrap items-end gap-3 rounded-xl bg-white p-3 text-sm ring-1 ring-slate-200">
              <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start">
                <button onClick={() => irParaMes(-1)} className="rounded-lg bg-white px-3 py-1.5 font-medium ring-1 ring-slate-300 hover:bg-slate-50">‹ Mês anterior</button>
                <span className="min-w-[9rem] text-center font-semibold capitalize">{rotuloPeriodo}</span>
                <button onClick={() => irParaMes(1)} className="rounded-lg bg-white px-3 py-1.5 font-medium ring-1 ring-slate-300 hover:bg-slate-50">Próximo mês ›</button>
              </div>
              <label className="block"><span className="mb-1 block text-xs text-slate-500">Vencimento de</span><input type="date" value={de} max={ate || undefined} onChange={(e) => setDe(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5" /></label>
              <label className="block"><span className="mb-1 block text-xs text-slate-500">até</span><input type="date" value={ate} min={de || undefined} onChange={(e) => setAte(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5" /></label>
              <label className="block"><span className="mb-1 block text-xs text-slate-500">Tipo</span>
                <select value={categoria} onChange={(e) => setCategoria(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5">
                  <option value="">Todos</option>
                  {d.categorias.map((c) => <option key={c} value={c}>{c === '__sem__' ? 'Sem categoria' : c}</option>)}
                </select></label>
              <label className="block min-w-[12rem] flex-1"><span className="mb-1 block text-xs text-slate-500">Pesquisar</span><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Descrição, fornecedor ou nº do documento" className="w-full rounded border border-slate-300 px-2 py-1.5" /></label>
              <div className="flex gap-1">
                <button onClick={() => { setDe(mesAtual.de); setAte(mesAtual.ate); }} className={`rounded-full px-3 py-1.5 ring-1 ${noMesAtual ? 'bg-marca text-white ring-marca' : 'bg-white ring-slate-200'}`}>Mês atual</button>
                <button onClick={() => { setDe(''); setAte(''); }} className={`rounded-full px-3 py-1.5 ring-1 ${!de && !ate ? 'bg-marca text-white ring-marca' : 'bg-white ring-slate-200'}`}>Todo o período</button>
                {filtrando && <button onClick={limpar} className="rounded-full px-3 py-1.5 text-marca hover:bg-marca-claro">Limpar filtros</button>}
              </div>
            </div>
            <p className="text-sm text-slate-600">{d.contas.length} conta(s) · total <b>{moeda(d.totalFiltrado)}</b></p>
            <Secao titulo="Contas">
              <Tabela linhas={d.contas} vazio="Nenhuma conta nesse filtro." colunas={[
                { titulo: 'Vencimento', render: (l) => dataBr(l.vencimento) },
                { titulo: 'Descrição', render: (l) => <>{l.descricao}{l.total_parcelas > 1 && <span className="text-xs text-slate-500"> {l.parcela}/{l.total_parcelas}</span>}</> },
                { titulo: 'Tipo', render: (l) => <>{l.categoria ?? '—'}{l.documento && <div className="text-xs text-slate-500">{l.documento}</div>}</> },
                { titulo: 'Situação', render: (l) => {
                  const vencida = l.status === 'ABERTA' && l.vencimento < d.hoje;
                  return <Selo texto={vencida ? 'VENCIDA' : l.status} tom={STATUS_TOM[vencida ? 'VENCIDA' : l.status] ?? 'cinza'} />;
                } },
                dinheiroCol('Valor', (l) => l.valor),
                { titulo: 'Ações', direita: true, render: (l) => (
                  <div className="flex flex-wrap justify-end gap-1">
                    {l.status === 'PAGA' && <span className="text-xs text-slate-500">{moeda(l.valor_pago)} · {l.forma_pagamento}</span>}
                    {l.status === 'CANCELADA' && <span className="whitespace-normal text-xs text-slate-500">Cancelada{l.motivo_cancelamento ? `: ${l.motivo_cancelamento}` : ''}</span>}
                    {podeAgir && l.status === 'ABERTA' && <button className="rounded border border-marca px-2 py-1 text-xs text-marca hover:bg-marca-claro" onClick={() => setBaixando(l)}>Marcar como paga</button>}
                    {podeAgir && l.status !== 'CANCELADA' && <button className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50" onClick={() => setEditando(l)}>Editar</button>}
                    {podeAgir && l.status === 'ABERTA' && <button className="rounded border border-red-300 px-2 py-1 text-xs text-red-700 hover:bg-red-50" onClick={() => setCancelando(l)}>Cancelar conta</button>}
                  </div>
                ) },
              ]} />
            </Secao>
          </>
        )}
      </Estado>
      {baixando && <ModalBaixa conta={baixando} formas={formas} onFechar={() => setBaixando(null)} onEnviado={() => { setBaixando(null); avisar('Pedido enviado. Será aplicado quando o programa da loja estiver aberto.'); r.recarregar(); }} />}
      {editando && <ModalEditar conta={editando} onFechar={() => setEditando(null)} onEnviado={() => { setEditando(null); avisar('Pedido de edição enviado. Será aplicado quando o programa da loja estiver aberto.'); r.recarregar(); }} />}
      {cancelando && <ModalCancelarConta conta={cancelando} onFechar={() => setCancelando(null)} onEnviado={() => { setCancelando(null); avisar('Pedido de cancelamento enviado. Será aplicado quando o programa da loja estiver aberto.'); r.recarregar(); }} />}
      {lancando && <ModalLancar empresas={empresas} empresaPadrao={empresa} onFechar={() => setLancando(false)} onEnviado={() => { setLancando(false); avisar('Pedido enviado. A conta aparece aqui depois que a loja aplicar.'); }} />}
    </div>
  );
}

function Modal({ titulo, onFechar, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onFechar}>
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-4 text-lg font-semibold">{titulo}</h3>
        {children}
      </div>
    </div>
  );
}

const Campo = ({ rotulo, children }) => <label className="mb-3 block text-sm"><span className="mb-1 block text-slate-600">{rotulo}</span>{children}</label>;
const entrada = 'w-full rounded border border-slate-300 px-3 py-2';

function useEnvio(onEnviado) {
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [chave] = useState(() => crypto.randomUUID());   // duplo clique devolve o mesmo pedido
  const enviar = async (tipo, payload) => {
    setEnviando(true); setErro('');
    try { await api.post('/api/painel/pedidos', { tipo, payload, chave }); onEnviado(); }
    catch (e) { setErro(e.message); setEnviando(false); }
  };
  return { erro, enviando, enviar };
}

function ModalBaixa({ conta, formas, onFechar, onEnviado }) {
  const [valor, setValor] = useState(String(conta.valor));
  const [forma, setForma] = useState(formas[1] ?? formas[0]);
  const [data, setData] = useState(new Date().toLocaleDateString('sv-SE'));
  const { erro, enviando, enviar } = useEnvio(onEnviado);
  return (
    <Modal titulo="Marcar conta como paga" onFechar={onFechar}>
      <p className="mb-4 text-sm text-slate-600">{conta.descricao} · vence {dataBr(conta.vencimento)} · {moeda(conta.valor)}</p>
      <Campo rotulo="Valor pago (R$)"><input className={entrada} inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} /></Campo>
      <Campo rotulo="Forma de pagamento"><select className={entrada} value={forma} onChange={(e) => setForma(e.target.value)}>{formas.map((f) => <option key={f}>{f}</option>)}</select></Campo>
      <Campo rotulo="Data do pagamento"><input type="date" className={entrada} value={data} onChange={(e) => setData(e.target.value)} /></Campo>
      {erro && <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-800">{erro}</p>}
      <p className="mb-4 text-xs text-slate-500">O pedido vai para a loja e é aplicado quando o programa estiver aberto (vale por 24 h).</p>
      <div className="flex justify-end gap-2">
        <button className="rounded px-3 py-2 text-sm" onClick={onFechar}>Cancelar</button>
        <button disabled={enviando} className="rounded bg-marca px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          onClick={() => enviar('CONTA_PAGAR_BAIXAR', { contaId: Number(conta.id), valorPago: lerDinheiro(valor), forma, data })}>Enviar pedido</button>
      </div>
    </Modal>
  );
}

function ModalEditar({ conta, onFechar, onEnviado }) {
  const paga = conta.status === 'PAGA';
  const [f, setF] = useState({
    descricao: conta.descricao ?? '', fornecedor: conta.fornecedor ?? '', categoria: conta.categoria ?? '', documento: conta.documento ?? '',
    observacao: conta.observacao ?? '', valor: String(conta.valor).replace('.', ','), vencimento: String(conta.vencimento).slice(0, 10),
  });
  const { erro, enviando, enviar } = useEnvio(onEnviado);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal titulo="Editar conta a pagar" onFechar={onFechar}>
      {paga && <p className="mb-3 rounded bg-amber-50 p-2 text-xs text-amber-900">Conta já paga: só os textos podem mudar. Para mudar valor ou vencimento, estorne o pagamento na loja.</p>}
      {conta.total_parcelas > 1 && <p className="mb-3 text-xs text-slate-500">Parcela {conta.parcela}/{conta.total_parcelas}: a edição vale só para esta parcela.</p>}
      <Campo rotulo="Descrição"><input className={entrada} value={f.descricao} onChange={set('descricao')} /></Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo rotulo="Fornecedor"><input className={entrada} value={f.fornecedor} onChange={set('fornecedor')} /></Campo>
        <Campo rotulo="Tipo / categoria"><input className={entrada} value={f.categoria} onChange={set('categoria')} /></Campo>
        <Campo rotulo="Nº do boleto / documento"><input className={entrada} value={f.documento} onChange={set('documento')} /></Campo>
        <Campo rotulo="Valor (R$)"><input className={entrada} inputMode="decimal" disabled={paga} value={f.valor} onChange={set('valor')} /></Campo>
        <Campo rotulo="Vencimento"><input type="date" className={entrada} disabled={paga} value={f.vencimento} onChange={set('vencimento')} /></Campo>
      </div>
      <Campo rotulo="Observação"><input className={entrada} value={f.observacao} onChange={set('observacao')} /></Campo>
      {erro && <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-800">{erro}</p>}
      <div className="flex justify-end gap-2">
        <button className="rounded px-3 py-2 text-sm" onClick={onFechar}>Fechar</button>
        <button disabled={enviando} className="rounded bg-marca px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          onClick={() => enviar('CONTA_PAGAR_EDITAR', {
            contaId: Number(conta.id), descricao: f.descricao, fornecedor: f.fornecedor, categoria: f.categoria, documento: f.documento,
            observacao: f.observacao, valor: paga ? Number(conta.valor) : lerDinheiro(f.valor), vencimento: f.vencimento,
          })}>Enviar pedido</button>
      </div>
    </Modal>
  );
}

function ModalCancelarConta({ conta, onFechar, onEnviado }) {
  const [motivo, setMotivo] = useState('');
  const { erro, enviando, enviar } = useEnvio(onEnviado);
  return (
    <Modal titulo="Cancelar conta a pagar" onFechar={onFechar}>
      <p className="mb-4 text-sm text-slate-600">{conta.descricao} · vence {dataBr(conta.vencimento)} · {moeda(conta.valor)}</p>
      <Campo rotulo="Motivo do cancelamento (obrigatório)"><textarea className={entrada} rows="3" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: boleto lançado em duplicidade" /></Campo>
      <div className="mb-3 flex flex-wrap gap-1">
        {['Lançado em duplicidade', 'Valor lançado errado', 'Negociado com o fornecedor', 'Compra devolvida'].map((m) => (
          <button key={m} type="button" onClick={() => setMotivo(m)} className="rounded-full border border-slate-300 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50">{m}</button>
        ))}
      </div>
      {erro && <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-800">{erro}</p>}
      <p className="mb-4 text-xs text-slate-500">Só vale para conta em aberto. O motivo fica registrado na loja.</p>
      <div className="flex justify-end gap-2">
        <button className="rounded px-3 py-2 text-sm" onClick={onFechar}>Voltar</button>
        <button disabled={enviando || motivo.trim().length < 3} className="rounded bg-red-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          onClick={() => enviar('CONTA_PAGAR_CANCELAR', { contaId: Number(conta.id), motivo })}>Cancelar a conta</button>
      </div>
    </Modal>
  );
}

function ModalLancar({ empresas, empresaPadrao, onFechar, onEnviado }) {
  const [f, setF] = useState({ descricao: '', fornecedor: '', categoria: '', documento: '', valor: '', vencimento: new Date().toLocaleDateString('sv-SE'), idEmpresa: empresaPadrao ?? empresas[0]?.id, parcelas: 1 });
  const { erro, enviando, enviar } = useEnvio(onEnviado);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal titulo="Lançar nova conta a pagar" onFechar={onFechar}>
      <Campo rotulo="Descrição"><input className={entrada} value={f.descricao} onChange={set('descricao')} /></Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo rotulo="Fornecedor"><input className={entrada} value={f.fornecedor} onChange={set('fornecedor')} /></Campo>
        <Campo rotulo="Tipo / categoria"><input className={entrada} list="cats" placeholder="Boleto, Aluguel…" value={f.categoria} onChange={set('categoria')} /><datalist id="cats">{['Boleto', 'Fornecedor', 'Aluguel', 'Energia', 'Água', 'Internet', 'Impostos', 'Salários', 'Outros'].map((c) => <option key={c} value={c} />)}</datalist></Campo>
        <Campo rotulo="Nº do boleto / documento"><input className={entrada} value={f.documento} onChange={set('documento')} /></Campo>
        <Campo rotulo={Number(f.parcelas) > 1 ? 'Valor TOTAL (R$), dividido nas parcelas' : 'Valor (R$)'}><input className={entrada} inputMode="decimal" value={f.valor} onChange={set('valor')} /></Campo>
        <Campo rotulo="Parcelas"><input type="number" min="1" max="60" className={entrada} value={f.parcelas} onChange={set('parcelas')} /></Campo>
        <Campo rotulo="1º vencimento"><input type="date" className={entrada} value={f.vencimento} onChange={set('vencimento')} /></Campo>
        <Campo rotulo="Empresa"><select className={entrada} value={f.idEmpresa} onChange={set('idEmpresa')}>{empresas.map((e) => <option key={e.id} value={e.id}>{e.apelido}</option>)}</select></Campo>
      </div>
      {(() => {
        const total = lerDinheiro(f.valor);
        const n = Number(f.parcelas);
        if (!(total > 0) || !(n >= 1)) return null;
        const centavos = Math.round(total * 100);
        const cada = Math.floor(centavos / n) / 100;
        const ultima = (centavos - Math.floor(centavos / n) * (n - 1)) / 100;
        return <p className="mb-3 rounded bg-slate-50 p-2 text-sm text-slate-700">{n > 1 ? <>{n} parcelas de <b>{moeda(cada)}</b>{ultima !== cada && <> (a última de <b>{moeda(ultima)}</b>)</>} · total <b>{moeda(total)}</b></> : <>Uma conta de <b>{moeda(total)}</b></>}</p>;
      })()}
      {erro && <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-800">{erro}</p>}
      <div className="flex justify-end gap-2">
        <button className="rounded px-3 py-2 text-sm" onClick={onFechar}>Cancelar</button>
        <button disabled={enviando} className="rounded bg-marca px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          onClick={() => enviar('CONTA_PAGAR_LANCAR', {
            descricao: f.descricao, fornecedor: f.fornecedor || undefined, categoria: f.categoria || undefined, documento: f.documento || undefined,
            valor: lerDinheiro(f.valor), vencimento: f.vencimento, idEmpresa: Number(f.idEmpresa), parcelas: Number(f.parcelas),
          })}>Enviar pedido</button>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ fluxo
export function Fluxo({ empresa }) {
  const [dias, setDias] = useState(30);
  const r = useDados('/api/painel/fluxo', { empresa, dias });
  return (
    <Estado r={r}>
      {(d) => (
        <div className="space-y-4">
          <div className="flex gap-1 text-sm">{[7, 30, 60, 90].map((n) => <button key={n} onClick={() => setDias(n)} className={`rounded-full px-3 py-1 ring-1 ${dias === n ? 'bg-marca text-white ring-marca' : 'bg-white ring-slate-200'}`}>{n} dias</button>)}</div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Cartao titulo={`A pagar em ${d.dias} dias`} valor={moeda(d.aPagarNoPeriodo)} tom="alerta" />
            <Cartao titulo="A receber (fiado)" valor={moeda(d.aReceberTotal)} />
            <Cartao titulo="Venda média diária (30 d)" valor={moeda(d.vendaMediaDiaria)} detalhe={`≈ ${moeda(d.vendaMediaDiaria * d.dias)} em ${d.dias} dias`} tom="bom" />
          </div>
          <Secao titulo="Contas a pagar por dia">
            {d.aPagarPorDia.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">Nada a pagar no período.</p>
              : <Barras itens={d.aPagarPorDia.map((x) => ({ rotulo: `${dataBr(x.dia)}${x.dia < d.hoje ? ' (venc.)' : ''}`, valor: x.total }))} formato={moeda} />}
          </Secao>
        </div>
      )}
    </Estado>
  );
}

// ------------------------------------------------------------------ estoque
// Grade de análise do estoque: ordenar clicando no título, filtrar em cada coluna, atalhos prontos e planilha.
function GradeEstoque() {
  const r = useDados('/api/painel/estoque-lista', {});
  const [detalhe, setDetalhe] = useState(null);
  const colunas = [
    { chave: 'descricao', titulo: 'Produto', tipo: 'texto', render: (l) => <button type="button" className="text-left font-medium text-marca underline decoration-dotted" title="Ver para onde saiu" onClick={() => setDetalhe(l)}>{l.descricao}</button> },
    { chave: 'codigoBarras', titulo: 'Código', tipo: 'texto' },
    { chave: 'unidade', titulo: 'Unidade', tipo: 'opcoes', valor: (l) => (unidadeEhQuilo(l.unidade) ? 'KG' : String(l.unidade ?? '').trim().toUpperCase() || '—') },
    { chave: 'situacao', titulo: 'Situação', tipo: 'opcoes' },
    { chave: 'quantidade', titulo: 'Qtd', tipo: 'numero', somar: true, somarSe: (l) => l.situacao === 'Estoque controlado', render: (l) => <span className={l.quantidade < 0 ? 'font-medium text-red-700' : l.quantidade === 0 ? 'text-red-700' : ''}>{l.quantidade}{l.unidade ? ` ${String(l.unidade).toLowerCase()}` : ''}</span> },
    { chave: 'precoVenda', titulo: 'Preço na gôndola', tipo: 'moeda' },
    { chave: 'preco', titulo: 'Preço cadastrado', tipo: 'moeda' },
    { chave: 'custo', titulo: 'Custo', tipo: 'moeda' },
    { chave: 'margemPercentual', titulo: 'Margem %', tipo: 'numero' },
    { chave: 'valor', titulo: 'Valor em estoque', tipo: 'moeda', somar: true, somarSe: (l) => l.situacao === 'Estoque controlado' },
  ];
  const base = { situacao: { t: 'Estoque controlado' } };
  const atalhos = [
    { nome: 'Acabou ou negativo', filtros: { ...base, quantidade: { max: '0' } }, ordem: { chave: 'quantidade', dir: 'asc' } },
    { nome: 'Até 5 un.', filtros: { ...base, quantidade: { max: '5' } }, ordem: { chave: 'quantidade', dir: 'asc' } },
    { nome: 'Maiores valores', filtros: base, ordem: { chave: 'valor', dir: 'desc' } },
    { nome: 'Sem custo cadastrado', filtros: { ...base, custo: { max: '0' } }, ordem: { chave: 'valor', dir: 'desc' } },
    { nome: 'Vendidos por KG', filtros: { unidade: { t: 'KG' } }, ordem: { chave: 'descricao', dir: 'asc' } },
    { nome: 'Todos (inclui lanches e sem controle)', filtros: {}, ordem: { chave: 'descricao', dir: 'asc' } },
  ];
  return (
    <Secao titulo="Produtos e estoque (analisar, filtrar e ordenar)">
      <p className="mb-3 text-sm text-slate-600">Clique no título de uma coluna para ordenar (clique de novo para inverter). Filtre em cada coluna, com "de/até" nas numéricas. Por padrão aparece só o estoque controlado; mude "Situação" para ver lanches, uso da loja e sem controle.</p>
      <Estado r={r}>
        {(d) => (<>
          <div className="mb-3"><button type="button" onClick={() => baixarListaBalanca(d.produtos).catch((e) => window.alert('Não consegui gerar o PDF: ' + (e?.message ?? e)))} className="rounded-lg bg-marca px-4 py-2 text-sm font-medium text-white">Baixar lista da balança (PDF)</button> <span className="ml-2 text-xs text-slate-500">nome e código de todos os produtos vendidos por kg</span></div>
          <Grade colunas={colunas} linhas={d.produtos} inicial={{ filtros: base, ordem: { chave: 'valor', dir: 'desc' } }} atalhos={atalhos} nomeArquivo="estoque" />
          {detalhe && <ModalSaidas produto={detalhe} onFechar={() => setDetalhe(null)} />}
        </>)}
      </Estado>
    </Secao>
  );
}

// Rastreabilidade: para onde saiu um produto (venda por forma de pagamento, uso da loja por motivo) e os últimos movimentos.
const PERIODOS_SAIDA = [[30, '30 dias'], [90, '90 dias'], [365, '1 ano'], [0, 'Tudo']];
function ModalSaidas({ produto, onFechar }) {
  const [dias, setDias] = useState(90);
  const r = useDados('/api/painel/produto-saidas', { id: produto.id, dias });
  const un = (v) => `${v}${produto.unidade ? ' ' + String(produto.unidade).toLowerCase() : ''}`;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onFechar}>
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold">{produto.descricao}</h3>
            <p className="text-xs text-slate-500">Código {produto.codigoBarras ?? '—'} · em estoque agora: {un(produto.quantidade)}</p>
          </div>
          <button type="button" className="rounded border border-slate-300 px-3 py-1 text-sm" onClick={onFechar}>Fechar</button>
        </div>
        <div className="mb-3 flex flex-wrap gap-2 text-sm">
          {PERIODOS_SAIDA.map(([d, nome]) => (
            <button key={d} type="button" onClick={() => setDias(d)} className={`rounded-full border px-3 py-1 ${dias === d ? 'border-marca bg-marca text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{nome}</button>
          ))}
        </div>
        <Estado r={r}>
          {(d) => (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <Cartao titulo="Saiu no total" valor={un(d.saidaTotal)} />
                <Cartao titulo="Em vendas" valor={un(d.vendas.quantidade)} detalhe={moeda(d.vendas.total)} />
                <Cartao titulo="Uso da loja" valor={un(d.usoProprio.quantidade)} detalhe={`custo ${moeda(d.usoProprio.custo)}`} />
              </div>
              <Secao titulo="Vendas por forma de pagamento">
                <Tabela linhas={d.vendas.porForma} vazio="Sem vendas no período." colunas={[
                  { titulo: 'Forma', render: (l) => l.forma },
                  { titulo: 'Vendas', direita: true, render: (l) => l.vendas },
                  { titulo: 'Quantidade', direita: true, render: (l) => un(l.quantidade) },
                  { titulo: 'Valor', direita: true, render: (l) => moeda(l.total) },
                ]} />
              </Secao>
              <Secao titulo="Uso da loja por motivo">
                <Tabela linhas={d.usoProprio.porMotivo} vazio="Sem saídas para uso da loja no período." colunas={[
                  { titulo: 'Motivo', render: (l) => l.motivo },
                  { titulo: 'Registros', direita: true, render: (l) => l.registros },
                  { titulo: 'Quantidade', direita: true, render: (l) => un(l.quantidade) },
                  { titulo: 'Custo', direita: true, render: (l) => moeda(l.custo) },
                ]} />
              </Secao>
              <Secao titulo="Últimos movimentos">
                <Tabela linhas={d.movimentos} vazio="Nenhum movimento." colunas={[
                  { titulo: 'Quando', render: (l) => (l.quando ? dataHoraLoja(l.quando) : '—') },
                  { titulo: 'Tipo', render: (l) => <Selo texto={l.tipo} tom={l.tipo === 'Venda' ? 'verde' : 'amarelo'} /> },
                  { titulo: 'Detalhe', render: (l) => <>{l.detalhe}{l.operador ? <span className="text-xs text-slate-500"> · {l.operador}</span> : null}</> },
                  { titulo: 'Qtd', direita: true, render: (l) => un(l.quantidade) },
                  { titulo: 'Valor', direita: true, render: (l) => moeda(l.valor) },
                ]} />
              </Secao>
              <p className="text-xs text-slate-500">Mostra só o que a loja registra: vendas e saídas para uso da loja. Entradas (compras, notas) e ajustes de estoque não aparecem aqui, então a conta não precisa fechar com a quantidade atual.</p>
            </div>
          )}
        </Estado>
      </div>
    </div>
  );
}

const ORDENS_RANK = [['qtd', 'Por quantidade'], ['valor', 'Por valor']];
export function MaisVendidos() {
  const [dias, setDias] = useState(0);
  const [ordem, setOrdem] = useState('qtd');
  const r = useDados('/api/painel/mais-vendidos', { dias, ordem, limite: 30 });
  const chip = (ativo) => `rounded-full border px-3 py-1 ${ativo ? 'border-marca bg-marca text-white' : 'border-slate-300 bg-white text-slate-700'}`;
  return (
    <Secao titulo="Top 30 mais vendidos">
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        {PERIODOS_SAIDA.map(([d, nome]) => <button key={d} type="button" onClick={() => setDias(d)} className={chip(dias === d)}>{d === 0 ? 'Desde o início' : nome}</button>)}
        {ORDENS_RANK.map(([o, nome]) => <button key={o} type="button" onClick={() => setOrdem(o)} className={chip(ordem === o)}>{nome}</button>)}
      </div>
      <Estado r={r}>
        {(d) => (
          <Tabela linhas={d.itens.map((x, i) => ({ ...x, pos: i + 1 }))} vazio="Sem vendas." colunas={[
            { titulo: '#', render: (l) => l.pos }, { titulo: 'Produto', render: (l) => l.descricao },
            { titulo: 'Qtd', direita: true, render: (l) => l.quantidade }, dinheiroCol('Total', (l) => l.total),
          ]} />
        )}
      </Estado>
    </Secao>
  );
}

export function Estoque() {
  const r = useDados('/api/painel/estoque', {});
  return (
    <Estado r={r}>
      {(d) => (
        <div className="space-y-4">
          <BuscaProduto />
          <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Os números de estoque abaixo <b>não incluem os lanches</b> (códigos de barras de {d.lanches.faixa.de} a {d.lanches.faixa.ate}) <b>nem os produtos marcados "sem controle de estoque"</b> (ovos etc.): a quantidade deles não é estoque de verdade. Eles aparecem separados, mais abaixo.</p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Cartao titulo="Produtos cadastrados" valor={d.resumo.produtos} />
            <Cartao titulo="Estoque a preço de venda" valor={moeda(d.resumo.valorAPrecoDeVenda)} />
            <Cartao titulo="Estoque a custo" valor={moeda(d.resumo.valorACusto)} />
          </div>
          <GradeEstoque />
          <Secao titulo="Mais vendidos (30 dias)">
            <Tabela linhas={d.maisVendidos30Dias} vazio="Sem vendas." colunas={[
              { titulo: 'Produto', render: (l) => l.descricao }, { titulo: 'Qtd', direita: true, render: (l) => l.quantidade }, dinheiroCol('Total', (l) => l.total),
            ]} />
          </Secao>
          {d.usoLoja.produtos > 0 && (
            <Secao titulo="Uso da loja (limpeza, sacolas...)">
              <p className="mb-3 text-sm text-slate-600">Produtos marcados na loja como "de uso da loja": não entram nos números de estoque acima.</p>
              <Tabela linhas={d.usoLoja.itens} colunas={[
                { titulo: 'Produto', render: (l) => l.descricao }, { titulo: 'Código', render: (l) => l.codigoBarras ?? '—' },
                { titulo: 'Qtd', direita: true, render: (l) => l.quantidade }, dinheiroCol('Preço', (l) => l.preco),
              ]} />
            </Secao>
          )}
          {d.usoProprio.saidas30Dias > 0 && (
            <Secao titulo="Saídas para uso próprio · últimos 30 dias">
              <p className="mb-3 text-sm text-slate-600">{d.usoProprio.saidas30Dias} saída(s) tiradas do estoque para a loja · custo <b>{moeda(d.usoProprio.custo30Dias)}</b></p>
              <Tabela linhas={d.usoProprio.porMotivo} colunas={[
                { titulo: 'Motivo', render: (l) => l.motivo }, { titulo: 'Saídas', direita: true, render: (l) => l.saidas }, dinheiroCol('Custo', (l) => l.custo),
              ]} />
              <div className="mt-4" />
              <Tabela linhas={d.usoProprio.itens} colunas={[
                { titulo: 'Data', render: (l) => dataBr(String(l.dataHora).slice(0, 10)) }, { titulo: 'Produto', render: (l) => l.descricao },
                { titulo: 'Qtd', direita: true, render: (l) => l.quantidade }, { titulo: 'Motivo', render: (l) => l.motivo },
                { titulo: 'Operador', render: (l) => l.operador ?? '—' }, dinheiroCol('Custo', (l) => l.custo),
              ]} />
            </Secao>
          )}
          {d.semControle.produtos > 0 && (
            <Secao titulo="Sem controle de estoque (ovos, itens a granel...) · últimos 30 dias">
              <p className="mb-3 text-sm text-slate-600">Produtos marcados na loja como "não controlar o estoque": não entram nos números de estoque acima.</p>
              <Tabela linhas={d.semControle.itens} colunas={[
                { titulo: 'Produto', render: (l) => l.descricao }, { titulo: 'Código', render: (l) => l.codigoBarras ?? '—' },
                { titulo: 'Vendido', direita: true, render: (l) => l.quantidade30Dias }, dinheiroCol('Total', (l) => l.total30Dias),
              ]} />
            </Secao>
          )}
          <Secao titulo={`Lanches (códigos ${d.lanches.faixa.de} a ${d.lanches.faixa.ate}) · últimos 30 dias`}>
            <p className="mb-3 text-sm text-slate-600">{d.lanches.produtos} itens cadastrados · faturamento <b>{moeda(d.lanches.faturamento30Dias)}</b></p>
            <Tabela linhas={d.lanches.maisVendidos30Dias} vazio="Nenhum lanche vendido nos últimos 30 dias." colunas={[
              { titulo: 'Lanche', render: (l) => l.descricao }, { titulo: 'Código', render: (l) => l.codigoBarras }, { titulo: 'Qtd', direita: true, render: (l) => l.quantidade }, dinheiroCol('Total', (l) => l.total),
            ]} />
          </Secao>
          <Secao titulo="Parados há 60 dias (com estoque)">
            <Tabela linhas={d.parados60Dias} vazio="Nenhum produto parado." colunas={[
              { titulo: 'Produto', render: (l) => l.descricao }, { titulo: 'Qtd', direita: true, render: (l) => l.quantidade }, dinheiroCol('Preço', (l) => l.preco),
            ]} />
          </Secao>
        </div>
      )}
    </Estado>
  );
}

// ------------------------------------------------------------------ fiscal
export function Fiscal() {
  const [per, setPer] = useState(periodoInicial());
  const r = useDados('/api/painel/fiscal', per);
  const tom = (c) => (c === '100' ? 'verde' : c === 'CONTINGENCIA' ? 'amarelo' : 'vermelho');
  return (
    <div className="space-y-4">
      <Periodo valor={per} onChange={setPer} />
      <Estado r={r}>
        {(d) => (
          <>
            {d.emContingencia > 0 && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{d.emContingencia} notas em contingência aguardando transmissão.</p>}
            <Secao titulo="Notas por situação">
              <Tabela linhas={d.grupos} vazio="Sem notas no período." colunas={[
                { titulo: 'Modelo', render: (l) => (l.modelo === '65' ? 'NFC-e' : l.modelo === '55' ? 'NF-e' : l.modelo) },
                { titulo: 'Finalidade', render: (l) => l.finalidade },
                { titulo: 'Situação (cStat)', render: (l) => <Selo texto={l.cstat} tom={tom(l.cstat)} /> },
                { titulo: 'Ambiente', render: (l) => (String(l.tp_amb) === '1' ? 'Produção' : 'Homologação') },
                { titulo: 'Qtd', direita: true, render: (l) => l.qtd },
                dinheiroCol('Total', (l) => l.total),
              ]} />
            </Secao>
          </>
        )}
      </Estado>
    </div>
  );
}

// ------------------------------------------------------------------ segurança
export function Seguranca() {
  const [per, setPer] = useState(periodoInicial());
  const r = useDados('/api/painel/seguranca', per);
  return (
    <div className="space-y-4">
      <Periodo valor={per} onChange={setPer} />
      <Estado r={r}>
        {(d) => (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Cartao titulo="Cancelamentos" valor={d.cancelamentos.qtd} detalhe={moeda(d.cancelamentos.total)} tom={d.cancelamentos.qtd ? 'alerta' : 'normal'} />
              {d.resumo.slice(0, 3).map((x) => <Cartao key={x.acao} titulo={x.acao.replaceAll('_', ' ').toLowerCase()} valor={x.qtd} />)}
            </div>
            <Secao titulo="Eventos de acesso e exceções">
              <Tabela linhas={d.eventos} vazio="Nenhum evento no período." colunas={[
                { titulo: 'Quando', render: (l) => dataHoraLoja(l.data_hora) },
                { titulo: 'Operador', render: (l) => l.nome_operador ?? '—' },
                { titulo: 'Caixa', render: (l) => l.terminal ?? '—' },
                { titulo: 'Ação', render: (l) => l.acao },
                { titulo: 'Detalhe', render: (l) => l.detalhe ?? '' },
              ]} />
            </Secao>
          </>
        )}
      </Estado>
    </div>
  );
}

// ------------------------------------------------------------------ pedidos enviados à loja
const PEDIDO_TOM = { PENDENTE: 'amarelo', ENTREGUE: 'azul', APLICADO: 'verde', RECUSADO: 'vermelho', CONFLITO: 'vermelho', EXPIRADO: 'cinza', CANCELADO: 'cinza' };
const PEDIDO_TIPO = { CONTA_PAGAR_BAIXAR: 'Baixar conta a pagar', CONTA_PAGAR_LANCAR: 'Lançar conta a pagar', CONTA_PAGAR_EDITAR: 'Editar conta a pagar', CONTA_PAGAR_CANCELAR: 'Cancelar conta a pagar' };

export function Pedidos({ podeAgir }) {
  const r = useDados('/api/painel/pedidos', {});
  const cancelar = async (id) => { await api.post(`/api/painel/pedidos/${id}/cancelar`); r.recarregar(); };
  const resumo = (p) => (p.tipo === 'CONTA_PAGAR_BAIXAR'
    ? `Conta ${p.payload.contaId} · ${moeda(p.payload.valorPago)} · ${p.payload.forma}`
    : p.tipo === 'CONTA_PAGAR_CANCELAR' ? `Conta ${p.payload.contaId} · motivo: ${p.payload.motivo}`
    : p.tipo === 'CONTA_PAGAR_EDITAR' ? `Conta ${p.payload.contaId} · ${p.payload.descricao} · ${moeda(p.payload.valor)}`
    : `${p.payload.descricao} · ${moeda(p.payload.valor)}${p.payload.parcelas > 1 ? ` × ${p.payload.parcelas}` : ''}`);
  return (
    <Secao titulo="Pedidos enviados à loja" acao={<button className="text-sm text-marca underline" onClick={r.recarregar}>Atualizar</button>}>
      <Estado r={r}>
        {(d) => (
          <Tabela linhas={d.pedidos} vazio="Nenhum pedido enviado ainda." colunas={[
            { titulo: 'Enviado', render: (l) => horaBr(l.criado_em) },
            { titulo: 'Quem', render: (l) => l.solicitante_nome },
            { titulo: 'Pedido', render: (l) => <><b>{PEDIDO_TIPO[l.tipo] ?? l.tipo}</b><div className="text-xs text-slate-500">{resumo(l)}</div></> },
            { titulo: 'Situação', render: (l) => <Selo texto={l.status} tom={PEDIDO_TOM[l.status]} /> },
            { titulo: 'Resultado', render: (l) => <span className="whitespace-normal text-xs">{l.resultado_mensagem ?? (l.status === 'PENDENTE' ? `Vale até ${horaBr(l.expira_em)}` : '')}</span> },
            { titulo: '', direita: true, render: (l) => (podeAgir && l.status === 'PENDENTE' ? <button className="text-xs text-red-700 underline" onClick={() => cancelar(l.id)}>Cancelar</button> : null) },
          ]} />
        )}
      </Estado>
    </Secao>
  );
}

// ------------------------------------------------------------------ sincronização
export function Sincronizacao() {
  const r = useDados('/api/painel/sincronizacao', {});
  return (
    <Secao titulo="Envios da loja para a nuvem">
      <Estado r={r}>
        {(d) => (
          <Tabela linhas={d.ciclos} vazio="A loja ainda não enviou dados." colunas={[
            { titulo: 'Início', render: (l) => horaBr(l.iniciado_em) },
            { titulo: 'Fim', render: (l) => horaBr(l.concluido_em) },
            { titulo: 'Computador', render: (l) => l.terminal ?? '—' },
            { titulo: 'Situação', render: (l) => <Selo texto={l.status} tom={l.status === 'CONCLUIDO' ? 'verde' : l.status === 'ERRO' ? 'vermelho' : 'cinza'} /> },
            { titulo: 'Linhas', direita: true, render: (l) => l.linhas ?? '—' },
            { titulo: 'Erro', render: (l) => <span className="whitespace-normal text-xs text-red-700">{l.erro ?? ''}</span> },
          ]} />
        )}
      </Estado>
    </Secao>
  );
}

export function Abas({ aba, onChange, abas, children }) {
  return (
    <div className="space-y-4">
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 text-sm">
        {abas.map(([id, nome]) => (
          <button key={id} onClick={() => onChange(id)} className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2 ${aba === id ? 'border-marca font-medium text-marca' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{nome}</button>
        ))}
      </div>
      {children}
    </div>
  );
}

export function Agrupada({ abas }) {
  const [aba, setAba] = useState(abas[0][0]);
  return <Abas aba={aba} onChange={setAba} abas={abas}>{abas.find(([id]) => id === aba)[2]}</Abas>;
}

// ------------------------------------------------------------------ busca de produto (nome ou código de barras)
function BuscaProduto() {
  const [texto, setTexto] = useState('');
  const [escolhido, setEscolhido] = useState(null);
  const lista = useDados('/api/painel/produtos', { q: texto.trim().length >= 2 ? texto.trim() : undefined });
  const achados = lista.dados?.produtos ?? [];
  return (
    <Secao titulo="Consultar produto">
      <input className="w-full rounded border border-slate-300 px-3 py-2 text-sm" placeholder="Digite o nome ou o código de barras…" value={texto} onChange={(e) => { setTexto(e.target.value); setEscolhido(null); }} />
      {texto.trim().length >= 2 && !escolhido && (
        <div className="mt-3">
          <Tabela linhas={achados} vazio="Nenhum produto encontrado." colunas={[
            { titulo: 'Produto', render: (l) => <button className="text-left font-medium text-marca underline" onClick={() => setEscolhido(l.id)}>{l.descricao}</button> },
            { titulo: 'Código de barras', render: (l) => l.codigo_barras ?? '—' },
            { titulo: 'Qtd', direita: true, render: (l) => l.quantidade },
            dinheiroCol('Preço na gôndola', (l) => l.precoVenda),
          ]} />
        </div>
      )}
      {escolhido && <DetalheProduto id={escolhido} />}
    </Secao>
  );
}

function DetalheProduto({ id }) {
  const r = useDados('/api/painel/produtos', { id });
  return (
    <div className="mt-3">
      <Estado r={r}>
        {({ produto: p, vendas: v }) => (
          <div className="space-y-3">
            <div>
              <div className="text-lg font-semibold">{p.descricao}</div>
              <div className="text-xs text-slate-500">Código de barras: {p.codigoBarras ?? '—'} · Local: {p.local ?? '—'} · Unidade: {p.unidade ?? '—'} {p.fiscal && <Selo texto="com nota fiscal" tom="azul" />} {p.lanche && <Selo texto="lanche — fora do estoque" tom="amarelo" />} {p.semControleEstoque && !p.lanche && <Selo texto="sem controle de estoque" tom="amarelo" />} {p.usoLoja && !p.lanche && <Selo texto="uso da loja — fora do estoque" tom="amarelo" />}</div>
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Cartao titulo="Em estoque" valor={p.quantidade} tom={p.quantidade <= 0 ? 'ruim' : 'normal'} detalhe={`valor ${moeda(p.valorEmEstoque)}`} />
              <Cartao titulo="Preço na gôndola" valor={moeda(p.precoVenda)} detalhe={`cadastrado ${moeda(p.preco)} (sem a taxa da maquininha)`} />
              <Cartao titulo="Custo" valor={p.custo == null ? '—' : moeda(p.custo)} detalhe={p.margemPercentual == null ? undefined : `margem ${p.margemPercentual}%`} />
              <Cartao titulo="Vendido em 30 dias" valor={v.qtd30} detalhe={`${moeda(v.total30)} · 90 dias: ${v.qtd90}`} />
            </div>
            <p className="text-xs text-slate-500">Última venda: {v.ultimaVenda ? dataHoraLoja(v.ultimaVenda) : 'nunca vendido'} · Atualizado em {dataHoraLoja(p.atualizadoEm)}</p>
          </div>
        )}
      </Estado>
    </div>
  );
}
