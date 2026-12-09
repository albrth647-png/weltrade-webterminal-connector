/**
 * Cálculo puro de lotaje y riesgo para el panel de operaciones.
 *
 * La cuenta simulada trabaja en unidades del activo. En forex un lote
 * estándar son 100.000 unidades; en el resto, una unidad es una unidad.
 * `conversion` lleva el dinero de la divisa cotizada a la divisa de la
 * cuenta (1 cuando ya coinciden).
 */

export type DatosRiesgo = {
  entry: number;
  stop: number;
  contractSize: number;
  conversion: number;
};

export function contratoPorLote(assetClass: string | undefined): number {
  return assetClass === 'forex' ? 100_000 : 1;
}

/** Dinero que se pierde por lote si el precio recorre `entry → stop`. */
export function riesgoPorLote(datos: DatosRiesgo): number {
  const distancia = Math.abs(datos.entry - datos.stop);
  if (!Number.isFinite(distancia) || distancia <= 0) return 0;
  return distancia * datos.contractSize * datos.conversion;
}

/** Lotaje que arriesga exactamente `riesgo` en dinero de la cuenta. */
export function lotesDesdeRiesgo(riesgo: number, datos: DatosRiesgo): number {
  const porLote = riesgoPorLote(datos);
  if (!(porLote > 0) || !(riesgo > 0)) return 0;
  return riesgo / porLote;
}

/** Dinero arriesgado por un lotaje concreto. */
export function riesgoDesdeLotes(lotes: number, datos: DatosRiesgo): number {
  if (!(lotes > 0)) return 0;
  return lotes * riesgoPorLote(datos);
}

/** Redondeo comercial del lotaje: 2 decimales y nunca por debajo del mínimo. */
export function redondearLotes(lotes: number, minimo = 0.01): number {
  if (!Number.isFinite(lotes) || lotes <= 0) return 0;
  const redondeado = Math.round(lotes * 100) / 100;
  return Math.max(minimo, redondeado);
}

/**
 * Dinero extra que el lote mínimo fuerza sobre el objetivo (B6/T4-2/D6-2).
 * Si el lote ideal ya alcanza el mínimo, no hay exceso. Política B6-A:
 * avisar sin bloquear — el exceso se muestra y la operación puede seguir.
 */
export function excesoPorMinimo(objetivo: number, datos: DatosRiesgo, minimo = 0.01): number {
  if (!(objetivo > 0)) return 0;
  const ideal = lotesDesdeRiesgo(objetivo, datos);
  if (!(ideal > 0) || ideal >= minimo) return 0;
  return riesgoDesdeLotes(minimo, datos) - objetivo;
}
