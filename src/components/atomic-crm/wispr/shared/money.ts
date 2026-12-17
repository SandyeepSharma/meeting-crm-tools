// Money stays in the currency it was spoken in (PRD 8.4): Rs 5L, Rs 1,500, $1,500.
export const formatMoney = (
  amount: number | null | undefined,
  currency: string | null | undefined = "INR",
) => {
  if (amount == null) return "";
  if (!currency || currency === "INR") {
    if (amount >= 10000000) return `Rs ${trim(amount / 10000000)}Cr`;
    if (amount >= 100000) return `Rs ${trim(amount / 100000)}L`;
    if (amount >= 1000 && amount % 1000 === 0 && amount < 100000)
      return `Rs ${trim(amount / 1000)}K`;
    return `Rs ${amount.toLocaleString("en-IN")}`;
  }
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString()}`;
  }
};

const trim = (n: number) => String(Math.round(n * 10) / 10);
