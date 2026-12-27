// src/ui/src/modules/diet-planner/api/queryKeys.ts

export const queryKeys = {
  recipeImageSettings: () => ['recipe-image-settings'] as const,
  recipeImages: {
    all: (scope: string, id: string) => ['recipe-images', scope, id] as const,
    detail: (scope: string, id: string, version: string) =>
      ['recipe-images', scope, id, version, 'detail'] as const,
    thumbnail: (scope: string, id: string, version: string) =>
      ['recipe-images', scope, id, version, 'thumbnail'] as const,
  },
  meals: {
    all: () => ['meals'] as const,
    list: (range: { from?: string; to?: string; personId?: string }) => ['meals', range] as const,
  },
  nutritionSummary: {
    all: () => ['nutrition-summary'] as const,
    detail: (params: { from: string; to: string }) => ['nutrition-summary', params] as const,
  },
  shoppingList: {
    all: () => ['shopping-list'] as const,
    detail: (params: { from: string; to: string }) => ['shopping-list', params] as const,
  },
  goals: {
    detail: () => ['goals'] as const,
  },
  hydration: {
    config: () => ['hydration-config'] as const,
    intake: (date: string) => ['water-intake', date] as const,
  },
  mealSchedule: {
    all: () => ['meal-schedule'] as const,
    detail: (personId?: string) => ['meal-schedule', personId ?? 'me'] as const,
  },
  products: {
    all: () => ['products'] as const,
    list: (params: {
      search?: string;
      onlyMine?: boolean;
      onlyIncomplete?: boolean;
      sortBy?: string;
      sortDescending?: boolean;
      page?: number;
      pageSize?: number;
    }) => ['products', params] as const,
    detail: (id: string) => ['products', id] as const,
  },
  recipes: {
    all: () => ['recipes'] as const,
    list: (params: {
      search?: string;
      onlyMine?: boolean;
      onlyHighProtein?: boolean;
      onlyQuick?: boolean;
      page?: number;
      pageSize?: number;
    }) => ['recipes', params] as const,
    detail: (id: string) => ['recipes', id] as const,
  },
  profile: {
    detail: () => ['profile'] as const,
  },
  dietReminderSettings: {
    detail: () => ['diet-reminder-settings'] as const,
  },
  weightPrediction: {
    all: () => ['weight-prediction'] as const,
    detail: (dailyCalorieTarget: number | null | undefined) =>
      ['weight-prediction', dailyCalorieTarget] as const,
  },
  weightEntries: {
    all: () => ['weight-entries'] as const,
    list: (range: { from?: string; to?: string }) => ['weight-entries', range] as const,
  },
} as const;
