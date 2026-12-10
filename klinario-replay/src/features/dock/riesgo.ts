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

import { applyCosts, hasCosts, type InstrumentSpec } from '../../data/instruments';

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

/**
 * Trailing pedido en ticks de la ficha → distancia en precio para el papel.
 * Sin ticks válidos o sin tickSize no hay trailing (0 = desactivado).
 */
export function trailingDesdeTicks(ticks: number, tickSize: number): number {
  if (!Number.isFinite(ticks) || !Number.isFinite(tickSize) || ticks <= 0 || tickSize <= 0) return 0;
  return ticks * tickSize;
}

export type ResumenCuenta = {
  saldo: number;
  equity: number;
  pnlAbierto: number;
  margenUsado: number;
  margenLibre: number;
  nivelMargen: number | null;
};

/**
 * Paso 3: lectura de la cuenta simulada para el panel del dock.
 *
 * Proyecto el resumen nativo del papel (`balance/equity/unrealisedPnl/
 * marginUsed/freeMargin/marginLevel`) a los nombres de la casa. Sin cuenta
 * (papel sin saldo) refleja el capital del diario como saldo en reposo: la
 * sección Cuenta nunca miente — si el papel no lleva cuenta, se ve el capital
 * que se fijaría al cargar. `nivelMargen` solo existe con margen usado.
 */
export function resumenCuenta(
  cuenta: {
    balance: number;
    equity: number;
    unrealisedPnl: number;
    marginUsed: number;
    freeMargin: number;
    marginLevel?: number;
  } | null,
  capital: number,
): ResumenCuenta {
  const reposo = Number.isFinite(capital) && capital > 0 ? capital : 0;
  if (!cuenta) {
    return {
      saldo: reposo,
      equity: reposo,
      pnlAbierto: 0,
      margenUsado: 0,
      margenLibre: reposo,
      nivelMargen: null,
    };
  }
  const limpio = (v: number): number => (Number.isFinite(v) ? v : 0);
  return {
    saldo: limpio(cuenta.balance),
    equity: limpio(cuenta.equity),
    pnlAbierto: limpio(cuenta.unrealisedPnl),
    margenUsado: limpio(cuenta.marginUsed),
    margenLibre: limpio(cuenta.freeMargin),
    nivelMargen:
      typeof cuenta.marginLevel === 'number' && Number.isFinite(cuenta.marginLevel)
        ? cuenta.marginLevel
        : null,
  };
}

export type PreviewNiveles = {
  riesgoNeto: number;
  beneficioNeto: number;
  /** Beneficio neto / riesgo neto. `0` cuando el riesgo neto no es positivo. */
  rrNeto: number;
};

/**
 * P&L por nivel ANTES de enviar, con la convención del diario (`applyCosts`).
 *
 * Una sola fuente de costes: el papel no cobra comisión de cuenta y el diario
 * aplica spread/slippage/comisión al cerrar; el preview usa la misma fórmula,
 * así que lo que se ve antes coincide con lo que se registra después. A coste
 * cero de la ficha el neto es el bruto de siempre. La divisa de salida es la
 * del activo (como en `applyCosts` sin `fxRate`): la vista convierte a cuenta
 * con su `conversion()` habitual, igual que ya hacía riesgo/beneficio.
 */
export function previewPorNiveles(entrada: {
  side: 'buy' | 'sell';
  entry: number;
  stopLoss: number;
  takeProfit: number;
  quantity: number;
  spec: InstrumentSpec;
}): PreviewNiveles {
  const { side, entry, stopLoss, takeProfit, quantity, spec } = entrada;
  const valido =
    Number.isFinite(entry) && entry > 0 &&
    Number.isFinite(stopLoss) && stopLoss > 0 &&
    Number.isFinite(takeProfit) && takeProfit > 0 &&
    Number.isFinite(quantity) && quantity > 0;
  if (!valido) return { riesgoNeto: 0, beneficioNeto: 0, rrNeto: 0 };

  if (!hasCosts(spec)) {
    const riesgoNeto = Math.abs(entry - stopLoss) * quantity * spec.multiplier;
    const beneficioNeto = Math.abs(takeProfit - entry) * quantity * spec.multiplier;
    return { riesgoNeto, beneficioNeto, rrNeto: riesgoNeto > 0 ? beneficioNeto / riesgoNeto : 0 };
  }
  const enStop = applyCosts({ side, entry, exit: stopLoss, quantity, spec });
  const enTarget = applyCosts({ side, entry, exit: takeProfit, quantity, spec });
  const riesgoNeto = Math.abs(enStop.pnl);
  const beneficioNeto = Math.max(0, enTarget.pnl);
  return { riesgoNeto, beneficioNeto, rrNeto: riesgoNeto > 0 ? beneficioNeto / riesgoNeto : 0 };
}
