#include "promocaovolume_service.h"
#include "../infra/databaseconnection_service.h"
#include "precotaxa_service.h"
#include <QSqlQuery>
#include <QVariant>
#include <cmath>

namespace {
double arredondar2(double v) { return std::round(v * 100.0) / 100.0; }
}

double PromocaoVolume_service::desconto(double quantidade, double precoUnitario, int quantidadeCombo, double precoCombo)
{
    if (quantidadeCombo < 2 || precoCombo <= 0 || precoUnitario <= 0 || quantidade <= 0)
        return 0;
    const int grupos = static_cast<int>(std::floor(quantidade / quantidadeCombo + 1e-9));
    const double economiaPorGrupo = quantidadeCombo * precoUnitario - precoCombo;
    if (grupos < 1 || economiaPorGrupo <= 0.004)
        return 0;
    return arredondar2(grupos * economiaPorGrupo);
}

QList<PromocaoVolumeDTO> PromocaoVolume_service::listar() const
{
    QList<PromocaoVolumeDTO> lista;
    if (!DatabaseConnection_service::open())
        return lista;
    QSqlQuery q(DatabaseConnection_service::db());
    if (!q.exec("SELECT id, descricao, preco, vol_qtd, vol_preco FROM produtos WHERE vol_qtd >= 2 AND vol_preco > 0 "
                "ORDER BY descricao"))
        return lista;
    while (q.next()) {
        PromocaoVolumeDTO p;
        p.idProduto = q.value("id").toLongLong();
        p.descricao = q.value("descricao").toString();
        p.precoUnitario = PrecoTaxa::comTaxa(q.value("preco").toDouble());
        p.quantidade = q.value("vol_qtd").toInt();
        p.precoCombo = q.value("vol_preco").toDouble();
        lista.append(p);
    }
    return lista;
}

QMap<qlonglong, PromocaoVolumeDTO> PromocaoVolume_service::mapa() const
{
    QMap<qlonglong, PromocaoVolumeDTO> m;
    if (!DatabaseConnection_service::open())
        return m;
    QSqlQuery q(DatabaseConnection_service::db());
    if (!q.exec("SELECT id, vol_qtd, vol_preco FROM produtos WHERE vol_qtd >= 2 AND vol_preco > 0"))
        return m;
    while (q.next()) {
        PromocaoVolumeDTO p;
        p.idProduto = q.value("id").toLongLong();
        p.quantidade = q.value("vol_qtd").toInt();
        p.precoCombo = q.value("vol_preco").toDouble();
        m.insert(p.idProduto, p);
    }
    return m;
}

PromocaoVolume_service::Resultado PromocaoVolume_service::definir(qlonglong idProduto, int quantidade, double precoCombo) const
{
    precoCombo = arredondar2(precoCombo);
    if (quantidade < 2 || quantidade > 999)
        return {false, "A quantidade do combo precisa ser de 2 a 999 unidades."};
    if (precoCombo <= 0)
        return {false, "Informe o preço do combo."};
    if (!DatabaseConnection_service::open())
        return {false, "Não foi possível abrir o banco de dados."};
    QSqlQuery busca(DatabaseConnection_service::db());
    busca.prepare("SELECT preco FROM produtos WHERE id = :id");
    busca.bindValue(":id", idProduto);
    if (!busca.exec() || !busca.next())
        return {false, "Produto não encontrado."};
    const double unitario = PrecoTaxa::comTaxa(busca.value("preco").toDouble());
    if (precoCombo >= quantidade * unitario - 0.004)
        return {false, QString("O combo precisa sair mais barato que levar %1 avulsos (R$ %2).")
                           .arg(quantidade).arg(QString::number(quantidade * unitario, 'f', 2).replace('.', ','))};
    QSqlQuery q(DatabaseConnection_service::db());
    q.prepare("UPDATE produtos SET vol_qtd = :q, vol_preco = :p WHERE id = :id");
    q.bindValue(":q", quantidade);
    q.bindValue(":p", precoCombo);
    q.bindValue(":id", idProduto);
    if (!q.exec())
        return {false, "Não foi possível salvar a promoção por volume."};
    return {true, "Promoção por volume salva."};
}

PromocaoVolume_service::Resultado PromocaoVolume_service::remover(qlonglong idProduto) const
{
    if (!DatabaseConnection_service::open())
        return {false, "Não foi possível abrir o banco de dados."};
    QSqlQuery q(DatabaseConnection_service::db());
    q.prepare("UPDATE produtos SET vol_qtd = 0, vol_preco = 0 WHERE id = :id");
    q.bindValue(":id", idProduto);
    if (!q.exec())
        return {false, "Não foi possível remover a promoção por volume."};
    return {true, "Promoção por volume removida."};
}
