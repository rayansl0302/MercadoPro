import { describe, expect, it } from 'vitest';
import { carregarConfig } from '../src/config.js';

describe('token do Mercado Pago por ambiente', () => {
  const tokens = { MP_ACCESS_TOKEN_TESTE: 'tok-teste', MP_ACCESS_TOKEN_PROD: 'tok-prod' };

  it('localhost (sem NODE_ENV=production) usa o de teste', () => {
    expect(carregarConfig({ ...tokens })).toMatchObject({ mpAccessToken: 'tok-teste', mpModo: 'teste' });
  });
  it('produção usa o de produção', () => {
    expect(carregarConfig({ ...tokens, NODE_ENV: 'production' })).toMatchObject({ mpAccessToken: 'tok-prod', mpModo: 'producao' });
  });
  it('MP_MODO força o modo, mesmo em produção', () => {
    expect(carregarConfig({ ...tokens, NODE_ENV: 'production', MP_MODO: 'teste' })).toMatchObject({ mpAccessToken: 'tok-teste', mpModo: 'teste' });
  });
  it('sem token do modo, cai no MP_ACCESS_TOKEN antigo; sem nada, fica desligado', () => {
    expect(carregarConfig({ MP_ACCESS_TOKEN: 'antigo' }).mpAccessToken).toBe('antigo');
    expect(carregarConfig({ NODE_ENV: 'production', MP_ACCESS_TOKEN_TESTE: 'x' }).mpAccessToken).toBe('');
  });
});
