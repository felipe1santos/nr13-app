// 15/12/2026 · logo VIVA, foto da ficha no formato real e capa no prontuário.
import { beforeEach, describe, expect, it } from 'vitest';
import { montarModeloProntuario } from './modeloProntuario';

const TAG = 'VP-CAPA';
const NOVA = 'data:image/png;base64,Tk9WQQ==';
const VELHA = 'data:image/png;base64,VkVMSEE=';

beforeEach(() => localStorage.clear());

describe('prontuário · logo e foto de capa', () => {
  it('a logo de Meus dados vence a cópia congelada no rascunho', () => {
    localStorage.setItem('nr13_minha_empresa', JSON.stringify({ razao: 'X', logo: NOVA }));
    localStorage.setItem(`nr13_prontuario_${TAG}`, JSON.stringify({ logo: VELHA }));
    expect(montarModeloProntuario(TAG).empresa.logo).toBe(NOVA);
  });

  it('sem logo viva, recua para a do rascunho; com só logoRef, leva a referência', () => {
    localStorage.setItem(`nr13_prontuario_${TAG}`, JSON.stringify({ logo: VELHA }));
    expect(montarModeloProntuario(TAG).empresa.logo).toBe(VELHA);
    localStorage.clear();
    const ref = { bucket: 'inspecao', path: 'org/logos/a.jpg', mimeType: 'image/jpeg', tamanho: 1 };
    localStorage.setItem('nr13_minha_empresa', JSON.stringify({ razao: 'X', logoRef: ref }));
    const m = montarModeloProntuario(TAG);
    expect(m.empresa.logo).toBeNull();
    expect(m.empresa.logoRef).toEqual(ref);
  });

  it('lê a foto de capa da LISTA que a ficha grava (src legado e ref do cofre)', () => {
    localStorage.setItem(`nr13_fotos_${TAG}`, JSON.stringify([{ id: '1', src: VELHA }, { id: '2', src: NOVA, isCapa: true }]));
    expect(montarModeloProntuario(TAG).fotoCapa).toBe(NOVA);
    const ref = { bucket: 'inspecao', path: 'org/fotos/b.jpg', mimeType: 'image/jpeg', tamanho: 1 };
    localStorage.setItem(`nr13_fotos_${TAG}`, JSON.stringify([{ id: '1', ref, isCapa: true }]));
    const m = montarModeloProntuario(TAG);
    expect(m.fotoCapa).toBeNull();
    expect(m.fotoCapaRef).toEqual(ref);
  });
});
