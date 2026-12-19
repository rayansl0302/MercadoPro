#include "schemamigration_service.h"
#include <QtSql/QSqlDatabase>
#include <QtSql/QSqlQuery>
#include <QCoreApplication>
#include <QStandardPaths>
#include <QDir>
#include <QFileInfo>
#include <QSql>
#include <QSqlError>
#include <QSettings>
#include <QMap>
#include "../configuracao.h"
#include "../services/Produto_service.h"
#include "../infra/databaseconnection_service.h"
#include "../infra/apppath_service.h"
#include <QFile>

SchemaMigration_service::SchemaMigration_service(QObject *parent, int dbLastVersion)
    : QObject{parent}
{
    dbSchemaLastVersion = dbLastVersion;
    // Config_service *confServ = new Config_service(this);
    // configDTO = confServ->carregarTudo();

    if(!DatabaseConnection_service::init()){
        qDebug() << "Nao init banco de dados";
    }
    db = DatabaseConnection_service::db();
    qDebug() << "Schema usando dbname: " + db.connectionName();
    qDebug() << "Db schema esta iniciado: " + QString::number(db.isOpen());

    // Configura o nome do aplicativo (importante para definir a pasta no Linux)
    // QCoreApplication::setApplicationName("QEstoqueLoja");

    if(!DatabaseConnection_service::open()){
        qDebug() << "erro ao abrir banco de dados.";
    }
    // criar a versao 0 se o banco de dados estiver vazio
    QSqlQuery query(db);
    if (DatabaseConnection_service::isPostgres()){
        query.exec("CREATE TABLE produtos (id SERIAL PRIMARY KEY, quantidade INTEGER, descricao TEXT, preco DECIMAL(10,2), codigo_barras VARCHAR(20), nf BOOLEAN)");
        if (query.isActive()) {
            qDebug() << "Tabela produtos criada com sucesso!";
        } else {
            qDebug() << "Erro ao criar tabela produtos";
        }

        query.exec("CREATE TABLE vendas2 (id SERIAL PRIMARY KEY, cliente TEXT, "
                   "data_hora TIMESTAMP DEFAULT CURRENT_TIMESTAMP, total DECIMAL(10,2))");
        if (query.isActive()) {
            qDebug() << "Tabela de vendas2 criada com sucesso!";
        } else {
            qDebug() << "Erro ao criar tabela de vendas2: ";
        }

        query.exec("CREATE TABLE produtos_vendidos (id SERIAL PRIMARY KEY, id_produto INTEGER, "
                   "id_venda INTEGER, quantidade INTEGER, preco_vendido DECIMAL(10,2), "
                   "FOREIGN KEY (id_produto) REFERENCES produtos(id), "
                   "FOREIGN KEY (id_venda) REFERENCES vendas2(id))");
        if (query.isActive()) {
            qDebug() << "Tabela de produtos_vendidos criada com sucesso!";
        } else {
            qDebug() << "Erro ao criar tabela de produtos_vendidos: ";
        }

    }else{
        query.exec("CREATE TABLE produtos (id INTEGER PRIMARY KEY AUTOINCREMENT, quantidade INTEGER, descricao TEXT, preco DECIMAL(10,2), codigo_barras VARCHAR(20), nf BOOLEAN)");
        if (query.isActive()) {
            qDebug() << "Tabela produtos criada com sucesso!";
        } else {
            qDebug() << "Erro ao criar tabela produtos";
        }

        query.exec("CREATE TABLE vendas2 (id INTEGER PRIMARY KEY AUTOINCREMENT, cliente TEXT, data_hora DATETIME DEFAULT CURRENT_TIMESTAMP, total DECIMAL(10,2))");
        if (query.isActive()) {
            qDebug() << "Tabela de vendas2 criada com sucesso!";
        } else {
            qDebug() << "Erro ao criar tabela de vendas2: ";
        }

        query.exec("CREATE TABLE produtos_vendidos (id INTEGER PRIMARY KEY AUTOINCREMENT, id_produto INTEGER, id_venda INTEGER, quantidade INTEGER, preco_vendido DECIMAL(10,2), FOREIGN KEY (id_produto) REFERENCES produtos(id), FOREIGN KEY (id_venda) REFERENCES vendas2(id))");
        if (query.isActive()) {
            qDebug() << "Tabela de produtos_vendidos criada com sucesso!";
        } else {
            qDebug() << "Erro ao criar tabela de produtos_vendidos: ";
        }

        qDebug() << db.tables();

        db.close();
    }

}

int SchemaMigration_service::getSchemaVersion()
{
    QSqlDatabase db = DatabaseConnection_service::db();
    QSqlQuery query(db);

    if(db.driverName() == "QSQLITE")
    {
        if(query.exec("PRAGMA user_version") && query.next())
            return query.value(0).toInt();
    }
    else if(db.driverName() == "QPSQL")
    {
        if(query.exec(
                "SELECT version "
                "FROM schema_version "
                "LIMIT 1"
                ) && query.next())
        {
            return query.value(0).toInt();
        }
    }

    return 0;
}

bool SchemaMigration_service::setSchemaVersion(int version)
{
    QSqlDatabase db = DatabaseConnection_service::db();
    QSqlQuery query(db);

    if(db.driverName() == "QSQLITE")
    {
        return query.exec(
            QString("PRAGMA user_version=%1")
                .arg(version)
            );
    }
    else if(db.driverName() == "QPSQL")
    {
        query.exec(
            "CREATE TABLE IF NOT EXISTS schema_version ("
            "version INTEGER NOT NULL)"
            );

        query.exec("DELETE FROM schema_version");

        query.prepare(
            "INSERT INTO schema_version(version)"
            " VALUES(:version)"
            );

        query.bindValue(":version", version);

        return query.exec();
    }

    return false;
}

bool SchemaMigration_service::executarArquivoSql(const QString &caminho)
{
    QFile file(caminho);

    if(!file.open(QIODevice::ReadOnly | QIODevice::Text)){
        qDebug() << "Erro ao abrir arquivo SQL:" << caminho;
        return false;
    }


    QTextStream stream(&file);

    QString sqlCompleto = stream.readAll();

    file.close();


    QSqlQuery query(db);


    QStringList comandos = sqlCompleto.split(";");


    for(QString comando : comandos){

        comando = comando.trimmed();


        if(comando.isEmpty())
            continue;


        if(!query.exec(comando)){

            qDebug()
            << "Erro executando SQL:"
            << comando.left(100);

            qDebug()
                << query.lastError().text();


            return false;
        }
    }


    return true;
}

SchemaMigration_service::Resultado SchemaMigration_service::update() {
    if(!DatabaseConnection_service::open()){
        qDebug() << "erro ao abrir banco de dados.";
        return {false, SchemaErro::FalhaConexao, "erro ao iniciar banco de dados", 0 };
    }

    QSqlQuery query(db);
    // obter a versao do esquema do banco de dados
    int versao = getSchemaVersion();
    if (versao >= 0) {
            dbSchemaVersion = versao;
    }

    query.finish();
    qDebug() << dbSchemaVersion;

    while (dbSchemaVersion < dbSchemaLastVersion){
        // selecionar a atualizacao conforme a versao atual do banco de dados
        switch (dbSchemaVersion) {
        case 0:
        {
            // atualizar da versao 0 para a versao 1 do schema
            qDebug() << "Atualizando de 0 para 1 schema";
            // comecar transacao
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
            }
            // QSqlQuery query(db);

            auto exec = [&](QString sql){

                if(!query.exec(sql)){
                    qDebug()
                    << "ERRO SQL:"
                    << sql;

                    qDebug()
                        << query.lastError().text();

                    db.rollback();
                    return false;
                }

                return true;
            };


            bool ok = true;

            ok &= exec("ALTER TABLE vendas2 ADD COLUMN forma_pagamento VARCHAR(20)");
            ok &= exec("ALTER TABLE vendas2 ADD COLUMN valor_recebido DECIMAL(10,2)");
            ok &= exec("ALTER TABLE vendas2 ADD COLUMN troco DECIMAL(10,2)");
            ok &= exec("ALTER TABLE vendas2 ADD COLUMN taxa DECIMAL(10,2)");
            ok &= exec("ALTER TABLE vendas2 ADD COLUMN valor_final DECIMAL(10,2)");
            ok &= exec("ALTER TABLE vendas2 ADD COLUMN desconto DECIMAL(10,2)");

            if(!ok){
                db.rollback();
                break;
            }


            if(DatabaseConnection_service::isPostgres()){
                // query.exec(
                //     "UPDATE vendas2 "
                //     "SET data_hora = to_timestamp("
                //     "    substr(data_hora, 7, 4) || '-' || "
                //     "    substr(data_hora, 4, 2) || '-' || "
                //     "    substr(data_hora, 1, 2) || ' ' || "
                //     "    substr(data_hora, 12, 8), "
                //     "    'YYYY-MM-DD HH24:MI:SS'"
                //     ") "
                //     "WHERE substr(data_hora, 3, 1) = '-' "
                //     "AND substr(data_hora, 6, 1) = '-'"
                //     );
            }else{
                // converter as datas no formato dd-MM-yyyy para yyyy-MM-dd
                query.exec("UPDATE vendas2 "
                           "SET data_hora = strftime('%Y-%m-%d %H:%M:%S', substr(data_hora, 7, 4) || '-' || substr(data_hora, 4, 2) || '-' || substr(data_hora, 1, 2) || ' ' || substr(data_hora, 12, 8)) "
                           "WHERE substr(data_hora, 3, 1) = '-' AND substr(data_hora, 6, 1) = '-'");
            }

            // colocar valores nas novas colunas
            query.exec("UPDATE vendas2 SET forma_pagamento = 'Não Sei', "
                       "valor_recebido = total, "
                       "troco = 0, taxa = 0, "
                       "valor_final = total,"
                       "desconto = 0");

            // mudar a versao para 1
            setSchemaVersion(1);

            query.finish();

            // terminar transacao
            if (!db.commit()) {
                qDebug() << "Error: unable to commit transaction";
                db.rollback(); // Desfaz a transação
            }

            dbSchemaVersion = 1;

            break;
        }
        case 1:
        {
            // schema versao 1 atualizar para a versao 2

            // comecar transacao
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
            }
            QSqlQuery query(db);

            if(DatabaseConnection_service::isPostgres()){
                query.exec("CREATE TABLE config(id SERIAL PRIMARY KEY, "
                           "key TEXT NOT NULL UNIQUE, value TEXT)");
            }else{
                query.exec("CREATE TABLE config (id INTEGER PRIMARY KEY AUTOINCREMENT, "
                           "key TEXT NOT NULL UNIQUE, "
                           "value TEXT)");
            }

            query.exec("INSERT INTO config (key, value) VALUES ('nome_empresa', '')");
            query.exec("INSERT INTO config (key, value) VALUES ('endereco_empresa', '')");
            query.exec("INSERT INTO config (key, value) VALUES ('telefone_empresa', '')");
            query.exec("INSERT INTO config (key, value) VALUES ('cnpj_empresa', '')");
            query.exec("INSERT INTO config (key, value) VALUES ('email_empresa', '')");
            query.exec("INSERT INTO config (key, value) VALUES ('porcent_lucro', '40')");
            query.exec("INSERT INTO config (key, value) VALUES ('taxa_debito', '2')");
            query.exec("INSERT INTO config (key, value) VALUES ('taxa_credito', '3')");
            configDTO = confServ.carregarTudo();
            // normalizar dados existentes
            if (!query.exec("SELECT id, descricao FROM produtos")) {
                qDebug() << "Erro ao executar a consulta SQL:" << query.lastError().text();
            }

            // Iterar sobre os resultados da consulta
            while (query.next()) {
                int id = query.value(0).toInt();
                QString descricao = query.value(1).toString();

                // Normalizar a descrição
                QString descricaoNormalizada = Produto_Service::normalizeText(descricao);

                // Atualizar a tabela produtos com a descrição normalizada
                QSqlQuery updateQuery(db);
                updateQuery.prepare("UPDATE produtos SET descricao = :descricao WHERE id = :id");
                updateQuery.bindValue(":descricao", descricaoNormalizada);
                updateQuery.bindValue(":id", id);

                if (!updateQuery.exec()) {
                    qDebug() << "Erro ao atualizar a descrição do produto:" << updateQuery.lastError().text();
                    db.rollback();
                }
            }

            // mudar a versao para 2
            setSchemaVersion(2);

            // terminar transacao
            if (!db.commit()) {
                qDebug() << "Error: unable to commit transaction";
                db.rollback(); // Desfaz a transação
            }

            dbSchemaVersion = 2;

            break;
        }
        case 2:
        {
            // schema versao 2 atualizar para a versao 3

            // comecar transacao
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
            }
            QSqlQuery query(db);
            if(DatabaseConnection_service::isPostgres()){
                query.exec(
                    "CREATE TABLE entradas_vendas ("
                    "id SERIAL PRIMARY KEY, "
                    "id_venda INTEGER, "
                    "total DECIMAL(10,2), "
                    "data_hora TIMESTAMP DEFAULT CURRENT_TIMESTAMP, "
                    "forma_pagamento VARCHAR(20), "
                    "valor_recebido DECIMAL(10,2), "
                    "troco DECIMAL(10,2), "
                    "taxa DECIMAL(10,2), "
                    "valor_final DECIMAL(10,2), "
                    "desconto DECIMAL(10,2), "
                    "FOREIGN KEY (id_venda) REFERENCES vendas2(id)"
                    ")"
                    );
            }else{
                query.exec("CREATE TABLE entradas_vendas (id INTEGER PRIMARY KEY AUTOINCREMENT, "
                           "id_venda INTEGER, "
                           "total DECIMAL(10,2),"
                           "data_hora DATETIME DEFAULT CURRENT_TIMESTAMP,"
                           "forma_pagamento VARCHAR(20),"
                           "valor_recebido DECIMAL(10,2),"
                           "troco DECIMAL(10,2),"
                           "taxa DECIMAL(10,2),"
                           "valor_final DECIMAL(10,2),"
                           "desconto DECIMAL(10,2),"
                           "FOREIGN KEY (id_venda) REFERENCES vendas2(id))");
            }


            // normalizar dados existentes
            if (!query.exec("SELECT id, descricao FROM produtos")) {
                qDebug() << "Erro ao executar a consulta SQL:" << query.lastError().text();
            }
            // Iterar sobre os resultados da consulta
            while (query.next()) {
                int id = query.value(0).toInt();
                QString descricao = query.value(1).toString();

                // Normalizar a descrição
                QString descricaoNormalizada = Produto_Service::normalizeText(descricao);

                // Atualizar a tabela produtos com a descrição normalizada
                QSqlQuery updateQuery(db);
                updateQuery.prepare("UPDATE produtos SET descricao = :descricao WHERE id = :id");
                updateQuery.bindValue(":descricao", descricaoNormalizada);
                updateQuery.bindValue(":id", id);

                if (!updateQuery.exec()) {
                    qDebug() << "Erro ao atualizar a descrição do produto:" << updateQuery.lastError().text();
                    db.rollback();
                }
            }
            if(!query.exec("ALTER TABLE vendas2 ADD COLUMN esta_pago BOOLEAN DEFAULT true")){
                qDebug() << "erro ao adicionar coluna estapago";
            }

            if (!query.exec("SELECT id FROM vendas2")) {
                qDebug() << "Erro ao executar a consulta SQL:" << query.lastError().text();
            }
            // Iterar sobre os resultados da consulta
            while (query.next()) {
                int id = query.value(0).toInt();
                // bool esta_pago = query.value(1).toInt();

                QSqlQuery updateQuery(db);
                updateQuery.prepare("UPDATE vendas2 SET esta_pago = true WHERE id = :id");
                updateQuery.bindValue(":id", id);

                if (!updateQuery.exec()) {
                    qDebug() << "Erro ao atualizar estapago do venda:" << updateQuery.lastError().text();
                    db.rollback();
                }
            }

            // mudar a versao para 3
            setSchemaVersion(3);
            // terminar transacao
            if (!db.commit()) {
                qDebug() << "Error: unable to commit transaction";
                db.rollback(); // Desfaz a transação
            }

            dbSchemaVersion = 3;

            break;
        }
        case 3:
        {
            // schema versao 3 atualizar para a versao 4

            // comecar transacao
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
            }

            QSqlQuery query(db);

            if(DatabaseConnection_service::isPostgres()){
                query.exec("CREATE TABLE clientes (id SERIAL PRIMARY KEY, "
                           "nome TEXT NOT NULL,"
                           "email TEXT,"
                           "telefone TEXT,"
                           "endereco TEXT,"
                           "cpf TEXT,"
                           "data_nascimento DATE,"
                           "data_cadastro TIMESTAMP DEFAULT CURRENT_TIMESTAMP,"
                           "eh_pf BOOLEAN )");
                query.exec("INSERT INTO clientes(nome, eh_pf) VALUES ('Consumidor', true)");

                if(!query.exec("CREATE TABLE vendas (  id SERIAL PRIMARY KEY,"
                                "cliente TEXT, "
                                "data_hora TIMESTAMP DEFAULT CURRENT_TIMESTAMP,"
                                "total DECIMAL(10,2), "
                                "forma_pagamento VARCHAR(20), "
                                "valor_recebido DECIMAL(10,2),"
                                "troco DECIMAL(10,2),"
                                "taxa DECIMAL(10,2),"
                                "valor_final DECIMAL(10,2),"
                                "desconto DECIMAL(10,2),"
                                "esta_pago BOOLEAN DEFAULT true,"
                                "id_cliente INTEGER,"
                                "FOREIGN KEY (id_cliente) REFERENCES clientes (id))")){
                    qDebug() << "Erro ao criar nova tabela vendas";
                }

                query.exec(
                    "ALTER TABLE produtos_vendidos "
                    "DROP CONSTRAINT IF EXISTS produtos_vendidos_id_venda_fkey"
                    );

                query.exec(
                    "ALTER TABLE entradas_vendas "
                    "DROP CONSTRAINT IF EXISTS entradas_vendas_id_venda_fkey"
                    );
            }else{
                query.exec("CREATE TABLE clientes (id INTEGER PRIMARY KEY AUTOINCREMENT, "
                           "nome TEXT NOT NULL,"
                           "email TEXT,"
                           "telefone TEXT,"
                           "endereco TEXT,"
                           "cpf TEXT,"
                           "data_nascimento DATE,"
                           "data_cadastro DATETIME DEFAULT CURRENT_TIMESTAMP,"
                           "eh_pf BOOLEAN )");
                query.exec("INSERT INTO clientes(nome, eh_pf) VALUES ('Consumidor', true)");

                if(!query.exec("CREATE TABLE vendas (  id INTEGER PRIMARY KEY AUTOINCREMENT,"
                                "cliente TEXT, "
                                "data_hora DATETIME DEFAULT CURRENT_TIMESTAMP,"
                                "total DECIMAL(10,2), "
                                "forma_pagamento VARCHAR(20), "
                                "valor_recebido DECIMAL(10,2),"
                                "troco DECIMAL(10,2),"
                                "taxa DECIMAL(10,2),"
                                "valor_final DECIMAL(10,2),"
                                "desconto DECIMAL(10,2),"
                                "esta_pago BOOLEAN DEFAULT 1,"
                                "id_cliente INTEGER,"
                                "FOREIGN KEY (id_cliente) REFERENCES clientes (id)) ")){
                    qDebug() << "Erro ao criar nova tabela vendas";
                }
            }


            if(!query.exec("INSERT INTO vendas (cliente, data_hora, total, forma_pagamento, "
                            "valor_recebido, troco, taxa, valor_final, desconto, esta_pago, id_cliente) "
                            "SELECT cliente, data_hora, total, forma_pagamento, "
                            "valor_recebido, troco, taxa, valor_final, desconto, esta_pago, NULL "
                            "FROM vendas2")){
                qDebug() << "nao copiou dados de vendas2 para vendas";
            }

            if (!query.exec("DROP TABLE vendas2")) {
                qDebug() << "Erro ao dropar tabela:" << query.lastError().text();
            }

            if(!query.exec("ALTER TABLE vendas RENAME TO vendas2")){
                qDebug() << "nao renomeou tabela vendas para vendas2";
            }
            if(DatabaseConnection_service::isPostgres()){
                if(!query.exec("ALTER SEQUENCE vendas_id_seq RENAME TO vendas2_id_seq")){
                    qDebug() << "nao renomeou tabela vendas para vendas2";
                }
            }

            query.exec(
                "ALTER TABLE produtos_vendidos "
                "ADD CONSTRAINT produtos_vendidos_id_venda_fkey "
                "FOREIGN KEY (id_venda) REFERENCES vendas2(id)"
                );


            query.exec(
                "ALTER TABLE entradas_vendas "
                "ADD CONSTRAINT entradas_vendas_id_venda_fkey "
                "FOREIGN KEY (id_venda) REFERENCES vendas2(id)"
                );

            if(!query.exec("INSERT INTO config (key, value) VALUES ('cidade_empresa', '')")){
                qDebug() << "nao inserir config cidade_empresa";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('estado_empresa', '')")){
                qDebug() << "nao inserir config estado_empresa";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('caminho_logo_empresa', '')")){
                qDebug() << "nao inserir config caminho_logo_empresa";
            }


            // mudar a versao para 4
            setSchemaVersion(4);

            // terminar transacao
            if (!db.commit()) {
                qDebug() << "Error: unable to commit transaction";
                db.rollback(); // Desfaz a transação
            }

            dbSchemaVersion = 4;

            break;
        }
        case 4:
        {

            // comecar transacao
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
            }

            QSqlQuery query(db);
            if(!query.exec("INSERT INTO config (key, value) VALUES ('nfant_empresa', '')")){
                qDebug() << "nao inserir config nfant_empresa";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('numero_empresa', '')")){
                qDebug() << "nao inserir config numero_empresa";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('bairro_empresa', '')")){
                qDebug() << "nao inserir config bairro_empresa";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('cep_empresa', '')")){
                qDebug() << "nao inserir config cep_empresa";
            }


            if(!query.exec("INSERT INTO config (key, value) VALUES ('regime_trib', '')")){
                qDebug() << "nao inserir config regime_trib";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('tp_amb', '')")){
                qDebug() << "nao inserir config tp_amb";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('id_csc', '')")){
                qDebug() << "nao inserir config id_csc";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('csc', '')")){
                qDebug() << "nao inserir config csc";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('caminho_schema', '')")){
                qDebug() << "nao inserir config caminho_schema";
            }


            if(!query.exec("INSERT INTO config (key, value) VALUES ('caminho_certac', '')")){
                qDebug() << "nao inserir config caminho_certac";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('caminho_certificado', '')")){
                qDebug() << "nao inserir config caminho_certificado";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('senha_certificado', '')")){
                qDebug() << "nao inserir config senha_certificado";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('cuf', '')")){
                qDebug() << "nao inserir config cuf";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('cmun', '')")){
                qDebug() << "nao inserir config cmun";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('iest', '')")){
                qDebug() << "nao inserir config iest";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('cnpj_rt', '')")){
                qDebug() << "nao inserir config cnpj_rt";
            }

            if(!query.exec("INSERT INTO config (key, value) VALUES ('nome_rt', '')")){
                qDebug() << "nao inserir config nome_rt";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('email_rt', '')")){
                qDebug() << "nao inserir config email_rt";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('fone_rt', '')")){
                qDebug() << "nao inserir config fone_rt";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('id_csrt', '')")){
                qDebug() << "nao inserir config id_cst";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('hash_csrt', '')")){
                qDebug() << "nao inserir config hash_csrt";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('emit_nf', '0')")){
                qDebug() << "nao inserir config emitnf";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('nnf_homolog', '0')")){
                qDebug() << "nao inserir config nnfhomo";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('nnf_prod', '0')")){
                qDebug() << "nao inserir config nnfprod";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('nnf_homolog_nfe', '0')")){
                qDebug() << "nao inserir config nnfprod";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('nnf_prod_nfe', '0')")){
                qDebug() << "nao inserir config nnfprod";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('ncm_padrao', '00000000')")){
                qDebug() << "nao inserir config ncm_prod";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('csosn_padrao', '102')")){
                qDebug() << "nao inserir config csosn_padrao";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('pis_padrao', '49')")){
                qDebug() << "nao inserir config pis_padrao";
            }
            if(!query.exec("INSERT INTO config (key, value) VALUES ('cest_padrao', '')")){
                qDebug() << "nao inserir config cest_padrao";
            }

            if(DatabaseConnection_service::isPostgres()){
                if (!query.exec(
                        "CREATE TABLE IF NOT EXISTS notas_fiscais ("
                        "id SERIAL PRIMARY KEY, "
                        "cstat TEXT, "
                        "nnf INTEGER NOT NULL, "
                        "serie TEXT NOT NULL, "
                        "modelo TEXT NOT NULL DEFAULT '65',"
                        "tp_amb BOOLEAN, "
                        "xml_path TEXT, "
                        "valor_total DECIMAL(10,2), "
                        "atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, "
                        "id_venda INTEGER, "
                        "FOREIGN KEY (id_venda) REFERENCES vendas2(id)"
                        ")"
                        )) {
                    qDebug() << "Erro ao criar tabela notas_fiscais:" << query.lastError().text();
                }
            }else{
                if (!query.exec(
                        "CREATE TABLE IF NOT EXISTS notas_fiscais ("
                        "id INTEGER PRIMARY KEY AUTOINCREMENT, "
                        "cstat TEXT, "
                        "nnf INTEGER NOT NULL, "
                        "serie TEXT NOT NULL, "
                        "modelo TEXT NOT NULL DEFAULT '65',"
                        "tp_amb BOOLEAN, "
                        "xml_path TEXT, "
                        "valor_total DECIMAL(10,2), "
                        "atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        "id_venda INTEGER, "
                        "FOREIGN KEY (id_venda) REFERENCES vendas2(id)"
                        ")"
                        )) {
                    qDebug() << "Erro ao criar tabela notas_fiscais:" << query.lastError().text();
                }
            }


            // Adicionar colunas à tabela produtos
            QStringList alterStatements = {
                "ALTER TABLE produtos ADD COLUMN un_comercial TEXT",
                "ALTER TABLE produtos ADD COLUMN preco_fornecedor DECIMAL(10,2) NULL",
                "ALTER TABLE produtos ADD COLUMN porcent_lucro REAL",
                "ALTER TABLE produtos ADD COLUMN ncm VARCHAR(8) DEFAULT '00000000'",
                "ALTER TABLE produtos ADD COLUMN cest TEXT NULL",
                "ALTER TABLE produtos ADD COLUMN aliquota_imposto REAL NULL",
                "ALTER TABLE produtos ADD COLUMN csosn VARCHAR(5)",
                "ALTER TABLE produtos ADD COLUMN pis VARCHAR(5)",
                "ALTER TABLE produtos ADD COLUMN local TEXT NULL",
                "ALTER TABLE clientes ADD COLUMN numero_end VARCHAR(10)",
                "ALTER TABLE clientes ADD COLUMN bairro TEXT",
                "ALTER TABLE clientes ADD COLUMN xMun TEXT",
                "ALTER TABLE clientes ADD COLUMN cMun TEXT",
                "ALTER TABLE clientes ADD COLUMN uf VARCHAR(3)",
                "ALTER TABLE clientes ADD COLUMN cep TEXT",
                "ALTER TABLE clientes ADD COLUMN indIEDest REAL",
                "ALTER TABLE clientes ADD COLUMN ie TEXT"
            };
            bool hasErrors = false;

            foreach (const QString &sql, alterStatements) {
                if (!query.exec(sql)) {
                    qDebug() << "Erro ao executar:" << sql << ":" << query.lastError().text();
                    hasErrors = true;
                }
            }

            // Só atualiza as colunas se todas foram criadas com sucesso

            if (!hasErrors) {

                query.prepare("UPDATE produtos SET porcent_lucro = :porcent");
                query.bindValue(":porcent", configDTO.porcentLucroFinanceiro);
                if (!query.exec()) {
                    qDebug() << "Erro ao atualizar porcent_lucro:" << query.lastError().text();
                    hasErrors = true;
                }

                if (!query.exec("UPDATE produtos SET un_comercial = 'UN'")) {
                    qDebug() << "Erro ao atualizar un_comercial:" << query.lastError().text();
                    hasErrors = true;
                }
                if (!query.exec("UPDATE produtos SET csosn = '102'")) {
                    qDebug() << "Erro ao atualizar csosn:" << query.lastError().text();
                    hasErrors = true;
                }
                if (!query.exec("UPDATE produtos SET pis = '49'")) {
                    qDebug() << "Erro ao atualizar pis:" << query.lastError().text();
                    hasErrors = true;
                }
            }

            // Atualizar versão do schema se tudo correu bem
            if (!hasErrors) {
                if (!setSchemaVersion(5)) {
                    qDebug() << "Erro ao atualizar user_version:" << query.lastError().text();
                    hasErrors = true;
                }
            }

            // Finalizar transação
            if (!hasErrors) {
                if (!db.commit()) {
                    qDebug() << "Error: unable to commit transaction";
                    db.rollback();
                } else {
                    dbSchemaVersion = 5;
                }
            } else {
                db.rollback();
                qDebug() << "Transação revertida devido a erros";
            }

            dbSchemaVersion = 5;

            break;
        }
        case 5:
        {
            // comecar transacao
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
            }

            QSqlQuery query(db);
            QStringList alterStatements;
            if(DatabaseConnection_service::isPostgres()){
                // Adicionar colunas à tabela produtos
                 alterStatements = {
                    "ALTER TABLE notas_fiscais ADD COLUMN cnpjemit TEXT",
                    "ALTER TABLE notas_fiscais ADD COLUMN chnfe TEXT",
                    "ALTER TABLE notas_fiscais ADD COLUMN nprot TEXT",
                    "ALTER TABLE notas_fiscais ADD COLUMN cuf TEXT",
                    "CREATE TABLE eventos_fiscais(id SERIAL NOT NULL PRIMARY KEY, tipo_evento TEXT,"
                    "id_lote INTEGER, cstat TEXT, justificativa TEXT, codigo TEXT, xml_path TEXT,"
                    "nprot TEXT, id_nf INTEGER, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY "
                    "(id_nf) REFERENCES notas_fiscais(id))",
                    "INSERT INTO config (key, value) VALUES ('usar_ibs', '0')",
                    "ALTER TABLE notas_fiscais ADD COLUMN finalidade TEXT",
                    "ALTER TABLE notas_fiscais ADD COLUMN saida BOOL",
                    "ALTER TABLE notas_fiscais ADD COLUMN id_nf_ref INTEGER",
                    "UPDATE notas_fiscais SET saida = true",
                    "UPDATE notas_fiscais SET finalidade = 'NORMAL'"
                };

            }else{
                // Adicionar colunas à tabela produtos
                 alterStatements = {
                    "ALTER TABLE notas_fiscais ADD COLUMN cnpjemit TEXT",
                    "ALTER TABLE notas_fiscais ADD COLUMN chnfe TEXT",
                    "ALTER TABLE notas_fiscais ADD COLUMN nprot TEXT",
                    "ALTER TABLE notas_fiscais ADD COLUMN cuf TEXT",
                    "CREATE TABLE eventos_fiscais(id INTEGER NOT NULL UNIQUE PRIMARY KEY AUTOINCREMENT, tipo_evento TEXT,"
                    "id_lote INTEGER, cstat TEXT, justificativa TEXT, codigo TEXT, xml_path TEXT,"
                    "nprot TEXT, id_nf INTEGER, atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY "
                    "(id_nf) REFERENCES notas_fiscais(id))",
                    "INSERT INTO config (key, value) VALUES ('usar_ibs', '0')",
                    "ALTER TABLE notas_fiscais ADD COLUMN finalidade TEXT",
                    "ALTER TABLE notas_fiscais ADD COLUMN saida BOOL",
                    "ALTER TABLE notas_fiscais ADD COLUMN id_nf_ref INTEGER",
                    "UPDATE notas_fiscais SET saida = 1",
                    "UPDATE notas_fiscais SET finalidade = 'NORMAL'"
                };
            }

            foreach (const QString &sql, alterStatements) {
                if (!query.exec(sql)) {
                    qDebug() << "Erro ao executar:" << sql << ":" << query.lastError().text();
                }
            }

            // Atualizar versão do schema se tudo correu bem
            if (!setSchemaVersion(6)) {
                qDebug() << "Erro ao atualizar user_version:" << query.lastError().text();
            }

            // Finalizar transação
            if (!db.commit()) {
                qDebug() << "Error: unable to commit transaction";
                db.rollback();
            } else {
                dbSchemaVersion = 6;
                emit dbVersao6();

            }

            break;
        }
        case 6:
        {
            // comecar transacao
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
            }
            qDebug() << "atualizou para versao 7";

            QStringList dataLocations = QStandardPaths::standardLocations(QStandardPaths::AppDataLocation);
            bool found = false;
            QString caminhoPastaSchemas;

            for (const QString &basePath : dataLocations) {
                QString candidate = basePath + "/recursos/NFeSchemas";
                qDebug() << "Verificando:" << candidate;

                QDir dir(candidate);
                if (dir.exists()) {
                    caminhoPastaSchemas = candidate;
                    found = true;
                    break;
                }
            }



            QDateTime dataIngles = QDateTime::currentDateTime();
            QString dataFormatada = dataIngles.toString("yyyy-MM-dd HH:mm:ss");
            QSqlQuery query(db);

            QStringList alterStatements;
            if(DatabaseConnection_service::isPostgres()){
                alterStatements = {
                    "ALTER TABLE notas_fiscais ADD COLUMN dhemi TEXT",
                    "ALTER TABLE notas_fiscais ADD COLUMN id_emissorcliente INTEGER",
                    "UPDATE notas_fiscais SET dhemi = atualizado_em::TEXT",
                    "CREATE TABLE IF NOT EXISTS dfe_info(id SERIAL PRIMARY KEY "
                    ", ult_nsu TEXT, data_modificado TEXT, identificacao TEXT) ",
                    "INSERT INTO dfe_info (ult_nsu, data_modificado, identificacao) VALUES "
                    "('0', '2025-12-01 00:01:00', 'consulta_xml')",
                    "INSERT INTO dfe_info (ult_nsu, data_modificado, identificacao) VALUES "
                    "('0', '2025-12-01 00:00:00', 'consulta_resumo')",
                    "CREATE TABLE produtos_nota (id	SERIAL PRIMARY KEY, quantidade REAL, "
                    "descricao	TEXT, preco	NUMERIC, codigo_barras	TEXT, un_comercial	TEXT, "
                    "ncm	TEXT, csosn	INTEGER, pis	INTEGER, cfop TEXT, "
                    "aliquota_imposto REAL, nitem INTEGER, id_nf INTEGER, status TEXT, "
                    "cst_icms TEXT, tem_st BOOLEAN, id_nfDevol INTEGER, adicionado BOOLEAN"
                    ")",
                    "INSERT INTO config (key, value) VALUES ('email_cliente', '')",
                    "INSERT INTO config (key, value) VALUES ('email_nome', '')",
                    "INSERT INTO config (key, value) VALUES ('email_smtp', '')",
                    "INSERT INTO config (key, value) VALUES ('email_conta', '')",
                    "INSERT INTO config (key, value) VALUES ('email_usuario', '')",
                    "INSERT INTO config (key, value) VALUES ('email_senha', '')",
                    "INSERT INTO config (key, value) VALUES ('email_porta', '')",
                    "INSERT INTO config (key, value) VALUES ('email_ssl', '0')",
                    "INSERT INTO config (key, value) VALUES ('email_tls', '0')",
                    "INSERT INTO config (key, value) VALUES ('contador_nome', '')",
                    "INSERT INTO config (key, value) VALUES ('contador_email', '')",

                };
            }else{
                alterStatements = {
                    "ALTER TABLE notas_fiscais ADD COLUMN dhemi TEXT",
                    "ALTER TABLE notas_fiscais ADD COLUMN id_emissorcliente INTEGER",
                    "UPDATE notas_fiscais SET dhemi = atualizado_em",
                    "CREATE TABLE IF NOT EXISTS dfe_info(id INTEGER NOT NULL UNIQUE PRIMARY KEY "
                    "AUTOINCREMENT, ult_nsu TEXT, data_modificado TEXT, identificacao TEXT) ",
                    "INSERT INTO dfe_info (ult_nsu, data_modificado, identificacao) VALUES "
                    "(0, '2025-12-01 00:01:00', 'consulta_xml')",
                    "INSERT INTO dfe_info (ult_nsu, data_modificado, identificacao) VALUES "
                    "(0, '2025-12-01 00:00:00', 'consulta_resumo')",
                    "CREATE TABLE produtos_nota (id	INTEGER NOT NULL UNIQUE, quantidade	REAL, "
                    "descricao	TEXT, preco	NUMERIC, codigo_barras	TEXT, un_comercial	TEXT, "
                    "ncm	TEXT, csosn	INTEGER, pis	INTEGER, cfop TEXT, "
                    "aliquota_imposto REAL, nitem INTEGER, id_nf INTEGER, status TEXT, "
                    "cst_icms TEXT, tem_st BOOLEAN, id_nfDevol INTEGER, adicionado BOOLEAN, "
                    "PRIMARY KEY(id AUTOINCREMENT))",
                    "INSERT INTO config (key, value) VALUES ('email_cliente', '')",
                    "INSERT INTO config (key, value) VALUES ('email_nome', '')",
                    "INSERT INTO config (key, value) VALUES ('email_smtp', '')",
                    "INSERT INTO config (key, value) VALUES ('email_conta', '')",
                    "INSERT INTO config (key, value) VALUES ('email_usuario', '')",
                    "INSERT INTO config (key, value) VALUES ('email_senha', '')",
                    "INSERT INTO config (key, value) VALUES ('email_porta', '')",
                    "INSERT INTO config (key, value) VALUES ('email_ssl', '0')",
                    "INSERT INTO config (key, value) VALUES ('email_tls', '0')",
                    "INSERT INTO config (key, value) VALUES ('contador_nome', '')",
                    "INSERT INTO config (key, value) VALUES ('contador_email', '')",

                };
            }

            foreach (const QString &sql, alterStatements) {
                if (!query.exec(sql)) {
                    qDebug() << "Erro ao executar:" << sql << ":" << query.lastError().text();
                }
            }

            //atualizar o caminho da pasta schema correto para cada OS
            query.prepare("UPDATE config SET value = :schemapath WHERE key = 'caminho_schema'");
            query.bindValue(":schemapath", caminhoPastaSchemas);
            if(!query.exec()){
                qDebug() << "query update config pasta schemas nao rodou";
            }

            // Atualizar versão do schema se tudo correu bem
            if (!setSchemaVersion(7)) {
                qDebug() << "Erro ao atualizar user_version:" << query.lastError().text();
            }

            // Finalizar transação
            if (!db.commit()) {
                qDebug() << "Error: unable to commit transaction";
                db.rollback();
            } else {
                dbSchemaVersion = 7;
                emit dbVersao7();
            }

            break;

        }
        case 7:
        {
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                break;
            }

            qDebug() << "Atualizando para versao 8";

            QSqlQuery query(db);

            auto execQuery = [&](const QString &sql) -> bool {
                if (!query.exec(sql)) {
                    qDebug() << "ERRO SQL:" << sql;
                    qDebug() << "Detalhes:" << query.lastError().text();
                    return false;
                }
                return true;
            };

            bool ok = true;

            if(DatabaseConnection_service::isPostgres()){
                // clientes
                ok &= execQuery("ALTER TABLE clientes ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE clientes ADD COLUMN atualizado_em TIMESTAMP");
                ok &= execQuery("UPDATE clientes SET adicionado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP");

                // entradas_vendas
                ok &= execQuery("ALTER TABLE entradas_vendas ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE entradas_vendas ADD COLUMN atualizado_em TIMESTAMP");
                ok &= execQuery("UPDATE entradas_vendas SET adicionado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP");

                // eventos_fiscais
                ok &= execQuery("ALTER TABLE eventos_fiscais ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("UPDATE eventos_fiscais SET adicionado_em = atualizado_em");

                // notas_fiscais
                ok &= execQuery("ALTER TABLE notas_fiscais ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("UPDATE notas_fiscais SET adicionado_em = atualizado_em");

                // produtos
                ok &= execQuery("ALTER TABLE produtos ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE produtos ADD COLUMN atualizado_em TIMESTAMP");
                ok &= execQuery("UPDATE produtos SET adicionado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP");

                // produtos_nota
                ok &= execQuery("ALTER TABLE produtos_nota ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE produtos_nota ADD COLUMN atualizado_em TIMESTAMP");
                ok &= execQuery("UPDATE produtos_nota SET adicionado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP");

                // produtos_vendidos
                ok &= execQuery("ALTER TABLE produtos_vendidos ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE produtos_vendidos ADD COLUMN atualizado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE produtos_vendidos ADD COLUMN emitido_nf INTEGER DEFAULT 0");
                ok &= execQuery("UPDATE produtos_vendidos SET adicionado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP");

                // vendas2
                ok &= execQuery("ALTER TABLE vendas2 ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE vendas2 ADD COLUMN atualizado_em TIMESTAMP");
                ok &= execQuery("UPDATE vendas2 SET adicionado_em = data_hora, atualizado_em = data_hora");
            }else{
                // clientes
                ok &= execQuery("ALTER TABLE clientes ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE clientes ADD COLUMN atualizado_em TIMESTAMP");
                ok &= execQuery("UPDATE clientes SET adicionado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP");

                // entradas_vendas
                ok &= execQuery("ALTER TABLE entradas_vendas ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE entradas_vendas ADD COLUMN atualizado_em TIMESTAMP");
                ok &= execQuery("UPDATE entradas_vendas SET adicionado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP");

                // eventos_fiscais
                ok &= execQuery("ALTER TABLE eventos_fiscais ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("UPDATE eventos_fiscais SET adicionado_em = atualizado_em");

                // notas_fiscais
                ok &= execQuery("ALTER TABLE notas_fiscais ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("UPDATE notas_fiscais SET adicionado_em = atualizado_em");

                // produtos
                ok &= execQuery("ALTER TABLE produtos ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE produtos ADD COLUMN atualizado_em TIMESTAMP");
                ok &= execQuery("UPDATE produtos SET adicionado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP");

                // produtos_nota
                ok &= execQuery("ALTER TABLE produtos_nota ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE produtos_nota ADD COLUMN atualizado_em TIMESTAMP");
                ok &= execQuery("UPDATE produtos_nota SET adicionado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP");

                // produtos_vendidos
                ok &= execQuery("ALTER TABLE produtos_vendidos ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE produtos_vendidos ADD COLUMN atualizado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE produtos_vendidos ADD COLUMN emitido_nf INTEGER DEFAULT 0");
                ok &= execQuery("UPDATE produtos_vendidos SET adicionado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP");

                // vendas2
                ok &= execQuery("ALTER TABLE vendas2 ADD COLUMN adicionado_em TIMESTAMP");
                ok &= execQuery("ALTER TABLE vendas2 ADD COLUMN atualizado_em TIMESTAMP");
                ok &= execQuery("UPDATE vendas2 SET adicionado_em = data_hora, atualizado_em = data_hora");
            }


            if (ok) {
                ok &= setSchemaVersion(8);
            }

            if (!ok) {
                qDebug() << "Erro durante migracao. Fazendo rollback.";
                db.rollback();
            } else if (!db.commit()) {
                qDebug() << "Erro ao dar commit:" << db.lastError().text();
                db.rollback();
            } else {
                dbSchemaVersion = 8;
                qDebug() << "Migracao para versao 8 concluida com sucesso.";
            }

            break;
        }
        case 8:
        {
            // schema versao 8 atualizar para a versao 9
            // Migrar configurações da tabela config do banco de dados para o arquivo .ini

            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                break;
            }

            qDebug() << "Atualizando para versao 9: migrando config para .ini";

            // Mapeamento de chave DB -> grupo/chave INI
            QMap<QString, QString> keyToIni = {
                // empresa
                {"nome_empresa",        "empresa/nome_empresa"},
                {"nfant_empresa",       "empresa/nfant_empresa"},
                {"endereco_empresa",    "empresa/endereco_empresa"},
                {"numero_empresa",      "empresa/numero_empresa"},
                {"bairro_empresa",      "empresa/bairro_empresa"},
                {"cep_empresa",         "empresa/cep_empresa"},
                {"cidade_empresa",      "empresa/cidade_empresa"},
                {"estado_empresa",      "empresa/estado_empresa"},
                {"email_empresa",       "empresa/email_empresa"},
                {"telefone_empresa",    "empresa/telefone_empresa"},
                {"cnpj_empresa",        "empresa/cnpj_empresa"},
                {"caminho_logo_empresa","empresa/caminho_logo_empresa"},
                // fiscal
                {"regime_trib",         "fiscal/regime_trib"},
                {"tp_amb",              "fiscal/tp_amb"},
                {"id_csc",              "fiscal/id_csc"},
                {"csc",                 "fiscal/csc"},
                {"caminho_schema",      "fiscal/caminho_schema"},
                {"caminho_certac",      "fiscal/caminho_certac"},
                {"caminho_certificado", "fiscal/caminho_certificado"},
                {"senha_certificado",   "fiscal/senha_certificado"},
                {"cuf",                 "fiscal/cuf"},
                {"cmun",                "fiscal/cmun"},
                {"iest",                "fiscal/iest"},
                {"cnpj_rt",             "fiscal/cnpj_rt"},
                {"nome_rt",             "fiscal/nome_rt"},
                {"email_rt",            "fiscal/email_rt"},
                {"fone_rt",             "fiscal/fone_rt"},
                {"id_csrt",             "fiscal/id_csrt"},
                {"hash_csrt",           "fiscal/hash_csrt"},
                {"emit_nf",             "fiscal/emit_nf"},
                {"usar_ibs",            "fiscal/usar_ibs"},
                {"nnf_homolog",         "fiscal/nnf_homolog"},
                {"nnf_prod",            "fiscal/nnf_prod"},
                {"nnf_homolog_nfe",     "fiscal/nnf_homolog_nfe"},
                {"nnf_prod_nfe",        "fiscal/nnf_prod_nfe"},
                // produto
                {"ncm_padrao",          "produto/ncm_padrao"},
                {"csosn_padrao",        "produto/csosn_padrao"},
                {"pis_padrao",          "produto/pis_padrao"},
                {"cest_padrao",         "produto/cest_padrao"},
                // financeiro
                {"porcent_lucro",       "financeiro/porcent_lucro"},
                {"taxa_debito",         "financeiro/taxa_debito"},
                {"taxa_credito",        "financeiro/taxa_credito"},
                // email
                {"email_nome",          "email/email_nome"},
                {"email_smtp",          "email/email_smtp"},
                {"email_conta",         "email/email_conta"},
                {"email_usuario",       "email/email_usuario"},
                {"email_senha",         "email/email_senha"},
                {"email_porta",         "email/email_porta"},
                {"email_ssl",           "email/email_ssl"},
                {"email_tls",           "email/email_tls"},
                // contador
                {"contador_nome",       "contador/contador_nome"},
                {"contador_email",      "contador/contador_email"},
            };

            QSqlQuery query(db);
            bool ok = true;

            if (!query.exec("SELECT key, value FROM config")) {
                qDebug() << "Erro ao ler tabela config:" << query.lastError().text();
                db.rollback();
                break;
            }

            QSettings s(AppPath_service::configPath(), QSettings::IniFormat);

            while (query.next()) {
                QString key   = query.value(0).toString();
                QString value = query.value(1).toString();

                if (keyToIni.contains(key)) {
                    s.setValue(keyToIni.value(key), value);
                } else {
                    qDebug() << "Chave config nao mapeada para .ini:" << key;
                }
            }

            s.sync();
            if (s.status() != QSettings::NoError) {
                qDebug() << "Erro ao gravar .ini durante migracao para versao 9";
                ok = false;
            }

            query.finish();

            if (ok && !query.exec("DROP TABLE config")) {
                qDebug() << "Erro ao dropar tabela config:" << query.lastError().text();
                ok = false;
            }

            if (ok && !setSchemaVersion(9)) {
                qDebug() << "Erro ao atualizar user_version para 9:" << query.lastError().text();
                ok = false;
            }

            if (!ok) {
                db.rollback();
                qDebug() << "Migracao para versao 9 revertida devido a erros.";
            } else if (!db.commit()) {
                qDebug() << "Erro ao dar commit na migracao 9:" << db.lastError().text();
                db.rollback();
            } else {
                dbSchemaVersion = 9;
                qDebug() << "Migracao para versao 9 concluida: config migrada para .ini.";
                emit dbVersao9();
            }

            break;
        }
        case 9:
        {
            // schema versao 8 atualizar para a versao 9
            // Migrar configurações da tabela config do banco de dados para o arquivo .ini

            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                break;
            }
            qDebug() << "Atualizando para versao 10: migrando appdata config para .config";
            // Caminho antigo (exemplo manual)

            QString oldDirPath = AppPath_service::appDataPath();

            QString newDirPath = AppPath_service::generalConfigPath();

            QDir oldDir(oldDirPath);
            if (!oldDir.exists()) {
                qDebug() << "Pasta antiga não existe.";
                db.rollback();
                break;
            }

            QStringList filters;
            filters << "*.ini";

            QFileInfoList files = oldDir.entryInfoList(filters, QDir::Files);

            for (const QFileInfo &fileInfo : files) {
                QString oldFilePath = fileInfo.absoluteFilePath();

                QString fileName = fileInfo.fileName();

                if (fileName.compare("acbr_config.ini", Qt::CaseInsensitive) == 0) {
                    fileName = "acbrnfe_config.ini"; // (corrigi o typo "congfig")
                }

                QString newFilePath = newDirPath + "/" + fileName;

                if (QFile::exists(newFilePath)) {
                    qDebug() << "Arquivo já existe, ignorando:" << fileName;
                    continue;
                }

                if (QFile::copy(oldFilePath, newFilePath)) {
                    qDebug() << "Copiado:" << fileName;
                    QFile::remove(oldFilePath);
                } else {
                    qDebug() << "Erro ao copiar:" << fileName;
                }
            }
            QSqlQuery query(db);
            if (!setSchemaVersion(10)) {
                qDebug() << "Erro ao atualizar user_version para 10:" << query.lastError().text();
                db.rollback();
                break;
            }
            if (!db.commit()) {
                qDebug() << "Erro ao dar commit!";
            }


            dbSchemaVersion = 10;
            qDebug() << "Migracao para versao 9 concluida: config migrada para .ini.";
            emit dbVersao10();
        }
        case 10:
        {
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                break;
            }
            qDebug() << "Atualizando para versao 11: criando tabela rascunho_venda e removendo configs antigas";

            // Remover .ini da pasta antiga (appdata) — ja foram copiados para .config na versao 10
            QString oldDirPath = AppPath_service::appDataPath();
            QDir oldDir(oldDirPath);

            if (oldDir.exists()) {
                QFileInfoList files = oldDir.entryInfoList(QStringList() << "*.ini", QDir::Files);
                for (const QFileInfo &fileInfo : files) {
                    if (!QFile::remove(fileInfo.absoluteFilePath())) {
                        qDebug() << "Erro ao remover arquivo antigo:" << fileInfo.fileName();
                    } else {
                        qDebug() << "Removido da pasta antiga:" << fileInfo.fileName();
                    }
                }
            } else {
                qDebug() << "Pasta antiga nao existe, nada a remover.";
            }

            QSqlQuery query(db);

            bool ok;
            if(DatabaseConnection_service::isPostgres()){
                ok = query.exec(
                    "CREATE TABLE IF NOT EXISTS rascunho_venda ("
                    "  id                   SERIAL PRIMARY KEY,"
                    "  id_cliente           INTEGER DEFAULT -1,"
                    "  cpf_manual           TEXT    DEFAULT '',"
                    "  data_hora            TEXT    DEFAULT '',"
                    "  produtos_json        TEXT    DEFAULT '[]',"
                    "  forma_pagamento      TEXT    DEFAULT '',"
                    "  desconto             TEXT    DEFAULT '0',"
                    "  taxa                 TEXT    DEFAULT '0',"
                    "  recebido             TEXT    DEFAULT '0',"
                    "  desconto_porcentagem INTEGER DEFAULT 0,"
                    "  modelo_nf            INTEGER DEFAULT 0,"
                    "  emitir_todos         INTEGER DEFAULT 0,"
                    "  atualizado_em        TEXT    DEFAULT ''"
                    ")"
                    );
            }else{
                ok = query.exec(
                    "CREATE TABLE IF NOT EXISTS rascunho_venda ("
                    "  id                   INTEGER PRIMARY KEY,"
                    "  id_cliente           INTEGER DEFAULT -1,"
                    "  cpf_manual           TEXT    DEFAULT '',"
                    "  data_hora            TEXT    DEFAULT '',"
                    "  produtos_json        TEXT    DEFAULT '[]',"
                    "  forma_pagamento      TEXT    DEFAULT '',"
                    "  desconto             TEXT    DEFAULT '0',"
                    "  taxa                 TEXT    DEFAULT '0',"
                    "  recebido             TEXT    DEFAULT '0',"
                    "  desconto_porcentagem INTEGER DEFAULT 0,"
                    "  modelo_nf            INTEGER DEFAULT 0,"
                    "  emitir_todos         INTEGER DEFAULT 0,"
                    "  atualizado_em        TEXT    DEFAULT ''"
                    ")"
                    );
            }

            if (!ok) {
                qDebug() << "Erro ao criar rascunho_venda:" << query.lastError().text();
                db.rollback();
                break;
            }
            if (!setSchemaVersion(11)) {
                qDebug() << "Erro ao atualizar user_version para 11:" << query.lastError().text();
                db.rollback();
                break;
            }
            if (!db.commit()) {
                qDebug() << "Erro ao dar commit:" << db.lastError().text();
                db.rollback();
                break;
            }
            dbSchemaVersion = 11;
            qDebug() << "Migracao para versao 11 concluida.";
            emit dbVersao11();
            break;
        }
        case 11:
        {
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                break;
            }
            qDebug() << "Atualizando para versao 12: fazendo a correção e limpeza do banco de dados.";


            if(DatabaseConnection_service::isPostgres()){
                if(!executarArquivoSql(":/sql-queries/migration12-postgre.sql")){
                    qDebug() << "Não executou migração 12 por arquivo .sql";
                }else{
                    qDebug() << "executou arquivo .sql migração 12";
                }
            }else{
                if(!executarArquivoSql(":/sql-queries/migration12.sql")){
                    qDebug() << "Não executou migração 12 por arquivo .sql";
                }else{
                    qDebug() << "executou arquivo .sql migração 12";
                }
            }


            if (!setSchemaVersion(12)) {
                qDebug() << "Erro ao atualizar user_version para 12:" << query.lastError().text();
                db.rollback();
                break;
            }
            if (!db.commit()) {
                qDebug() << "Erro ao dar commit:" << db.lastError().text();
                db.rollback();
                break;
            }
            dbSchemaVersion = 12;
            qDebug() << "Migracao para versao 12 concluida.";
            // emit dbVersao11();
            break;
        }
        case 12:
        {
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                break;
            }
            qDebug() << "Atualizando para versao 13: corrigindo caminhos relativos de xmlpath.";
            QSqlQuery query(db);
            qDebug() << "É Postgre?: " << DatabaseConnection_service::isPostgres();

            if(DatabaseConnection_service::isPostgres()){

                if(!query.exec("UPDATE notas_fiscais SET xml_path = substring(xml_path FROM 'xmlNf/.*') "
                                "WHERE xml_path LIKE '%xmlNf/%'")){
                    qDebug() << "Não executou query postgre migração 13";
                }else{
                    qDebug() << "executou query notas_fiscais migração 13";
                }
                if(!query.exec("UPDATE eventos_fiscais SET xml_path = substring(xml_path FROM 'xmlNf/.*') "
                                "WHERE xml_path LIKE '%xmlNf/%'")){
                    qDebug() << "Não executou query postgre migração 13";
                }else{
                    qDebug() << "executou query eventos_fiscais migração 13";
                }

            }else{
                if(DatabaseConnection_service::open())
                if(!query.exec("UPDATE notas_fiscais SET xml_path = substr(xml_path, instr(xml_path, "
                                "'xmlNf/')) "
                                "WHERE xml_path LIKE '%xmlNf/%'")){
                    qDebug() << "Não executou query sqlite migração 13: " <<  query.lastError().text();
                }else{
                    qDebug() << "executou query notas_fiscais migração 13";
                }
                if(!query.exec("UPDATE eventos_fiscais SET xml_path = substr(xml_path, instr(xml_path, "
                                "'xmlNf/')) "
                                "WHERE xml_path LIKE '%xmlNf/%'")){
                    qDebug() << "Não executou query postgre migração 13" <<  query.lastError().text();
                }else{
                    qDebug() << "executou query eventos_fiscais migração 13";
                }
            }


            if (!setSchemaVersion(13)) {
                qDebug() << "Erro ao atualizar user_version para 13:" << query.lastError().text();
                db.rollback();
                break;
            }
            if (!db.commit()) {
                qDebug() << "Erro ao dar commit:" << db.lastError().text();
                db.rollback();
                break;
            }
            dbSchemaVersion = 13;
            qDebug() << "Migracao para versao 13 concluida.";
            emit dbVersao13();
            break;
        }
        case 13:
        {
            // versao 14: fechamento de caixa por operador
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                break;
            }
            qDebug() << "Atualizando para versao 14: operadores, caixas, movimentacoes e fechamentos.";
            QSqlQuery query(db);
            const bool pg = DatabaseConnection_service::isPostgres();
            const QString pk = pg ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QString ts = pg ? "TIMESTAMP" : "DATETIME";
            const QString addCol = pg ? "ADD COLUMN IF NOT EXISTS" : "ADD COLUMN";

            const QStringList comandos = {
                "CREATE TABLE IF NOT EXISTS operadores ("
                "  id " + pk + ","
                "  nome TEXT NOT NULL,"
                "  pin_hash TEXT NOT NULL,"
                "  pin_salt TEXT NOT NULL,"
                "  ativo BOOLEAN NOT NULL DEFAULT TRUE,"
                "  tentativas_falhas INTEGER NOT NULL DEFAULT 0,"
                "  bloqueado BOOLEAN NOT NULL DEFAULT FALSE,"
                "  adicionado_em " + ts + ","
                "  atualizado_em " + ts + ")",

                "CREATE TABLE IF NOT EXISTS caixas ("
                "  id " + pk + ","
                "  id_operador INTEGER NOT NULL REFERENCES operadores(id),"
                "  terminal TEXT NOT NULL,"
                "  status TEXT NOT NULL DEFAULT 'ABERTO',"
                "  aberto_em " + ts + " NOT NULL,"
                "  fechado_em " + ts + ","
                "  troco_inicial DECIMAL(10,2) NOT NULL DEFAULT 0,"
                "  troco_sugerido DECIMAL(10,2) NOT NULL DEFAULT 0,"
                "  observacao_fechamento TEXT,"
                "  reaberto_por INTEGER,"
                "  motivo_reabertura TEXT,"
                "  reaberto_em " + ts + ")",

                "CREATE TABLE IF NOT EXISTS movimentacoes_caixa ("
                "  id " + pk + ","
                "  id_caixa INTEGER NOT NULL REFERENCES caixas(id),"
                "  tipo TEXT NOT NULL,"
                "  valor DECIMAL(10,2) NOT NULL,"
                "  forma_pagamento TEXT,"
                "  motivo TEXT,"
                "  id_venda INTEGER,"
                "  id_entrada_venda INTEGER,"
                "  id_operador INTEGER,"
                "  estornado BOOLEAN NOT NULL DEFAULT FALSE,"
                "  data_hora " + ts + " NOT NULL)",

                "CREATE TABLE IF NOT EXISTS fechamentos_caixa ("
                "  id " + pk + ","
                "  id_caixa INTEGER NOT NULL REFERENCES caixas(id),"
                "  forma_pagamento TEXT NOT NULL,"
                "  valor_esperado DECIMAL(10,2) NOT NULL DEFAULT 0,"
                "  valor_informado DECIMAL(10,2) NOT NULL DEFAULT 0,"
                "  diferenca DECIMAL(10,2) NOT NULL DEFAULT 0,"
                "  ocorrencia_tecnica BOOLEAN NOT NULL DEFAULT FALSE)",

                "CREATE INDEX IF NOT EXISTS idx_caixas_status_terminal ON caixas(status, terminal)",
                "CREATE INDEX IF NOT EXISTS idx_mov_caixa ON movimentacoes_caixa(id_caixa, tipo)",

                // vendas antigas ficam com id_caixa NULL; o servico exige caixa aberto para novas vendas
                "ALTER TABLE vendas2 " + addCol + " id_caixa INTEGER",
                "ALTER TABLE entradas_vendas " + addCol + " id_caixa INTEGER",
                "CREATE INDEX IF NOT EXISTS idx_vendas2_caixa ON vendas2(id_caixa)"
            };

            bool ok = true;
            for (const QString &sql : comandos) {
                if (query.exec(sql))
                    continue;
                // SQLite nao tem ADD COLUMN IF NOT EXISTS: coluna ja existente nao e erro
                if (!pg && sql.startsWith("ALTER TABLE") &&
                    query.lastError().text().contains("duplicate column", Qt::CaseInsensitive))
                    continue;
                qDebug() << "Erro migracao 14:" << sql << query.lastError().text();
                ok = false;
                break;
            }
            if (!ok) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro na migracao 14 (caixa)", dbSchemaVersion};
            }
            if (!setSchemaVersion(14)) {
                qDebug() << "Erro ao atualizar user_version para 14:" << query.lastError().text();
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 14", dbSchemaVersion};
            }
            if (!db.commit()) {
                qDebug() << "Erro ao dar commit:" << db.lastError().text();
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 14", dbSchemaVersion};
            }
            dbSchemaVersion = 14;
            qDebug() << "Migracao para versao 14 concluida.";
            break;
        }
        case 14:
        {
            // versao 15: PIN do gerente (configuracao compartilhada entre os terminais)
            // e travas no banco: nao pode haver dois caixas abertos no mesmo terminal nem do mesmo operador
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                break;
            }
            qDebug() << "Atualizando para versao 15: config_caixa e indices unicos de caixa aberto.";
            QSqlQuery query(db);
            if (!query.exec("CREATE TABLE IF NOT EXISTS config_caixa (chave TEXT PRIMARY KEY, valor TEXT)")) {
                qDebug() << "Erro migracao 15:" << query.lastError().text();
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro na migracao 15 (caixa)", dbSchemaVersion};
            }
            if (!setSchemaVersion(15)) {
                qDebug() << "Erro ao atualizar user_version para 15:" << query.lastError().text();
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 15", dbSchemaVersion};
            }
            if (!db.commit()) {
                qDebug() << "Erro ao dar commit:" << db.lastError().text();
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 15", dbSchemaVersion};
            }
            dbSchemaVersion = 15;

            // fora da transacao: se ja existir duplicidade (dados antigos) o indice nao e criado,
            // o que nao impede o sistema de abrir; o servico continua conferindo a regra
            const QStringList indices = {
                "CREATE UNIQUE INDEX IF NOT EXISTS ux_caixas_aberto_terminal ON caixas(terminal) WHERE status = 'ABERTO'",
                "CREATE UNIQUE INDEX IF NOT EXISTS ux_caixas_aberto_operador ON caixas(id_operador) WHERE status = 'ABERTO'"
            };
            for (const QString &sql : indices) {
                QSqlQuery idx(db);
                if (!idx.exec(sql))
                    qDebug() << "Indice de caixa aberto nao criado:" << idx.lastError().text();
            }
            qDebug() << "Migracao para versao 15 concluida.";
            break;
        }
        case 15:
        {
            // versao 16: sessao de operador do sistema inteiro.
            //
            // Antes da 16 existia um unico conceito de "operador": o dono do caixa (caixas.id_operador),
            // replicado em movimentacoes_caixa.id_operador. Com a sessao ativa, quem executa a acao pode
            // ser outro (ex.: gerente logado vendendo no caixa aberto pelo operador A), entao o dono do
            // caixa e o operador da sessao passam a ser gravados separadamente:
            //   - id_operador        -> mantem o significado atual (dono do caixa / quem abriu)
            //   - id_operador_sessao -> quem estava logado quando a acao aconteceu
            // O backfill abaixo reproduz o historico com essa unica identidade que existia ate aqui.
            //
            // Alem disso entra o log de sessoes (auditoria de entrada/saida) e a marcacao de gerente em
            // operadores, que antes vivia apenas como PIN solto em config_caixa, sem identidade.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                // nao pode seguir: sem transacao o DDL pode ficar pela metade e o
                // programa continuaria usando colunas que nunca chegaram a existir
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 16 (sessao)", dbSchemaVersion};
            }
            qDebug() << "Atualizando para versao 16: sessao de operador, log de sessoes e gerente.";

            const bool pg = DatabaseConnection_service::isPostgres();
            const QString pk = pg ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QString ts = pg ? "TIMESTAMP" : "DATETIME";
            const QString addCol = pg ? "ADD COLUMN IF NOT EXISTS" : "ADD COLUMN";

            const QStringList comandos = {
                // ids de operador comecam em 1 por SERIAL/AUTOINCREMENT: o id 0 fica reservado
                // para a linha ficticia "Entrar como gerente" do login (kOperadorGerenteId).
                "ALTER TABLE operadores " + addCol + " gerente BOOLEAN NOT NULL DEFAULT FALSE",

                "CREATE TABLE IF NOT EXISTS sessoes_operador ("
                "  id " + pk + ","
                "  id_operador INTEGER,"
                "  nome_operador TEXT NOT NULL,"
                "  gerente BOOLEAN NOT NULL DEFAULT FALSE,"
                "  terminal TEXT NOT NULL,"
                "  entrada_em " + ts + " NOT NULL,"
                "  saida_em " + ts + ","
                "  motivo_saida TEXT,"
                "  id_caixa_no_momento INTEGER)",

                "CREATE INDEX IF NOT EXISTS idx_sessoes_abertas ON sessoes_operador(saida_em, terminal)",

                "ALTER TABLE vendas2 " + addCol + " id_operador_sessao INTEGER",
                "ALTER TABLE movimentacoes_caixa " + addCol + " id_operador_sessao INTEGER",
                "ALTER TABLE entradas_vendas " + addCol + " id_operador_sessao INTEGER"
            };

            for (const QString &sql : comandos) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    // SQLite nao tem ADD COLUMN IF NOT EXISTS: coluna ja existente nao e erro
                    const QString texto = query.lastError().text();
                    if (!pg && sql.startsWith("ALTER TABLE") &&
                        texto.contains("duplicate column", Qt::CaseInsensitive))
                        continue;
                    qDebug() << "Erro migracao 16:" << texto;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 16 (sessao)", dbSchemaVersion};
                }
            }

            // backfill: antes da 16 o operador da sessao era o proprio dono do caixa
            const QStringList backfills = {
                "UPDATE movimentacoes_caixa SET id_operador_sessao = id_operador WHERE id_operador IS NOT NULL",
                // vendas2 nao tem id_operador: o dono do caixa vem pelo id_caixa
                "UPDATE vendas2 SET id_operador_sessao = "
                "(SELECT c.id_operador FROM caixas c WHERE c.id = vendas2.id_caixa) WHERE id_caixa IS NOT NULL",
                // entradas_vendas guarda o caixa (desde a migracao 14): o dono do caixa e o operador da epoca
                "UPDATE entradas_vendas SET id_operador_sessao = "
                "(SELECT c.id_operador FROM caixas c WHERE c.id = entradas_vendas.id_caixa) WHERE id_caixa IS NOT NULL",
                // entradas sem caixa, mas com a movimentacao RECEBIMENTO ligada a elas
                "UPDATE entradas_vendas SET id_operador_sessao = "
                "(SELECT m.id_operador FROM movimentacoes_caixa m "
                " WHERE m.id_entrada_venda = entradas_vendas.id AND m.tipo = 'RECEBIMENTO' ORDER BY m.id LIMIT 1) "
                "WHERE id_operador_sessao IS NULL AND EXISTS (SELECT 1 FROM movimentacoes_caixa m "
                "WHERE m.id_entrada_venda = entradas_vendas.id AND m.tipo = 'RECEBIMENTO')"
            };
            for (const QString &sql : backfills) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    // Falha no backfill NAO pode virar "migrado": o historico ficaria pela metade para
                    // sempre. Desfaz tudo; na proxima abertura a migracao roda de novo do zero.
                    qDebug() << "Erro no backfill da migracao 16:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro no backfill da migracao 16 (sessao)", dbSchemaVersion};
                }
            }

            if (!setSchemaVersion(16)) {
                qDebug() << "Erro ao gravar versao 16";
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 16", dbSchemaVersion};
            }
            if (!db.commit()) {
                qDebug() << "Erro ao dar commit:" << db.lastError().text();
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 16", dbSchemaVersion};
            }
            dbSchemaVersion = 16;
            qDebug() << "Migracao para versao 16 concluida.";
            break;
        }
        case 16:
        {
            // versao 17: auditoria de acoes sensiveis (uso do PIN do gerente, bloqueio/desbloqueio de
            // sessao, sessao invalidada, permissao alterada) e indices das colunas de operador.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 17 (auditoria)", dbSchemaVersion};
            }
            qDebug() << "Atualizando para versao 17: auditoria_acesso e indices de operador.";

            const bool pg17 = DatabaseConnection_service::isPostgres();
            const QString pk17 = pg17 ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QString ts17 = pg17 ? "TIMESTAMP" : "DATETIME";

            const QStringList comandos17 = {
                "CREATE TABLE IF NOT EXISTS auditoria_acesso ("
                "  id " + pk17 + ","
                "  data_hora " + ts17 + " NOT NULL,"
                "  id_operador_sessao INTEGER,"
                "  nome_operador TEXT,"
                "  terminal TEXT NOT NULL,"
                "  acao TEXT NOT NULL,"
                "  detalhe TEXT)",
                "CREATE INDEX IF NOT EXISTS idx_auditoria_data ON auditoria_acesso(data_hora)",
                "CREATE INDEX IF NOT EXISTS idx_vendas2_operador_sessao ON vendas2(id_operador_sessao)",
                "CREATE INDEX IF NOT EXISTS idx_mov_operador_sessao ON movimentacoes_caixa(id_operador_sessao)",
                "CREATE INDEX IF NOT EXISTS idx_entradas_operador_sessao ON entradas_vendas(id_operador_sessao)",
                "CREATE INDEX IF NOT EXISTS idx_entradas_vendas_caixa ON entradas_vendas(id_caixa)",
                "CREATE INDEX IF NOT EXISTS idx_sessoes_entrada ON sessoes_operador(entrada_em)"
            };
            for (const QString &sql : comandos17) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    qDebug() << "Erro migracao 17:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 17 (auditoria)", dbSchemaVersion};
                }
            }

            if (!setSchemaVersion(17)) {
                qDebug() << "Erro ao gravar versao 17";
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 17", dbSchemaVersion};
            }
            if (!db.commit()) {
                qDebug() << "Erro ao dar commit:" << db.lastError().text();
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 17", dbSchemaVersion};
            }
            dbSchemaVersion = 17;
            qDebug() << "Migracao para versao 17 concluida.";
            break;
        }
        case 17:
        {
            // versao 18: o caixa passa a ser do operador, não do computador. Vários operadores podem
            // ter caixa aberto no mesmo terminal (um por operador, índice ux_caixas_aberto_operador).
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 18", dbSchemaVersion};
            }
            QSqlQuery query(db);
            if (!query.exec("DROP INDEX IF EXISTS ux_caixas_aberto_terminal")) {
                qDebug() << "Erro migracao 18:" << query.lastError().text();
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro na migracao 18 (caixa por operador)", dbSchemaVersion};
            }
            if (!setSchemaVersion(18)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 18", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 18", dbSchemaVersion};
            }
            dbSchemaVersion = 18;
            qDebug() << "Migracao para versao 18 concluida.";
            break;
        }
        case 18:
        {
            // versao 19: multi-empresa. Cadastro de empresas (CNPJs) e a empresa de cada venda.
            // Tudo que ja existia fica na empresa 1 (a original).
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 19", dbSchemaVersion};
            }
            const bool pg19 = DatabaseConnection_service::isPostgres();
            const QString pk19 = pg19 ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QString ts19 = pg19 ? "TIMESTAMP" : "DATETIME";
            const QString addCol19 = pg19 ? "ADD COLUMN IF NOT EXISTS" : "ADD COLUMN";

            const QStringList comandos19 = {
                "CREATE TABLE IF NOT EXISTS empresas ("
                "  id " + pk19 + ","
                "  apelido TEXT NOT NULL,"
                "  cnpj TEXT,"
                "  razao_social TEXT,"
                "  ativa BOOLEAN NOT NULL DEFAULT TRUE,"
                "  criado_em " + ts19 + ")",
                "INSERT INTO empresas (apelido, cnpj, razao_social, ativa, criado_em) "
                "SELECT 'Empresa principal', '', '', TRUE, CURRENT_TIMESTAMP "
                "WHERE NOT EXISTS (SELECT 1 FROM empresas)",
                "ALTER TABLE vendas2 " + addCol19 + " id_empresa INTEGER NOT NULL DEFAULT 1",
                "CREATE INDEX IF NOT EXISTS idx_vendas2_empresa ON vendas2(id_empresa)"
            };
            for (const QString &sql : comandos19) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    const QString texto = query.lastError().text();
                    if (!pg19 && sql.startsWith("ALTER TABLE") &&
                        texto.contains("duplicate column", Qt::CaseInsensitive))
                        continue;
                    qDebug() << "Erro migracao 19:" << texto << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 19 (multi-empresa)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(19)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 19", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 19", dbSchemaVersion};
            }
            dbSchemaVersion = 19;
            qDebug() << "Migracao para versao 19 concluida.";
            break;
        }
        case 19:
        {
            // versao 20: contas a pagar (parcelas, vencimento, baixa, por empresa).
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 20", dbSchemaVersion};
            }
            const bool pg20 = DatabaseConnection_service::isPostgres();
            const QString pk20 = pg20 ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QString ts20 = pg20 ? "TIMESTAMP" : "DATETIME";

            const QStringList comandos20 = {
                "CREATE TABLE IF NOT EXISTS contas_pagar ("
                "  id " + pk20 + ","
                "  id_empresa INTEGER NOT NULL DEFAULT 1,"
                "  descricao TEXT NOT NULL,"
                "  fornecedor TEXT,"
                "  categoria TEXT,"
                "  documento TEXT,"
                "  valor DECIMAL(10,2) NOT NULL,"
                "  vencimento TEXT NOT NULL,"
                "  status TEXT NOT NULL DEFAULT 'ABERTA',"
                "  valor_pago DECIMAL(10,2),"
                "  forma_pagamento TEXT,"
                "  pago_em " + ts20 + ","
                "  parcela INTEGER NOT NULL DEFAULT 1,"
                "  total_parcelas INTEGER NOT NULL DEFAULT 1,"
                "  grupo TEXT,"
                "  observacao TEXT,"
                "  motivo_cancelamento TEXT,"
                "  id_operador_sessao INTEGER,"
                "  criado_em " + ts20 + " NOT NULL)",
                "CREATE INDEX IF NOT EXISTS idx_contas_pagar_status ON contas_pagar(status, vencimento)",
                "CREATE INDEX IF NOT EXISTS idx_contas_pagar_empresa ON contas_pagar(id_empresa)",
                "CREATE INDEX IF NOT EXISTS idx_contas_pagar_grupo ON contas_pagar(grupo)"
            };
            for (const QString &sql : comandos20) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    qDebug() << "Erro migracao 20:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 20 (contas a pagar)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(20)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 20", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 20", dbSchemaVersion};
            }
            dbSchemaVersion = 20;
            qDebug() << "Migracao para versao 20 concluida.";
            break;
        }
        case 20:
        {
            // versao 21: contas a receber (fiado / caderneta). Dados de crédito do cliente, dívidas lançadas
            // à mão e seus pagamentos. O fiado do PDV continua em vendas2 "Prazo" + entradas_vendas.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 21", dbSchemaVersion};
            }
            const bool pg21 = DatabaseConnection_service::isPostgres();
            const QString pk21 = pg21 ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QString ts21 = pg21 ? "TIMESTAMP" : "DATETIME";
            const QString addCol21 = pg21 ? "ADD COLUMN IF NOT EXISTS" : "ADD COLUMN";

            const QStringList comandos21 = {
                "ALTER TABLE clientes " + addCol21 + " ativo INTEGER NOT NULL DEFAULT 1",
                "ALTER TABLE clientes " + addCol21 + " limite_credito DECIMAL(10,2)",
                "ALTER TABLE clientes " + addCol21 + " observacao TEXT",
                "ALTER TABLE clientes " + addCol21 + " whatsapp TEXT",

                "CREATE TABLE IF NOT EXISTS dividas ("
                "  id " + pk21 + ","
                "  id_cliente INTEGER NOT NULL,"
                "  id_empresa INTEGER NOT NULL DEFAULT 1,"
                "  data_compra TEXT NOT NULL,"
                "  descricao TEXT NOT NULL,"
                "  valor_total DECIMAL(10,2) NOT NULL,"
                "  observacao TEXT,"
                "  status TEXT NOT NULL DEFAULT 'ABERTA',"
                "  motivo_cancelamento TEXT,"
                "  id_operador_sessao INTEGER,"
                "  criado_em TEXT NOT NULL)",

                "CREATE TABLE IF NOT EXISTS pagamentos_divida ("
                "  id " + pk21 + ","
                "  id_divida INTEGER NOT NULL,"
                "  data_pagamento TEXT NOT NULL,"
                "  valor DECIMAL(10,2) NOT NULL,"
                "  forma_pagamento TEXT NOT NULL,"
                "  observacao TEXT,"
                "  id_operador_sessao INTEGER,"
                "  id_caixa INTEGER,"
                "  cancelado INTEGER NOT NULL DEFAULT 0,"
                "  motivo_cancelamento TEXT,"
                "  cancelado_por INTEGER,"
                "  cancelado_em TEXT,"
                "  criado_em TEXT NOT NULL)",

                "ALTER TABLE movimentacoes_caixa " + addCol21 + " id_pagamento_divida INTEGER",

                "CREATE INDEX IF NOT EXISTS idx_dividas_cliente ON dividas(id_cliente, status)",
                "CREATE INDEX IF NOT EXISTS idx_dividas_empresa ON dividas(id_empresa)",
                "CREATE INDEX IF NOT EXISTS idx_pagamentos_divida ON pagamentos_divida(id_divida)",
                "CREATE INDEX IF NOT EXISTS idx_mov_pagamento_divida ON movimentacoes_caixa(id_pagamento_divida)",
                "CREATE INDEX IF NOT EXISTS idx_vendas2_cliente_prazo ON vendas2(id_cliente, forma_pagamento)"
            };
            for (const QString &sql : comandos21) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    const QString texto = query.lastError().text();
                    if (!pg21 && sql.startsWith("ALTER TABLE") &&
                        texto.contains("duplicate column", Qt::CaseInsensitive))
                        continue;
                    qDebug() << "Erro migracao 21:" << texto << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 21 (contas a receber)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(21)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 21", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 21", dbSchemaVersion};
            }
            dbSchemaVersion = 21;
            qDebug() << "Migracao para versao 21 concluida.";
            break;
        }
        case 21:
        {
            // versao 22: reserva de numero de nota fiscal. Vários caixas emitindo ao mesmo tempo não podem
            // pegar o mesmo número: a reserva é uma linha com chave única (CNPJ, modelo, série, ambiente, nº).
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 22", dbSchemaVersion};
            }
            const bool pg22 = DatabaseConnection_service::isPostgres();
            const QString pk22 = pg22 ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QStringList comandos22 = {
                "CREATE TABLE IF NOT EXISTS nnf_reservas ("
                "  id " + pk22 + ","
                "  cnpj_emit TEXT NOT NULL,"
                "  modelo TEXT NOT NULL,"
                "  serie TEXT NOT NULL,"
                "  tp_amb INTEGER NOT NULL,"
                "  nnf INTEGER NOT NULL,"
                "  status TEXT NOT NULL DEFAULT 'RESERVADA',"
                "  terminal TEXT,"
                "  reservado_em TEXT NOT NULL)",
                "CREATE UNIQUE INDEX IF NOT EXISTS ux_nnf_reservas ON nnf_reservas(cnpj_emit, modelo, serie, tp_amb, nnf)"
            };
            for (const QString &sql : comandos22) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    qDebug() << "Erro migracao 22:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 22 (reserva de numero de nota)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(22)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 22", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 22", dbSchemaVersion};
            }
            dbSchemaVersion = 22;
            qDebug() << "Migracao para versao 22 concluida.";
            break;
        }
        case 22:
        {
            // versao 23: controle do módulo Nuvem (sincronização com o painel online). Estado, trava de
            // "quem sincroniza", histórico e os pedidos do painel já aplicados (para nunca aplicar duas vezes).
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 23", dbSchemaVersion};
            }
            const bool pg23 = DatabaseConnection_service::isPostgres();
            const QString pk23 = pg23 ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QStringList comandos23 = {
                "CREATE TABLE IF NOT EXISTS sync_estado (chave TEXT PRIMARY KEY, valor TEXT)",
                "CREATE TABLE IF NOT EXISTS sync_trava ("
                "  id INTEGER PRIMARY KEY,"
                "  terminal TEXT,"
                "  expira_em TEXT NOT NULL,"
                "  atualizado_em TEXT NOT NULL)",
                "INSERT INTO sync_trava (id, terminal, expira_em, atualizado_em) "
                "SELECT 1, NULL, '2000-01-01 00:00:00', '2000-01-01 00:00:00' "
                "WHERE NOT EXISTS (SELECT 1 FROM sync_trava WHERE id = 1)",
                "CREATE TABLE IF NOT EXISTS sync_log ("
                "  id " + pk23 + ","
                "  quando TEXT NOT NULL,"
                "  nivel TEXT NOT NULL,"
                "  mensagem TEXT NOT NULL)",
                "CREATE TABLE IF NOT EXISTS sync_pedidos_aplicados ("
                "  id_pedido TEXT PRIMARY KEY,"
                "  tipo TEXT NOT NULL,"
                "  status TEXT NOT NULL,"
                "  mensagem TEXT,"
                "  detalhe TEXT,"
                "  aplicado_em TEXT NOT NULL,"
                "  enviado INTEGER NOT NULL DEFAULT 0)"
            };
            for (const QString &sql : comandos23) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    qDebug() << "Erro migracao 23:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 23 (nuvem)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(23)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 23", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 23", dbSchemaVersion};
            }
            dbSchemaVersion = 23;
            qDebug() << "Migracao para versao 23 concluida.";
            break;
        }

        case 23:
        {
            // versao 24: produto sem controle de estoque (ovos, itens a granel, lanches). Vendas e devoluções
            // não mexem na quantidade, e o painel online não soma o produto no estoque.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 24", dbSchemaVersion};
            }
            QSqlQuery query(db);
            if (!query.exec("ALTER TABLE produtos ADD COLUMN sem_controle_estoque BOOLEAN NOT NULL DEFAULT false")) {
                qDebug() << "Erro migracao 24:" << query.lastError().text();
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro na migracao 24 (sem controle de estoque)", dbSchemaVersion};
            }
            if (!setSchemaVersion(24)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 24", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 24", dbSchemaVersion};
            }
            dbSchemaVersion = 24;
            qDebug() << "Migracao para versao 24 concluida.";
            break;
        }

        case 24:
        {
            // versao 25: produto de uso da loja (material de limpeza, sacolas...): fora dos números de estoque do painel.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 25", dbSchemaVersion};
            }
            QSqlQuery query(db);
            if (!query.exec("ALTER TABLE produtos ADD COLUMN uso_loja BOOLEAN NOT NULL DEFAULT false")) {
                qDebug() << "Erro migracao 25:" << query.lastError().text();
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro na migracao 25 (uso da loja)", dbSchemaVersion};
            }
            if (!setSchemaVersion(25)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 25", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 25", dbSchemaVersion};
            }
            dbSchemaVersion = 25;
            qDebug() << "Migracao para versao 25 concluida.";
            break;
        }

        case 25:
        {
            // versao 26: saída de estoque para uso próprio (consumo, limpeza, quebra...), com histórico.
            // Custo e preço ficam gravados como estavam na hora da saída.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 26", dbSchemaVersion};
            }
            const QString pk26 = DatabaseConnection_service::isPostgres() ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QStringList comandos26 = {
                "CREATE TABLE IF NOT EXISTS saidas_uso_proprio ("
                "  id " + pk26 + ","
                "  id_produto INTEGER NOT NULL,"
                "  descricao_produto TEXT NOT NULL,"
                "  quantidade DOUBLE PRECISION NOT NULL,"
                "  motivo TEXT NOT NULL,"
                "  observacao TEXT,"
                "  custo_unitario DECIMAL(10,2) NOT NULL DEFAULT 0,"
                "  preco_venda DECIMAL(10,2) NOT NULL DEFAULT 0,"
                "  id_operador_sessao INTEGER,"
                "  nome_operador TEXT,"
                "  data_hora TEXT NOT NULL)",
                "CREATE INDEX IF NOT EXISTS idx_saidas_uso_proprio_data ON saidas_uso_proprio(data_hora)"
            };
            for (const QString &sql : comandos26) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    qDebug() << "Erro migracao 26:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 26 (saida para uso proprio)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(26)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 26", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 26", dbSchemaVersion};
            }
            dbSchemaVersion = 26;
            qDebug() << "Migracao para versao 26 concluida.";
            break;
        }

        case 26:
        {
            // versao 27: maquininhas de cartão. O cliente paga sempre o preço de gôndola; a taxa da máquina
            // escolhida na venda fica gravada como custo (vendas2/entradas_vendas.taxa_maquina, em %).
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 27", dbSchemaVersion};
            }
            const QString pk27 = DatabaseConnection_service::isPostgres() ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QStringList comandos27 = {
                "CREATE TABLE IF NOT EXISTS maquinas_cartao ("
                "  id " + pk27 + ","
                "  nome TEXT NOT NULL,"
                "  taxa_debito DECIMAL(5,2) NOT NULL DEFAULT 0,"
                "  taxa_credito DECIMAL(5,2) NOT NULL DEFAULT 0,"
                "  ativa BOOLEAN NOT NULL DEFAULT true,"
                "  criada_em TEXT NOT NULL)",
                "ALTER TABLE vendas2 ADD COLUMN id_maquina INTEGER",
                "ALTER TABLE vendas2 ADD COLUMN taxa_maquina DECIMAL(5,2)",
                "ALTER TABLE entradas_vendas ADD COLUMN id_maquina INTEGER",
                "ALTER TABLE entradas_vendas ADD COLUMN taxa_maquina DECIMAL(5,2)"
            };
            for (const QString &sql : comandos27) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    qDebug() << "Erro migracao 27:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 27 (maquininhas de cartao)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(27)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 27", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 27", dbSchemaVersion};
            }
            dbSchemaVersion = 27;
            qDebug() << "Migracao para versao 27 concluida.";
            break;
        }

        case 27:
        {
            // versao 28: produto de balança (vendido por peso). Marca quais produtos entram no PDF do balcão.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 28", dbSchemaVersion};
            }
            QSqlQuery query(db);
            if (!query.exec("ALTER TABLE produtos ADD COLUMN balanca BOOLEAN NOT NULL DEFAULT false")) {
                qDebug() << "Erro migracao 28:" << query.lastError().text();
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro na migracao 28 (produto de balanca)", dbSchemaVersion};
            }
            if (!setSchemaVersion(28)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 28", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 28", dbSchemaVersion};
            }
            dbSchemaVersion = 28;
            qDebug() << "Migracao para versao 28 concluida.";
            break;
        }

        case 28:
        {
            // versao 29: pagamento dividido em mais de uma forma (ex.: Dinheiro + Pix). A venda fica com
            // forma_pagamento = 'Misto' e as partes entram em venda_pagamentos.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 29", dbSchemaVersion};
            }
            const QString pk29 = DatabaseConnection_service::isPostgres() ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QStringList comandos29 = {
                "CREATE TABLE IF NOT EXISTS venda_pagamentos ("
                "  id " + pk29 + ","
                "  id_venda INTEGER NOT NULL,"
                "  forma_pagamento TEXT NOT NULL,"
                "  valor DECIMAL(10,2) NOT NULL,"
                "  valor_recebido DECIMAL(10,2),"
                "  troco DECIMAL(10,2),"
                "  id_maquina INTEGER,"
                "  taxa_maquina DECIMAL(5,2))",
                "CREATE INDEX IF NOT EXISTS idx_venda_pagamentos_venda ON venda_pagamentos (id_venda)"
            };
            for (const QString &sql : comandos29) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    qDebug() << "Erro migracao 29:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 29 (pagamento dividido)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(29)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 29", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 29", dbSchemaVersion};
            }
            dbSchemaVersion = 29;
            qDebug() << "Migracao para versao 29 concluida.";
            break;
        }

        case 29:
        {
            // versao 30: produto em promoção (de/por). Enquanto dura, produtos.preco guarda o preço promocional e
            // preco_de guarda o preço de antes (volta quando a promoção acaba). promocao_ate: AAAA-MM-DD ou vazio.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 30", dbSchemaVersion};
            }
            const QStringList comandos30 = {
                "ALTER TABLE produtos ADD COLUMN em_promocao BOOLEAN NOT NULL DEFAULT false",
                "ALTER TABLE produtos ADD COLUMN preco_de DECIMAL(10,2) NULL",
                "ALTER TABLE produtos ADD COLUMN promocao_ate TEXT NULL"
            };
            for (const QString &sql : comandos30) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    qDebug() << "Erro migracao 30:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 30 (produto em promocao)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(30)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 30", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 30", dbSchemaVersion};
            }
            dbSchemaVersion = 30;
            qDebug() << "Migracao para versao 30 concluida.";
            break;
        }

        case 30:
        {
            // versao 31: quantidade de produtos e de itens vendidos passa a aceitar decimais (kg, litro...).
            // No PostgreSQL a coluna era INTEGER: 2,320 - 0,141 virava 2. (SQLite guarda o decimal como esta.)
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 31", dbSchemaVersion};
            }
            if (DatabaseConnection_service::isPostgres()) {
                const QStringList comandos31 = {
                    "ALTER TABLE produtos ALTER COLUMN quantidade TYPE NUMERIC(14,3) USING quantidade::numeric",
                    "ALTER TABLE produtos_vendidos ALTER COLUMN quantidade TYPE NUMERIC(14,3) USING quantidade::numeric"
                };
                for (const QString &sql : comandos31) {
                    QSqlQuery query(db);
                    if (!query.exec(sql)) {
                        qDebug() << "Erro migracao 31:" << query.lastError().text() << "SQL:" << sql;
                        db.rollback();
                        return {false, SchemaErro::ErroMigracao, "Erro na migracao 31 (quantidade decimal)", dbSchemaVersion};
                    }
                }
            }
            if (!setSchemaVersion(31)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 31", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 31", dbSchemaVersion};
            }
            dbSchemaVersion = 31;
            qDebug() << "Migracao para versao 31 concluida.";
            break;
        }

        case 31:
        {
            // versao 32: promoção de venda (ex.: "Promoção rede social"). A promoção só anula a taxa da maquininha
            // na hora da venda, como desconto; não mexe em estoque nem no preço cadastrado. A venda guarda o NOME
            // da promoção usada (promocao_venda) para saber quantas vendas vieram do tráfego orgânico.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 32", dbSchemaVersion};
            }
            const QString pk32 = DatabaseConnection_service::isPostgres() ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QStringList comandos32 = {
                "CREATE TABLE IF NOT EXISTS promocoes_venda ("
                "  id " + pk32 + ","
                "  nome TEXT NOT NULL,"
                "  ativa BOOLEAN NOT NULL DEFAULT true,"
                "  criada_em TEXT NOT NULL)",
                "ALTER TABLE vendas2 ADD COLUMN promocao_venda TEXT NULL"
            };
            for (const QString &sql : comandos32) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    qDebug() << "Erro migracao 32:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 32 (promocao de venda)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(32)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 32", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 32", dbSchemaVersion};
            }
            dbSchemaVersion = 32;
            qDebug() << "Migracao para versao 32 concluida.";
            break;
        }
        case 32:
        {
            // versao 33: pedido de entrega. entrega_item guarda a tabela de preços de entrega (com a faixa de
            // quantidade) e entrega_venda marca quais vendas foram de entrega. Fica fora de vendas2 para não
            // mexer no contrato de sincronização da nuvem.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 33", dbSchemaVersion};
            }
            const QString pk33 = DatabaseConnection_service::isPostgres() ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QStringList comandos33 = {
                "CREATE TABLE IF NOT EXISTS entrega_item ("
                "  id " + pk33 + ","
                "  descricao TEXT NOT NULL,"
                "  unidade TEXT NOT NULL,"
                "  preco NUMERIC(10,2) NOT NULL,"
                "  qtd_faixa NUMERIC(10,3) NOT NULL DEFAULT 0,"
                "  preco_faixa NUMERIC(10,2) NOT NULL DEFAULT 0,"
                "  id_produto INTEGER NOT NULL DEFAULT 0,"
                "  ordem INTEGER NOT NULL DEFAULT 0,"
                "  ativo INTEGER NOT NULL DEFAULT 1)",
                "CREATE TABLE IF NOT EXISTS entrega_venda ("
                "  id_venda INTEGER PRIMARY KEY,"
                "  endereco TEXT,"
                "  observacao TEXT,"
                "  criado_em TEXT NOT NULL)"
            };
            for (const QString &sql : comandos33) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    qDebug() << "Erro migracao 33:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 33 (pedido de entrega)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(33)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 33", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 33", dbSchemaVersion};
            }
            dbSchemaVersion = 33;
            qDebug() << "Migracao para versao 33 concluida.";
            break;
        }

        case 33:
        {
            // versao 34: promoção por volume (ex.: 1 por R$ 6, 3 por R$ 15). Fica no próprio produto:
            // vol_qtd = unidades do grupo e vol_preco = preço do grupo (preço de gôndola). 0 = sem promoção.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 34", dbSchemaVersion};
            }
            const QStringList comandos34 = {
                "ALTER TABLE produtos ADD COLUMN vol_qtd INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE produtos ADD COLUMN vol_preco NUMERIC(10,2) NOT NULL DEFAULT 0"
            };
            for (const QString &sql : comandos34) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    qDebug() << "Erro migracao 34:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 34 (promocao por volume)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(34)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 34", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 34", dbSchemaVersion};
            }
            dbSchemaVersion = 34;
            qDebug() << "Migracao para versao 34 concluida.";
            break;
        }

        case 34:
        {
            // versao 35: produto de revenda. Só os marcados saem na lista de revenda do painel online.
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 35", dbSchemaVersion};
            }
            QSqlQuery query(db);
            if (!query.exec("ALTER TABLE produtos ADD COLUMN revenda BOOLEAN NOT NULL DEFAULT false")) {
                qDebug() << "Erro migracao 35:" << query.lastError().text();
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro na migracao 35 (produto de revenda)", dbSchemaVersion};
            }
            if (!setSchemaVersion(35)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 35", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 35", dbSchemaVersion};
            }
            dbSchemaVersion = 35;
            qDebug() << "Migracao para versao 35 concluida.";
            break;
        }

        case 35:
        {
            // versao 36: validade por lote. Cada entrada de mercadoria registra a validade e a quantidade que chegou;
            // o sistema avisa o que vence ou venceu (ver Lote_service).
            if (!db.transaction()) {
                qDebug() << "Error: unable to start transaction";
                return {false, SchemaErro::ErroMigracao, "Erro ao iniciar migracao 36", dbSchemaVersion};
            }
            const QString pk36 = DatabaseConnection_service::isPostgres() ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
            const QStringList comandos36 = {
                "CREATE TABLE IF NOT EXISTS produto_lotes ("
                "  id " + pk36 + ","
                "  id_produto INTEGER NOT NULL,"
                "  validade TEXT NOT NULL,"
                "  quantidade DOUBLE PRECISION NOT NULL,"
                "  observacao TEXT,"
                "  criado_em TEXT NOT NULL,"
                "  FOREIGN KEY (id_produto) REFERENCES produtos(id))",
                "CREATE INDEX IF NOT EXISTS idx_produto_lotes_produto ON produto_lotes(id_produto)",
                "CREATE INDEX IF NOT EXISTS idx_produto_lotes_validade ON produto_lotes(validade)"
            };
            for (const QString &sql : comandos36) {
                QSqlQuery query(db);
                if (!query.exec(sql)) {
                    qDebug() << "Erro migracao 36:" << query.lastError().text() << "SQL:" << sql;
                    db.rollback();
                    return {false, SchemaErro::ErroMigracao, "Erro na migracao 36 (validade por lote)", dbSchemaVersion};
                }
            }
            if (!setSchemaVersion(36)) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao gravar versao 36", dbSchemaVersion};
            }
            if (!db.commit()) {
                db.rollback();
                return {false, SchemaErro::ErroMigracao, "Erro ao confirmar migracao 36", dbSchemaVersion};
            }
            dbSchemaVersion = 36;
            qDebug() << "Migracao para versao 36 concluida.";
            break;
        }

        }
    }
    qDebug() << "ultima versao schema " <<  dbSchemaLastVersion;

    qDebug() << "versao atual schema" << dbSchemaVersion;
    qDebug() << db.tables();

    db.close();
    return {true, SchemaErro::Nenhum, "erro ao iniciar banco de dados", dbSchemaVersion};

}

