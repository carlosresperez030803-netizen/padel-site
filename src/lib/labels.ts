// Textos de la interfaz compartidos por varias pantallas.
export type PaymentMethod = "transfer" | "cash" | "card";

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Efectivo",
  card: "Terminal",
  transfer: "Transferencia",
};
