// Sort choices shared by the Stocks page (client) and its queries (server).

export const STOCK_SORTS = ["newest", "oldest", "name", "stock_low", "stock_high", "value_high", "profit_high"] as const;
export type StockSort = (typeof STOCK_SORTS)[number];

export const STOCK_SORT_LABEL: Record<StockSort, string> = {
  newest: "Newest first",
  oldest: "Oldest first",
  name: "Name A–Z",
  stock_low: "Fewest left",
  stock_high: "Most left",
  value_high: "Highest purchase value",
  profit_high: "Highest est. profit",
};
