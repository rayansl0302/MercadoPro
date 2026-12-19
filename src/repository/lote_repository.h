#ifndef LOTE_REPOSITORY_H
#define LOTE_REPOSITORY_H

#include <QList>
#include <QSqlDatabase>
#include "../dto/Lote_dto.h"

// Lotes com validade de cada produto (tabela produto_lotes, migração 36).
class Lote_repository
{
public:
    Lote_repository();

    qlonglong inserir(const LoteDTO &lote, QString *erro = nullptr);
    bool remover(qlonglong id, QString *erro = nullptr);
    bool atualizarQuantidade(qlonglong id, double quantidade, QString *erro = nullptr);

    // lotes de um produto, do que chegou primeiro para o que chegou por último
    QList<LoteDTO> listarDoProduto(qlonglong idProduto);

    struct Linha {
        LoteDTO lote;
        QString descricaoProduto;
        double custoUnitario = 0;
        double precoVenda = 0;
        double estoqueProduto = 0;
        bool controlaEstoque = true;
    };
    // todos os lotes de produtos que ainda existem, na ordem de chegada (por produto)
    QList<Linha> listarTodos();

private:
    QSqlDatabase db;
};

#endif // LOTE_REPOSITORY_H
