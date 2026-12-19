#ifndef LOTE_DTO_H
#define LOTE_DTO_H

#include <QDate>
#include <QString>

// Um lote de um produto: quanto chegou e até quando vale. A validade é digitada pelo operador em cada lote
// (cada produto e cada entrada têm a sua), sem prazo padrão.
struct LoteDTO {
    qlonglong id = 0;
    qlonglong idProduto = 0;
    QString validade;              // yyyy-MM-dd
    double quantidade = 0;         // quanto chegou neste lote
    QString observacao;            // ex.: nº do lote, fornecedor
    QString criadoEm;              // yyyy-MM-dd HH:mm:ss
    double restante = 0;           // estimado (preenchido pelo serviço): o que ainda deve haver deste lote

    QDate dataValidade() const { return QDate::fromString(validade, Qt::ISODate); }
    // dias até vencer: negativo = já venceu, 0 = vence hoje
    int dias(const QDate &hoje = QDate::currentDate()) const { return int(hoje.daysTo(dataValidade())); }
};

// Lote com os dados do produto, para a tela de vencimentos.
struct VencimentoDTO {
    LoteDTO lote;
    QString descricaoProduto;
    double custoUnitario = 0;
    double precoVenda = 0;
    bool controlaEstoque = true;

    double valorCusto() const { return lote.restante * custoUnitario; }
};

struct ResumoVencimentosDTO {
    int qtdVencidos = 0;           // lotes já vencidos que ainda têm saldo
    double custoVencidos = 0;
    int qtdProximos = 0;           // vencem de hoje até o limite de dias
    double custoProximos = 0;
    int qtdProdutos = 0;           // produtos distintos com lote vencido ou perto de vencer
};

#endif // LOTE_DTO_H
