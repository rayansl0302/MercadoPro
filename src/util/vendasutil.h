#ifndef VENDASUTIL_H
#define VENDASUTIL_H

#include <QObject>


class VendasUtil : public QObject
{
    Q_OBJECT
public:
    enum class VendasFormaPagamento {
        Dinheiro,
        NaoSei,
        Credito,
        Debito,
        Pix,
        Prazo,
        Nenhuma
    };

    // Ticket Alimentação: +5% sobre o valor (além da taxa da maquininha, que já está embutida no preço do produto)
    static constexpr double kAcrescimoTicketAlimentacao = 5.0;
    static inline const QString kFormaTicketAlimentacao = QStringLiteral("Ticket Alimentação");

    explicit VendasUtil(QObject *parent = nullptr);

signals:
};

#endif // VENDASUTIL_H
