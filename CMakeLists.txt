cmake_minimum_required(VERSION 3.5)

project(QEstoqueLoja VERSION 0.1 LANGUAGES CXX)

# versão do MercadoPro (o Actions passa -DMERCADOPRO_VERSAO=1.0.N); usada pelo auto-update
set(MERCADOPRO_VERSAO "0.0.0" CACHE STRING "Versão do MercadoPro")
add_compile_definitions(MERCADOPRO_VERSAO=\"${MERCADOPRO_VERSAO}\")

enable_testing()

set(CMAKE_AUTOUIC ON)
set(CMAKE_AUTOMOC ON)
set(CMAKE_AUTORCC ON)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# set(CMAKE_PREFIX_PATH "C:/Qt/6.6.2/mingw_64/lib/cmake")

find_package(QT NAMES Qt6 Qt5 REQUIRED COMPONENTS Svg Widgets LinguistTools Sql PrintSupport Charts Xml Qml Core Network Core5Compat)
find_package(Qt${QT_VERSION_MAJOR} REQUIRED COMPONENTS Svg Widgets LinguistTools Sql PrintSupport Charts Xml Qml Core Network Core5Compat)
if (CMAKE_SYSTEM MATCHES "Linux")
    find_package(QuaZip-Qt6)
endif()

if (CMAKE_SYSTEM MATCHES "Windows")
    # find_package(ZLIB REQUIRED)
endif()

if (CMAKE_SYSTEM MATCHES "Linux")
    include_directories(
        /usr/include/QtRPT

    )
elseif (CMAKE_SYSTEM MATCHES "Windows")
    include_directories(
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/windows/OpenSSL3.1.3/include
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/windows/libiconv-for-Windows/include
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/windows/libxml2-v2.11.5/include/libxml2
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/QtRptProject-Source/QtRptProject/QtRPT
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/windows/zlib-1.3/include
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/quazip/quazip-headers

    )
endif()



if (WIN32)
    add_library(QtRPT STATIC IMPORTED GLOBAL)

    set_target_properties(QtRPT PROPERTIES
        IMPORTED_LOCATION
            ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/QtRptProject-Source/QtRptProject/bin/release/lib/QtRPT.lib
        INTERFACE_INCLUDE_DIRECTORIES
            ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/QtRptProject-Source/QtRptProject/QtRPT
    )

    add_library(zlib_dll STATIC IMPORTED GLOBAL)

    set_target_properties(zlib_dll PROPERTIES
        IMPORTED_LOCATION
            ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/windows/zlib-1.3/lib/zdll.lib
        INTERFACE_INCLUDE_DIRECTORIES
            ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/windows/zlib-1.3/include
    )
endif()

set(TS_FILES QEstoqueLoja_pt_BR.ts)
if(CMAKE_SYSTEM MATCHES "Windows")

    add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/zint)
elseif(CMAKE_SYSTEM MATCHES "Linux")
    find_package(PNG)
    find_library(ZINT_LIBRARIES NAMES zint)

endif()
set(PROJECT_SOURCES
        src/main.cpp
        src/mainwindow.cpp
        src/mainwindow.h
        src/mainwindow.ui
        ${TS_FILES}
)

add_subdirectory(tests)

if(WIN32)
    set(APP_ICON_RESOURCE_WINDOWS "${CMAKE_CURRENT_SOURCE_DIR}/Imagens/QEstoqueLOja/AppIcon.rc")
       list(APPEND PROJECT_SOURCES ${APP_ICON_RESOURCE_WINDOWS})
endif()
include_directories(${CMAKE_SOURCE_DIR}/src/subclass)


set(QESTOQUE_SOURCES

    src/util/dbutil.cpp

    src/services/Produto_service.cpp
    src/services/barcode_service.cpp
    src/services/pagamentodividido_service.h src/services/pagamentodividido_service.cpp
    src/services/promocao_service.h src/services/promocao_service.cpp
    src/services/promocaovenda_service.h src/services/promocaovenda_service.cpp
        src/services/promocaovolume_service.h src/services/promocaovolume_service.cpp
    src/services/descontocpf_service.h src/services/descontocpf_service.cpp
    src/repository/promocao_repository.h src/repository/promocao_repository.cpp
    src/dto/Promocao_dto.h
    src/services/config_service.cpp
    src/services/cliente_service.cpp
    src/services/dfe_service.cpp
    src/services/eventofiscal_service.cpp
    src/services/notafiscal_service.cpp
    src/services/produtonota_service.cpp
    src/services/entradanfe_service.cpp
    src/services/estoquenota_service.cpp
    src/services/operador_service.cpp
    src/services/caixa_service.cpp
    src/services/relatoriocaixa_service.cpp
    src/services/vendas_service.cpp
    src/services/produtovenda_service.cpp
    src/services/entradasvendas_service.cpp
    src/services/fiscalemitter_service.cpp
    src/services/email_service.cpp
    src/services/acbr_service.cpp
    src/services/schemamigration_service.cpp
    src/services/escposprinter_service.cpp
    src/services/sessao_service.cpp
    src/services/empresa_service.cpp
    src/nuvem/nuvemconfig.cpp
    src/nuvem/nuvemcontrato.cpp
    src/nuvem/nuvemexportador.cpp
    src/nuvem/nuvemclient.cpp
    src/nuvem/nuvemcontrole_repository.cpp
    src/nuvem/pedidoaplicador.cpp
    src/nuvem/nuvem_service.cpp
    src/nuvem/nuvem.qrc
    src/services/contasreceber_service.cpp
    src/services/contaspagar_service.cpp
    src/services/entrega_service.cpp


    src/repository/Produto_repository.cpp
    src/repository/config_repository.cpp
    src/repository/cliente_repository.cpp
    src/repository/dfeinfo_repository.cpp
    src/repository/eventofiscal_repository.cpp
    src/repository/notafiscal_repository.cpp
    src/repository/produtonota_repository.cpp
    src/repository/vendas_repository.cpp
    src/repository/operador_repository.cpp
    src/repository/caixa_repository.cpp
    src/repository/produtovenda_repository.cpp
    src/repository/entradasvendas_repository.cpp
    src/repository/sessao_repository.cpp
    src/repository/empresa_repository.cpp
    src/repository/contasreceber_repository.cpp
    src/repository/saidausoproprio_repository.cpp
    src/repository/maquinacartao_repository.cpp
    src/services/maquinacartao_service.cpp
    src/services/precotaxa_service.cpp
    src/services/saidausoproprio_service.cpp
    src/repository/lote_repository.cpp
    src/services/lote_service.cpp
    src/repository/relatorios_repository.cpp
    src/repository/contaspagar_repository.cpp
    src/repository/entrega_repository.cpp

    src/util/datautil.cpp
    src/util/ibptutil.cpp
    src/util/nfxmlutil.cpp
    src/util/NFUtilidades.cpp
    src/util/manifestadordfe.cpp
    src/util/consultacnpjmanager.cpp
    src/util/ziputil.cpp
    src/util/pdfexporter.cpp
    src/util/mailmanager.cpp
    src/util/ACBrConsultaCNPJ.cpp
    src/util/ACBrMail.cpp
    src/util/vendasutil.cpp
    src/util/codigobarrasutil.cpp
    src/util/tema.cpp
    src/util/chaveacessoutil.cpp
    src/util/escposcomandos.cpp

    src/nota/ACBrNFe.cpp
    src/nota/cancelnf.cpp
    src/nota/eventocienciaop.cpp
    src/nota/nfceacbr.cpp
    src/nota/nfeacbr.cpp
    src/nota/acbrmanager.cpp
    src/nota/eventocartacorrecao.cpp

    src/infra/databaseconnection_service.cpp
    src/infra/apppath_service.cpp
    src/infra/atualizador_service.cpp
    src/services/backup_service.cpp
    src/util/lanches.cpp
    src/util/comandalanche.cpp
    src/util/cardapiolanches.cpp
    src/util/catalogobarras.cpp
    src/util/etiquetaspreco.cpp
    src/util/postpromocao.h src/util/postpromocao.cpp
    src/util/cardapio.qrc


)

add_library(QEstoqueLib STATIC
    ${QESTOQUE_SOURCES}
)

target_include_directories(QEstoqueLib PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}/src
    ${CMAKE_CURRENT_SOURCE_DIR}/src/util
    ${CMAKE_CURRENT_SOURCE_DIR}/src/services
    ${CMAKE_CURRENT_SOURCE_DIR}/src/repository
    ${CMAKE_CURRENT_SOURCE_DIR}/src/dto
    ${CMAKE_CURRENT_SOURCE_DIR}/src/nota
    ${CMAKE_CURRENT_SOURCE_DIR}/src/infra
)

if (CMAKE_SYSTEM MATCHES "Linux")
    target_link_libraries(QEstoqueLib PUBLIC
        QuaZip::QuaZip
        QtRPT
        z
    )
elseif(WIN32)
    target_link_libraries(QEstoqueLib PUBLIC
        quazip1-qt6
        QtRPT
        zlib_dll
        Winspool
    )
endif()

target_link_libraries(QEstoqueLib PUBLIC
    Qt${QT_VERSION_MAJOR}::Core
    Qt${QT_VERSION_MAJOR}::Sql
    Qt${QT_VERSION_MAJOR}::Xml
    Qt${QT_VERSION_MAJOR}::Network
    Qt${QT_VERSION_MAJOR}::PrintSupport
    Qt${QT_VERSION_MAJOR}::Charts
    Qt${QT_VERSION_MAJOR}::Core5Compat
    zint
)
if(${QT_VERSION_MAJOR} GREATER_EQUAL 6)
    #set(APP_ICON_RESOURCE_WINDOWS "${CMAKE_CURRENT_SOURCE_DIR}/Imagens/QEstoqueLOja/AppIcon.rc")


    qt_add_executable(QEstoqueLoja
        MANUAL_FINALIZATION
        ${PROJECT_SOURCES}
        #${APP_ICON_RESOURCE_WINDOWS}
        src/alterarproduto.h src/alterarproduto.cpp src/alterarproduto.ui

        src/vendas.h src/vendas.cpp src/vendas.ui
        src/venda.h src/venda.cpp src/venda.ui
        Imagens/recursosImg.qrc
        src/relatorios.h src/relatorios.cpp src/relatorios.ui
        src/janelaorcamento.h src/janelaorcamento.cpp src/janelaorcamento.ui
        src/pagamento.h src/pagamento.cpp src/pagamento.ui

        src/configuracao.h src/configuracao.cpp src/configuracao.ui
        src/entradasvendasprazo.h src/entradasvendasprazo.cpp src/entradasvendasprazo.ui
        src/pagamentoaprazo.h src/pagamentoaprazo.cpp
        src/delegateprecof2.h src/delegateprecof2.cpp
        src/customdelegate.h src/customdelegate.cpp
        src/delegatehora.h src/delegatehora.cpp
        src/pagamentovenda.cpp
        src/pagamentovenda.h
        src/delegateprecof2.cpp src/delegateprecof2.h
        src/delegatepago.h src/delegatepago.cpp
        src/util/pdfexporter.h src/util/pdfexporter.cpp
        src/util/csvexporter.h src/util/csvexporter.cpp
        src/subclass/customlineedit.h src/subclass/customlineedit.cpp
        src/delegateprecovalidate.h src/delegateprecovalidate.cpp
        src/delegatelockcol.h src/delegatelockcol.cpp
        src/delegatequant.h src/delegatequant.cpp
        src/delegateacoescarrinho.h src/delegateacoescarrinho.cpp
        src/delegateacoescatalogo.h src/delegateacoescatalogo.cpp
        src/delegatecatalogopdv.h src/delegatecatalogopdv.cpp
        src/clientes.h src/clientes.cpp src/clientes.ui
        src/alterarcliente.h src/alterarcliente.cpp src/alterarcliente.ui
        src/inserircliente.h src/inserircliente.cpp src/inserircliente.ui
        src/subclass/produtotableview.h src/subclass/produtotableview.cpp
        src/subclass/waitdialog.h src/subclass/waitdialog.cpp

        src/inserirproduto.h src/inserirproduto.cpp src/inserirproduto.ui
        src/util/NfUtilidades.h
        src/util/ibptutil.h src/util/ibptutil.cpp
        src/nota/DanfeUtil.h src/nota/DanfeUtil.cpp
        src/util/NFUtilidades.cpp
        src/subclass/leditdialog.h src/subclass/leditdialog.cpp
        src/infojanelaprod.h src/infojanelaprod.cpp

        src/util/helppage.h src/util/helppage.cpp src/util/helppage.ui
        src/nota/acbrmanager.h src/nota/acbrmanager.cpp
        src/nota/ACBrNFe.h src/nota/ACBrNFe.cpp
        src/nota/ACBrNFeImport.h
        src/nota/nfceacbr.h src/nota/nfceacbr.cpp
        src/nota/nfeacbr.h src/nota/nfeacbr.cpp
        src/nota/cancelnf.h src/nota/cancelnf.cpp
        src/util/ACBrConsultaCNPJ.cpp src/util/ACBrConsultaCNPJ.h
        src/util/consultacnpjmanager.h src/util/consultacnpjmanager.cpp
        src/util/buscarcodigomunicipio.h src/util/buscarcodigomunicipio.cpp
        src/entradas.h src/entradas.cpp src/entradas.ui


        src/nota/eventocienciaop.h src/nota/eventocienciaop.cpp
        src/util/manifestadordfe.h src/util/manifestadordfe.cpp
        src/util/nfxmlutil.h src/util/nfxmlutil.cpp
        src/util/dbutil.h src/util/dbutil.cpp
        src/util/chaveacessoutil.h src/util/chaveacessoutil.cpp
        src/mergeprodutos.h src/mergeprodutos.cpp src/mergeprodutos.ui
        src/delegatesugerido.h src/delegatesugerido.cpp
        src/util/ACBrMail.cpp src/util/ACBrMail.h
        src/util/mailmanager.h src/util/mailmanager.cpp
        src/janelaemailcontador.h src/janelaemailcontador.cpp src/janelaemailcontador.ui
        src/util/ziputil.h src/util/ziputil.cpp
        src/sobre.h src/sobre.cpp src/sobre.ui
        src/monitorfiscal.h src/monitorfiscal.cpp src/monitorfiscal.ui
        src/subclass/menuitem.h src/subclass/menuitem.cpp
        src/delegateambiente.h src/delegateambiente.cpp
        src/delegatestatuscontingencia.h src/delegatestatuscontingencia.cpp
        Imagens/recursosImg.qrc

        src/services/Produto_service.h src/services/Produto_service.cpp
        src/dto/Produto_dto.h
        src/repository/Produto_repository.h
        src/repository/Produto_repository.cpp
        src/util/printutil.h src/util/printutil.cpp
        src/services/barcode_service.h src/services/barcode_service.cpp
        src/util/codigobarrasutil.h src/util/codigobarrasutil.cpp
        src/util/tema.h src/util/tema.cpp
        src/util/icones.h src/util/icones.cpp
        src/services/acbr_service.h src/services/acbr_service.cpp
        src/services/contingencia_service.h src/services/contingencia_service.cpp
        src/repository/contingencia_repository.h src/repository/contingencia_repository.cpp
        src/services/schemamigration_service.h src/services/schemamigration_service.cpp
        src/infra/apppath_service.h src/infra/apppath_service.cpp
        src/infra/atualizador_service.h src/infra/atualizador_service.cpp
        src/services/backup_service.h src/services/backup_service.cpp
        src/util/lanches.h src/util/lanches.cpp
        src/util/comandalanche.h src/util/comandalanche.cpp
        src/util/cardapiolanches.h src/util/cardapiolanches.cpp
        src/util/catalogobarras.h src/util/catalogobarras.cpp
        src/util/etiquetaspreco.h src/util/etiquetaspreco.cpp
        src/util/postpromocao.h src/util/postpromocao.cpp
        src/util/cardapio.qrc
        src/infra/databaseconnection_service.h src/infra/databaseconnection_service.cpp
        src/services/schemamigration_service.cpp src/services/schemamigration_service.h
        src/dto/Config_dto.h
        src/repository/config_repository.h src/repository/config_repository.cpp
        src/services/config_service.h src/services/config_service.cpp
        src/services/imagestorage_service.h src/services/imagestorage_service.cpp
        src/repository/dfeinfo_repository.h src/repository/dfeinfo_repository.cpp
        src/services/dfe_service.h src/services/dfe_service.cpp
        src/dto/NotaFiscal_dto.h
        src/repository/notafiscal_repository.h src/repository/notafiscal_repository.cpp
        src/util/datautil.h src/util/datautil.cpp
        src/services/notafiscal_service.h src/services/notafiscal_service.cpp
        src/dto/ProdutoNota_dto.h
        src/repository/produtonota_repository.h src/repository/produtonota_repository.cpp
        src/services/produtonota_service.h src/services/produtonota_service.cpp
        src/services/entradanfe_service.h src/services/entradanfe_service.cpp
        src/services/estoquenota_service.h src/services/estoquenota_service.cpp
        src/dto/Operador_dto.h
        src/dto/Sessao_dto.h
        src/repository/operador_repository.h src/repository/operador_repository.cpp
        src/repository/sessao_repository.h src/repository/sessao_repository.cpp
        src/repository/empresa_repository.h src/repository/empresa_repository.cpp
        src/repository/contasreceber_repository.h src/repository/contasreceber_repository.cpp
        src/repository/saidausoproprio_repository.h src/repository/saidausoproprio_repository.cpp
        src/services/saidausoproprio_service.h src/services/saidausoproprio_service.cpp
        src/dto/SaidaUsoProprio_dto.h
        src/dto/MaquinaCartao_dto.h
        src/repository/maquinacartao_repository.h src/repository/maquinacartao_repository.cpp
        src/services/maquinacartao_service.h src/services/maquinacartao_service.cpp
        src/services/precotaxa_service.h src/services/precotaxa_service.cpp
        src/seletormaquinacartao.h src/seletormaquinacartao.cpp
        src/maquinascartaodialog.h src/maquinascartaodialog.cpp
        src/repository/contaspagar_repository.h src/repository/contaspagar_repository.cpp
        src/services/operador_service.h src/services/operador_service.cpp
        src/services/sessao_service.h src/services/sessao_service.cpp
        src/services/empresa_service.h src/services/empresa_service.cpp
        src/nuvem/nuvemconfig.h src/nuvem/nuvemconfig.cpp
        src/nuvem/nuvemcontrato.h src/nuvem/nuvemcontrato.cpp
        src/nuvem/nuvemexportador.h src/nuvem/nuvemexportador.cpp
        src/nuvem/nuvemclient.h src/nuvem/nuvemclient.cpp
        src/nuvem/nuvemcontrole_repository.h src/nuvem/nuvemcontrole_repository.cpp
        src/nuvem/pedidoaplicador.h src/nuvem/pedidoaplicador.cpp
        src/nuvem/nuvem_service.h src/nuvem/nuvem_service.cpp
        src/nuvem/nuvem.qrc
        src/nuvemdialog.h src/nuvemdialog.cpp
        src/backupdialog.h src/backupdialog.cpp
        src/lercodigosnotadialog.h src/lercodigosnotadialog.cpp
        src/services/contasreceber_service.h src/services/contasreceber_service.cpp
        src/services/contaspagar_service.h src/services/contaspagar_service.cpp
        src/dto/Entrega_dto.h
        src/repository/entrega_repository.h src/repository/entrega_repository.cpp
        src/services/entrega_service.h src/services/entrega_service.cpp
        src/pedidoentregajanela.h src/pedidoentregajanela.cpp
        src/loginoperador.h src/loginoperador.cpp src/loginoperador.ui
        src/dto/Caixa_dto.h
        src/repository/caixa_repository.h src/repository/caixa_repository.cpp
        src/services/caixa_service.h src/services/caixa_service.cpp
        src/services/relatoriocaixa_service.h src/services/relatoriocaixa_service.cpp
        src/aberturacaixa.h src/aberturacaixa.cpp src/aberturacaixa.ui
        src/operadores.h src/operadores.cpp src/operadores.ui
        src/logacessodialog.h src/logacessodialog.cpp
        src/menuinicial.h src/menuinicial.cpp
        src/empresadialog.h src/empresadialog.cpp
        src/produtoemvendasdialog.h src/produtoemvendasdialog.cpp
        src/saidausopropriodialog.h src/saidausopropriodialog.cpp
        src/dto/Lote_dto.h
        src/repository/lote_repository.h src/repository/lote_repository.cpp
        src/services/lote_service.h src/services/lote_service.cpp
        src/lotesprodutodialog.h src/lotesprodutodialog.cpp
        src/vencimentosjanela.h src/vencimentosjanela.cpp
        src/vendaspendentesjanela.h src/vendaspendentesjanela.cpp
        src/listacomprasjanela.h src/listacomprasjanela.cpp
        src/contareceberdialogs.h src/contareceberdialogs.cpp
        src/extratoclientedialog.h src/extratoclientedialog.cpp
        src/contasreceberjanela.h src/contasreceberjanela.cpp
        src/contaspagarjanela.h src/contaspagarjanela.cpp
        src/contapagardialogs.h src/contapagardialogs.cpp
        src/movimentacaocaixa.h src/movimentacaocaixa.cpp src/movimentacaocaixa.ui
        src/sangriascaixadialog.h src/sangriascaixadialog.cpp
        src/fechamentocaixa.h src/fechamentocaixa.cpp src/fechamentocaixa.ui
        src/historicocaixas.h src/historicocaixas.cpp src/historicocaixas.ui
        src/sangriasdialog.h src/sangriasdialog.cpp
        src/promocoesdialog.h src/promocoesdialog.cpp
        src/promocaovolumedialog.h src/promocaovolumedialog.cpp
        src/dividirpagamentodialog.h src/dividirpagamentodialog.cpp
        src/services/pagamentodividido_service.h src/services/pagamentodividido_service.cpp
        src/services/promocao_service.h src/services/promocao_service.cpp
        src/services/promocaovenda_service.h src/services/promocaovenda_service.cpp
        src/services/promocaovolume_service.h src/services/promocaovolume_service.cpp
        src/services/descontocpf_service.h src/services/descontocpf_service.cpp
        src/descontocpfdialog.h src/descontocpfdialog.cpp
        src/promocoesvendadialog.h src/promocoesvendadialog.cpp
        src/repository/promocao_repository.h src/repository/promocao_repository.cpp
        src/dto/Promocao_dto.h
        src/nota/pagamentomisto.h
        src/relatoriocaixajanela.h src/relatoriocaixajanela.cpp src/relatoriocaixajanela.ui
        src/dto/Cliente_dto.h
        src/repository/cliente_repository.h src/repository/cliente_repository.cpp
        src/services/cliente_service.h src/services/cliente_service.cpp
        src/dto/EventoFiscal_dto.h
        src/repository/eventofiscal_repository.h src/repository/eventofiscal_repository.cpp
        src/services/eventofiscal_service.h src/services/eventofiscal_service.cpp
        src/repository/vendas_repository.h src/repository/vendas_repository.cpp
        src/services/vendas_service.h src/services/vendas_service.cpp
        src/dto/RascunhoVenda_dto.h
        src/dto/RascunhoVendaSave_dto.h
        src/repository/rascunhovenda_repository.h src/repository/rascunhovenda_repository.cpp
        src/services/rascunhovenda_service.h src/services/rascunhovenda_service.cpp
        src/repository/entradasvendas_repository.h src/repository/entradasvendas_repository.cpp
        src/services/entradasvendas_service.h src/services/entradasvendas_service.cpp
        src/services/financeiro_service.h src/services/financeiro_service.cpp
        src/services/consultacnpj_service.h src/services/consultacnpj_service.cpp
        src/dto/Vendas_dto.h
        src/dto/ProdutoVendido_dto.h
        src/repository/produtovenda_repository.h src/repository/produtovenda_repository.cpp
        src/services/produtovenda_service.h src/services/produtovenda_service.cpp
        src/services/recibo_service.h src/services/recibo_service.cpp
        src/dto/EntradaVenda_dto.h
        src/dto/ResumoVendas_dto.h
        src/util/vendasutil.h src/util/vendasutil.cpp
        src/services/fiscalemitter_service.h src/services/fiscalemitter_service.cpp
        src/services/email_service.h src/services/email_service.cpp
        src/dto/ProdutoParaNFe_dto.h
        src/dto/NFRetorno_dto.h
        Imagens/QEstoqueLOja/logo-completo-claro.png
        src/repository/relatorios_repository.h src/repository/relatorios_repository.cpp
        src/services/relatorios_service.h src/services/relatorios_service.cpp
        src/inutilizacaodialog.h src/inutilizacaodialog.cpp src/inutilizacaodialog.ui
        Imagens/QEstoqueLOja/light-icons/QeLogo-claro.png
        src/cartacorrecaojanela.h src/cartacorrecaojanela.cpp src/cartacorrecaojanela.ui
        src/nota/eventocartacorrecao.h src/nota/eventocartacorrecao.cpp
        sql-queries/migration12.sql
        recusos-geral.qrc
        src/dto/ConfigDB_dto.h
        src/services/export_service.h src/services/export_service.cpp
        src/services/escposprinter_service.h src/services/escposprinter_service.cpp
        src/util/escposcomandos.h src/util/escposcomandos.cpp




    )


# Define target properties for Android with Qt 6 as:
#    set_property(TARGET QEstoqueLoja APPEND PROPERTY QT_ANDROID_PACKAGE_SOURCE_DIR
#                 ${CMAKE_CURRENT_SOURCE_DIR}/android)
# For more information, see https://doc.qt.io/qt-6/qt-add-executable.html#target-creation

    qt_create_translation(QM_FILES ${CMAKE_SOURCE_DIR} ${TS_FILES})
else()

    if(ANDROID)
        add_library(QEstoqueLoja SHARED
            ${PROJECT_SOURCES}
        )
# Define properties for Android with Qt 5 after find_package() calls as:
#    set(ANDROID_PACKAGE_SOURCE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/android")

    else()
        #set(APP_ICON_RESOURCE_WINDOWS "${CMAKE_CURRENT_SOURCE_DIR}/Imagens/QEstoqueLOja/AppIcon.rc")
        add_executable(QEstoqueLoja
            ${PROJECT_SOURCES}
            #${APP_ICON_RESOURCE_WINDOWS}
        )
    endif()

    qt5_create_translation(QM_FILES ${CMAKE_SOURCE_DIR} ${TS_FILES})
endif()

if (WIN32)
    add_compile_definitions(NOMINMAX WIN32_LEAN_AND_MEAN)
    add_library(quazip1-qt6 UNKNOWN IMPORTED)

    set_target_properties(quazip1-qt6 PROPERTIES
        IMPORTED_LOCATION
            ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/quazip/quazip-lib/quazip1-qt6.lib
        INTERFACE_INCLUDE_DIRECTORIES
            ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/quazip/quazip-headers/
    )
endif()

target_link_libraries(QEstoqueLoja PRIVATE Qt${QT_VERSION_MAJOR}::Svg Qt${QT_VERSION_MAJOR}::Widgets Qt6::Sql Qt6::PrintSupport
    zint Qt6::Charts QtRPT Qt${QT_VERSION_MAJOR}::Core Qt${QT_VERSION_MAJOR}::Xml
     Qt${QT_VERSION_MAJOR}::Qml Qt${QT_VERSION_MAJOR}::Network
)

# main.cpp só aceita QESTOQUELOJA_DEV_AUTOLOGIN (entrada sem PIN) em build de desenvolvimento.
# A tarja "MODO DESENVOLVIMENTO" na tela principal depende desta definição.
# Expressão de gerador: vale só para a configuração Debug. No Visual Studio o teste por
# CMAKE_CONFIGURATION_TYPES acertava em "Debug;Release;..." e ligava a macro também no Release.
target_compile_definitions(QEstoqueLoja PRIVATE $<$<CONFIG:Debug>:QEL_MODO_DESENVOLVIMENTO>)

#target_link_libraries(QEstoqueLoja  PRIVATE -lQtRPT -lxml2)

if (CMAKE_SYSTEM MATCHES "Linux")
    target_link_libraries(QEstoqueLoja  PRIVATE -lQtRPT -lz QuaZip::QuaZip)
elseif (CMAKE_SYSTEM MATCHES "Windows")
    target_link_directories(QEstoqueLoja PRIVATE
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/windows/OpenSSL3.1.3/lib
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/windows/libiconv-for-Windows/lib64/Release
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/windows/libxml2-v2.11.5/lib
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/QtRptProject-Source/QtRptProject/bin/release/lib
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/quazip/quazip-lib
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/cppbrasil/third-party/windows/zlib-1.3/lib
    )
    target_link_libraries(QEstoqueLoja  PRIVATE QtRPT quazip1-qt6 Qt6::Core5Compat zdll)
    target_include_directories(QEstoqueLoja PRIVATE
        ${CMAKE_CURRENT_SOURCE_DIR}/libs-externas/quazip/quazip-headers
    )

endif()


# Qt for iOS sets MACOSX_BUNDLE_GUI_IDENTIFIER automatically since Qt 6.1.
# If you are developing for iOS or macOS you should consider setting an
# explicit, fixed bundle identifier manually though.
if(${QT_VERSION} VERSION_LESS 6.1.0)
  set(BUNDLE_ID_OPTION MACOSX_BUNDLE_GUI_IDENTIFIER com.example.QEstoqueLoja)
endif()
set_target_properties(QEstoqueLoja PROPERTIES
    ${BUNDLE_ID_OPTION}
    MACOSX_BUNDLE_BUNDLE_VERSION ${PROJECT_VERSION}
    MACOSX_BUNDLE_SHORT_VERSION_STRING ${PROJECT_VERSION_MAJOR}.${PROJECT_VERSION_MINOR}
    MACOSX_BUNDLE TRUE
    WIN32_EXECUTABLE TRUE
)

include(GNUInstallDirs)
install(TARGETS QEstoqueLoja
    BUNDLE DESTINATION .
    LIBRARY DESTINATION ${CMAKE_INSTALL_LIBDIR}
    RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR}
)
# Instalar ícone
install(FILES Imagens/QEstoqueLOja/QeLogo256.png
    DESTINATION ${CMAKE_INSTALL_DATAROOTDIR}/icons/hicolor/256x256/apps
    RENAME qestoqueloja.png
)

# Instalar arquivo .desktop
install(FILES qestoqueloja.desktop
    DESTINATION ${CMAKE_INSTALL_DATAROOTDIR}/applications
)
# Instalar schemas XML e CSVs no caminho de dados compartilhados
install(DIRECTORY ${CMAKE_SOURCE_DIR}/recursos/
    DESTINATION ${CMAKE_INSTALL_DATAROOTDIR}/QEstoqueLoja/recursos
)

install(DIRECTORY ${CMAKE_SOURCE_DIR}/reports/
    DESTINATION ${CMAKE_INSTALL_DATAROOTDIR}/QEstoqueLoja/reports
)

# --- Definir APPDATA_DIR corretamente ---
if (WIN32)
    # Roaming AppData
    file(TO_CMAKE_PATH "$ENV{APPDATA}" APPDATA_PATH)
    set(APPDATA_DIR "${APPDATA_PATH}/QEstoqueLoja")
elseif (CMAKE_SYSTEM_NAME STREQUAL "Linux")
    if (DEFINED ENV{XDG_DATA_HOME} AND NOT "$ENV{XDG_DATA_HOME}" STREQUAL "")
        set(APPDATA_DIR "$ENV{XDG_DATA_HOME}/QEstoqueLoja")
    else()
        set(APPDATA_DIR "$ENV{HOME}/.local/share/QEstoqueLoja")
    endif()
endif()

# --- Copiar diretórios fixos ---
add_custom_command(TARGET QEstoqueLoja POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E make_directory "${APPDATA_DIR}/reports"
    COMMAND ${CMAKE_COMMAND} -E copy_directory "${CMAKE_SOURCE_DIR}/reports" "${APPDATA_DIR}/reports"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${APPDATA_DIR}/recursos"
    COMMAND ${CMAKE_COMMAND} -E copy_directory "${CMAKE_SOURCE_DIR}/recursos" "${APPDATA_DIR}/recursos"
    COMMENT "Copiando reports e recursos para ${APPDATA_DIR}"
)
if(QT_VERSION_MAJOR EQUAL 6)
    qt_finalize_executable(QEstoqueLoja)
endif()


