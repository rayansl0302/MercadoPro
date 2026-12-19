#include "lote_repository.h"
#include "../infra/databaseconnection_service.h"
#include <QDateTime>
#include <QSqlError>
#include <QSqlQuery>

namespace {
void setErro(QString *erro, const QString &t) { if (erro) *erro = t; }

LoteDTO lerLote(QSqlQuery &q)
{
    LoteDTO l;
    l.id = q.value("id").toLongLong();
    l.idProduto = q.value("id_produto").toLongLong();
    l.validade = q.value("validade").toString();
    l.quantidade = q.value("quantidade").toDouble();
    l.observacao = q.value("observacao").toString();
    l.criadoEm = q.value("criado_em").toString();
    return l;
}
}

Lote_repository::Lote_repository()
    : db(DatabaseConnection_service::db())
{
}

qlonglong Lote_repository::inserir(const LoteDTO &lote, QString *erro)
{
    if (!DatabaseConnection_service::open()) {
        setErro(erro, "Banco de dados indisponível.");
        return -1;
    }
    QSqlQuery q(db);
    q.prepare("INSERT INTO produto_lotes (id_produto, validade, quantidade, observacao, criado_em) "
              "VALUES (:prod, :val, :qtd, :obs, :criado)");
    q.bindValue(":prod", lote.idProduto);
    q.bindValue(":val", lote.validade);
    q.bindValue(":qtd", lote.quantidade);
    q.bindValue(":obs", lote.observacao);
    q.bindValue(":criado", QDateTime::currentDateTime().toString("yyyy-MM-dd HH:mm:ss"));
    if (!q.exec()) {
        setErro(erro, q.lastError().text());
        return -1;
    }
    QVariant id = q.lastInsertId();
    if (!id.isValid()) {                       // PostgreSQL sem RETURNING
        QSqlQuery q2(db);
        if (q2.exec("SELECT MAX(id) FROM produto_lotes") && q2.next())
            id = q2.value(0);
    }
    return id.toLongLong();
}

bool Lote_repository::remover(qlonglong id, QString *erro)
{
    if (!DatabaseConnection_service::open()) {
        setErro(erro, "Banco de dados indisponível.");
        return false;
    }
    QSqlQuery q(db);
    q.prepare("DELETE FROM produto_lotes WHERE id = :id");
    q.bindValue(":id", id);
    if (!q.exec()) {
        setErro(erro, q.lastError().text());
        return false;
    }
    return q.numRowsAffected() == 1;
}

bool Lote_repository::atualizarQuantidade(qlonglong id, double quantidade, QString *erro)
{
    if (!DatabaseConnection_service::open()) {
        setErro(erro, "Banco de dados indisponível.");
        return false;
    }
    QSqlQuery q(db);
    q.prepare("UPDATE produto_lotes SET quantidade = :qtd WHERE id = :id");
    q.bindValue(":qtd", quantidade);
    q.bindValue(":id", id);
    if (!q.exec()) {
        setErro(erro, q.lastError().text());
        return false;
    }
    return q.numRowsAffected() == 1;
}

QList<LoteDTO> Lote_repository::listarDoProduto(qlonglong idProduto)
{
    QList<LoteDTO> lista;
    if (!DatabaseConnection_service::open())
        return lista;
    QSqlQuery q(db);
    q.prepare("SELECT id, id_produto, validade, quantidade, observacao, criado_em FROM produto_lotes "
              "WHERE id_produto = :prod ORDER BY id");
    q.bindValue(":prod", idProduto);
    if (q.exec())
        while (q.next())
            lista.append(lerLote(q));
    return lista;
}

QList<Lote_repository::Linha> Lote_repository::listarTodos()
{
    QList<Linha> lista;
    if (!DatabaseConnection_service::open())
        return lista;
    QSqlQuery q(db);
    if (!q.exec("SELECT l.id, l.id_produto, l.validade, l.quantidade, l.observacao, l.criado_em, "
                "p.descricao, p.quantidade AS estoque, p.preco_fornecedor, p.preco, p.sem_controle_estoque "
                "FROM produto_lotes l JOIN produtos p ON p.id = l.id_produto "
                "ORDER BY l.id_produto, l.id"))
        return lista;
    while (q.next()) {
        Linha l;
        l.lote = lerLote(q);
        l.descricaoProduto = q.value("descricao").toString();
        l.estoqueProduto = q.value("estoque").toDouble();
        l.custoUnitario = q.value("preco_fornecedor").toDouble();
        l.precoVenda = q.value("preco").toDouble();
        l.controlaEstoque = !q.value("sem_controle_estoque").toBool();
        lista.append(l);
    }
    return lista;
}
