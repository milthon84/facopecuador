/**
 * Empareja cada ingreso de reposición en Caja Chica con su egreso de la cuenta bancaria
 * (mismo monto, misma fecha, cuenta distinta; la referencia se usa para desempatar).
 */

export interface MovReposicion {
  id: string;
  account_id: string;
  amount: number | string;
  date: string;
  reference: string | null;
}

export interface ParReposicion<I extends MovReposicion, E extends MovReposicion> {
  ingreso: I;
  egreso: E | null;
}

const cents = (n: number | string) => Math.round(Number(n) * 100);

export function emparejarReposiciones<I extends MovReposicion, E extends MovReposicion>(
  ingresos: I[],
  egresos: E[]
): ParReposicion<I, E>[] {
  const usados = new Set<string>();
  return ingresos.map((ingreso) => {
    const candidatos = egresos.filter(
      (e) =>
        !usados.has(e.id) &&
        e.account_id !== ingreso.account_id &&
        cents(e.amount) === cents(ingreso.amount) &&
        e.date === ingreso.date
    );
    const egreso =
      candidatos.find((e) => (e.reference ?? null) === (ingreso.reference ?? null)) ??
      candidatos[0] ??
      null;
    if (egreso) usados.add(egreso.id);
    return { ingreso, egreso };
  });
}
