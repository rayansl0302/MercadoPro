#ifndef VENDASPENDENTESJANELA_H
#define VENDASPENDENTESJANELA_H

#include <QDialog>
#include <QList>
#include "dto/ContasReceber_dto.h"

class QLabel;
class QLineEdit;
class QPushButton;
class QTableWidget;

// Vendas a prazo ainda em aberto: a mercadoria já saiu; quando o cliente paga, o operador
// confirma aqui e o dinheiro entra no caixa aberto.
class VendasPendentesJanela : public QDialog
{
    Q_OBJECT
public:
    explicit VendasPendentesJanela(QWidget *parent = nullptr);

private:
    void atualizar();
    void filtrar();
    void confirmarPagamento();

    QLineEdit *edtBusca = nullptr;
    QTableWidget *tabela = nullptr;
    QLabel *lblTotal = nullptr;
    QPushButton *btnConfirmar = nullptr;
    QList<VendaPrazoAbertaDTO> vendas;
};

#endif // VENDASPENDENTESJANELA_H
