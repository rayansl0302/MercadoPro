#ifndef LISTACOMPRASJANELA_H
#define LISTACOMPRASJANELA_H

#include <QDialog>

class QLineEdit;
class QDoubleSpinBox;
class QTableWidget;

// Lista de compras: quem está no caixa escolhe os itens (ou digita um que não está cadastrado)
// e imprime na térmica. A lista fica guardada no computador até ser limpa.
class ListaComprasJanela : public QDialog
{
    Q_OBJECT

public:
    explicit ListaComprasJanela(QWidget *parent = nullptr);

private:
    QLineEdit *ledProduto = nullptr;
    QDoubleSpinBox *spinQtd = nullptr;
    QTableWidget *tabela = nullptr;

    void adicionar();
    void incluirLinha(const QString &nome, double quantidade);
    void salvar() const;
    void imprimir();
};

#endif // LISTACOMPRASJANELA_H
