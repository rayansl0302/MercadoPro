#ifndef LOTESPRODUTODIALOG_H
#define LOTESPRODUTODIALOG_H

#include <QDialog>
#include "services/lote_service.h"

class QDoubleSpinBox;
class QLabel;
class QLineEdit;
class QTableWidget;

// Validades de um produto: um lote por entrada de mercadoria (validade + quantidade que chegou).
// A validade é digitada pelo operador; não há prazo padrão.
class LotesProdutoDialog : public QDialog
{
    Q_OBJECT
public:
    LotesProdutoDialog(qlonglong idProduto, const QString &descricao, QWidget *parent = nullptr);

    // preenche a quantidade que acabou de chegar (ao aumentar o estoque) e leva o foco para a validade
    void sugerirQuantidade(double quantidade);
    bool registrouLote() const { return registrou_; }

private slots:
    void adicionar();
    void removerSelecionado();

private:
    qlonglong idProduto_;
    Lote_service servico_;
    bool registrou_ = false;
    QLineEdit *validade_ = nullptr;      // dd/MM/aaaa, digitado (máscara)
    QDoubleSpinBox *quantidade_ = nullptr;
    QLineEdit *observacao_ = nullptr;
    QLabel *lblAviso_ = nullptr;
    QTableWidget *tabela_ = nullptr;

    void carregar();
};

#endif // LOTESPRODUTODIALOG_H
