/** Admin API: the household's own meal plan (backend mealie/home_plan.py, api/mealplan.py, #398). */

import { request } from './http';

/** One day of the plan: its dish (empty when nothing is planned) and its recipe link. */
export interface HomeDish {
  date: string;
  title: string;
  url: string;
}

export interface HomePlan {
  /** Whether the built-in plan is on (the `home_meal_plan` feature). */
  enabled: boolean;
  /** Mealie is connected: the screens show its plan instead. */
  mealie: boolean;
  days: HomeDish[];
}

export const homeMealsApi = {
  homePlan: (start: string, days = 14) => request<HomePlan>('GET', '/api/mealie/home-plan', undefined, { start, days }),
  /** An empty title clears the day. `today` is the admin's own, so a day near midnight is not refused as past. */
  setHomeDish: (date: string, title: string, url: string, today: string) =>
    request<HomeDish & { enabled: boolean }>('PUT', `/api/mealie/home-plan/${encodeURIComponent(date)}`, { title, url }, { today }),
};
