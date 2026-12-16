// Códigos de banco para pagos a terceros en Cash Management de Banco Pichincha.
// Fuente: lista que muestra el portal de Pichincha. Si el banco cambia un código, actualizar aquí.
// TODO: el código 0059 no tiene nombre confirmado; completar la lista con el resto del portal.
export const BANCOS_PAGO_PICHINCHA: { codigo: string; nombre: string }[] = [
  { codigo: "0010", nombre: "Banco Pichincha C.A." },
  { codigo: "0017", nombre: "Banco Guayaquil S.A." },
  { codigo: "0036", nombre: "Produbanco (Grupo Promerica)" },
  { codigo: "0025", nombre: "Banco de Machala" },
  { codigo: "0024", nombre: "Citibank" },
  { codigo: "0030", nombre: "Banco del Pacífico" },
  { codigo: "0032", nombre: "Banco Internacional" },
  { codigo: "0034", nombre: "Banco Amazonas" },
  { codigo: "0035", nombre: "Banco del Austro" },
  { codigo: "0037", nombre: "Banco Bolivariano" },
  { codigo: "0042", nombre: "Banco General Rumiñahui" },
  { codigo: "0043", nombre: "Banco de Loja" },
  { codigo: "0050", nombre: "Banco Solidario" },
  { codigo: "0054", nombre: "Banco ProCredit" },
];

export function nombreBancoPago(codigo: string): string | null {
  return BANCOS_PAGO_PICHINCHA.find((b) => b.codigo === codigo)?.nombre ?? null;
}
