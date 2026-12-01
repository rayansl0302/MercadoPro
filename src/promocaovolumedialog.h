#ifndef PROMOCAOVOLUMEDIALOG_H
#define PROMOCAOVOLUMEDIALOG_H

#include <QDialog>
#include <QList>
#include "services/promocaovolume_service.h"

class QTableWidget;

// Promoção por volume (ex.: 1 por R$ 6, 3 por R$ 15): cadastra, altera e remove o combo de cada produto.
class PromocaoVolumeDialog : public QDialog
{
public:
    explicit PromocaoVolumeDialog(QWidget *parent = nullptr);

private:
    void recarregar();
    void adicionar();
    void alterar();
    void remover();
    int linhaSelecionada() const;

    QTableWidget *tabela = nullptr;
    QList<PromocaoVolumeDTO> combos;
};

#endif // PROMOCAOVOLUMEDIALOG_H
