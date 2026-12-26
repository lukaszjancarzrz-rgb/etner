import { z } from 'zod';
import { DICT_GRUPY, DICT_RODZAJE } from '../stale.js';

export const dictRodzajSchema = z.enum(DICT_RODZAJE);

/** PUT /api/dict/:rodzaj – pełna, uporządkowana lista wartości (kolejność = kolejność tablicy). */
export const dictPutSchema = z.object({
  opId: z.string().min(1).optional(),
  items: z.array(z.object({
    /** Istniejący wiersz (zmiana nazwy po id); nowy bez id. */
    id: z.string().min(1).optional(),
    wartosc: z.string().trim().min(1, 'Wartość nie może być pusta'),
    grupa: z.enum(DICT_GRUPY).nullish(),
    platne: z.boolean().nullish(),
    kolor: z.string().trim().min(1).nullish(),
    /** Czynność serwisowa: kategoria, do której należy; kod nieobecności: rodzaj w Płacach (RODZAJE_KODU). */
    kategoria: z.string().trim().min(1).nullish(),
    /** Kategoria: domyślny cykl serwisu w miesiącach (R67). */
    cyklMies: z.number().int().min(1).max(120).nullish(),
  })),
  /** Usuwana wartość w użyciu → wartość z `items`, którą dostają jej rekordy (stara → nowa). */
  zamien: z.record(z.string(), z.string().trim().min(1)).optional(),
});
export type DictPut = z.infer<typeof dictPutSchema>;
