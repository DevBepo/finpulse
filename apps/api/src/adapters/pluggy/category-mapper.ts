import type { DefaultCategorySlug } from "../../domain/open-finance.js";

function normalizeCategoryKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[_/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const EXACT_CATEGORY_MAP: Readonly<Record<string, DefaultCategorySlug>> = {
  // Food
  food: "food",
  "food and drink": "food",
  "eating out": "food",
  restaurants: "food",
  restaurant: "food",
  groceries: "food",
  supermarkets: "food",
  supermarket: "food",
  delivery: "food",
  "food delivery": "food",
  bakery: "food",
  coffee: "food",
  alimentacao: "food",
  restaurantes: "food",
  restaurante: "food",
  supermercado: "food",
  supermercados: "food",
  mercado: "food",

  // Housing
  housing: "housing",
  rent: "housing",
  mortgage: "housing",
  utilities: "housing",
  electricity: "housing",
  water: "housing",
  gas: "housing",
  internet: "housing",
  telecommunications: "housing",
  "home improvement": "housing",
  condominium: "housing",
  moradia: "housing",
  aluguel: "housing",
  condominio: "housing",
  "contas de casa": "housing",
  energia: "housing",
  agua: "housing",

  // Transport
  transport: "transport",
  transportation: "transport",
  "public transportation": "transport",
  "taxi and ride-hailing": "transport",
  "taxi and ride hailing": "transport",
  "ride-hailing": "transport",
  automotive: "transport",
  fuel: "transport",
  "gas stations": "transport",
  parking: "transport",
  tolls: "transport",
  "car rental": "transport",
  transporte: "transport",
  combustivel: "transport",
  estacionamento: "transport",
  pedagio: "transport",

  // Health
  health: "health",
  healthcare: "health",
  pharmacy: "health",
  hospital: "health",
  doctor: "health",
  dentist: "health",
  "health insurance": "health",
  gym: "health",
  fitness: "health",
  saude: "health",
  farmacia: "health",
  academia: "health",

  // Leisure
  leisure: "leisure",
  entertainment: "leisure",
  travel: "leisure",
  hotels: "leisure",
  airlines: "leisure",
  cinema: "leisure",
  movies: "leisure",
  concerts: "leisure",
  hobbies: "leisure",
  games: "leisure",
  sports: "leisure",
  bars: "leisure",
  lazer: "leisure",
  entretenimento: "leisure",
  viagem: "leisure",
  viagens: "leisure",

  // Subscriptions
  subscriptions: "subscriptions",
  subscription: "subscriptions",
  streaming: "subscriptions",
  "digital services": "subscriptions",
  "digital goods": "subscriptions",
  software: "subscriptions",
  "cloud services": "subscriptions",
  assinaturas: "subscriptions",
  "servicos digitais": "subscriptions",

  // Shopping
  shopping: "shopping",
  "online shopping": "shopping",
  clothing: "shopping",
  electronics: "shopping",
  "department stores": "shopping",
  "home goods": "shopping",
  bookstore: "shopping",
  books: "shopping",
  compras: "shopping",
  "compras online": "shopping",
  vestuario: "shopping",
  eletronicos: "shopping",

  // Salary
  salary: "salary",
  payroll: "salary",
  income: "salary",
  wages: "salary",
  bonus: "salary",
  salario: "salary",
  renda: "salary",
  remuneracao: "salary",

  // Other
  other: "other",
  others: "other",
  "bank fees": "other",
  fees: "other",
  taxes: "other",
  services: "other",
  education: "other",
  insurance: "other",
  pets: "other",
  donations: "other",
  transfers: "other",
  transfer: "other",
  "same person transfer": "other",
  "transfer - same person": "other",
  "credit card payment": "other",
  outros: "other",
  servicos: "other",
  educacao: "other",
  impostos: "other",
  tarifas: "other",
  transferencia: "other",
  transferencias: "other",
  "pagamento de fatura": "other",
};

export function mapPluggyCategory(
  providerCategory: string | null | undefined,
): DefaultCategorySlug {
  if (!providerCategory) {
    return "uncategorized";
  }

  const normalized = normalizeCategoryKey(providerCategory);
  if (!normalized) {
    return "uncategorized";
  }

  return EXACT_CATEGORY_MAP[normalized] ?? "uncategorized";
}
