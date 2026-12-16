import { describe, it, expect } from "vitest";
import { emparejarReposiciones } from "./caja-chica-reposicion";

const ing = (o: Partial<any> = {}) => ({ id: "i1", account_id: "caja", amount: 90, date: "2026-12-14", reference: "TRF #1 · Resp: X", ...o });
const egr = (o: Partial<any> = {}) => ({ id: "e1", account_id: "banco", amount: "90.00", date: "2026-12-14", reference: "TRF #1 · Resp: X", ...o });

describe("emparejarReposiciones", () => {
  it("empareja ingreso con egreso por monto, fecha y cuenta distinta (monto como texto)", () => {
    const [p] = emparejarReposiciones([ing()], [egr()]);
    expect(p.egreso?.id).toBe("e1");
  });

  it("no empareja si la fecha o el monto no coinciden", () => {
    expect(emparejarReposiciones([ing()], [egr({ date: "2026-12-15" })])[0].egreso).toBeNull();
    expect(emparejarReposiciones([ing()], [egr({ amount: 91 })])[0].egreso).toBeNull();
  });

  it("no empareja con un movimiento de la misma cuenta", () => {
    expect(emparejarReposiciones([ing()], [egr({ account_id: "caja" })])[0].egreso).toBeNull();
  });

  it("usa cada egreso una sola vez y desempata por referencia", () => {
    const pares = emparejarReposiciones(
      [ing({ id: "i1", reference: "A" }), ing({ id: "i2", reference: "B" })],
      [egr({ id: "eA", reference: "A" }), egr({ id: "eB", reference: "B" })]
    );
    expect(pares.map((p) => p.egreso?.id)).toEqual(["eA", "eB"]);
  });
});
