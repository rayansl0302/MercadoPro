#ifndef TEST_PROMOCAOVOLUME_H
#define TEST_PROMOCAOVOLUME_H

#include <QObject>

// Promoção por volume (1 por R$ 6, 3 por R$ 15): desconto só nos grupos fechados.
class TestPromocaoVolume : public QObject
{
    Q_OBJECT
private slots:
    void um_ou_dois_nao_tem_desconto();
    void grupos_fechados_recebem_o_combo_e_as_sobras_ficam_no_preco_normal();
    void combo_que_nao_compensa_ou_invalido_nao_da_desconto();
};

#endif // TEST_PROMOCAOVOLUME_H
