#include "lote_service.h"
#include <algorithm>
#include <QHash>

namespace {
constexpr double kEpsilon = 0.0001;
}

void Lote_service::alocarRestante(QList<LoteDTO> &lotes, double estoqueAtual)
{
    double sobra = estoqueAtual < 0 ? 0 : estoqueAtual;
    for (int i = lotes.size() - 1; i >= 0; --i) {
        const double r = std::min(lotes.at(i).quantidade, sobra);
        lotes[i].restante = r;
        sobra -= r;
    }
}

Lote_service::Resultado Lote_service::registrar(qlonglong idProduto, const QDate &validade, double quantidade,
                                                const QString &observacao)
{
    if (idProduto <= 0)
        return {false, "Produto não encontrado."};
    if (!validade.isValid())
        return {false, "Informe a validade do lote."};
    if (quantidade <= 0)
        return {false, "Informe a quantidade que chegou neste lote."};
    if (validade > QDate::currentDate().addYears(kMaxAnosFrente))
        return {false, "Confira a validade: a data está muito longe."};

    LoteDTO l;
    l.idProduto = idProduto;
    l.validade = validade.toString(Qt::ISODate);
    l.quantidade = quantidade;
    l.observacao = observacao.trimmed();
    QString erro;
    const qlonglong id = repo.inserir(l, &erro);
    if (id <= 0)
        return {false, "Não foi possível gravar o lote: " + erro};
    return {true, "Lote registrado.", id};
}

Lote_service::Resultado Lote_service::remover(qlonglong id)
{
    QString erro;
    if (!repo.remover(id, &erro))
        return {false, erro.isEmpty() ? QStringLiteral("Lote não encontrado.") : erro};
    return {true, "Lote removido.", id};
}

QList<LoteDTO> Lote_service::lotesDoProduto(qlonglong idProduto)
{
    QList<Lote_repository::Linha> todos = repo.listarTodos();
    QList<LoteDTO> lotes;
    double estoque = 0;
    bool controla = true;
    for (const auto &l : todos) {
        if (l.lote.idProduto != idProduto)
            continue;
        lotes.append(l.lote);
        estoque = l.estoqueProduto;
        controla = l.controlaEstoque;
    }
    if (lotes.isEmpty())
        return lotes;
    if (controla)
        alocarRestante(lotes, estoque);
    else
        for (LoteDTO &l : lotes)
            l.restante = l.quantidade;     // sem controle de estoque não há saldo para estimar: vale o que chegou
    return lotes;
}

QList<VencimentoDTO> Lote_service::vencimentos(int diasAte, const QDate &hoje)
{
    const QList<Lote_repository::Linha> todos = repo.listarTodos();
    QList<VencimentoDTO> saida;
    int i = 0;
    while (i < todos.size()) {
        // grupo de lotes do mesmo produto (a lista vem ordenada por produto)
        int j = i;
        QList<LoteDTO> lotes;
        while (j < todos.size() && todos.at(j).lote.idProduto == todos.at(i).lote.idProduto) {
            lotes.append(todos.at(j).lote);
            ++j;
        }
        const auto &ref = todos.at(i);
        if (ref.controlaEstoque)
            alocarRestante(lotes, ref.estoqueProduto);
        else
            for (LoteDTO &l : lotes)
                l.restante = l.quantidade;
        for (int k = 0; k < lotes.size(); ++k) {
            const LoteDTO &l = lotes.at(k);
            if (l.restante <= kEpsilon || !l.dataValidade().isValid())
                continue;
            if (diasAte >= 0 && l.dias(hoje) > diasAte)
                continue;
            VencimentoDTO v;
            v.lote = l;
            v.descricaoProduto = ref.descricaoProduto;
            v.custoUnitario = ref.custoUnitario;
            v.precoVenda = ref.precoVenda;
            v.controlaEstoque = ref.controlaEstoque;
            saida.append(v);
        }
        i = j;
    }
    std::sort(saida.begin(), saida.end(), [](const VencimentoDTO &a, const VencimentoDTO &b) {
        if (a.lote.validade != b.lote.validade)
            return a.lote.validade < b.lote.validade;
        return a.descricaoProduto < b.descricaoProduto;
    });
    return saida;
}

ResumoVencimentosDTO Lote_service::resumo(int diasAviso, const QDate &hoje)
{
    ResumoVencimentosDTO r;
    QHash<QString, bool> produtos;
    for (const VencimentoDTO &v : vencimentos(diasAviso, hoje)) {
        if (v.lote.dias(hoje) < 0) {
            ++r.qtdVencidos;
            r.custoVencidos += v.valorCusto();
        } else {
            ++r.qtdProximos;
            r.custoProximos += v.valorCusto();
        }
        produtos.insert(QString::number(v.lote.idProduto), true);
    }
    r.qtdProdutos = produtos.size();
    return r;
}
