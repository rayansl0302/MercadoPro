#ifndef PROMOCAOVOLUME_SERVICE_H
#define PROMOCAOVOLUME_SERVICE_H

#include <QList>
#include <QMap>
#include <QString>

// Promoção por volume ("1 por R$ 6, 3 por R$ 15"): a cada grupo fechado de N unidades do produto, o cliente paga o
// preço do combo; as unidades que sobram (1, 2, 4, 5...) saem pelo preço normal. Os preços são os de GÔNDOLA
// (o que o cliente vê e paga, com a taxa da maquininha já embutida), então não há conversão.
struct PromocaoVolumeDTO {
    qlonglong idProduto = 0;
    QString descricao;
    int quantidade = 0;      // unidades do grupo (ex.: 3)
    double precoCombo = 0;   // preço do grupo inteiro (ex.: 15,00)
    double precoUnitario = 0;  // preço normal de gôndola de 1 unidade (só informativo, na listagem)
};

class PromocaoVolume_service
{
public:
    struct Resultado {
        bool ok = false;
        QString msg;
    };

    QList<PromocaoVolumeDTO> listar() const;
    // produto -> combo, só os produtos com promoção por volume ativa (usado na venda)
    QMap<qlonglong, PromocaoVolumeDTO> mapa() const;

    Resultado definir(qlonglong idProduto, int quantidade, double precoCombo) const;
    Resultado remover(qlonglong idProduto) const;

    // Desconto (R$) de um produto no carrinho: grupos fechados × (N × preço unitário − preço do combo).
    // Zero quando o combo não compensa (combo mais caro que comprar avulso) ou não fecha nenhum grupo.
    static double desconto(double quantidade, double precoUnitario, int quantidadeCombo, double precoCombo);
};

#endif // PROMOCAOVOLUME_SERVICE_H
