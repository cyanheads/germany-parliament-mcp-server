/**
 * @fileoverview DIP title spelling alternatives and literal query binding.
 * @module tests/services/dip-query
 */
import { expect, it } from 'vitest';
import { dipQuery } from '@/services/dip/dip-query.js';

it.each([
  ['Steuer neue Quelle Energieuebergang', ['Steuer neue Quelle Energieuebergang']],
  ['Fluessiggas', ['Fluessiggas', 'Flüssiggas']],
  ['UEBER', ['UEBER', 'ÜBER']],
  ['Steuererhoehung', ['Steuererhoehung', 'Steuererhöhung']],
  ['Israel', ['Israel', 'Isräl']],
  [
    'Maerz Oesterreich',
    ['Maerz Oesterreich', 'März Oesterreich', 'Maerz Österreich', 'März Österreich'],
  ],
  ['Ae Oe Ue ae oe', ['Ae Oe Ue ae oe', 'Ä Ö Ü ä ö']],
] as const)('keeps the original and expands eligible pairs in %s', (title, expected) => {
  const { params, binding } = dipQuery('vorgang', { title, term: 20 });
  expect(params.getAll('f.titel').sort()).toEqual([...expected].sort());
  expect(params.getAll('f.wahlperiode')).toEqual(['20']);
  expect(new URLSearchParams(binding).getAll('title')).toEqual([title]);
});

it('queries every mixed spelling at four pairs without folding other filters', () => {
  const { params } = dipQuery('drucksache', {
    title: 'fuer Maerz und Oesterreich ueber',
    originator: 'Thueringen',
  });
  const titles = params.getAll('f.titel');
  expect(new Set(titles).size).toBe(16);
  expect(titles).toContain('für Maerz und Österreich ueber');
  expect(params.getAll('f.urheber')).toEqual(['Thueringen']);
});
