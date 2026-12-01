#include <QtTest>
#include "test_promocaovolume.h"
#include "services/promocaovolume_service.h"

void TestPromocaoVolume::um_ou_dois_nao_tem_desconto()
{
    QCOMPARE(PromocaoVolume_service::desconto(1, 6, 3, 15), 0.0);
    QCOMPARE(PromocaoVolume_service::desconto(2, 6, 3, 15), 0.0);
}

void TestPromocaoVolume::grupos_fechados_recebem_o_combo_e_as_sobras_ficam_no_preco_normal()
{
    // 3 avulsos = 18; combo = 15 => economiza 3 por grupo
    QCOMPARE(PromocaoVolume_service::desconto(3, 6, 3, 15), 3.0);
    QCOMPARE(PromocaoVolume_service::desconto(4, 6, 3, 15), 3.0);   // 15 + 6
    QCOMPARE(PromocaoVolume_service::desconto(5, 6, 3, 15), 3.0);
    QCOMPARE(PromocaoVolume_service::desconto(6, 6, 3, 15), 6.0);
    QCOMPARE(PromocaoVolume_service::desconto(7, 6, 3, 15), 6.0);
    QCOMPARE(PromocaoVolume_service::desconto(9, 6, 3, 15), 9.0);
}

void TestPromocaoVolume::combo_que_nao_compensa_ou_invalido_nao_da_desconto()
{
    QCOMPARE(PromocaoVolume_service::desconto(3, 5, 3, 15), 0.0);   // 3 avulsos = 15: sem economia
    QCOMPARE(PromocaoVolume_service::desconto(3, 4, 3, 15), 0.0);   // combo mais caro que o avulso
    QCOMPARE(PromocaoVolume_service::desconto(3, 6, 1, 15), 0.0);   // grupo de 1 não é combo
    QCOMPARE(PromocaoVolume_service::desconto(3, 6, 3, 0), 0.0);
}
