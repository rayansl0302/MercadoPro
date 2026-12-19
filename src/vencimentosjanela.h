#ifndef VENCIMENTOSJANELA_H
#define VENCIMENTOSJANELA_H

#include <QDialog>
#include "services/lote_service.h"

class QComboBox;
class QLabel;
class QPushButton;
class QTableWidget;

// Produtos que venceram ou vão vencer: por validade de lote, com dar baixa (perda) e abrir os lotes do produto.
class VencimentosJanela : public QDialog
{
    Q_OBJECT
public:
    explicit VencimentosJanela(QWidget *parent = nullptr);

private slots:
    void carregar();
    void darBaixa();
    void abrirLotes();

private:
    Lote_service servico_;
    QList<VencimentoDTO> itens_;
    QComboBox *cbPrazo_ = nullptr;
    QTableWidget *tabela_ = nullptr;
    QLabel *lblTotal_ = nullptr;
    QPushButton *btnBaixa_ = nullptr;
    QPushButton *btnLotes_ = nullptr;

    VencimentoDTO selecionado() const;
};

#endif // VENCIMENTOSJANELA_H
